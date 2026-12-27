import { hashIp, createSecurityRepository } from './db/repositories/security.js';
import { createHash } from 'node:crypto';
import { resolveSiteBaseUrl } from './notifications/dispatcher.js';

function clientIp(request) {
  return request.ip || 'unknown';
}

function isExpired(expiresAt) {
  if (!expiresAt) return false;
  const raw = String(expiresAt).trim();
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw) ? `${raw.replace(' ', 'T')}Z` : raw;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) && ts <= Date.now();
}

function originOf(url) {
  if (!url) return '';
  try { return new URL(url).origin; } catch { return ''; }
}

function buildCsp(config) {
  const isCap = String(config.captchaProvider || '').toLowerCase() === 'cap';
  const capOrigin = originOf(config.capServerUrl);
  const scriptSrc = [
    "'self'",
    ...(isCap ? ["'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'", 'blob:'] : ["'wasm-unsafe-eval'"]),
    'https://challenges.cloudflare.com',
    'https://cdn.jsdelivr.net',
    capOrigin
  ].filter(Boolean).join(' ');
  const connectSrc = [
    "'self'",
    ...(isCap ? ['blob:', 'data:'] : []),
    'https://challenges.cloudflare.com',
    'https://cdn.jsdelivr.net',
    capOrigin
  ].filter(Boolean).join(' ');
  const frameSrc = [
    "'self'",
    ...(isCap ? ['blob:', 'data:'] : []),
    'https://challenges.cloudflare.com',
    capOrigin
  ].filter(Boolean).join(' ');
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: data:",
    `connect-src ${connectSrc}`,
    `frame-src ${frameSrc}`,
    `child-src 'self' blob: https://challenges.cloudflare.com${capOrigin ? ` ${capOrigin}` : ''}`,
    "worker-src 'self' blob:",
    "font-src 'self' https:",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'"
  ].join('; ');
}

function isPublicRateLimitedPath(url) {
  const path = String(url || '').split('?')[0];
  if (path === '/random') return true;
  if (!path.startsWith('/api/')) return false;
  if (path.startsWith('/api/admin/') || path.startsWith('/api/public/')) return false;
  return true;
}

export function registerSecurity(app, { db, config = {} }) {
  const security = createSecurityRepository(db);
  app.decorate('security', security);
  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    reply.header('Content-Security-Policy', buildCsp(config));

    const origin = request.headers.origin;
    const allowed = config.corsOrigins || [];
    const crossOrigin = Boolean(origin) && !allowed.includes(origin);
    if (origin && !crossOrigin) reply.header('Access-Control-Allow-Origin', origin).header('Vary', 'Origin');
    if (request.method === 'OPTIONS') {
      if (crossOrigin && allowed.length) return reply.code(403).send({ error: 'origin_not_allowed' });
      if (origin) reply.header('Access-Control-Allow-Origin', origin).header('Vary', 'Origin');
      reply.header('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS')
        .header('Access-Control-Allow-Headers', 'content-type,authorization,x-api-key,x-csrf-token,x-captcha-token')
        .header('Access-Control-Max-Age', '600');
      return reply.code(204).send();
    }
    if (crossOrigin && allowed.length) return reply.code(403).send({ error: 'origin_not_allowed' });

    if (isPublicRateLimitedPath(request.url)) {
      const perMinute = Math.max(1, Number(config.apiRatePerMinute ?? config.apiRateMax ?? 30));
      const perHour = Math.max(1, Number(config.apiRatePerHour ?? 300));
      const perDay = Math.max(1, Number(config.apiRatePerDay ?? 1500));

      const presented = request.headers['x-api-key']
        || (typeof request.headers.authorization === 'string' && request.headers.authorization.startsWith('Bearer ') ? request.headers.authorization.slice(7) : '');
      if (presented) {
        const row = security.db.prepare('SELECT * FROM api_keys WHERE key_hash=? AND enabled=1')
          .get(createHash('sha256').update(String(presented)).digest('hex'));
        if (row && !isExpired(row.expires_at)) {
          request.apiKey = row;
          const rateKey = `key:${row.id}`;
          const rateMax = row.unlimited ? Number(config.apiKeyAbuseRateMax || 600) : Number(row.rate_limit || perMinute);
          const rateWindow = row.unlimited ? Number(config.apiKeyAbuseRateWindowSeconds || 60) : 60;
          security.db.prepare('UPDATE api_keys SET last_used_at=CURRENT_TIMESTAMP WHERE id=?').run(row.id);
          if (!security.allowRate(rateKey, rateMax, rateWindow)) {
            reply.header('Retry-After', String(rateWindow));
            const site = config.siteName || 'OmniWall';
            const base = resolveSiteBaseUrl(config, request);
            app.eventNotifier?.emit('api_key_abuse', {
              dedupeKey: `key:${row.id}`,
              subject: `[${site}] API 密钥过量使用告警：${row.name}`,
              text: `[${site}] 检测到 API 密钥触发限流/过量使用\n站点网址: ${base}/\n密钥名称: ${row.name}\n密钥前缀: ${row.key_prefix}…\n模式: ${row.unlimited ? 'Unlimited 滥用保护' : '普通限额'}\n上限: ${rateMax} 次 / ${rateWindow}s\n来源 IP: ${clientIp(request)}\n请求路径: ${request.url}`
            }).catch(() => {});
            return reply.code(429).send({ error: 'rate_limited', window: 'api_key', limit: rateMax });
          }
          return;
        }
      }

      const ipHash = hashIp(clientIp(request), config.ipHashSalt || '');
      reply.header('X-RateLimit-Limit-Minute', String(perMinute));
      reply.header('X-RateLimit-Limit-Hour', String(perHour));
      reply.header('X-RateLimit-Limit-Day', String(perDay));

      const check = security.allowRateMulti([
        { name: 'minute', key: `api:min:${ipHash}`, limit: perMinute, windowSeconds: 60 },
        { name: 'hour', key: `api:hour:${ipHash}`, limit: perHour, windowSeconds: 3600 },
        { name: 'day', key: `api:day:${ipHash}`, limit: perDay, windowSeconds: 86400 }
      ]);
      if (!check.allowed) {
        reply.header('Retry-After', String(check.retryAfterSeconds));
        const site = config.siteName || 'OmniWall';
        const base = resolveSiteBaseUrl(config, request);
        app.eventNotifier?.emit('ip_blocked', {
          dedupeKey: `api:${check.window}:${ipHash}`,
          subject: `[${site}] IP 触发限速拦截 (${check.window})`,
          text: `[${site}] 检测到异常高频请求，已触发 IP 临时拦截\n站点网址: ${base}/\n来源 IP: ${clientIp(request)}\n触发窗口: ${check.window}（上限 ${check.limit} 次）\n解封等待: ${check.retryAfterSeconds} 秒\n请求路径: ${request.url}`
        }).catch(() => {});
        return reply.code(429).send({
          error: 'rate_limited',
          window: check.window,
          limit: check.limit,
          retryAfterSeconds: check.retryAfterSeconds
        });
      }
    }
  });
}
