import { createHash, randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto';
import QRCode from 'qrcode';
import { configuredSources, checkAllSourcesConnectivity, checkSourceConnectivity, ALL_SOURCES } from '../services/image-service.js';
import { hashIp } from '../db/repositories/security.js';
import { ADMIN_CONFIG_FIELDS } from '../db/repositories/admin-config.js';
import { resolveSiteBaseUrl } from '../notifications/dispatcher.js';

const MAX_LOGO_BYTES = 512 * 1024;
const ALLOWED_LOGO_MIMES = new Set(['image/png', 'image/jpeg', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/webp', 'image/svg+xml']);
const CAPTCHA_CONFIG_KEYS = new Set([
  'captchaProvider',
  'turnstileSiteKey',
  'turnstileSecret',
  'capServerUrl',
  'capSiteKey',
  'capVerifyPath',
  'capSecret'
]);

function validateLogoPayload(mime, buffer) {
  if (!ALLOWED_LOGO_MIMES.has(mime)) return false;
  if (!buffer.length || buffer.length > MAX_LOGO_BYTES) return false;
  if (mime === 'image/png') {
    return buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mime === 'image/jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'image/x-icon' || mime === 'image/vnd.microsoft.icon') {
    return buffer.length >= 4 && buffer[0] === 0x00 && buffer[1] === 0x00 && (buffer[2] === 0x01 || buffer[2] === 0x02) && buffer[3] === 0x00;
  }
  if (mime === 'image/webp') {
    return buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (mime === 'image/svg+xml') {
    const text = buffer.toString('utf8').trim();
    if (!/^<(?:svg|\?xml)\b/i.test(text) || !/<svg\b/i.test(text)) return false;
    if (/<script\b|\bon[a-z]+\s*=|javascript:/i.test(text)) return false;
    return true;
  }
  return false;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '');
  if (!clean || !/^[A-Z2-7]+$/.test(clean)) return null;
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of clean) {
    value = (value << 5) | BASE32_ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function decodeTotpSecret(secret) {
  const raw = String(secret || '').trim();
  if (/^[A-Z2-7]+=*$/i.test(raw) && !/[+/0189]/.test(raw)) {
    const b32 = base32Decode(raw);
    if (b32 && b32.length >= 10) return b32;
  }
  return Buffer.from(raw, 'base64');
}

export function generateTotpCode(secret, counter = Math.floor(Date.now() / 30000)) {
  const key = decodeTotpSecret(secret);
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', key).update(b).digest();
  const offset = digest[19] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}

function verifyTotpCode(secret, code) {
  const supplied = String(code || '').trim();
  if (!/^\d{6}$/.test(supplied)) return false;
  const nowStep = Math.floor(Date.now() / 30000);
  return [0, -1, 1].some((offset) => {
    const expected = generateTotpCode(secret, nowStep + offset);
    return timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
  });
}

function parseJson(value, fallback = {}) {
  try { return JSON.parse(value); } catch { return fallback; }
}

const SESSION_TTL = 24 * 60 * 60;
const ENTRYPOINT_DURATION_MIN = 300;
const ENTRYPOINT_DURATION_MAX = 31536000;
const COOKIE = 'ow_admin_sid';
const csrfHeader = 'x-csrf-token';

function validEntrypointDuration(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= ENTRYPOINT_DURATION_MIN && n <= ENTRYPOINT_DURATION_MAX;
}

function hash(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

function parseCookie(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k) continue;
    try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
  }
  return out;
}

function passwordMatches(password, expected) {
  if (!expected) return false;
  if (expected.startsWith('scrypt$')) {
    const [, salt, encoded] = expected.split('$');
    try { return timingSafeEqual(scryptSync(password, salt, 32), Buffer.from(encoded, 'hex')); } catch { return false; }
  }
  const a = Buffer.from(password);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function jsonBody(request) {
  return request.body && typeof request.body === 'object' && !Array.isArray(request.body) ? request.body : {};
}

function setCookie(reply, value, maxAge, secure = false) {
  reply.header(
    'set-cookie',
    `${COOKIE}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`
  );
}

export function registerAdminRoutes(app, { db, config }) {
  const security = app.security;
  const ip = (request) => request.ip || 'unknown';

  const requireSession = (request, reply, done) => {
    const sid = parseCookie(request.headers.cookie)[COOKIE];
    const row = sid && db.prepare('SELECT * FROM admin_sessions WHERE id_hash = ? AND expires_at > ?').get(hash(sid), Math.floor(Date.now() / 1000));
    if (!row) return reply.code(401).send({ error: 'authentication_required' });
    request.adminSession = row;
    done();
  };

  const requireCsrf = (request, reply, done) => {
    const token = request.headers[csrfHeader] || jsonBody(request).csrf;
    if (!token || typeof token !== 'string') return reply.code(403).send({ error: 'csrf_failed' });
    const a = Buffer.from(token);
    const b = Buffer.from(String(request.adminSession.csrf_token));
    if (a.length !== b.length || !timingSafeEqual(a, b)) return reply.code(403).send({ error: 'csrf_failed' });
    done();
  };

  app.decorate('adminRequireSession', requireSession);
  app.decorate('adminRequireCsrf', requireCsrf);

  const requireCaptcha = async (request, reply) => {
    const ok = await (app.verifyCaptchaIfEnabled ? app.verifyCaptchaIfEnabled(request, reply, 'admin_config') : true);
    if (!ok) return reply;
  };
  app.decorate('adminRequireCaptcha', requireCaptcha);

  app.post('/api/admin/login', async (request, reply) => {
    const body = jsonBody(request);
    const clientAddr = ip(request);
    const ipHash = hashIp(clientAddr, config.ipHashSalt || '');
    const site = config.siteName || 'OmniWall';
    const base = resolveSiteBaseUrl(config, request);
    if (!security.allowRate(`login:${ipHash}`, Number(config.loginRateMax || 5), Number(config.loginRateWindowSeconds || 300))) {
      app.eventNotifier?.emit('ip_blocked', {
        dedupeKey: `login:${ipHash}`,
        subject: `[${site}] 管理员登录频繁失败，IP 已临时封禁`,
        text: `[${site}] 管理员登录触发防爆破拦截\n站点网址: ${base}/\n来源 IP: ${clientAddr}\n尝试账号: ${String(body.username || '').slice(0, 60)}\n时间: ${new Date().toISOString()}`
      }).catch(() => {});
      return reply.code(429).send({ error: 'rate_limited' });
    }
    const captchaOk = await (app.verifyCaptchaIfEnabled ? app.verifyCaptchaIfEnabled(request, reply, 'admin_login') : true);
    if (!captchaOk) return;
    const username = config.adminUsername;
    const password = config.adminPassword;
    const valid = Boolean(username && password)
      && typeof body.username === 'string'
      && typeof body.password === 'string'
      && body.username === username
      && passwordMatches(body.password, password);
    if (!valid) {
      security.audit('admin_login_failed', { ipHash, username: String(body.username || '').slice(0, 100) });
      app.eventNotifier?.emit('admin_login', {
        dedupeKey: `login_fail:${ipHash}`,
        cooldownSeconds: 60,
        subject: `[${site}] 管理员登录失败告警`,
        text: `[${site}] 检测到管理员登录失败\n站点网址: ${base}/\n尝试账号: ${String(body.username || '').slice(0, 60)}\n来源 IP: ${clientAddr}\n原因: 账号或密码错误\n时间: ${new Date().toISOString()}`
      }).catch(() => {});
      return reply.code(401).send({ error: 'invalid_credentials' });
    }

    const totpRow = db.prepare('SELECT secret, enabled FROM totp_secrets WHERE username = ?').get(username);
    if (totpRow?.enabled) {
      const code = body.totpCode ?? body.totp ?? body.code;
      if (!code) {
        return reply.code(401).send({ error: 'totp_required', totpRequired: true });
      }
      if (!verifyTotpCode(totpRow.secret, code)) {
        security.audit('admin_login_totp_failed', { ipHash, username });
        app.eventNotifier?.emit('admin_login', {
          dedupeKey: `login_totp_fail:${ipHash}`,
          cooldownSeconds: 60,
          subject: `[${site}] 管理员 2FA 验证失败告警`,
          text: `[${site}] 管理员密码正确但 2FA 动态码验证失败\n站点网址: ${base}/\n账号: ${username}\n来源 IP: ${clientAddr}\n时间: ${new Date().toISOString()}`
        }).catch(() => {});
        return reply.code(401).send({ error: 'invalid_totp', totpRequired: true });
      }
    }

    security.audit('admin_login_success', { ipHash, username });
    app.eventNotifier?.emit('admin_login', {
      subject: `[${site}] 管理员登录成功通知`,
      text: `[${site}] 管理员已成功登录后台\n站点网址: ${base}/\n账号: ${username}\n来源 IP: ${clientAddr}\n设备: ${String(request.headers['user-agent'] || '').slice(0, 120)}\n时间: ${new Date().toISOString()}`
    }).catch(() => {});
    db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(Math.floor(Date.now() / 1000));
    const sid = randomBytes(32).toString('base64url');
    const csrf = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO admin_sessions (id_hash, username, csrf_token, expires_at) VALUES (?, ?, ?, ?)')
      .run(hash(sid), username, csrf, Math.floor(Date.now() / 1000) + SESSION_TTL);
    setCookie(reply, sid, SESSION_TTL, Boolean(config.https || request.protocol === 'https'));
    return { ok: true, username, csrfToken: csrf, expiresIn: SESSION_TTL };
  });

  app.post('/api/admin/logout', { preHandler: [requireSession, requireCsrf] }, async (request, reply) => {
    const sid = parseCookie(request.headers.cookie)[COOKIE];
    if (sid) db.prepare('DELETE FROM admin_sessions WHERE id_hash = ?').run(hash(sid));
    setCookie(reply, '', 0, Boolean(config.https || request.protocol === 'https'));
    return { ok: true };
  });

  app.get('/api/admin/session', { preHandler: requireSession }, async (request) => {
    const totpRow = db.prepare('SELECT enabled FROM totp_secrets WHERE username = ?').get(request.adminSession.username);
    return {
      authenticated: true,
      username: request.adminSession.username,
      csrfToken: request.adminSession.csrf_token,
      expiresAt: request.adminSession.expires_at,
      totpEnabled: Boolean(totpRow?.enabled)
    };
  });

  app.get('/api/admin/settings', { preHandler: requireSession }, async () => {
    const rows = db.prepare("SELECT key, value FROM settings WHERE key NOT LIKE 'admin.%' ORDER BY key").all();
    return {
      settings: Object.fromEntries(rows.map((r) => [r.key, parseJson(r.value, r.value)])),
      config: app.adminConfig.metadata()
    };
  });

  app.get('/api/admin/entrypoint', { preHandler: requireSession }, async () => {
    const token = app.adminEntrypoint.token;
    return {
      path: token ? `/admin/${token}` : null,
      available: Boolean(token),
      expiresAt: app.adminEntrypoint.expiresAt
    };
  });

  app.post('/api/admin/entrypoint/rotate', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async (request) => {
    const next = app.adminEntrypoint.rotate(request);
    return { path: `/admin/${next.path_token}`, available: true, expiresAt: next.expires_at };
  });

  app.get('/api/admin/config', { preHandler: requireSession }, async () => ({ config: app.adminConfig.metadata() }));

  app.put('/api/admin/config', { preHandler: [requireSession, requireCsrf] }, async (request, reply) => {
    const values = jsonBody(request).config;
    if (!values || typeof values !== 'object' || Array.isArray(values)) {
      return reply.code(400).send({ error: 'config_object_required' });
    }
    const keys = Object.keys(values);
    // CRITICAL anti-lockout rule: editing CAPTCHA settings itself NEVER requires CAPTCHA verification!
    const touchesNonCaptcha = keys.some((k) => !CAPTCHA_CONFIG_KEYS.has(k));
    if (touchesNonCaptcha) {
      const captchaOk = await (app.verifyCaptchaIfEnabled ? app.verifyCaptchaIfEnabled(request, reply, 'admin_config') : true);
      if (!captchaOk) return;
    }
    for (const [key, value] of Object.entries(values)) {
      const field = ADMIN_CONFIG_FIELDS[key];
      if (!field || typeof value !== 'string' || value.length > 10000) {
        return reply.code(400).send({ error: 'invalid_config_value', field: key });
      }
      if (field.url && value && !/^https?:\/\//i.test(value) && key !== 'capVerifyPath') {
        return reply.code(400).send({ error: 'invalid_config_url', field: key });
      }
      if (key === 'captchaProvider' && value && !['none', 'cap', 'turnstile'].includes(value.toLowerCase())) {
        return reply.code(400).send({ error: 'invalid_captcha_provider', field: key });
      }
    }
    try {
      app.adminConfig.save(values);
      app.reloadRuntimeConfig?.();
    } catch {
      return reply.code(500).send({ error: 'config_save_failed' });
    }
    return { ok: true, config: app.adminConfig.metadata() };
  });

  app.put('/api/admin/settings', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async (request, reply) => {
    const settings = jsonBody(request).settings;
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
      return reply.code(400).send({ error: 'settings_object_required' });
    }
    if (Object.hasOwn(settings, 'adminPathDurationSeconds') && !validEntrypointDuration(settings.adminPathDurationSeconds)) {
      return reply.code(400).send({ error: 'invalid_admin_path_duration', min: ENTRYPOINT_DURATION_MIN, max: ENTRYPOINT_DURATION_MAX });
    }
    const validPositive = (v, max) => Number.isSafeInteger(Number(v)) && Number(v) >= 1 && Number(v) <= max;
    if (Object.hasOwn(settings, 'apiRatePerMinute') && !validPositive(settings.apiRatePerMinute, 10000)) {
      return reply.code(400).send({ error: 'invalid_rate_limit', field: 'apiRatePerMinute', min: 1, max: 10000 });
    }
    if (Object.hasOwn(settings, 'apiRatePerHour') && !validPositive(settings.apiRatePerHour, 100000)) {
      return reply.code(400).send({ error: 'invalid_rate_limit', field: 'apiRatePerHour', min: 1, max: 100000 });
    }
    if (Object.hasOwn(settings, 'apiRatePerDay') && !validPositive(settings.apiRatePerDay, 1000000)) {
      return reply.code(400).send({ error: 'invalid_rate_limit', field: 'apiRatePerDay', min: 1, max: 1000000 });
    }
    const save = db.transaction(() => {
      const stmt = db.prepare('INSERT INTO settings (key,value,updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP');
      for (const [key, value] of Object.entries(settings)) {
        if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(key) || key.startsWith('admin.')) {
          throw new Error('invalid_setting_key');
        }
        stmt.run(key, JSON.stringify(value));
      }
      if (Object.hasOwn(settings, 'siteFavicon') && typeof settings.siteFavicon === 'string' && settings.siteFavicon.trim()) {
        db.prepare("DELETE FROM settings WHERE key = 'admin.siteLogo'").run();
      }
    });
    try {
      save();
      app.reloadRuntimeConfig?.();
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
    return { ok: true };
  });

  app.get('/api/admin/feedback', { preHandler: requireSession }, async (request) => {
    const status = String(request.query?.status || '').trim();
    const type = String(request.query?.type || '').trim();
    const q = String(request.query?.q || '').trim();
    const where = [];
    const params = [];
    if (status && ['pending', 'in_progress', 'resolved', 'closed'].includes(status)) {
      where.push('status = ?');
      params.push(status);
    }
    if (type && ['bug', 'security', 'feature', 'other'].includes(type)) {
      where.push('type = ?');
      params.push(type);
    }
    if (q) {
      where.push('(title LIKE ? OR content LIKE ? OR contact LIKE ? OR tracking_code LIKE ? OR admin_note LIKE ? OR public_reply LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like);
    }
    const sql = `SELECT * FROM feedback${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY CASE WHEN status='pending' THEN 0 WHEN status='in_progress' THEN 1 ELSE 2 END, severity DESC, created_at DESC LIMIT 200`;
    const rows = db.prepare(sql).all(...params);
    const countRows = db.prepare('SELECT status, COUNT(*) AS cnt FROM feedback GROUP BY status').all();
    const counts = { total: 0, pending: 0, in_progress: 0, resolved: 0, closed: 0 };
    for (const r of countRows) {
      counts[r.status] = r.cnt;
      counts.total += r.cnt;
    }
    counts.security = db.prepare("SELECT COUNT(*) AS cnt FROM feedback WHERE type='security' AND status IN ('pending','in_progress')").get().cnt;
    return { feedback: rows, counts };
  });

  app.get('/api/admin/api-keys', { preHandler: requireSession }, async () => ({
    apiKeys: db.prepare('SELECT id,name,key_prefix,scopes,enabled,unlimited,rate_limit,last_used_at,expires_at,created_at FROM api_keys ORDER BY created_at DESC')
      .all()
      .map((r) => ({ ...r, scopes: parseJson(r.scopes, []), unlimited: Boolean(r.unlimited) }))
  }));

  app.post('/api/admin/api-keys', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async (request, reply) => {
    const body = jsonBody(request);
    const name = String(body.name || '').trim();
    if (!name || name.length > 100) return reply.code(400).send({ error: 'invalid_name' });
    const unlimited = body.unlimited ? 1 : 0;
    const rateLimit = body.rateLimit == null || body.rateLimit === '' ? null : Number(body.rateLimit);
    if (rateLimit !== null && (!Number.isSafeInteger(rateLimit) || rateLimit < 1 || rateLimit > 1000000)) {
      return reply.code(400).send({ error: 'invalid_rate_limit' });
    }
    let expiresAt = null;
    if (body.expiresAt) {
      const ts = Date.parse(String(body.expiresAt));
      if (!Number.isFinite(ts)) return reply.code(400).send({ error: 'invalid_expires_at' });
      expiresAt = new Date(ts).toISOString();
    }
    const key = `owk_${randomBytes(48).toString('base64url')}`;
    const result = db.prepare('INSERT INTO api_keys(name,key_prefix,key_hash,scopes,expires_at,unlimited,rate_limit) VALUES(?,?,?,?,?,?,?)')
      .run(name, key.slice(0, 16), hash(key), JSON.stringify(Array.isArray(body.scopes) ? body.scopes : ['read']), expiresAt, unlimited, rateLimit);
    return { ok: true, id: result.lastInsertRowid, key };
  });

  app.patch('/api/admin/api-keys/:id', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async (request, reply) => {
    const body = jsonBody(request);
    const fields = [];
    const values = [];
    if (body.enabled !== undefined) { fields.push('enabled=?'); values.push(body.enabled ? 1 : 0); }
    if (body.unlimited !== undefined) { fields.push('unlimited=?'); values.push(body.unlimited ? 1 : 0); }
    if (body.rateLimit !== undefined) {
      const n = body.rateLimit == null || body.rateLimit === '' ? null : Number(body.rateLimit);
      if (n !== null && (!Number.isSafeInteger(n) || n < 1 || n > 1000000)) {
        return reply.code(400).send({ error: 'invalid_rate_limit' });
      }
      fields.push('rate_limit=?');
      values.push(n);
    }
    if (!fields.length) return reply.code(400).send({ error: 'no_changes' });
    values.push(Number(request.params.id));
    const r = db.prepare(`UPDATE api_keys SET ${fields.join(',')} WHERE id=?`).run(...values);
    if (!r.changes) return reply.code(404).send({ error: 'api_key_not_found' });
    return { ok: true };
  });

  app.delete('/api/admin/api-keys/:id', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async (request, reply) => {
    const r = db.prepare('DELETE FROM api_keys WHERE id=?').run(Number(request.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'api_key_not_found' });
    return { ok: true };
  });

  // Deliberately no unauthenticated API-key verification endpoint: it would disclose scopes.
  app.get('/api/admin/presets', { preHandler: requireSession }, async () => ({
    presets: db.prepare('SELECT * FROM presets ORDER BY name').all().map((r) => ({ ...r, config: parseJson(r.config, {}) }))
  }));

  app.post('/api/admin/presets', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async (request, reply) => {
    const b = jsonBody(request);
    const name = String(b.name || '').trim().slice(0, 100);
    if (!name) return reply.code(400).send({ error: 'name_required' });
    const cfg = b.config && typeof b.config === 'object' && !Array.isArray(b.config) ? b.config : {};
    try {
      const r = db.prepare('INSERT INTO presets(name,config) VALUES(?,?)').run(name, JSON.stringify(cfg));
      return { ok: true, id: r.lastInsertRowid };
    } catch {
      return reply.code(409).send({ error: 'preset_exists' });
    }
  });

  app.put('/api/admin/presets/:id', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async (request, reply) => {
    const b = jsonBody(request);
    const name = String(b.name || '').trim().slice(0, 100);
    if (!name) return reply.code(400).send({ error: 'name_required' });
    const cfg = b.config && typeof b.config === 'object' && !Array.isArray(b.config) ? b.config : {};
    try {
      const r = db.prepare('UPDATE presets SET name=?,config=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(name, JSON.stringify(cfg), Number(request.params.id));
      if (!r.changes) return reply.code(404).send({ error: 'preset_not_found' });
      return { ok: true };
    } catch {
      return reply.code(409).send({ error: 'preset_exists' });
    }
  });

  app.delete('/api/admin/presets/:id', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async (request, reply) => {
    const r = db.prepare('DELETE FROM presets WHERE id=?').run(Number(request.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'preset_not_found' });
    return { ok: true };
  });

  let monitorCache = [];

  app.get('/api/admin/sources/health', { preHandler: requireSession }, async () => ({
    sources: configuredSources(config).map((source) => ({ source, configured: true }))
  }));

  app.get('/api/admin/sources/monitor', { preHandler: requireSession }, async () => {
    const configured = new Set(configuredSources(config));
    const map = new Map(monitorCache.map((item) => [item.source, item]));
    const sources = ALL_SOURCES.map((source) => map.get(source) || {
      source,
      configured: configured.has(source),
      reachable: null,
      statusCode: null,
      latencyMs: null,
      error: configured.has(source) ? '' : 'not_configured',
      checkedAt: null
    });
    return { sources };
  });

  app.post('/api/admin/sources/monitor/check', { preHandler: [requireSession, requireCsrf] }, async (request) => {
    const notifyDown = (item) => {
      if (!item?.configured || item.reachable !== false) return;
      const site = config.siteName || 'OmniWall';
      const base = resolveSiteBaseUrl(config, request);
      app.eventNotifier?.emit('source_down', {
        dedupeKey: `source:${item.source}`,
        subject: `[${site}] 图源无法连接：${item.source}`,
        text: `[${site}] 连通性检测发现图片供应商无法连接\n站点网址: ${base}/\n异常图源: ${item.source}\n错误详情: ${item.error || `HTTP ${item.statusCode}`}\n检测时间: ${item.checkedAt}`
      }).catch(() => {});
    };
    const target = String(request.query?.source || jsonBody(request).source || '').trim().toLowerCase();
    if (target && ALL_SOURCES.includes(target)) {
      const single = await checkSourceConnectivity(config, target);
      notifyDown(single);
      const map = new Map(monitorCache.map((item) => [item.source, item]));
      map.set(target, single);
      monitorCache = ALL_SOURCES.map((s) => map.get(s)).filter(Boolean);
      return { ok: true, result: single, sources: monitorCache };
    }
    monitorCache = await checkAllSourcesConnectivity(config);
    for (const item of monitorCache) notifyDown(item);
    return { ok: true, sources: monitorCache };
  });

  app.get('/api/admin/cache', { preHandler: requireSession }, async () => {
    const poolImages = db.prepare('SELECT cache_key, url, source, title, author, author_url, source_url, query, orientation, created_at, expires_at FROM image_cache_pool WHERE expires_at > CURRENT_TIMESTAMP ORDER BY created_at DESC LIMIT 120').all();
    const dailyImages = db.prepare('SELECT day, orientation, url, source, title, author, author_url, source_url, created_at FROM daily_images ORDER BY day DESC, orientation ASC LIMIT 60').all();
    const poolCount = db.prepare('SELECT COUNT(*) AS cnt FROM image_cache_pool WHERE expires_at > CURRENT_TIMESTAMP').get().cnt;
    const dailyCount = db.prepare('SELECT COUNT(*) AS cnt FROM daily_images').get().cnt;
    const recentCount = db.prepare('SELECT COUNT(*) AS cnt FROM recent_images WHERE expires_at > CURRENT_TIMESTAMP').get().cnt;
    return {
      summary: {
        poolCount,
        dailyCount,
        recentCount,
        cacheTtlSeconds: Number(config.imageCacheTtlSeconds || 900),
        recentTtlSeconds: Number(config.imageRecentTtlSeconds || 300)
      },
      poolImages,
      dailyImages
    };
  });

  app.delete('/api/admin/cache/item', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async (request, reply) => {
    const body = jsonBody(request);
    if (body.kind === 'daily') {
      const r = db.prepare('DELETE FROM daily_images WHERE day = ? AND orientation = ?')
        .run(String(body.day || ''), String(body.orientation || ''));
      if (!r.changes) return reply.code(404).send({ error: 'cache_item_not_found' });
      return { ok: true, deleted: r.changes };
    }
    if (!body.url) return reply.code(400).send({ error: 'url_required' });
    const r = body.cacheKey
      ? db.prepare('DELETE FROM image_cache_pool WHERE cache_key = ? AND url = ?').run(String(body.cacheKey), String(body.url))
      : db.prepare('DELETE FROM image_cache_pool WHERE url = ?').run(String(body.url));
    if (!r.changes) return reply.code(404).send({ error: 'cache_item_not_found' });
    return { ok: true, deleted: r.changes };
  });

  app.post('/api/admin/cache/clear', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async (request) => {
    const scope = String(jsonBody(request).scope || 'all').toLowerCase();
    const map = {
      pool: ['image_cache', 'image_cache_pool'],
      daily: ['daily_images'],
      recent: ['recent_images'],
      all: ['image_cache', 'image_cache_pool', 'recent_images', 'daily_images']
    };
    const tables = map[scope] || map.all;
    let cleared = 0;
    for (const t of tables) cleared += db.prepare(`DELETE FROM ${t}`).run().changes;
    return { ok: true, scope, cleared };
  });

  app.post('/api/admin/logo', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async (request, reply) => {
    const body = jsonBody(request);
    let mime = String(body.mime || '').trim().toLowerCase();
    let b64 = String(body.data || '').trim();
    if (typeof body.dataUrl === 'string' && body.dataUrl.startsWith('data:')) {
      const m = body.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (!m) return reply.code(400).send({ error: 'invalid_logo_data_url' });
      mime = m[1].toLowerCase();
      b64 = m[2];
    }
    if (mime === 'image/jpg') mime = 'image/jpeg';
    if (!ALLOWED_LOGO_MIMES.has(mime)) {
      return reply.code(400).send({ error: 'unsupported_logo_format' });
    }
    let buffer;
    try {
      buffer = Buffer.from(b64, 'base64');
    } catch {
      return reply.code(400).send({ error: 'invalid_logo_encoding' });
    }
    if (!validateLogoPayload(mime, buffer)) {
      return reply.code(400).send({ error: 'invalid_logo_file' });
    }
    const updatedAt = Date.now();
    const record = JSON.stringify({ mime, data: buffer.toString('base64'), updatedAt });
    db.prepare("INSERT INTO settings (key,value,updated_at) VALUES ('admin.siteLogo', ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP")
      .run(record);
    return { ok: true, logoUrl: `/api/public/logo?v=${updatedAt}`, mime };
  });

  app.delete('/api/admin/logo', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async () => {
    db.prepare("DELETE FROM settings WHERE key IN ('admin.siteLogo', 'siteFavicon')").run();
    app.reloadRuntimeConfig?.();
    return { ok: true };
  });

  app.post('/api/admin/totp/setup', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async (request) => {
    const secret = base32Encode(randomBytes(20));
    db.prepare('INSERT INTO totp_secrets(username,secret,enabled) VALUES(?,?,0) ON CONFLICT(username) DO UPDATE SET secret=excluded.secret,enabled=0')
      .run(request.adminSession.username, secret);
    const issuer = String(config.siteName || 'OmniWall').trim() || 'OmniWall';
    const label = encodeURIComponent(`${issuer}:${request.adminSession.username}`);
    const otpauth = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
    const qrDataUrl = await QRCode.toDataURL(otpauth, { width: 220, margin: 2, errorCorrectionLevel: 'M' });
    return { secret, otpauth, qrDataUrl };
  });

  app.post('/api/admin/totp/verify', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async (request, reply) => {
    const row = db.prepare('SELECT * FROM totp_secrets WHERE username=?').get(request.adminSession.username);
    const code = String(jsonBody(request).code || '');
    if (!row || !verifyTotpCode(row.secret, code)) {
      return reply.code(401).send({ error: 'invalid_totp' });
    }
    db.prepare('UPDATE totp_secrets SET enabled=1 WHERE username=?').run(request.adminSession.username);
    return { ok: true };
  });

  app.delete('/api/admin/totp', { preHandler: [requireSession, requireCsrf, requireCaptcha] }, async (request) => {
    db.prepare('DELETE FROM totp_secrets WHERE username=?').run(request.adminSession.username);
    return { ok: true };
  });

  app.patch('/api/admin/feedback/:id', { preHandler: [requireSession, requireCsrf] }, async (request, reply) => {
    const body = jsonBody(request);
    const existing = db.prepare('SELECT * FROM feedback WHERE id = ?').get(Number(request.params.id));
    if (!existing) return reply.code(404).send({ error: 'feedback_not_found' });
    const status = body.status !== undefined ? String(body.status) : existing.status;
    if (!['pending', 'in_progress', 'resolved', 'closed'].includes(status)) {
      return reply.code(400).send({ error: 'invalid_status' });
    }
    const adminNote = body.adminNote !== undefined ? String(body.adminNote).slice(0, 5000) : existing.admin_note;
    const publicReply = body.publicReply !== undefined ? String(body.publicReply).slice(0, 5000) : existing.public_reply;
    db.prepare('UPDATE feedback SET status = ?, admin_note = ?, public_reply = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run(status, adminNote, publicReply, Number(request.params.id));
    return { ok: true };
  });

  app.delete('/api/admin/feedback/:id', { preHandler: [requireSession, requireCsrf] }, async (request, reply) => {
    const result = db.prepare('DELETE FROM feedback WHERE id = ?').run(Number(request.params.id));
    if (!result.changes) return reply.code(404).send({ error: 'feedback_not_found' });
    return { ok: true };
  });
}
