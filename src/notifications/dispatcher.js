export const NOTIFICATION_EVENTS = {
  admin_entrypoint: { defaultEnabled: true, cooldownSeconds: 0 },
  admin_login: { defaultEnabled: true, cooldownSeconds: 0 },
  ip_blocked: { defaultEnabled: true, cooldownSeconds: 300 },
  source_down: { defaultEnabled: true, cooldownSeconds: 300 },
  api_key_abuse: { defaultEnabled: true, cooldownSeconds: 300 },
  api_key_request: { defaultEnabled: true, cooldownSeconds: 0 },
  feedback_new: { defaultEnabled: true, cooldownSeconds: 0 }
};

export function defaultNotificationEvents() {
  return Object.fromEntries(Object.entries(NOTIFICATION_EVENTS).map(([k, v]) => [k, v.defaultEnabled]));
}

export function getNotificationEvents(db) {
  const defaults = defaultNotificationEvents();
  if (!db) return defaults;
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'notificationEvents'").get();
    if (!row) return defaults;
    const parsed = JSON.parse(row.value);
    if (!parsed || typeof parsed !== 'object') return defaults;
    const merged = { ...defaults };
    for (const key of Object.keys(NOTIFICATION_EVENTS)) {
      if (typeof parsed[key] === 'boolean') merged[key] = parsed[key];
    }
    return merged;
  } catch {
    return defaults;
  }
}

export function resolveSiteBaseUrl(config, request) {
  const configured = String(config.publicBaseUrl || '').trim().replace(/\/$/, '');
  if (configured) return configured;
  if (request) {
    const fwdHost = String(request.headers?.['x-forwarded-host'] || '').split(',')[0].trim();
    const host = fwdHost || String(request.headers?.host || '').trim();
    if (host) {
      const fwdProto = String(request.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
      const proto = (fwdProto === 'https' || fwdProto === 'http') ? fwdProto : (request.protocol || (config.https ? 'https' : 'http'));
      return `${proto}://${host}`;
    }
  }
  const observed = String(config.lastObservedOrigin || '').trim().replace(/\/$/, '');
  if (observed) return observed;
  const scheme = config.https ? 'https' : 'http';
  const host = config.host && config.host !== '0.0.0.0' ? config.host : '127.0.0.1';
  return `${scheme}://${host}:${config.port || 18080}`;
}

export function createEventNotifier({ app, db, config }) {
  const lastSent = new Map();

  function listActiveProviders() {
    const active = new Set();
    const dbDisabled = new Set();
    if (db) {
      try {
        const rows = db.prepare('SELECT provider, enabled FROM notification_configs').all();
        for (const r of rows) {
          if (r.enabled) active.add(r.provider);
          else dbDisabled.add(r.provider);
        }
      } catch {}
    }
    for (const provider of Object.keys(config.notificationProviders || {})) {
      if (!dbDisabled.has(provider)) active.add(provider);
    }
    return Array.from(active);
  }

  function isEventEnabled(eventType) {
    const events = getNotificationEvents(db);
    return Boolean(events[eventType]);
  }

  async function emit(eventType, { subject, text, dedupeKey = '', cooldownSeconds } = {}) {
    if (!NOTIFICATION_EVENTS[eventType]) return { sent: 0, skipped: 'unknown_event' };
    if (!app.notificationService) return { sent: 0, skipped: 'no_service' };
    if (!isEventEnabled(eventType)) return { sent: 0, skipped: 'disabled' };

    const providers = listActiveProviders();
    if (!providers.length) return { sent: 0, skipped: 'no_providers' };

    const cd = cooldownSeconds ?? NOTIFICATION_EVENTS[eventType].cooldownSeconds ?? 0;
    const key = `${eventType}:${dedupeKey}`;
    const now = Date.now();
    if (cd > 0) {
      const prev = lastSent.get(key) || 0;
      if (now - prev < cd * 1000) {
        return { sent: 0, skipped: 'cooldown' };
      }
      lastSent.set(key, now);
      if (lastSent.size > 500) {
        for (const [k, ts] of lastSent.entries()) {
          if (now - ts > 3600 * 1000) lastSent.delete(k);
        }
      }
    }

    const site = config.siteName || 'OmniWall';
    const fullSubject = subject || `[${site}] ${eventType}`;
    const results = await Promise.allSettled(
      providers.map((provider) => app.notificationService.send(provider, { subject: fullSubject, text }))
    );
    const details = results.map((r, i) => ({
      provider: providers[i],
      ok: r.status === 'fulfilled',
      error: r.status === 'rejected' ? String(r.reason?.message || 'send_failed').slice(0, 200) : ''
    }));
    const sent = details.filter((d) => d.ok).length;
    const failed = details.filter((d) => !d.ok);
    if (failed.length) {
      app.log?.warn?.({ eventType, failed }, 'notification delivery failed for one or more providers');
    }
    if (db) {
      try {
        db.prepare('INSERT INTO security_audit (event, ip_hash, username, metadata) VALUES (?, ?, ?, ?)')
          .run('notification_delivery', '', eventType, JSON.stringify({ eventType, sent, total: providers.length, details }));
      } catch {}
    }
    return { sent, providers, details };
  }

  return { emit, listActiveProviders, isEventEnabled, getEvents: () => getNotificationEvents(db) };
}
