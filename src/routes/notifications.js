import { timingSafeEqual } from 'node:crypto';
import { createNotificationService } from '../notifications/service.js';
import { encryptConfig, decryptConfig } from '../db/repositories/admin-config.js';
import { NOTIFICATION_EVENTS, getNotificationEvents } from '../notifications/dispatcher.js';

const ALLOWED_PROVIDERS = new Set(['telegram', 'lark', 'dingtalk', 'webhook', 'resend', 'sendgrid']);
const SECRET_FIELDS = new Set(['token', 'apiKey', 'secret', 'password', 'authorization']);

function bearerMatches(header, token) {
  if (!token || typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(header.slice(7));
  const expected = Buffer.from(token);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function decodeStoredConfig(raw, encryptionRoot) {
  if (!raw) return {};
  const decrypted = decryptConfig(raw, encryptionRoot);
  if (!decrypted) return {};
  try {
    const parsed = JSON.parse(decrypted);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function maskSecrets(obj) {
  if (!obj || typeof obj !== 'object') return {};
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => {
    if (SECRET_FIELDS.has(k) && v) return [k, '[REDACTED]'];
    if (k === 'url' && typeof v === 'string') {
      try {
        const u = new URL(v);
        if (u.search) return [k, `${u.origin}${u.pathname}?[REDACTED]`];
      } catch {}
    }
    return [k, v];
  }));
}

export function registerNotificationRoutes(app, { config = {}, db } = {}) {
  const resolveProvider = (provider) => {
    const name = String(provider || '').toLowerCase();
    if (db) {
      try {
        const row = db.prepare('SELECT config, enabled FROM notification_configs WHERE provider = ?').get(name);
        if (row) {
          return row.enabled ? decodeStoredConfig(row.config, config.adminPassword) : undefined;
        }
      } catch {}
    }
    return config.notificationProviders?.[name];
  };

  const service = createNotificationService({
    providers: config.notificationProviders || {},
    resolveProvider,
    logger: app.log
  });
  app.decorate('notificationService', service);

  app.get('/api/admin/notifications', { preHandler: app.adminRequireSession }, async () => {
    const rows = db.prepare('SELECT provider,config,enabled,updated_at FROM notification_configs ORDER BY provider').all();
    const dbMap = new Map(rows.map((r) => [
      r.provider,
      {
        provider: r.provider,
        config: maskSecrets(decodeStoredConfig(r.config, config.adminPassword)),
        enabled: Boolean(r.enabled),
        source: 'database',
        updated_at: r.updated_at
      }
    ]));
    for (const [provider, cfg] of Object.entries(config.notificationProviders || {})) {
      if (!dbMap.has(provider)) {
        dbMap.set(provider, {
          provider,
          config: maskSecrets(cfg),
          enabled: true,
          source: 'environment',
          updated_at: null
        });
      }
    }
    return { notifications: Array.from(dbMap.values()), events: getNotificationEvents(db) };
  });

  app.get('/api/admin/notifications/events', { preHandler: app.adminRequireSession }, async () => ({
    events: getNotificationEvents(db)
  }));

  app.put('/api/admin/notifications/events', { preHandler: [app.adminRequireSession, app.adminRequireCsrf, app.adminRequireCaptcha] }, async (request, reply) => {
    const incoming = request.body?.events;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      return reply.code(400).send({ error: 'events_object_required' });
    }
    const current = getNotificationEvents(db);
    for (const key of Object.keys(NOTIFICATION_EVENTS)) {
      if (typeof incoming[key] === 'boolean') current[key] = incoming[key];
    }
    db.prepare("INSERT INTO settings (key,value,updated_at) VALUES ('notificationEvents', ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP")
      .run(JSON.stringify(current));
    return { ok: true, events: current };
  });

  app.put('/api/admin/notifications/:provider', { preHandler: [app.adminRequireSession, app.adminRequireCsrf, app.adminRequireCaptcha] }, async (request, reply) => {
    const provider = String(request.params.provider || '').toLowerCase();
    if (!ALLOWED_PROVIDERS.has(provider)) {
      return reply.code(400).send({ error: 'unsupported_provider' });
    }
    const b = request.body && typeof request.body === 'object' ? request.body : {};
    const incoming = b.config && typeof b.config === 'object' && !Array.isArray(b.config) ? b.config : null;
    if (!incoming) return reply.code(400).send({ error: 'config_object_required' });
    // Preserve existing secrets when secret fields are omitted or left blank in visual forms
    const existingRow = db.prepare('SELECT config FROM notification_configs WHERE provider = ?').get(provider);
    const existing = existingRow ? decodeStoredConfig(existingRow.config, config.adminPassword) : {};
    const merged = { ...existing };
    for (const [k, v] of Object.entries(incoming)) {
      if (SECRET_FIELDS.has(k) && (v === '' || v === '[REDACTED]')) continue;
      if (v === '' || v == null) delete merged[k];
      else merged[k] = v;
    }
    const encrypted = encryptConfig(JSON.stringify(merged), config.adminPassword);
    db.prepare('INSERT INTO notification_configs(provider,config,enabled) VALUES(?,?,?) ON CONFLICT(provider) DO UPDATE SET config=excluded.config,enabled=excluded.enabled,updated_at=CURRENT_TIMESTAMP')
      .run(provider, encrypted, b.enabled === false ? 0 : 1);
    return { ok: true };
  });

  app.delete('/api/admin/notifications/:provider', { preHandler: [app.adminRequireSession, app.adminRequireCsrf, app.adminRequireCaptcha] }, async (request, reply) => {
    const provider = String(request.params.provider || '').toLowerCase();
    if (!ALLOWED_PROVIDERS.has(provider)) {
      return reply.code(400).send({ error: 'unsupported_provider' });
    }
    db.prepare('DELETE FROM notification_configs WHERE provider = ?').run(provider);
    return { ok: true };
  });

  app.post('/api/admin/notifications/:provider/test', { preHandler: [app.adminRequireSession, app.adminRequireCsrf] }, async (request, reply) => {
    try {
      const provider = String(request.params.provider || '').toLowerCase();
      return { ok: true, result: await service.send(provider, request.body?.message || { text: 'OmniWall notification test' }) };
    } catch (error) {
      return reply.code(error.status || (error.code === 'CONFIG' ? 400 : 502)).send({ error: error.code || 'NOTIFICATION_FAILED', message: error.message });
    }
  });

  app.post('/notifications/:provider', {
    preHandler: async (request, reply) => {
      if (!bearerMatches(request.headers.authorization, config.notificationToken)) {
        return reply.code(401).send({ error: 'authentication_required' });
      }
    }
  }, async (request, reply) => {
    try {
      return await service.send(String(request.params.provider || '').toLowerCase(), request.body || {});
    } catch (error) {
      return reply.code(error.status || (error.code === 'CONFIG' ? 400 : 502)).send({ error: error.code, message: error.message, retryAfterMs: error.retryAfterMs });
    }
  });
}
