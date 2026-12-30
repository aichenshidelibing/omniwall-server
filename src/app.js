import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHash } from 'node:crypto';
import { createCaptchaVerifier } from './captcha/verify.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerRandomRoutes } from './routes/random.js';
import { registerUiRoutes, ensureUiBindCookie } from './routes/ui.js';
import { registerNotificationRoutes } from './routes/notifications.js';
import { registerFeedbackRoutes } from './routes/feedback.js';
import { createAdminConfigRepository, encryptConfig, decryptConfig } from './db/repositories/admin-config.js';
import { registerSecurity } from './security.js';
import { hashIp } from './db/repositories/security.js';
import { createEventNotifier, resolveSiteBaseUrl } from './notifications/dispatcher.js';
import { getTodayMonitorSummary, purgeOldMonitorLogs, runMonitorCheck } from './services/monitor-service.js';
import { createUiKeyService, clampUiRotationSeconds } from './services/ui-session.js';

function sha256(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

function runMaintenance(db, logger) {
  if (!db) return;
  const nowSec = Math.floor(Date.now() / 1000);
  try {
    db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(nowSec);
    db.prepare("DELETE FROM image_cache WHERE expires_at <= CURRENT_TIMESTAMP").run();
    db.prepare("DELETE FROM image_cache_pool WHERE expires_at <= CURRENT_TIMESTAMP").run();
    db.prepare("DELETE FROM recent_images WHERE expires_at <= CURRENT_TIMESTAMP").run();
    purgeOldMonitorLogs(db);
    db.prepare('DELETE FROM rate_limits WHERE window_started < ?').run(nowSec - 172800);
    db.prepare('DELETE FROM security_audit WHERE id NOT IN (SELECT id FROM security_audit ORDER BY id DESC LIMIT 10000)').run();
  } catch (error) {
    logger?.warn?.({ err: error }, 'database maintenance cleanup failed');
  }
}

export function buildApp({ config = {}, db, logger = true, https, captchaVerifier, capVerifier } = {}) {
  const runtimeConfig = { ...config };
  const app = Fastify({
    logger,
    trustProxy: runtimeConfig.trustProxy ?? false,
    bodyLimit: runtimeConfig.maxRequestBodyBytes || 1048576,
    ...(https ? { https } : {})
  });

  // 1. Load database-backed runtime secrets and settings BEFORE creating verifiers or entrypoints.
  app.decorate('adminConfig', createAdminConfigRepository(db, { env: process.env, encryptionRoot: runtimeConfig.adminPassword }));
  const syncAdminConfig = () => {
    for (const [key, item] of Object.entries(app.adminConfig.metadata())) {
      const current = app.adminConfig.get(key);
      if (item.source === 'database') {
        runtimeConfig[key] = key === 'captchaProvider' ? String(current.value || 'none').toLowerCase() : current.value;
      } else if (item.source === 'environment') {
        if (config[key] !== undefined && config[key] !== '') {
          runtimeConfig[key] = config[key];
        } else {
          runtimeConfig[key] = key === 'captchaProvider' ? String(current.value || 'none').toLowerCase() : current.value;
        }
      } else {
        if (key === 'captchaProvider') runtimeConfig.captchaProvider = config.captchaProvider || 'none';
        else if (key === 'turnstileSiteKey') runtimeConfig.turnstileSiteKey = config.turnstileSiteKey || '';
        else if (key === 'capServerUrl') runtimeConfig.capServerUrl = config.capServerUrl || '';
        else if (key === 'capSiteKey') runtimeConfig.capSiteKey = config.capSiteKey || '';
        else if (key === 'capVerifyPath') runtimeConfig.capVerifyPath = config.capVerifyPath || '/verify';
      }
    }
    try {
      const rows = db?.prepare("SELECT key, value FROM settings WHERE key IN ('adminPathDurationSeconds','siteName','siteFavicon','publicBaseUrl','admin.lastObservedOrigin','imageCacheTtlSeconds','imageRecentTtlSeconds','apiRatePerMinute','apiRatePerHour','apiRatePerDay','sourceMonitorIntervalSeconds','uiKeyRotationSeconds')").all() || [];
      const rowMap = new Map(rows.map((r) => [r.key, r.value]));
      if (!rowMap.has('siteFavicon')) runtimeConfig.siteFavicon = config.siteFavicon || '';
      if (!rowMap.has('publicBaseUrl')) runtimeConfig.publicBaseUrl = config.publicBaseUrl || '';
      if (rowMap.has('admin.lastObservedOrigin')) {
        try {
          const obs = JSON.parse(rowMap.get('admin.lastObservedOrigin'));
          if (typeof obs === 'string' && /^https?:\/\/[^/\s]+$/i.test(obs)) runtimeConfig.lastObservedOrigin = obs;
        } catch {}
      }
      for (const [k, rawVal] of rowMap.entries()) {
        const val = JSON.parse(rawVal);
        if (k === 'adminPathDurationSeconds' && Number.isSafeInteger(Number(val)) && Number(val) >= 300 && Number(val) <= 31536000) runtimeConfig.adminPathDurationSeconds = Number(val);
        if (k === 'siteName' && typeof val === 'string' && val.trim()) runtimeConfig.siteName = val.trim();
        if (k === 'siteFavicon' && typeof val === 'string') runtimeConfig.siteFavicon = val.trim();
        if (k === 'publicBaseUrl' && typeof val === 'string') runtimeConfig.publicBaseUrl = val.trim().replace(/\/$/, '');
        if (k === 'imageCacheTtlSeconds' && Number.isSafeInteger(Number(val)) && Number(val) >= 1) runtimeConfig.imageCacheTtlSeconds = Number(val);
        if (k === 'imageRecentTtlSeconds' && Number.isSafeInteger(Number(val)) && Number(val) >= 1) runtimeConfig.imageRecentTtlSeconds = Number(val);
        if (k === 'apiRatePerMinute' && Number.isSafeInteger(Number(val)) && Number(val) >= 1 && Number(val) <= 10000) runtimeConfig.apiRatePerMinute = Number(val);
        if (k === 'apiRatePerHour' && Number.isSafeInteger(Number(val)) && Number(val) >= 1 && Number(val) <= 100000) runtimeConfig.apiRatePerHour = Number(val);
        if (k === 'apiRatePerDay' && Number.isSafeInteger(Number(val)) && Number(val) >= 1 && Number(val) <= 1000000) runtimeConfig.apiRatePerDay = Number(val);
        if (k === 'sourceMonitorIntervalSeconds' && Number.isSafeInteger(Number(val)) && Number(val) >= 60 && Number(val) <= 86400) runtimeConfig.sourceMonitorIntervalSeconds = Number(val);
        if (k === 'uiKeyRotationSeconds' && Number.isSafeInteger(Number(val)) && Number(val) >= 60 && Number(val) <= 300) runtimeConfig.uiKeyRotationSeconds = Number(val);
      }
    } catch {}
  };
  syncAdminConfig();

  const buildVerifier = () => {
    if (captchaVerifier || capVerifier) return captchaVerifier || capVerifier;
    try {
      return createCaptchaVerifier({
        provider: runtimeConfig.captchaProvider || 'none',
        serverUrl: runtimeConfig.capServerUrl,
        siteKey: runtimeConfig.capSiteKey,
        verifyPath: runtimeConfig.capVerifyPath,
        secret: runtimeConfig.capSecret,
        timeoutMs: runtimeConfig.capVerifyTimeoutMs,
        turnstileSecret: runtimeConfig.turnstileSecret,
        siteverifyUrl: runtimeConfig.turnstileSiteverifyUrl
      });
    } catch (error) {
      app.log.warn({ err: error }, 'captcha verifier misconfigured; failing closed until configured');
      return {
        provider: runtimeConfig.captchaProvider || 'none',
        async verify() {
          throw error;
        }
      };
    }
  };

  let activeVerifier = buildVerifier();
  app.decorate('captchaVerifier', {
    get provider() { return activeVerifier.provider; },
    verify(token, context) { return activeVerifier.verify(token, context); }
  });
  app.decorate('capVerifier', app.captchaVerifier);
  const isCaptchaInteractiveReady = () => {
    const p = String(runtimeConfig.captchaProvider || 'none').toLowerCase();
    if (p === 'turnstile') return Boolean(runtimeConfig.turnstileSiteKey && runtimeConfig.turnstileSecret);
    if (p === 'cap') return Boolean(runtimeConfig.capServerUrl && runtimeConfig.capSiteKey && runtimeConfig.capSecret);
    return false;
  };

  const extractCaptchaToken = (request) => {
    const hdr = request.headers['x-captcha-token'];
    if (typeof hdr === 'string' && hdr.trim()) return hdr.trim().slice(0, 4096);
    const body = request.body && typeof request.body === 'object' && !Array.isArray(request.body) ? request.body : {};
    const raw = body['cf-turnstile-response'] || body.turnstileToken || body['cap-token'] || body.capToken || body.captchaToken || '';
    return typeof raw === 'string' ? raw.trim().slice(0, 4096) : '';
  };

  const verifyCaptchaIfEnabled = async (request, reply, action = 'action') => {
    if (!isCaptchaInteractiveReady()) return true;
    const token = extractCaptchaToken(request);
    if (!token) {
      reply.code(403).send({ ok: false, error: 'captcha_required', captchaRequired: true });
      return false;
    }
    try {
      const verification = await app.captchaVerifier.verify(token, { ip: request.ip || 'unknown', action });
      if (!verification?.success) {
        reply.code(403).send({ ok: false, error: 'captcha_failed', captchaRequired: true });
        return false;
      }
      return true;
    } catch (error) {
      request.log.warn({ err: error, action }, 'captcha verification failed');
      reply.code(503).send({ ok: false, error: 'captcha_unavailable', captchaRequired: true });
      return false;
    }
  };

  let rescheduleEntrypointWatchdog = () => {};
  const uiKeyService = createUiKeyService({
    getRotationSeconds: () => runtimeConfig.uiKeyRotationSeconds || 180,
    getCookieSecret: () => runtimeConfig.adminPassword || runtimeConfig.ipHashSalt || 'omniwall'
  });
  app.decorate('uiKeyService', uiKeyService);
  app.decorate('isCaptchaInteractiveReady', isCaptchaInteractiveReady);
  app.decorate('verifyCaptchaIfEnabled', verifyCaptchaIfEnabled);
  app.decorate('reloadRuntimeConfig', () => {
    syncAdminConfig();
    activeVerifier = buildVerifier();
    rescheduleEntrypointWatchdog();
    uiKeyService.reschedule();
  });

  // 2. Rotating admin entrypoint (encrypted at rest via AES-256-GCM; proactive background auto-rotation + guaranteed notification).
  const keyCryptoRoot = () => runtimeConfig.adminPassword || runtimeConfig.ipHashSalt || 'omniwall';
  const entrypointDuration = () => Number(runtimeConfig.adminPathDurationSeconds || 86400);
  const encryptEntryToken = (token) => encryptConfig(token, keyCryptoRoot());
  const decryptEntryToken = (stored) => {
    if (!stored || !String(stored).startsWith('enc:v1:')) return null;
    const dec = decryptConfig(stored, keyCryptoRoot());
    return dec || null;
  };

  const notifyEntrypoint = async (token, expiresAt, reason = 'rotated', request = null) => {
    if (!token || !app.eventNotifier) return { sent: 0, skipped: 'unavailable' };
    const base = resolveSiteBaseUrl(runtimeConfig, request);
    const adminUrl = `${base}/admin/${token}`;
    const expStr = new Date(expiresAt * 1000).toISOString();
    const site = runtimeConfig.siteName || 'OmniWall';
    const reasonText = reason === 'startup' ? '首次生成' : (reason === 'auto_rotated' ? '到期自动轮换' : '手动轮换');
    try {
      const res = await app.eventNotifier.emit('admin_entrypoint', {
        subject: `[${site}] 管理员后台入口已${reasonText}`,
        text: `[${site}] 管理员后台入口已${reasonText}\n站点网址: ${base}/\n最新后台入口: ${adminUrl}\n有效期至: ${expStr}\n（旧入口已立即失效，请妥善保管）`
      });
      app.log?.info?.({ reason, sent: res?.sent || 0, skipped: res?.skipped || '', expiresAt: expStr }, 'admin entrypoint notification processed');
      return res;
    } catch (err) {
      app.log?.error?.({ err, reason }, 'admin entrypoint notification threw unexpected error');
      return { sent: 0, error: err?.message || 'notify_error' };
    }
  };

  let createdFreshEntrypointAtBoot = false;
  const persistEntrypoint = (token, createdAt, expiresAt) => {
    const hashHex = sha256(token);
    const encrypted = encryptEntryToken(token);
    db.prepare(
      'INSERT INTO admin_entrypoints(id,path_token_hash,path_token,created_at,expires_at) VALUES(1,?,NULL,?,?) ON CONFLICT(id) DO UPDATE SET path_token_hash=excluded.path_token_hash,path_token=NULL,created_at=excluded.created_at,expires_at=excluded.expires_at'
    ).run(hashHex, createdAt, expiresAt);
    db.prepare(
      "INSERT INTO settings(key,value,updated_at) VALUES('admin.entrypointCiphertext',?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
    ).run(encrypted);
    return { path_token: token, path_token_hash: hashHex, created_at: createdAt, expires_at: expiresAt };
  };

  const readEncryptedEntryToken = (expectedHash) => {
    try {
      const cRow = db.prepare("SELECT value FROM settings WHERE key = 'admin.entrypointCiphertext'").get();
      if (!cRow?.value) return null;
      const dec = decryptEntryToken(cRow.value);
      return dec && sha256(dec) === expectedHash ? dec : null;
    } catch {
      return null;
    }
  };

  const ensureEntrypoint = (notifyOnNew = true, reason = 'auto_rotated') => {
    const now = Math.floor(Date.now() / 1000);
    const row = db.prepare('SELECT * FROM admin_entrypoints WHERE id = 1').get();
    if (!row || row.expires_at <= now) {
      const token = !row && runtimeConfig.adminPathToken ? runtimeConfig.adminPathToken : randomBytes(48).toString('base64url');
      const expiresAt = now + entrypointDuration();
      const next = persistEntrypoint(token, now, expiresAt);
      if (notifyOnNew) notifyEntrypoint(token, expiresAt, reason);
      else createdFreshEntrypointAtBoot = true;
      return next;
    }
    let inMemoryToken = readEncryptedEntryToken(row.path_token_hash);
    if (!inMemoryToken && runtimeConfig.adminPathToken && sha256(runtimeConfig.adminPathToken) === row.path_token_hash) {
      inMemoryToken = runtimeConfig.adminPathToken;
    }
    return { ...row, path_token: inMemoryToken };
  };

  let entry = ensureEntrypoint(false, 'startup');

  const checkAndRotateEntrypoint = (reason = 'auto_rotated') => {
    const now = Math.floor(Date.now() / 1000);
    const row = db.prepare('SELECT path_token_hash, expires_at FROM admin_entrypoints WHERE id = 1').get();
    const expired = !row || row.expires_at <= now || entry.expires_at <= now;
    if (!expired) {
      if (row.path_token_hash !== entry.path_token_hash) {
        entry = ensureEntrypoint(false, reason);
      }
      return { rotated: false, entry };
    }
    entry = ensureEntrypoint(true, reason);
    rescheduleEntrypointWatchdog();
    return { rotated: true, entry };
  };

  app.decorate('adminEntrypoint', {
    get token() {
      checkAndRotateEntrypoint('auto_rotated');
      return entry.path_token;
    },
    get expiresAt() {
      checkAndRotateEntrypoint('auto_rotated');
      return entry.expires_at;
    },
    checkAndRotate(reason = 'auto_rotated') {
      return checkAndRotateEntrypoint(reason);
    },
    rotate(request = null) {
      const token = randomBytes(48).toString('base64url');
      const createdAt = Math.floor(Date.now() / 1000);
      const expiresAt = createdAt + entrypointDuration();
      entry = persistEntrypoint(token, createdAt, expiresAt);
      rescheduleEntrypointWatchdog();
      notifyEntrypoint(token, expiresAt, 'rotated', request);
      return entry;
    }
  });

  // Learn real public origin from external HTTP traffic so background auto-rotation sends clickable URLs even if PUBLIC_BASE_URL is unset
  app.addHook('onRequest', async (request) => {
    if (runtimeConfig.publicBaseUrl) return;
    const fwdHost = String(request.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const host = fwdHost || String(request.headers.host || '').trim();
    if (!host || /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)) return;
    if (!/^[a-z0-9.-]+(?::\d+)?$/i.test(host)) return;
    const fwdProto = String(request.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    const proto = (fwdProto === 'https' || fwdProto === 'http') ? fwdProto : (request.protocol || (runtimeConfig.https ? 'https' : 'http'));
    const origin = `${proto}://${host}`;
    if (origin !== runtimeConfig.lastObservedOrigin) {
      runtimeConfig.lastObservedOrigin = origin;
      try {
        db?.prepare("INSERT INTO settings (key,value,updated_at) VALUES ('admin.lastObservedOrigin', ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP")
          .run(JSON.stringify(origin));
      } catch {}
    }
  });

  registerSecurity(app, { db, config: runtimeConfig });
  const publicRoot = join(fileURLToPath(new URL('..', import.meta.url)), 'public');
  app.register(fastifyStatic, { root: publicRoot });
  const indexHtmlTemplate = readFileSync(join(publicRoot, 'index.html'), 'utf8');
  const DEFAULT_FAVICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#0071e3"/><rect x="12" y="15" width="40" height="34" rx="8" fill="none" stroke="#fff" stroke-width="4"/><circle cx="24" cy="27" r="3.5" fill="#fff"/><path d="M52 40 41 29 19 49" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const escapeAttr = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const readUploadedLogo = () => {
    try {
      const row = db?.prepare("SELECT value FROM settings WHERE key = 'admin.siteLogo'").get();
      if (!row) return null;
      const parsed = JSON.parse(row.value);
      return parsed?.mime && parsed?.data ? parsed : null;
    } catch {
      return null;
    }
  };

  const resolvePublicLogo = () => {
    const uploaded = readUploadedLogo();
    if (uploaded) {
      return {
        siteLogoUrl: `/api/public/logo?v=${uploaded.updatedAt || 1}`,
        siteLogoSource: 'upload',
        uploaded
      };
    }
    if (runtimeConfig.siteFavicon) {
      return {
        siteLogoUrl: runtimeConfig.siteFavicon,
        siteLogoSource: 'url',
        uploaded: null
      };
    }
    return {
      siteLogoUrl: '',
      siteLogoSource: 'default',
      uploaded: null
    };
  };

  const page = async (request, reply) => {
    ensureUiBindCookie(request, reply, uiKeyService, runtimeConfig);
    const { siteLogoUrl } = resolvePublicLogo();
    const iconHref = escapeAttr(siteLogoUrl || '/favicon.ico');
    const title = escapeAttr(runtimeConfig.siteName || 'OmniWall');
    const html = indexHtmlTemplate
      .replace('<title>OmniWall</title>', `<title>${title}</title>`)
      .replaceAll('href="/favicon.ico"', `href="${iconHref}"`);
    reply.header('Content-Type', 'text/html; charset=utf-8');
    reply.header('Cache-Control', 'no-cache');
    return reply.send(html);
  };
  app.get('/favicon.ico', async (_request, reply) => {
    const { uploaded } = resolvePublicLogo();
    if (uploaded) {
      reply.header('Content-Type', uploaded.mime);
      reply.header('Cache-Control', 'no-cache, must-revalidate');
      if (uploaded.mime === 'image/svg+xml') {
        reply.header('Content-Security-Policy', 'sandbox');
      }
      return reply.send(Buffer.from(uploaded.data, 'base64'));
    }
    if (runtimeConfig.siteFavicon && /^https?:\/\//i.test(runtimeConfig.siteFavicon)) {
      reply.header('Cache-Control', 'no-cache');
      return reply.redirect(runtimeConfig.siteFavicon, 302);
    }
    reply.header('Content-Type', 'image/svg+xml; charset=utf-8');
    reply.header('Cache-Control', 'no-cache');
    return reply.send(DEFAULT_FAVICON_SVG);
  });
  app.get('/', page);
  app.get('/admin', async (request, reply) => {
    if (runtimeConfig.adminAllowLegacyPath) return page(request, reply);
    return reply.code(404).send({ error: 'not_found' });
  });
  app.get('/admin/:token', async (request, reply) => {
    const now = Math.floor(Date.now() / 1000);
    let row = db.prepare('SELECT path_token_hash,expires_at FROM admin_entrypoints WHERE id = 1').get();
    if (!row || row.expires_at <= now) {
      // Proactively rotate & notify if an expired URL is visited before the next watchdog tick
      checkAndRotateEntrypoint('auto_rotated');
      row = db.prepare('SELECT path_token_hash,expires_at FROM admin_entrypoints WHERE id = 1').get();
    }
    if (!row || row.expires_at <= now || sha256(String(request.params.token)) !== row.path_token_hash) {
      return reply.code(404).send({ error: 'not_found' });
    }
    return page(request, reply);
  });
  for (const path of ['/docs', '/feedback', '/url-builder', '/featured', '/explore', '/daily']) {
    app.get(path, page);
  }
  app.get('/health', async () => ({ status: 'ok' }));
  app.get('/healthz', async () => ({ status: 'ok' }));
  app.get('/api/public/logo', async (_request, reply) => {
    const parsed = readUploadedLogo();
    if (!parsed) return reply.code(404).send({ error: 'logo_not_found' });
    reply.header('Content-Type', parsed.mime);
    reply.header('Cache-Control', 'public, max-age=60, must-revalidate');
    if (parsed.mime === 'image/svg+xml') {
      reply.header('Content-Security-Policy', 'sandbox');
    }
    return reply.send(Buffer.from(parsed.data, 'base64'));
  });
  app.get('/api/public/config', async (request, reply) => {
    const fetchSite = String(request.headers['sec-fetch-site'] || '').toLowerCase();
    if (!fetchSite || fetchSite === 'same-origin' || fetchSite === 'none') {
      ensureUiBindCookie(request, reply, uiKeyService, runtimeConfig);
    }
    const { siteLogoUrl, siteLogoSource } = resolvePublicLogo();
    return {
      siteName: runtimeConfig.siteName || 'OmniWall',
      siteFavicon: runtimeConfig.siteFavicon || '',
      siteLogoUrl,
      siteLogoSource,
      captchaProvider: runtimeConfig.captchaProvider || 'none',
      captchaEnabled: isCaptchaInteractiveReady(),
      turnstileSiteKey: runtimeConfig.captchaProvider === 'turnstile' ? (runtimeConfig.turnstileSiteKey || '') : '',
      capServerUrl: runtimeConfig.captchaProvider === 'cap' ? (runtimeConfig.capServerUrl || '') : '',
      capSiteKey: runtimeConfig.captchaProvider === 'cap' ? (runtimeConfig.capSiteKey || '') : '',
      rateLimits: {
        perMinute: Number(runtimeConfig.apiRatePerMinute ?? runtimeConfig.apiRateMax ?? 30),
        perHour: Number(runtimeConfig.apiRatePerHour ?? 300),
        perDay: Number(runtimeConfig.apiRatePerDay ?? 1500)
      },
      sourceMonitorIntervalSeconds: Number(runtimeConfig.sourceMonitorIntervalSeconds || 600),
      uiKeyRotationSeconds: clampUiRotationSeconds(runtimeConfig.uiKeyRotationSeconds),
      cacheTtlSeconds: Number(runtimeConfig.imageCacheTtlSeconds || 900)
    };
  });

  app.get('/api/public/monitor', async () => getTodayMonitorSummary(db, runtimeConfig));

  app.get('/api/public/quota', async (request) => {
    const ip = request.ip || 'unknown';
    const ipHash = hashIp(ip, runtimeConfig.ipHashSalt || '');
    const perMinute = Math.max(1, Number(runtimeConfig.apiRatePerMinute ?? runtimeConfig.apiRateMax ?? 30));
    const perHour = Math.max(1, Number(runtimeConfig.apiRatePerHour ?? 300));
    const perDay = Math.max(1, Number(runtimeConfig.apiRatePerDay ?? 1500));
    return {
      ip,
      windows: {
        minute: app.security.inspectRate(`api:min:${ipHash}`, perMinute, 60),
        hour: app.security.inspectRate(`api:hour:${ipHash}`, perHour, 3600),
        day: app.security.inspectRate(`api:day:${ipHash}`, perDay, 86400)
      },
      cache: {
        poolTtlSeconds: Number(runtimeConfig.imageCacheTtlSeconds || 900),
        recentTtlSeconds: Number(runtimeConfig.imageRecentTtlSeconds || 300),
        mandatory: true
      },
      apiKeyTier: {
        unlimitedCeilPerMinute: Number(runtimeConfig.apiKeyAbuseRateMax || 600),
        cacheMandatory: true
      }
    };
  });

  // Note: keyCryptoRoot defined above for entrypoint & API-key-application encryption

  app.post('/api/public/api-key-requests', async (request, reply) => {
    const ip = request.ip || 'unknown';
    const ipHash = hashIp(ip, runtimeConfig.ipHashSalt || '');
    if (!app.security.allowRate(`keyreq:${ipHash}`, 3, 3600)) {
      return reply.code(429).send({ ok: false, error: 'rate_limited' });
    }
    const passed = await verifyCaptchaIfEnabled(request, reply, 'api_key_request');
    if (!passed) return;
    const body = request.body && typeof request.body === 'object' && !Array.isArray(request.body) ? request.body : {};
    const applicantName = String(body.applicantName || '').trim();
    const contact = String(body.contact || '').trim();
    const website = String(body.website || '').trim();
    const purpose = String(body.purpose || '').trim();
    const dur = Number(body.requestedDurationDays ?? 30);
    if (!applicantName || applicantName.length > 100) return reply.code(400).send({ ok: false, error: 'invalid_applicant_name' });
    if (!contact || contact.length > 200) return reply.code(400).send({ ok: false, error: 'invalid_contact' });
    if (website.length > 300) return reply.code(400).send({ ok: false, error: 'invalid_website' });
    if (!purpose || purpose.length > 1000) return reply.code(400).send({ ok: false, error: 'invalid_purpose' });
    if (!Number.isSafeInteger(dur) || dur < 0 || dur > 3650) return reply.code(400).send({ ok: false, error: 'invalid_duration' });

    const applicationCode = `AK-${randomBytes(4).toString('hex').toUpperCase()}`;
    const claimSecret = randomBytes(16).toString('hex');
    const claimHash = sha256(claimSecret);
    const r = db.prepare(
      'INSERT INTO api_key_applications(application_code,applicant_name,contact,website,purpose,requested_duration_days,claim_token_hash,ip_hash) VALUES(?,?,?,?,?,?,?,?)'
    ).run(applicationCode, applicantName, contact, website, purpose, dur, claimHash, ipHash);

    const site = runtimeConfig.siteName || 'OmniWall';
    const base = resolveSiteBaseUrl(runtimeConfig, request);
    app.eventNotifier?.emit('api_key_request', {
      subject: `[${site}] 收到新的 API 密钥申请：${applicantName}`,
      text: `[${site}] 收到新的用户 API 密钥申请\n申请单号: ${applicationCode}\n申请人/项目: ${applicantName}\n联系方式: ${contact}\n网站: ${website || '-'}\n期望有效期: ${dur === 0 ? '永久' : `${dur} 天`}\n用途说明: ${purpose.slice(0, 300)}\n站点网址: ${base}/\n请登录后台「API 密钥 -> 申请审批」审核签发。`
    }).catch(() => {});

    return reply.code(201).send({
      ok: true,
      id: r.lastInsertRowid,
      applicationCode,
      claimSecret,
      status: 'pending'
    });
  });

  app.post('/api/public/api-key-requests/status', async (request, reply) => {
    const ipHash = hashIp(request.ip || 'unknown', runtimeConfig.ipHashSalt || '');
    if (!app.security.allowRate(`keyreq_st:${ipHash}`, 30, 60)) {
      return reply.code(429).send({ ok: false, error: 'rate_limited' });
    }
    const body = request.body && typeof request.body === 'object' && !Array.isArray(request.body) ? request.body : {};
    const code = String(body.applicationCode || '').trim().toUpperCase();
    const secret = String(body.claimSecret || '').trim();
    if (!code || !secret) return reply.code(400).send({ ok: false, error: 'code_and_secret_required' });
    const row = db.prepare('SELECT * FROM api_key_applications WHERE application_code = ?').get(code);
    if (!row || sha256(secret) !== row.claim_token_hash) {
      return reply.code(404).send({ ok: false, error: 'application_not_found' });
    }
    let keyMeta = null;
    if (row.issued_key_id) {
      const k = db.prepare('SELECT key_prefix,enabled,unlimited,rate_limit,daily_limit,allowed_sources,expires_at,request_count,created_at FROM api_keys WHERE id = ?').get(row.issued_key_id);
      if (k) {
        let allowedSources = [];
        try { allowedSources = JSON.parse(k.allowed_sources || '[]'); } catch {}
        keyMeta = {
          keyPrefix: k.key_prefix,
          enabled: Boolean(k.enabled),
          unlimited: Boolean(k.unlimited),
          rateLimit: k.rate_limit,
          dailyLimit: k.daily_limit,
          allowedSources,
          expiresAt: k.expires_at,
          requestCount: Number(k.request_count || 0),
          cacheMandatory: true
        };
      }
    }
    const issuedKey = row.status === 'approved' && row.issued_key_ciphertext
      ? decryptConfig(row.issued_key_ciphertext, keyCryptoRoot())
      : null;
    return {
      ok: true,
      application: {
        applicationCode: row.application_code,
        applicantName: row.applicant_name,
        requestedDurationDays: row.requested_duration_days,
        status: row.status,
        reviewNote: row.review_note || '',
        createdAt: row.created_at,
        reviewedAt: row.reviewed_at,
        claimedAt: row.claimed_at,
        keyMeta,
        issuedKey
      }
    };
  });

  app.post('/api/public/api-key-requests/ack', async (request, reply) => {
    const body = request.body && typeof request.body === 'object' && !Array.isArray(request.body) ? request.body : {};
    const code = String(body.applicationCode || '').trim().toUpperCase();
    const secret = String(body.claimSecret || '').trim();
    if (!code || !secret) return reply.code(400).send({ ok: false, error: 'code_and_secret_required' });
    const row = db.prepare('SELECT id, claim_token_hash FROM api_key_applications WHERE application_code = ?').get(code);
    if (!row || sha256(secret) !== row.claim_token_hash) {
      return reply.code(404).send({ ok: false, error: 'application_not_found' });
    }
    db.prepare('UPDATE api_key_applications SET issued_key_ciphertext = NULL, claimed_at = CURRENT_TIMESTAMP WHERE id = ?').run(row.id);
    return { ok: true };
  });

  registerRandomRoutes(app, { config: runtimeConfig, db });
  registerUiRoutes(app, { config: runtimeConfig, db });
  registerAdminRoutes(app, { db, config: runtimeConfig });
  registerNotificationRoutes(app, { config: runtimeConfig, db });
  app.decorate('eventNotifier', createEventNotifier({ app, db, config: runtimeConfig }));
  registerFeedbackRoutes(app, { db, config: runtimeConfig });

  if (createdFreshEntrypointAtBoot && entry.path_token) {
    notifyEntrypoint(entry.path_token, entry.expires_at, 'startup');
  }

  const intervalMs = Math.max(30, Number(runtimeConfig.scheduleIntervalSeconds || 900)) * 1000;
  const maintenanceTimer = setInterval(() => {
    runMaintenance(db, app.log);
    checkAndRotateEntrypoint('auto_rotated');
  }, intervalMs);
  maintenanceTimer.unref?.();

  // Dedicated entrypoint auto-rotation watchdog (chunked <= 1h to avoid Node's 32-bit setTimeout overflow on 30d durations)
  let entrypointWatchdogTimer = null;
  let appClosed = false;
  rescheduleEntrypointWatchdog = () => {
    if (entrypointWatchdogTimer) {
      clearTimeout(entrypointWatchdogTimer);
      entrypointWatchdogTimer = null;
    }
    if (appClosed || !db) return;
    const nowMs = Date.now();
    const targetMs = Number(entry.expires_at || 0) * 1000;
    const remainingMs = Math.max(1000, targetMs - nowMs + 500);
    const delayMs = Math.min(remainingMs, 3600 * 1000);
    entrypointWatchdogTimer = setTimeout(() => {
      if (appClosed) return;
      try {
        checkAndRotateEntrypoint('auto_rotated');
      } catch (err) {
        app.log?.warn?.({ err }, 'entrypoint watchdog rotation check failed');
      } finally {
        rescheduleEntrypointWatchdog();
      }
    }, delayMs);
    entrypointWatchdogTimer.unref?.();
  };
  rescheduleEntrypointWatchdog();

  let monitorTimer = null;
  let monitorBootTimer = null;
  const isTestEnv = Boolean(process.env.VITEST) || runtimeConfig.nodeEnv === 'test';
  const scheduleNextMonitor = () => {
    if (appClosed) return;
    const ms = Math.max(60, Number(runtimeConfig.sourceMonitorIntervalSeconds || 600)) * 1000;
    monitorTimer = setTimeout(async () => {
      try {
        await runMonitorCheck({ db, config: runtimeConfig, app });
      } catch (err) {
        app.log.warn({ err }, 'scheduled source monitor check failed');
      } finally {
        scheduleNextMonitor();
      }
    }, ms);
    monitorTimer.unref?.();
  };
  if (!isTestEnv && db) {
    monitorBootTimer = setTimeout(async () => {
      try {
        await runMonitorCheck({ db, config: runtimeConfig, app });
      } catch (err) {
        app.log.warn({ err }, 'initial source monitor check failed');
      } finally {
        scheduleNextMonitor();
      }
    }, 5000);
    monitorBootTimer.unref?.();
  }

  app.addHook('onClose', async () => {
    appClosed = true;
    clearInterval(maintenanceTimer);
    if (entrypointWatchdogTimer) clearTimeout(entrypointWatchdogTimer);
    if (monitorBootTimer) clearTimeout(monitorBootTimer);
    if (monitorTimer) clearTimeout(monitorTimer);
    uiKeyService.close();
    db?.close();
  });

  return app;
}
