import { fetchRandomImage } from '../services/image-service.js';
import { resolveSiteBaseUrl } from '../notifications/dispatcher.js';

const jsonRequested = (request, q) =>
  String(q.info || '').toLowerCase() === 'true' || Boolean(request.headers.accept?.includes('application/json'));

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

function extractParams(q, _request, db) {
  const presetName = String(q.preset || '').trim();
  const presetCfg = loadPreset(db, presetName);
  // Mandatory cache protection: public and API-key callers cannot skip the server cache
  return {
    query: String(q.query || presetCfg.query || 'wallpaper').trim(),
    source: String(q.source || presetCfg.source || 'random').trim().toLowerCase(),
    orientation: String(q.orientation || presetCfg.orientation || '').trim().toLowerCase(),
    preset: presetName,
    reload: false,
    noStore: false
  };
}

async function imageResponse(request, reply, { app, config, db, daily = false, internal = false }) {
  const q = request.query || {};
  const params = extractParams(q, request, db);
  const allowedSources = Array.isArray(request.apiKey?.allowedSources) && request.apiKey.allowedSources.length
    ? request.apiKey.allowedSources
    : null;
  if (allowedSources && params.source !== 'random' && !allowedSources.includes(params.source)) {
    return reply.code(403).send({ ok: false, error: 'source_not_allowed', allowedSources });
  }
  const onSourceError = ({ source, error }) => {
    const site = config.siteName || 'OmniWall';
    const base = resolveSiteBaseUrl(config, request);
    app.eventNotifier?.emit('source_down', {
      dedupeKey: `source:${source}`,
      subject: `[${site}] 图源连接异常：${source}`,
      text: `[${site}] 图片供应商连接失败告警\n站点网址: ${base}/\n异常图源: ${source}\n错误信息: ${error}\n时间: ${new Date().toISOString()}`
    }).catch(() => {});
  };
  const result = await fetchRandomImage({
    config: { ...config, logger: request.log, onSourceError },
    db,
    ...params,
    allowedSources,
    reload: false,
    noStore: false,
    daily,
    internal
  });
  reply.header('X-Cache-Policy', 'mandatory');
  reply.header('Cache-Control', daily ? 'public, max-age=3600' : 'no-store');
  if (!result.ok) return reply.code(result.status || 503).send({ ok: false, error: result.error });
  if (jsonRequested(request, q)) {
    return { ...result.image, ok: true, ...(result.cached !== undefined ? { cached: result.cached } : {}) };
  }
  return reply.redirect(result.image.url);
}

export async function registerRandomRoutes(app, { config, db }) {
  app.get('/api/random', (request, reply) => imageResponse(request, reply, { app, config, db }));
  app.get('/random', (request, reply) => imageResponse(request, reply, { app, config, db }));
  app.get('/api/daily', (request, reply) => imageResponse(request, reply, { app, config, db, daily: true }));
  app.get('/api/bg', (request, reply) => imageResponse(request, reply, { app, config, db, internal: true }));

  app.post('/api/builder/test', async (request, reply) => {
    const passed = await (app.verifyCaptchaIfEnabled ? app.verifyCaptchaIfEnabled(request, reply, 'builder_test') : true);
    if (!passed) return;
    const body = request.body && typeof request.body === 'object' && !Array.isArray(request.body) ? request.body : {};
    const endpoint = body.endpoint === '/api/daily' ? '/api/daily' : '/api/random';
    const daily = endpoint === '/api/daily';
    const params = extractParams({
      query: body.query,
      source: body.source,
      orientation: body.orientation,
      preset: body.preset
    }, request, db);
    // Builder test always respects cache (never allows reload/noStore) to protect upstream free quotas
    const result = await fetchRandomImage({
      config: { ...config, logger: request.log },
      db,
      ...params,
      reload: false,
      noStore: false,
      daily
    });
    reply.header('Cache-Control', 'no-store');
    if (!result.ok) return reply.code(result.status || 503).send({ ok: false, error: result.error });
    return { ...result.image, ok: true, ...(result.cached !== undefined ? { cached: result.cached } : {}) };
  });
}
