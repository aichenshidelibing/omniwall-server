import { createHash } from 'node:crypto';

export function hashIp(ip, salt = '') {
  return createHash('sha256').update(`${salt}:${ip}`).digest('hex');
}

export function createSecurityRepository(db) {
  const selectStmt = db.prepare('SELECT count, window_started FROM rate_limits WHERE key = ?');
  const resetStmt = db.prepare('INSERT INTO rate_limits (key,count,window_started) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=1, window_started=excluded.window_started');
  const incStmt = db.prepare('UPDATE rate_limits SET count=count+1 WHERE key=?');

  const allowRate = (key, limit, windowSeconds) => {
    const now = Math.floor(Date.now() / 1000);
    const row = selectStmt.get(key);
    if (!row || now - row.window_started >= windowSeconds) {
      resetStmt.run(key, now);
      return true;
    }
    if (row.count >= limit) return false;
    incStmt.run(key);
    return true;
  };

  const allowRateMulti = db.transaction((checks) => {
    const now = Math.floor(Date.now() / 1000);
    const states = [];
    for (const check of checks) {
      const row = selectStmt.get(check.key);
      const expired = !row || now - row.window_started >= check.windowSeconds;
      if (!expired && row.count >= check.limit) {
        const retryAfterSeconds = Math.max(1, check.windowSeconds - (now - row.window_started));
        return { allowed: false, window: check.name, limit: check.limit, retryAfterSeconds };
      }
      states.push({ check, expired });
    }
    for (const { check, expired } of states) {
      if (expired) resetStmt.run(check.key, now);
      else incStmt.run(check.key);
    }
    return { allowed: true };
  });

  const inspectRate = (key, limit, windowSeconds) => {
    const now = Math.floor(Date.now() / 1000);
    const row = selectStmt.get(key);
    if (!row || now - row.window_started >= windowSeconds) {
      return { used: 0, limit, remaining: limit, resetInSeconds: windowSeconds };
    }
    const used = Math.max(0, Number(row.count) || 0);
    return {
      used,
      limit,
      remaining: Math.max(0, limit - used),
      resetInSeconds: Math.max(1, windowSeconds - (now - row.window_started))
    };
  };

  return {
    db,
    audit(event, data = {}) {
      db.prepare('INSERT INTO security_audit (event, ip_hash, username, metadata) VALUES (?, ?, ?, ?)')
        .run(event, data.ipHash || '', data.username || '', JSON.stringify(data.metadata || {}));
    },
    allowRate,
    allowRateMulti,
    inspectRate
  };
}
