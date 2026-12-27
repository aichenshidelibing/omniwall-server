import { createHash, randomBytes } from 'node:crypto';

const TYPES = new Set(['bug', 'security', 'feature', 'other']);
const LIMITS = { type: 30, title: 200, content: 2000, contact: 200, pageUrl: 500, token: 4096, userAgent: 500 };

function bodyOf(request) {
  return request.body && typeof request.body === 'object' && !Buffer.isBuffer(request.body) ? request.body : {};
}
function clientIp(request) { return request.ip || 'unknown'; }
function hashIp(ip, salt = '') { return createHash('sha256').update(`${salt}:${ip}`).digest('hex'); }
function text(value) { return typeof value === 'string' ? value.trim() : ''; }
function bounded(value, max) { const result = text(value); return result.length <= max ? result : null; }
function safePrintable(value, max) {
  return text(value).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max);
}
function generateTrackingCode() {
  return `OW-${randomBytes(4).toString('hex').toUpperCase()}`;
}

async function notifyNewFeedback(app, db, config, item) {
  if (!app.notificationService) return;
  const providers = new Set(Object.keys(config.notificationProviders || {}));
  try {
    const rows = db.prepare('SELECT provider FROM notification_configs WHERE enabled = 1').all();
    for (const r of rows) providers.add(r.provider);
  } catch {}
  if (!providers.size) return;
  const msg = {
    subject: `[${config.siteName || 'OmniWall'}] 新反馈 #${item.id} (${item.type})`,
    text: `[${config.siteName || 'OmniWall'}] 收到新反馈 #${item.id}\n类型: ${item.type}\n追踪码: ${item.trackingCode}\n标题: ${item.title}\n内容: ${item.content.slice(0, 300)}`
  };
  for (const provider of providers) {
    app.notificationService.send(provider, msg).catch(() => {});
  }
}

export function registerFeedbackRoutes(app, { db, config = {} }) {
  if (!db) return;

  app.post('/api/feedback', async (request, reply) => {
    const body = bodyOf(request);
    const type = bounded(body.type, LIMITS.type);
    const title = bounded(body.title, LIMITS.title);
    const content = bounded(body.content, LIMITS.content);
    const contact = bounded(body.contact ?? '', LIMITS.contact);
    const pageUrl = bounded(body.pageUrl ?? body.page_url ?? '', LIMITS.pageUrl);
    if (!type || !TYPES.has(type)) return reply.code(400).send({ ok: false, error: 'invalid_type' });
    if (!title || !content) return reply.code(400).send({ ok: false, error: 'title_and_content_required' });
    if (contact === null) return reply.code(400).send({ ok: false, error: 'contact_too_long' });
    if (pageUrl === null) return reply.code(400).send({ ok: false, error: 'page_url_too_long' });

    const token = bounded(body['cf-turnstile-response'] || body.turnstileToken || body['cap-token'] || body.capToken || body.captchaToken || '', LIMITS.token);
    if (token === null) return reply.code(400).send({ ok: false, error: 'captcha_token_too_long' });
    try {
      const verification = await (app.captchaVerifier || { verify: async () => ({ success: true }) }).verify(token, { ip: clientIp(request), action: 'feedback' });
      if (!verification?.success) return reply.code(403).send({ ok: false, error: 'captcha_failed' });
    } catch (error) {
      request.log.warn({ err: error }, 'feedback captcha verification failed');
      return reply.code(503).send({ ok: false, error: 'captcha_unavailable' });
    }

    const ipHash = hashIp(clientIp(request), config.ipHashSalt || 'omniwall');
    const rateWindow = Math.max(1, Number(config.feedbackRateWindowSeconds || 60));
    const rateMax = Math.max(1, Number(config.feedbackRateMax || 3));
    const recent = db.prepare("SELECT COUNT(*) AS count FROM feedback WHERE ip_hash = ? AND created_at >= datetime('now', ?)").get(ipHash, `-${rateWindow} seconds`).count;
    if (recent >= rateMax) return reply.code(429).send({ ok: false, error: 'rate_limited' });

    const severity = type === 'security' ? 4 : type === 'bug' ? 3 : type === 'feature' ? 2 : 1;
    const trackingCode = generateTrackingCode();
    const safePage = safePrintable(pageUrl, LIMITS.pageUrl);
    const safeUa = safePrintable(request.headers['user-agent'], LIMITS.userAgent);
    const result = db.prepare('INSERT INTO feedback (type,title,content,contact,page_url,tracking_code,ip_hash,user_agent,severity) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(type, title, content, contact, safePage, trackingCode, ipHash, safeUa, severity);

    const id = result.lastInsertRowid;
    notifyNewFeedback(app, db, config, { id, type, title, content, trackingCode });
    return reply.code(201).send({ ok: true, id, trackingCode, status: 'pending' });
  });

  app.get('/api/feedback/track/:code', async (request, reply) => {
    const code = text(request.params?.code).toUpperCase();
    if (!/^OW-[A-F0-9]{8}$/.test(code)) {
      return reply.code(400).send({ ok: false, error: 'invalid_tracking_code' });
    }
    const row = db.prepare('SELECT id, tracking_code, type, title, status, public_reply, created_at, updated_at FROM feedback WHERE tracking_code = ?').get(code);
    if (!row) return reply.code(404).send({ ok: false, error: 'feedback_not_found' });
    return {
      ok: true,
      feedback: {
        id: row.id,
        trackingCode: row.tracking_code,
        type: row.type,
        title: row.title,
        status: row.status,
        publicReply: row.public_reply || '',
        createdAt: row.created_at,
        updatedAt: row.updated_at
      }
    };
  });
}
