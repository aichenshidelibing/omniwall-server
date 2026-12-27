import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { createDatabase } from '../src/db/database.js';
import { migrate } from '../src/db/migrate.js';
import { assertRequiredConfig, loadConfig } from '../src/config/env.js';
import { generateTotpCode } from '../src/routes/admin.js';

const baseConfig = {
  siteName: 'Test Wall',
  imageCacheTtlSeconds: 600,
  imageRecentTtlSeconds: 300,
  imageFetchTimeoutMs: 5000,
  unsplashAccessKey: '',
  pexelsApiKey: '',
  pixabayApiKey: '',
  bingApiKey: '',
  ipHashSalt: 'test-salt',
  adminUsername: 'admin',
  adminPassword: 'super-secret-admin-password-32-chars-minimum'
};

async function loginAdmin(app, extra = {}) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/admin/login',
    payload: { username: baseConfig.adminUsername, password: baseConfig.adminPassword, ...extra }
  });
  const cookie = String(res.headers['set-cookie'] || '').split(';')[0];
  const body = JSON.parse(res.body);
  return { res, cookie, csrf: body.csrfToken, body };
}

describe('comprehensive bugfix regressions', () => {
  it('saves runtime secrets without breaking GET /api/admin/settings and applies them immediately', async () => {
    const db = createDatabase(':memory:');
    migrate(db);
    const prevPexels = process.env.PEXELS_API_KEY;
    delete process.env.PEXELS_API_KEY;
    const app = buildApp({ config: { ...baseConfig }, db, logger: false });
    const { res, cookie, csrf } = await loginAdmin(app);
    expect(res.statusCode).toBe(200);
    expect(res.headers['set-cookie']).toContain('Path=/;');

    const saveRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/config',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { config: { pexelsApiKey: 'px-live-key-123' } }
    });
    expect(saveRes.statusCode).toBe(200);

    // Must not throw SyntaxError on encrypted admin.* entries
    const settingsRes = await app.inject({ method: 'GET', url: '/api/admin/settings', headers: { cookie } });
    expect(settingsRes.statusCode).toBe(200);
    const settingsData = JSON.parse(settingsRes.body);
    expect(settingsData.settings['admin.pexelsApiKey']).toBeUndefined();
    expect(settingsData.config.pexelsApiKey).toMatchObject({ source: 'database', configured: true });

    // Runtime sources health reflects new Pexels key immediately without restart
    const healthRes = await app.inject({ method: 'GET', url: '/api/admin/sources/health', headers: { cookie } });
    expect(JSON.parse(healthRes.body).sources.map((s) => s.source)).toContain('pexels');

    await app.close();
    if (prevPexels !== undefined) process.env.PEXELS_API_KEY = prevPexels;
  });

  it('populates full image cache pool, avoids immediate repeats, fixes Pixabay HD+author, and loads presets', async () => {
    const db = createDatabase(':memory:');
    migrate(db);
    db.prepare('INSERT INTO presets(name,config) VALUES(?,?)').run('ocean-pack', JSON.stringify({ query: 'ocean', source: 'pixabay', orientation: 'landscape' }));

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      hits: [
        { largeImageURL: 'https://cdn.test/hd-1.jpg', webformatURL: 'https://cdn.test/small-1.jpg', tags: 'ocean one', user: 'Alice', user_id: 101, pageURL: 'https://pixabay.com/1' },
        { largeImageURL: 'https://cdn.test/hd-2.jpg', webformatURL: 'https://cdn.test/small-2.jpg', tags: 'ocean two', user: 'Bob', user_id: 202, pageURL: 'https://pixabay.com/2' }
      ]
    }), { status: 200, headers: { 'content-type': 'application/json' } }));

    const app = buildApp({ config: { ...baseConfig, pixabayApiKey: 'pb-key' }, db, logger: false });

    const r1 = await app.inject({ method: 'GET', url: '/api/random?preset=ocean-pack&info=true' });
    expect(r1.statusCode).toBe(200);
    const d1 = JSON.parse(r1.body);
    expect(d1.cached).toBe(false);
    expect(['https://cdn.test/hd-1.jpg', 'https://cdn.test/hd-2.jpg']).toContain(d1.url);
    expect(['Alice', 'Bob']).toContain(d1.author);
    expect(String(fetchMock.mock.calls[0][0])).toContain('q=ocean');
    expect(String(fetchMock.mock.calls[0][0])).toContain('orientation=horizontal');

    // Second call hits pool cache and returns the OTHER unseen image (not the same one!)
    const r2 = await app.inject({ method: 'GET', url: '/api/random?preset=ocean-pack&info=true' });
    expect(r2.statusCode).toBe(200);
    const d2 = JSON.parse(r2.body);
    expect(d2.cached).toBe(true);
    expect(d2.url).not.toBe(d1.url);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Kebab-case no-store=true bypasses cache
    const r3 = await app.inject({ method: 'GET', url: '/api/random?preset=ocean-pack&no-store=true&info=true' });
    expect(r3.statusCode).toBe(200);
    expect(JSON.parse(r3.body).cached).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await app.close();
    fetchMock.mockRestore();
  });

  it('enforces Base32 TOTP 2FA on login, requires CSRF on verify, and supports disabling', async () => {
    const db = createDatabase(':memory:');
    migrate(db);
    const app = buildApp({ config: { ...baseConfig }, db, logger: false });
    const { cookie, csrf } = await loginAdmin(app);

    const setupRes = await app.inject({ method: 'POST', url: '/api/admin/totp/setup', headers: { cookie, 'x-csrf-token': csrf } });
    expect(setupRes.statusCode).toBe(200);
    const { secret, otpauth, qrDataUrl } = JSON.parse(setupRes.body);
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    expect(otpauth).toContain(`secret=${secret}`);
    expect(qrDataUrl).toMatch(/^data:image\/png;base64,/);

    // Missing CSRF must be rejected with 403
    const noCsrf = await app.inject({ method: 'POST', url: '/api/admin/totp/verify', headers: { cookie }, payload: { code: generateTotpCode(secret) } });
    expect(noCsrf.statusCode).toBe(403);

    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/admin/totp/verify',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { code: generateTotpCode(secret) }
    });
    expect(verifyRes.statusCode).toBe(200);

    // Subsequent login without TOTP code must fail with totp_required
    const blocked = await loginAdmin(app);
    expect(blocked.res.statusCode).toBe(401);
    expect(blocked.body).toMatchObject({ error: 'totp_required', totpRequired: true });

    // Login with valid TOTP code succeeds
    const allowed = await loginAdmin(app, { totpCode: generateTotpCode(secret) });
    expect(allowed.res.statusCode).toBe(200);

    // Disabling TOTP works
    const disableRes = await app.inject({ method: 'DELETE', url: '/api/admin/totp', headers: { cookie: allowed.cookie, 'x-csrf-token': allowed.csrf } });
    expect(disableRes.statusCode).toBe(200);

    const afterDisable = await loginAdmin(app);
    expect(afterDisable.res.statusCode).toBe(200);

    await app.close();
  });

  it('encrypts DB notification configs, masks secrets, and resolves them dynamically without restart', async () => {
    const db = createDatabase(':memory:');
    migrate(db);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const app = buildApp({ config: { ...baseConfig }, db, logger: false });
    const { cookie, csrf } = await loginAdmin(app);

    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/notifications/webhook',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { config: { url: 'https://hooks.example.test/notify?token=secret123' }, enabled: true }
    });
    expect(putRes.statusCode).toBe(200);

    // Stored encrypted in DB
    const rawRow = db.prepare('SELECT config FROM notification_configs WHERE provider=?').get('webhook');
    expect(rawRow.config.startsWith('enc:v1:')).toBe(true);

    // Returned masked by GET
    const listRes = await app.inject({ method: 'GET', url: '/api/admin/notifications', headers: { cookie } });
    const list = JSON.parse(listRes.body).notifications;
    expect(list[0].config.url).toContain('[REDACTED]');

    // Test send resolves DB config immediately
    const testRes = await app.inject({
      method: 'POST',
      url: '/api/admin/notifications/webhook/test',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { message: { text: 'hello' } }
    });
    expect(testRes.statusCode).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith('https://hooks.example.test/notify?token=secret123', expect.any(Object));

    await app.close();
    fetchMock.mockRestore();
  });

  it('never returns /admin/null after restart when entrypoint exists in DB', async () => {
    const db = createDatabase(':memory:');
    migrate(db);
    const future = Math.floor(Date.now() / 1000) + 3600;
    db.prepare('INSERT INTO admin_entrypoints(id,path_token_hash,path_token,created_at,expires_at) VALUES(1,?,NULL,?,?)')
      .run('a'.repeat(64), future - 100, future);

    const app = buildApp({ config: { ...baseConfig }, db, logger: false });
    const { cookie } = await loginAdmin(app);
    const epRes = await app.inject({ method: 'GET', url: '/api/admin/entrypoint', headers: { cookie } });
    expect(epRes.statusCode).toBe(200);
    expect(JSON.parse(epRes.body)).toMatchObject({ path: null, available: false });
    await app.close();
  });

  it('fails fast on missing required startup config', () => {
    expect(() => assertRequiredConfig(loadConfig({ ADMIN_PASSWORD: '' }))).toThrow('ADMIN_PASSWORD');
    expect(() => assertRequiredConfig(loadConfig({ ADMIN_PASSWORD: 'x'.repeat(32), HTTPS: 'true', TLS_KEY_FILE: '', TLS_CERT_FILE: '' }))).toThrow('TLS_KEY_FILE');
  });

  it('supports configuring both Turnstile Site Key and Secret Key even when .env has CAPTCHA_PROVIDER=none', async () => {
    const db = createDatabase(':memory:');
    migrate(db);
    const prev = { p: process.env.CAPTCHA_PROVIDER, sk: process.env.TURNSTILE_SITE_KEY, sec: process.env.TURNSTILE_SECRET };
    process.env.CAPTCHA_PROVIDER = 'none';
    delete process.env.TURNSTILE_SITE_KEY;
    delete process.env.TURNSTILE_SECRET;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'content-type': 'application/json' } }));

    const app = buildApp({ config: { ...baseConfig }, db, logger: false });
    const { cookie, csrf } = await loginAdmin(app);

    const put = await app.inject({
      method: 'PUT',
      url: '/api/admin/config',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { config: { captchaProvider: 'turnstile', turnstileSiteKey: '0x4SITEKEY', turnstileSecret: '0x4SECRETKEY' } }
    });
    expect(put.statusCode).toBe(200);

    const pub = await app.inject({ method: 'GET', url: '/api/public/config' });
    expect(pub.statusCode).toBe(200);
    const pubData = JSON.parse(pub.body);
    expect(pubData).toMatchObject({ captchaProvider: 'turnstile', captchaEnabled: true, turnstileSiteKey: '0x4SITEKEY' });
    expect(pubData.turnstileSecret).toBeUndefined();

    // Preserving notification secrets on partial visual update + deleting channel (with CAPTCHA token since Turnstile is now active)
    await app.inject({
      method: 'PUT',
      url: '/api/admin/notifications/telegram',
      headers: { cookie, 'x-csrf-token': csrf, 'x-captcha-token': 'valid-ts-token' },
      payload: { config: { token: 'bot-secret-123', chatId: '111' }, enabled: true }
    });
    await app.inject({
      method: 'PUT',
      url: '/api/admin/notifications/telegram',
      headers: { cookie, 'x-csrf-token': csrf, 'x-captcha-token': 'valid-ts-token' },
      payload: { config: { token: '', chatId: '222' }, enabled: true }
    });
    const list = JSON.parse((await app.inject({ method: 'GET', url: '/api/admin/notifications', headers: { cookie } })).body).notifications;
    expect(list.find((n) => n.provider === 'telegram').config).toEqual({ token: '[REDACTED]', chatId: '222' });

    const del = await app.inject({ method: 'DELETE', url: '/api/admin/notifications/telegram', headers: { cookie, 'x-csrf-token': csrf, 'x-captcha-token': 'valid-ts-token' } });
    expect(del.statusCode).toBe(200);

    await app.close();
    fetchMock.mockRestore();
    if (prev.p !== undefined) process.env.CAPTCHA_PROVIDER = prev.p;
    if (prev.sk !== undefined) process.env.TURNSTILE_SITE_KEY = prev.sk;
    if (prev.sec !== undefined) process.env.TURNSTILE_SECRET = prev.sec;
  });

  it('supports uploading PNG and JPG site logos, serving /api/public/logo, rejecting unsafe files, and resetting to default', async () => {
    const db = createDatabase(':memory:');
    migrate(db);
    const app = buildApp({ config: { ...baseConfig }, db, logger: false });
    const { cookie, csrf } = await loginAdmin(app);

    // 1x1 PNG magic bytes
    const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const upPng = await app.inject({
      method: 'POST',
      url: '/api/admin/logo',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { dataUrl: `data:image/png;base64,${pngB64}` }
    });
    expect(upPng.statusCode).toBe(200);
    const servePng = await app.inject({ method: 'GET', url: '/api/public/logo' });
    expect(servePng.statusCode).toBe(200);
    expect(servePng.headers['content-type']).toContain('image/png');

    // Minimal valid JPEG magic bytes
    const jpgB64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]).toString('base64');
    const upJpg = await app.inject({
      method: 'POST',
      url: '/api/admin/logo',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { dataUrl: `data:image/jpeg;base64,${jpgB64}` }
    });
    expect(upJpg.statusCode).toBe(200);
    const serveJpg = await app.inject({ method: 'GET', url: '/api/public/logo' });
    expect(serveJpg.statusCode).toBe(200);
    expect(serveJpg.headers['content-type']).toContain('image/jpeg');

    const pubAfterUpload = JSON.parse((await app.inject({ method: 'GET', url: '/api/public/config' })).body);
    expect(pubAfterUpload.siteLogoSource).toBe('upload');
    expect(pubAfterUpload.siteLogoUrl).toContain('/api/public/logo?v=');

    // Reject script-injected SVG
    const badSvg = Buffer.from('<svg><script>alert(1)</script></svg>').toString('base64');
    const rejSvg = await app.inject({
      method: 'POST',
      url: '/api/admin/logo',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { dataUrl: `data:image/svg+xml;base64,${badSvg}` }
    });
    expect(rejSvg.statusCode).toBe(400);

    // Reset to default
    const reset = await app.inject({ method: 'DELETE', url: '/api/admin/logo', headers: { cookie, 'x-csrf-token': csrf } });
    expect(reset.statusCode).toBe(200);
    const pubReset = JSON.parse((await app.inject({ method: 'GET', url: '/api/public/config' })).body);
    expect(pubReset.siteLogoSource).toBe('default');
    expect(pubReset.siteLogoUrl).toBe('');

    await app.close();
  });

  it('supports tiagozip/cap standalone siteKey+secret siteverify, CSP allowance, source monitor, and 3-tier API rate limits', async () => {
    const db = createDatabase(':memory:');
    migrate(db);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes('/site123/siteverify')) {
        return new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ images: [{ url: '/bing.jpg', copyright: 'Bing' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    });

    const app = buildApp({ config: { ...baseConfig }, db, logger: false });
    const { cookie, csrf } = await loginAdmin(app);

    // 1. Configure CAP standalone (URL + Site Key + Secret Key)
    const capSave = await app.inject({
      method: 'PUT',
      url: '/api/admin/config',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { config: { captchaProvider: 'cap', capServerUrl: 'https://cap.example.test', capSiteKey: 'site123', capSecret: 'sec456' } }
    });
    expect(capSave.statusCode).toBe(200);

    const pub = await app.inject({ method: 'GET', url: '/api/public/config' });
    expect(pub.headers['content-security-policy']).toContain('https://cap.example.test');
    expect(pub.headers['content-security-policy']).toContain('worker-src');
    expect(pub.headers['content-security-policy']).toContain("frame-src 'self' blob: data:");
    expect(pub.headers['content-security-policy']).toContain("'unsafe-inline'");
    expect(JSON.parse(pub.body)).toMatchObject({ captchaProvider: 'cap', capServerUrl: 'https://cap.example.test', capSiteKey: 'site123' });

    // Submit feedback with cap-token -> verifies against /site123/siteverify
    const fb = await app.inject({
      method: 'POST',
      url: '/api/feedback',
      payload: { type: 'bug', title: 'CAP test', content: 'Works with widget', 'cap-token': 'tok-ok' }
    });
    expect(fb.statusCode).toBe(201);
    const verifyCall = fetchMock.mock.calls.find(([u]) => String(u).includes('/site123/siteverify'));
    expect(verifyCall).toBeTruthy();
    expect(JSON.parse(verifyCall[1].body)).toEqual({ secret: 'sec456', response: 'tok-ok' });

    // 2. Source connectivity monitor
    const mon = await app.inject({ method: 'POST', url: '/api/admin/sources/monitor/check', headers: { cookie, 'x-csrf-token': csrf } });
    expect(mon.statusCode).toBe(200);
    const monSources = JSON.parse(mon.body).sources;
    expect(monSources.find((s) => s.source === 'bing')).toMatchObject({ configured: true, reachable: true, statusCode: 200 });
    expect(monSources.find((s) => s.source === 'unsplash')).toMatchObject({ configured: false, reachable: false });

    // 3. 3-tier rate limits configurable in Admin (requires CAPTCHA when enabled)
    const rlBlocked = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { settings: { apiRatePerMinute: 2, apiRatePerHour: 10, apiRatePerDay: 20 } }
    });
    expect(rlBlocked.statusCode).toBe(403);
    expect(JSON.parse(rlBlocked.body)).toMatchObject({ error: 'captcha_required', captchaRequired: true });

    const rlSave = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie, 'x-csrf-token': csrf, 'x-captcha-token': 'tok-ok' },
      payload: { settings: { apiRatePerMinute: 2, apiRatePerHour: 10, apiRatePerDay: 20 } }
    });
    expect(rlSave.statusCode).toBe(200);

    // 4. Builder test requires CAPTCHA when enabled
    const bBlocked = await app.inject({
      method: 'POST',
      url: '/api/builder/test',
      remoteAddress: '203.0.113.11',
      payload: { endpoint: '/api/daily' }
    });
    expect(bBlocked.statusCode).toBe(403);
    const bAllowed = await app.inject({
      method: 'POST',
      url: '/api/builder/test',
      remoteAddress: '203.0.113.11',
      headers: { 'x-captcha-token': 'tok-ok' },
      payload: { endpoint: '/api/daily' }
    });
    expect(bAllowed.statusCode).toBe(200);

    // 5. Admin login requires CAPTCHA when enabled
    const loginBlocked = await app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { username: baseConfig.adminUsername, password: baseConfig.adminPassword }
    });
    expect(loginBlocked.statusCode).toBe(403);
    const loginAllowed = await app.inject({
      method: 'POST',
      url: '/api/admin/login',
      headers: { 'x-captcha-token': 'tok-ok' },
      payload: { username: baseConfig.adminUsername, password: baseConfig.adminPassword }
    });
    expect(loginAllowed.statusCode).toBe(200);

    // 6. CRITICAL ANTI-LOCKOUT: Editing/disabling CAPTCHA settings NEVER requires CAPTCHA even when enabled!
    const nonCapBlocked = await app.inject({
      method: 'PUT',
      url: '/api/admin/config',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { config: { pixabayApiKey: 'pb-123' } }
    });
    expect(nonCapBlocked.statusCode).toBe(403);

    const disableCapNoToken = await app.inject({
      method: 'PUT',
      url: '/api/admin/config',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { config: { captchaProvider: 'none' } }
    });
    expect(disableCapNoToken.statusCode).toBe(200);

    // After disabling CAPTCHA, settings & login work without token again
    const loginAfterDisable = await app.inject({
      method: 'POST',
      url: '/api/admin/login',
      remoteAddress: '203.0.113.9',
      payload: { username: baseConfig.adminUsername, password: baseConfig.adminPassword }
    });
    expect(loginAfterDisable.statusCode).toBe(200);

    const r1 = await app.inject({ method: 'GET', url: '/api/daily?info=true', remoteAddress: '203.0.113.5' });
    const r2 = await app.inject({ method: 'GET', url: '/api/daily?info=true', remoteAddress: '203.0.113.5' });
    const r3 = await app.inject({ method: 'GET', url: '/api/daily?info=true', remoteAddress: '203.0.113.5' });
    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    expect(r3.statusCode).toBe(429);
    expect(JSON.parse(r3.body)).toMatchObject({ error: 'rate_limited', window: 'minute', limit: 2 });

    await app.close();
    fetchMock.mockRestore();
  });

  it('supports feedback tracking code, public reply vs internal note, search/filter counts, and admin delete', async () => {
    const db = createDatabase(':memory:');
    migrate(db);
    const app = buildApp({ config: { ...baseConfig }, db, logger: false });

    const submit = await app.inject({
      method: 'POST',
      url: '/api/feedback',
      payload: {
        type: 'bug',
        title: 'Pixabay crop issue',
        content: 'Portrait orientation crops unexpectedly',
        contact: 'user@example.test',
        pageUrl: '/api/random?orientation=portrait'
      }
    });
    expect(submit.statusCode).toBe(201);
    const created = JSON.parse(submit.body);
    expect(created.trackingCode).toMatch(/^OW-[A-F0-9]{8}$/);

    const { cookie, csrf } = await loginAdmin(app);
    const listRes = await app.inject({ method: 'GET', url: '/api/admin/feedback?type=bug&q=Pixabay', headers: { cookie } });
    expect(listRes.statusCode).toBe(200);
    const listData = JSON.parse(listRes.body);
    expect(listData.feedback).toHaveLength(1);
    expect(listData.counts).toMatchObject({ total: 1, pending: 1 });

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/feedback/${created.id}`,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { status: 'resolved', publicReply: 'Fixed in latest release!', adminNote: 'Internal note secret' }
    });
    expect(patchRes.statusCode).toBe(200);

    // Public tracking returns publicReply & status, never leaks contact or internal adminNote
    const trackRes = await app.inject({ method: 'GET', url: `/api/feedback/track/${created.trackingCode}` });
    expect(trackRes.statusCode).toBe(200);
    const tracked = JSON.parse(trackRes.body).feedback;
    expect(tracked).toMatchObject({ status: 'resolved', publicReply: 'Fixed in latest release!' });
    expect(tracked.adminNote).toBeUndefined();
    expect(tracked.admin_note).toBeUndefined();
    expect(tracked.contact).toBeUndefined();

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/admin/feedback/${created.id}`,
      headers: { cookie, 'x-csrf-token': csrf }
    });
    expect(delRes.statusCode).toBe(200);

    const trackMissing = await app.inject({ method: 'GET', url: `/api/feedback/track/${created.trackingCode}` });
    expect(trackMissing.statusCode).toBe(404);

    await app.close();
  });
});
