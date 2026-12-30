#!/usr/bin/env node
import fs from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { loadConfig } from '../src/config/env.js';
import { createDatabase } from '../src/db/database.js';
import { migrate } from '../src/db/migrate.js';
import { createAdminConfigRepository, encryptConfig, decryptConfig } from '../src/db/repositories/admin-config.js';
import { createNotificationService } from '../src/notifications/service.js';
import { getNotificationEvents, resolveSiteBaseUrl } from '../src/notifications/dispatcher.js';
import { getTodayMonitorSummary } from '../src/services/monitor-service.js';
import { configuredSources } from '../src/services/image-service.js';

const sha256 = (v) => createHash('sha256').update(String(v)).digest('hex');

function safeJson(raw, fallback) {
  try { return JSON.parse(raw); } catch { return fallback; }
}

function loadRuntime() {
  const config = loadConfig();
  let dbPath = config.databasePath;
  if (!fs.existsSync(dbPath) && fs.existsSync('./data/omniwall.sqlite')) {
    dbPath = './data/omniwall.sqlite';
  }
  if (!fs.existsSync(dbPath)) {
    return { config, db: null, dbSizeBytes: 0 };
  }
  const dbSizeBytes = fs.statSync(dbPath).size;
  const db = createDatabase(dbPath);
  migrate(db);

  // Merge runtime settings & encrypted admin config just like src/app.js
  const adminCfg = createAdminConfigRepository(db, { env: process.env, encryptionRoot: config.adminPassword || '' });
  const runtimeConfig = { ...config };
  for (const key of ['unsplashAccessKey', 'pexelsApiKey', 'pixabayApiKey', 'bingApiKey', 'bingApiUrl', 'captchaProvider']) {
    const val = adminCfg.get(key)?.value;
    if (val) runtimeConfig[key] = key === 'captchaProvider' ? val.toLowerCase() : val;
  }
  try {
    const rows = db.prepare("SELECT key, value FROM settings WHERE key IN ('siteName','publicBaseUrl','admin.lastObservedOrigin','adminPathDurationSeconds','imageCacheTtlSeconds','sourceMonitorIntervalSeconds')").all();
    for (const r of rows) {
      const val = safeJson(r.value, r.value);
      if (r.key === 'siteName' && typeof val === 'string' && val.trim()) runtimeConfig.siteName = val.trim();
      if (r.key === 'publicBaseUrl' && typeof val === 'string') runtimeConfig.publicBaseUrl = val.trim().replace(/\/$/, '');
      if (r.key === 'admin.lastObservedOrigin' && typeof val === 'string') runtimeConfig.lastObservedOrigin = val.trim().replace(/\/$/, '');
      if (r.key === 'adminPathDurationSeconds' && Number.isSafeInteger(Number(val))) runtimeConfig.adminPathDurationSeconds = Number(val);
      if (r.key === 'imageCacheTtlSeconds' && Number.isSafeInteger(Number(val))) runtimeConfig.imageCacheTtlSeconds = Number(val);
      if (r.key === 'sourceMonitorIntervalSeconds' && Number.isSafeInteger(Number(val))) runtimeConfig.sourceMonitorIntervalSeconds = Number(val);
    }
  } catch {}
  return { config: runtimeConfig, db, dbSizeBytes };
}

function cryptoRootOf(config) {
  return config.adminPassword || config.ipHashSalt || 'omniwall';
}

function readEntrypoint(db, config) {
  if (!db) return { exists: false, expired: true, available: false, token: null, path: null, fullUrl: null, expiresAt: null, remainingSeconds: 0 };
  const row = db.prepare('SELECT * FROM admin_entrypoints WHERE id = 1').get();
  const base = resolveSiteBaseUrl(config, null);
  if (!row) return { exists: false, expired: true, available: false, token: null, path: null, fullUrl: null, expiresAt: null, remainingSeconds: 0 };
  const now = Math.floor(Date.now() / 1000);
  const expired = row.expires_at <= now;
  const remainingSeconds = Math.max(0, row.expires_at - now);
  let token = null;
  try {
    const cRow = db.prepare("SELECT value FROM settings WHERE key = 'admin.entrypointCiphertext'").get();
    if (cRow?.value && String(cRow.value).startsWith('enc:v1:')) {
      const dec = decryptConfig(cRow.value, cryptoRootOf(config));
      if (dec && sha256(dec) === row.path_token_hash) token = dec;
    }
  } catch {}
  if (!token && config.adminPathToken && sha256(config.adminPathToken) === row.path_token_hash) {
    token = config.adminPathToken;
  }
  return {
    exists: true,
    expired,
    available: Boolean(token && !expired),
    token,
    path: token ? `/admin/${token}` : null,
    fullUrl: token ? `${base}/admin/${token}` : null,
    baseUrl: base,
    expiresAt: new Date(row.expires_at * 1000).toISOString(),
    remainingSeconds
  };
}

function buildNotificationHelpers(db, config) {
  const decodeCfg = (raw) => {
    if (!raw) return {};
    const dec = decryptConfig(raw, config.adminPassword || '');
    return safeJson(dec, {});
  };
  const resolveProvider = (provider) => {
    const name = String(provider || '').toLowerCase();
    if (db) {
      try {
        const row = db.prepare('SELECT config, enabled FROM notification_configs WHERE provider = ?').get(name);
        if (row) return row.enabled ? decodeCfg(row.config) : undefined;
      } catch {}
    }
    return config.notificationProviders?.[name];
  };
  const listChannels = () => {
    const list = [];
    const seen = new Set();
    if (db) {
      const rows = db.prepare('SELECT provider, enabled, updated_at FROM notification_configs ORDER BY provider').all();
      for (const r of rows) {
        seen.add(r.provider);
        list.push({ provider: r.provider, enabled: Boolean(r.enabled), source: 'database', updatedAt: r.updated_at });
      }
    }
    for (const provider of Object.keys(config.notificationProviders || {})) {
      if (!seen.has(provider)) {
        list.push({ provider, enabled: true, source: 'environment', updatedAt: null });
      }
    }
    return list;
  };
  const service = createNotificationService({
    providers: config.notificationProviders || {},
    resolveProvider,
    logger: { warn() {}, info() {}, error() {} }
  });
  return { service, listChannels };
}

function recentDeliveries(db, limit = 5) {
  if (!db) return [];
  try {
    return db.prepare("SELECT username AS eventType, metadata, created_at FROM security_audit WHERE event = 'notification_delivery' ORDER BY id DESC LIMIT ?")
      .all(limit)
      .map((r) => ({ eventType: r.eventType, createdAt: r.created_at, ...safeJson(r.metadata, {}) }));
  } catch {
    return [];
  }
}

async function cmdSummary() {
  const { config, db, dbSizeBytes } = loadRuntime();
  if (!db) {
    console.log(JSON.stringify({ ok: false, error: 'database_not_found', databasePath: config.databasePath }));
    return;
  }
  const ep = readEntrypoint(db, config);
  const mon = getTodayMonitorSummary(db, config, { historyLimit: 12 });
  const { listChannels } = buildNotificationHelpers(db, config);
  const poolCount = db.prepare('SELECT COUNT(*) AS cnt FROM image_cache_pool WHERE expires_at > CURRENT_TIMESTAMP').get().cnt;
  const dailyCount = db.prepare('SELECT COUNT(*) AS cnt FROM daily_images').get().cnt;
  const recentCount = db.prepare('SELECT COUNT(*) AS cnt FROM recent_images WHERE expires_at > CURRENT_TIMESTAMP').get().cnt;
  const keysTotal = db.prepare('SELECT COUNT(*) AS cnt FROM api_keys').get().cnt;
  const keysActive = db.prepare('SELECT COUNT(*) AS cnt FROM api_keys WHERE enabled = 1').get().cnt;
  const keysCalls = db.prepare('SELECT COALESCE(SUM(request_count), 0) AS cnt FROM api_keys').get().cnt;
  const appsPending = db.prepare("SELECT COUNT(*) AS cnt FROM api_key_applications WHERE status = 'pending'").get().cnt;
  const fbTotal = db.prepare('SELECT COUNT(*) AS cnt FROM feedback').get().cnt;
  const fbPending = db.prepare("SELECT COUNT(*) AS cnt FROM feedback WHERE status IN ('pending','in_progress')").get().cnt;
  const totpEnabled = db.prepare('SELECT COUNT(*) AS cnt FROM totp_secrets WHERE enabled = 1').get().cnt > 0;
  const activeSessions = db.prepare('SELECT COUNT(*) AS cnt FROM admin_sessions WHERE expires_at > ?').get(Math.floor(Date.now() / 1000)).cnt;
  const rateRows = db.prepare('SELECT COUNT(*) AS cnt FROM rate_limits').get().cnt;

  console.log(JSON.stringify({
    ok: true,
    siteName: config.siteName || 'OmniWall',
    publicUrl: resolveSiteBaseUrl(config, null),
    dbPath: config.databasePath,
    dbSizeBytes,
    entrypoint: ep,
    configuredSources: configuredSources(config),
    monitor: {
      day: mon.day,
      intervalSeconds: mon.intervalSeconds,
      sources: mon.sources.map((s) => ({
        source: s.source,
        configured: s.configured,
        reachable: s.reachable,
        uptimePercent: s.uptimePercent,
        latencyMs: s.latencyMs,
        totalChecks: s.totalChecks
      }))
    },
    cache: { poolCount, dailyCount, recentCount, ttlSeconds: Number(config.imageCacheTtlSeconds || 900) },
    apiKeys: { total: keysTotal, active: keysActive, totalCalls: keysCalls, pendingApps: appsPending },
    feedback: { total: fbTotal, pending: fbPending },
    notifications: {
      channels: listChannels(),
      events: getNotificationEvents(db),
      recentDeliveries: recentDeliveries(db, 3)
    },
    security: {
      totpEnabled,
      captchaProvider: config.captchaProvider || 'none',
      activeSessions,
      rateLimitEntries: rateRows
    }
  }));
  db.close();
}

async function cmdEntrypoint() {
  const { config, db } = loadRuntime();
  if (!db) {
    console.log(JSON.stringify({ ok: false, error: 'database_not_found' }));
    return;
  }
  console.log(JSON.stringify({ ok: true, entrypoint: readEntrypoint(db, config) }));
  db.close();
}

async function cmdRotate(args) {
  const { config, db } = loadRuntime();
  if (!db) {
    console.log(JSON.stringify({ ok: false, error: 'database_not_found' }));
    return;
  }
  const shouldNotify = args.includes('--notify');
  const token = randomBytes(48).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const duration = Math.max(300, Number(config.adminPathDurationSeconds || 86400));
  const expiresAt = now + duration;
  const hashHex = sha256(token);
  const encrypted = encryptConfig(token, cryptoRootOf(config));
  db.prepare(
    'INSERT INTO admin_entrypoints(id,path_token_hash,path_token,created_at,expires_at) VALUES(1,?,NULL,?,?) ON CONFLICT(id) DO UPDATE SET path_token_hash=excluded.path_token_hash,path_token=NULL,created_at=excluded.created_at,expires_at=excluded.expires_at'
  ).run(hashHex, now, expiresAt);
  db.prepare(
    "INSERT INTO settings(key,value,updated_at) VALUES('admin.entrypointCiphertext',?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
  ).run(encrypted);

  const base = resolveSiteBaseUrl(config, null);
  const fullUrl = `${base}/admin/${token}`;
  const expStr = new Date(expiresAt * 1000).toISOString();
  const notifyResults = [];

  if (shouldNotify) {
    const { service, listChannels } = buildNotificationHelpers(db, config);
    const active = listChannels().filter((c) => c.enabled);
    const site = config.siteName || 'OmniWall';
    const message = {
      subject: `[${site}] 管理员后台入口已轮换 (运维脚本)`,
      text: `[${site}] 管理员后台入口已通过运维脚本轮换\n站点网址: ${base}/\n最新后台入口: ${fullUrl}\n有效期至: ${expStr}\n（旧入口已立即失效，请妥善保管）`
    };
    for (const ch of active) {
      try {
        await service.send(ch.provider, message);
        notifyResults.push({ provider: ch.provider, ok: true });
      } catch (err) {
        notifyResults.push({ provider: ch.provider, ok: false, error: err?.message || 'send_failed' });
      }
    }
    try {
      db.prepare('INSERT INTO security_audit (event, ip_hash, username, metadata) VALUES (?, ?, ?, ?)')
        .run('notification_delivery', '', 'admin_entrypoint', JSON.stringify({ eventType: 'admin_entrypoint', sent: notifyResults.filter((x) => x.ok).length, total: active.length, details: notifyResults }));
    } catch {}
  }

  console.log(JSON.stringify({
    ok: true,
    entrypoint: { token, path: `/admin/${token}`, fullUrl, baseUrl: base, expiresAt: expStr, remainingSeconds: duration },
    notifyResults
  }));
  db.close();
}

async function cmdNotifyCheck(args) {
  const { config, db } = loadRuntime();
  if (!db) {
    console.log(JSON.stringify({ ok: false, error: 'database_not_found' }));
    return;
  }
  const sendTest = args.includes('--send-test');
  const { service, listChannels } = buildNotificationHelpers(db, config);
  const channels = listChannels();
  const events = getNotificationEvents(db);
  const testResults = [];

  if (sendTest) {
    const site = config.siteName || 'OmniWall';
    const base = resolveSiteBaseUrl(config, null);
    const active = channels.filter((c) => c.enabled);
    const message = {
      subject: `[${site}] 状态脚本连通性测试通知`,
      text: `[${site}] 来自 OmniWall 状态脚本 v1.0 的测试通知\n站点网址: ${base}/\n时间: ${new Date().toISOString()}\n如收到此消息，说明通知渠道工作正常！`
    };
    for (const ch of active) {
      try {
        await service.send(ch.provider, message);
        testResults.push({ provider: ch.provider, ok: true });
      } catch (err) {
        testResults.push({ provider: ch.provider, ok: false, error: err?.message || 'send_failed' });
      }
    }
  }

  console.log(JSON.stringify({
    ok: true,
    channels,
    events,
    recentDeliveries: recentDeliveries(db, 5),
    testResults
  }));
  db.close();
}

async function cmdClearCache() {
  const { db } = loadRuntime();
  if (!db) {
    console.log(JSON.stringify({ ok: false, error: 'database_not_found' }));
    return;
  }
  let cleared = 0;
  for (const t of ['image_cache', 'image_cache_pool', 'recent_images', 'daily_images']) {
    cleared += db.prepare(`DELETE FROM ${t}`).run().changes;
  }
  console.log(JSON.stringify({ ok: true, cleared }));
  db.close();
}

async function cmdUnlock(args) {
  const { config, db } = loadRuntime();
  if (!db) {
    console.log(JSON.stringify({ ok: false, error: 'database_not_found' }));
    return;
  }
  const done = [];
  if (args.includes('--clear-ratelimits')) {
    const n = db.prepare('DELETE FROM rate_limits').run().changes;
    done.push(`cleared_rate_limits:${n}`);
  }
  if (args.includes('--disable-captcha')) {
    const enc = encryptConfig('none', config.adminPassword || '');
    db.prepare("INSERT INTO settings (key,value,updated_at) VALUES ('admin.captchaProvider', ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP").run(enc);
    done.push('captcha_disabled');
  }
  if (args.includes('--disable-2fa')) {
    const n = db.prepare('DELETE FROM totp_secrets').run().changes;
    done.push(`disabled_2fa:${n}`);
  }
  console.log(JSON.stringify({ ok: true, actions: done }));
  db.close();
}

const [cmd, ...args] = process.argv.slice(2);
switch (cmd) {
  case 'summary': await cmdSummary(); break;
  case 'entrypoint': await cmdEntrypoint(); break;
  case 'rotate-entrypoint': await cmdRotate(args); break;
  case 'notify-check': await cmdNotifyCheck(args); break;
  case 'clear-cache': await cmdClearCache(); break;
  case 'unlock-security': await cmdUnlock(args); break;
  default:
    console.error('Usage: ops-helper.mjs <summary|entrypoint|rotate-entrypoint|notify-check|clear-cache|unlock-security>');
    process.exit(1);
}
