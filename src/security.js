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

function hostOf(url) {
  if (!url) return '';
  try { return new URL(url).hostname.toLowerCase(); } catch {
    return String(url).trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  }
}

function parseJsonArray(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().toLowerCase()) : [];
  } catch {
    return [];
  }
}

function matchesAllowedOrigin(request, allowedOrigins) {
  if (!allowedOrigins.length) return true;
  const candidate = request.headers.origin || request.headers.referer || '';
  const reqHost = hostOf(candidate);
  if (!reqHost) return false;
  return allowedOrigins.some((rule) => {
    const clean = hostOf(rule.replace(/^\*\./, ''));
    if (!clean) return false;
    if (rule.startsWith('*.')) return reqHost === clean || reqHost.endsWith(`.${clean}`);
    return reqHost === clean;
  });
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
  if (path.startsWith('/api/admin/') || path.startsWith('/api/public/') || path.startsWith('/api/ui/')) return false;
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
        const row = security.db.prepare('SELECT * FROM api_keys WHERE key_hash=?')
          .get(createHash('sha256').update(String(presented)).digest('hex'));
        if (!row || !row.enabled) {
          return reply.code(401).send({ error: 'invalid_api_key' });
        }
        if (isExpired(row.expires_at)) {
          return reply.code(401).send({ error: 'api_key_expired', expiresAt: row.expires_at });
        }
        const allowedSources = parseJsonArray(row.allowed_sources);
        const allowedOrigins = parseJsonArray(row.allowed_origins);
        if (!matchesAllowedOrigin(request, allowedOrigins)) {
          return reply.code(403).send({ error: 'api_key_origin_not_allowed' });
        }
        request.apiKey = { ...row, allowedSources, allowedOrigins };
        const rateMax = row.unlimited ? Number(config.apiKeyAbuseRateMax || 600) : Number(row.rate_limit || perMinute);
        const rateWindow = row.unlimited ? Number(config.apiKeyAbuseRateWindowSeconds || 60) : 60;
        const checks = [{ name: 'api_key', key: `key:${row.id}`, limit: rateMax, windowSeconds: rateWindow }];
        if (!row.unlimited && Number(row.daily_limit) > 0) {
          checks.push({ name: 'api_key_daily', key: `key:day:${row.id}`, limit: Number(row.daily_limit), windowSeconds: 86400 });
        }
        const keyCheck = security.allowRateMulti(checks);
        if (!keyCheck.allowed) {
          reply.header('Retry-After', String(keyCheck.retryAfterSeconds));
          const site = config.siteName || 'OmniWall';
          const base = resolveSiteBaseUrl(config, request);
          app.eventNotifier?.emit('api_key_abuse', {
            dedupeKey: `key:${row.id}:${keyCheck.window}`,
            subject: `[${site}] API 密钥过量使用告警：${row.name}`,
            text: `[${site}] 检测到 API 密钥触发限流/过量使用\n站点网址: ${base}/\n密钥名称: ${row.name}\n密钥前缀: ${row.key_prefix}…\n模式: ${row.unlimited ? '近乎无限制（缓存保护）' : '自定义配额'}\n触发窗口: ${keyCheck.window}（上限 ${keyCheck.limit} 次）\n来源 IP: ${clientIp(request)}\n请求路径: ${request.url}`
          }).catch(() => {});
          return reply.code(429).send({
            error: 'rate_limited',
            window: keyCheck.window,
            limit: keyCheck.limit,
            retryAfterSeconds: keyCheck.retryAfterSeconds
          });
        }
        security.db.prepare('UPDATE api_keys SET last_used_at=CURRENT_TIMESTAMP, request_count=COALESCE(request_count,0)+1, last_used_ip=? WHERE id=?')
          .run(clientIp(request).slice(0, 80), row.id);
        reply.header('X-API-Key-Tier', row.unlimited ? 'unlimited' : 'standard');
        reply.header('X-Cache-Policy', 'mandatory');
        return;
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
