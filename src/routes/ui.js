import { fetchRandomImage } from '../services/image-service.js';
import { UI_BIND_COOKIE } from '../services/ui-session.js';
import { hashIp } from '../db/repositories/security.js';
import { resolveSiteBaseUrl } from '../notifications/dispatcher.js';

export function parseCookieHeader(header = '') {
  return Object.fromEntries(
    String(header)
      .split(';')
      .map((s) => s.trim().split('='))
      .filter(([k]) => k)
      .map(([k, ...v]) => [k, decodeURIComponent(v.join('='))])
  );
}

export function setUiBindCookie(reply, value, isHttps) {
  const attrs = [`${UI_BIND_COOKIE}=${encodeURIComponent(value)}`, 'HttpOnly', 'SameSite=Strict', 'Path=/', 'Max-Age=604800'];
  if (isHttps) attrs.push('Secure');
  const prev = reply.getHeader('Set-Cookie');
  if (Array.isArray(prev)) reply.header('Set-Cookie', [...prev, attrs.join('; ')]);
  else if (prev) reply.header('Set-Cookie', [prev, attrs.join('; ')]);
  else reply.header('Set-Cookie', attrs.join('; '));
}

export function ensureUiBindCookie(request, reply, uiKeyService, config) {
  const existing = parseCookieHeader(request.headers.cookie)[UI_BIND_COOKIE];
  const validNonce = uiKeyService.verifyBindCookieValue(existing);
  if (validNonce) return validNonce;
  const freshVal = uiKeyService.createBindCookieValue();
  const fwdProto = String(request.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const isHttps = Boolean(config.https || request.protocol === 'https' || fwdProto === 'https');
  setUiBindCookie(reply, freshVal, isHttps);
  return uiKeyService.verifyBindCookieValue(freshVal);
}

function normalizeHost(raw) {
  if (!raw) return '';
  try {
    return new URL(raw).host.toLowerCase();
  } catch {
    return String(raw).trim().toLowerCase();
  }
}

function assertSameOrigin(request, reply) {
  const reqWith = String(request.headers['x-requested-with'] || '');
  if (reqWith !== 'OmniWall-UI') {
    reply.code(403).send({ ok: false, error: 'ui_header_required' });
    return false;
  }
  const fetchSite = String(request.headers['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    reply.code(403).send({ ok: false, error: 'ui_cross_site_blocked' });
    return false;
  }
  const fwdHost = String(request.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
  const serverHost = fwdHost || String(request.headers.host || '').trim().toLowerCase();
  const origin = request.headers.origin;
  if (origin && serverHost && normalizeHost(origin) !== serverHost) {
    reply.code(403).send({ ok: false, error: 'ui_origin_mismatch' });
    return false;
  }
  const referer = request.headers.referer;
  if (!origin && referer && serverHost && normalizeHost(referer) !== serverHost) {
    reply.code(403).send({ ok: false, error: 'ui_referer_mismatch' });
    return false;
  }
  return true;
}

function loadPreset(db, name) {
  if (!db || !name) return {};
  try {
    const row = db.prepare('SELECT config FROM presets WHERE name = ?').get(String(name));
    if (!row) return {};
    const parsed = JSON.parse(row.config);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function registerUiRoutes(app, { config, db }) {
  app.post('/api/ui/handshake', async (request, reply) => {
    reply.header('Cache-Control', 'no-store, private');
    if (!assertSameOrigin(request, reply)) return;
    const ipHash = hashIp(request.ip || 'unknown', config.ipHashSalt || '');
    if (!app.security.allowRate(`ui_hs:${ipHash}`, 60, 60)) {
      return reply.code(429).send({ ok: false, error: 'ui_handshake_rate_limited' });
    }
    const existing = parseCookieHeader(request.headers.cookie)[UI_BIND_COOKIE];
    const clientNonce = app.uiKeyService.verifyBindCookieValue(existing);
    if (!clientNonce) {
      return reply.code(403).send({ ok: false, error: 'ui_bind_required' });
    }
    const bundle = app.uiKeyService.handshake(clientNonce);
    return { ok: true, ...bundle };
  });

  app.post('/api/ui/wallpaper', async (request, reply) => {
    reply.header('Cache-Control', 'no-store, private');
    reply.header('X-Cache-Policy', 'mandatory');
    if (!assertSameOrigin(request, reply)) return;

    const existing = parseCookieHeader(request.headers.cookie)[UI_BIND_COOKIE];
    const clientNonce = app.uiKeyService.verifyBindCookieValue(existing);
    if (!clientNonce) {
      return reply.code(403).send({ ok: false, error: 'ui_bind_required' });
    }

    // Dedicated generous anti-abuse limit for web UI (completely separate from public API quota!)
    const ipHash = hashIp(request.ip || 'unknown', config.ipHashSalt || '');
    if (!app.security.allowRate(`ui_img:${ipHash}`, 180, 60)) {
      reply.header('Retry-After', '60');
      return reply.code(429).send({ ok: false, error: 'ui_rate_limited' });
    }

    const body = request.body && typeof request.body === 'object' && !Array.isArray(request.body) ? request.body : null;
    const verified = app.uiKeyService.verifyAndDecrypt(body, clientNonce);
    if (!verified.ok) {
      return reply.code(verified.status || 401).send({
        ok: false,
        error: verified.error,
        ...(verified.retryWithHandshake ? { retryWithHandshake: true } : {})
      });
    }

    const p = verified.payload;
    const daily = p.mode === 'daily';
    const presetName = String(p.preset || '').trim().slice(0, 100);
    const presetCfg = loadPreset(db, presetName);
    const query = String(p.query || presetCfg.query || 'wallpaper').trim().slice(0, 120);
    const source = String(p.source || presetCfg.source || 'random').trim().toLowerCase().slice(0, 32);
    const orientation = String(p.orientation || presetCfg.orientation || '').trim().toLowerCase().slice(0, 32);

    const onSourceError = ({ source: src, error }) => {
      const site = config.siteName || 'OmniWall';
      const base = resolveSiteBaseUrl(config, request);
      app.eventNotifier?.emit('source_down', {
        dedupeKey: `source:${src}`,
        subject: `[${site}] 图源连接异常：${src}`,
        text: `[${site}] 图片供应商连接失败告警\n站点网址: ${base}/\n异常图源: ${src}\n错误信息: ${error}\n时间: ${new Date().toISOString()}`
      }).catch(() => {});
    };

    const result = await fetchRandomImage({
      config: { ...config, logger: request.log, onSourceError },
      db,
      query,
      source,
      orientation,
      preset: presetName,
      daily,
      reload: false,
      noStore: false
    });

    if (verified.keyRefreshRequired) {
      reply.header('X-UI-Key-Refresh', '1');
    }

    if (!result.ok) {
      return reply.code(result.status || 503).send({ ok: false, error: result.error });
    }
    return {
      ...result.image,
      ok: true,
      ...(result.cached !== undefined ? { cached: result.cached } : {}),
      ...(verified.keyRefreshRequired ? { keyRefreshRequired: true } : {})
    };
  });
}
