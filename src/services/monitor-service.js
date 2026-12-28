import { ALL_SOURCES, configuredSources, checkSourceConnectivity, checkAllSourcesConnectivity } from './image-service.js';
import { resolveSiteBaseUrl } from '../notifications/dispatcher.js';

export function monitorDay(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function purgeOldMonitorLogs(db, today = monitorDay()) {
  if (!db) return 0;
  try {
    return db.prepare('DELETE FROM source_monitor_logs WHERE day < ?').run(today).changes;
  } catch {
    return 0;
  }
}

export function recordMonitorResults(db, results, date = new Date()) {
  if (!db || !Array.isArray(results) || !results.length) return;
  const day = monitorDay(date);
  try {
    const purge = db.prepare('DELETE FROM source_monitor_logs WHERE day < ?');
    const insert = db.prepare(
      'INSERT INTO source_monitor_logs (source, day, configured, reachable, status_code, latency_ms, error, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const tx = db.transaction((items) => {
      purge.run(day);
      for (const item of items) {
        if (!item?.source) continue;
        insert.run(
          item.source,
          day,
          item.configured ? 1 : 0,
          item.reachable ? 1 : 0,
          item.statusCode ?? null,
          item.latencyMs ?? null,
          String(item.error || '').slice(0, 200),
          item.checkedAt || date.toISOString()
        );
      }
    });
    tx(results);
  } catch {}
}

export function getTodayMonitorSummary(db, config, { historyLimit = 36 } = {}) {
  const day = monitorDay();
  purgeOldMonitorLogs(db, day);
  const configuredSet = new Set(configuredSources(config));
  const intervalSeconds = Math.max(60, Number(config.sourceMonitorIntervalSeconds || 600));

  let rows = [];
  if (db) {
    try {
      rows = db.prepare(
        'SELECT source, configured, reachable, status_code, latency_ms, error, checked_at FROM source_monitor_logs WHERE day = ? ORDER BY id DESC'
      ).all(day);
    } catch {
      rows = [];
    }
  }

  const bySource = new Map();
  for (const r of rows) {
    if (!bySource.has(r.source)) bySource.set(r.source, []);
    bySource.get(r.source).push(r);
  }

  const sources = ALL_SOURCES.map((source) => {
    const configured = configuredSet.has(source);
    const list = bySource.get(source) || [];
    const latest = list[0] || null;
    const configuredRows = list.filter((r) => r.configured);
    const totalChecks = configuredRows.length;
    const okChecks = configuredRows.filter((r) => r.reachable).length;
    const latencies = configuredRows.filter((r) => r.reachable && Number.isFinite(r.latency_ms)).map((r) => r.latency_ms);
    const avgLatencyMs = latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null;
    const uptimePercent = totalChecks > 0 ? Number(((okChecks / totalChecks) * 100).toFixed(1)) : null;

    // Chronological order (oldest -> newest) for visual uptime strip
    const history = list.slice(0, historyLimit).reverse().map((r) => ({
      configured: Boolean(r.configured),
      reachable: Boolean(r.reachable),
      statusCode: r.status_code,
      latencyMs: r.latency_ms,
      error: r.error || '',
      checkedAt: r.checked_at
    }));

    return {
      source,
      configured,
      reachable: latest ? (configured ? Boolean(latest.reachable) : false) : null,
      statusCode: latest ? latest.status_code : null,
      latencyMs: latest ? latest.latency_ms : null,
      avgLatencyMs,
      uptimePercent,
      totalChecks,
      okChecks,
      error: configured ? (latest?.error || '') : 'not_configured',
      checkedAt: latest ? latest.checked_at : null,
      history
    };
  });

  return { day, intervalSeconds, sources };
}

export async function runMonitorCheck({ db, config, app, targetSource = '', request = null }) {
  const notifyDown = (item) => {
    if (!item?.configured || item.reachable !== false) return;
    const site = config.siteName || 'OmniWall';
    const base = resolveSiteBaseUrl(config, request);
    app?.eventNotifier?.emit('source_down', {
      dedupeKey: `source:${item.source}`,
      subject: `[${site}] 图源无法连接：${item.source}`,
      text: `[${site}] 连通性检测发现图片供应商无法连接\n站点网址: ${base}/\n异常图源: ${item.source}\n错误详情: ${item.error || `HTTP ${item.statusCode}`}\n检测时间: ${item.checkedAt}`
    }).catch(() => {});
  };

  const target = String(targetSource || '').trim().toLowerCase();
  if (target && ALL_SOURCES.includes(target)) {
    const single = await checkSourceConnectivity(config, target);
    recordMonitorResults(db, [single]);
    notifyDown(single);
    return { result: single, summary: getTodayMonitorSummary(db, config) };
  }

  const results = await checkAllSourcesConnectivity(config);
  recordMonitorResults(db, results);
  for (const item of results) notifyDown(item);
  return { results, summary: getTodayMonitorSummary(db, config) };
}
