import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { encryptUiPayloadAesGcm, encryptUiPayloadS20 } from '../src/services/ui-session.js';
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

    // Mandatory cache protection: even no-store=true cannot bypass server cache
    const r3 = await app.inject({ method: 'GET', url: '/api/random?preset=ocean-pack&no-store=true&info=true' });
    expect(r3.statusCode).toBe(200);
    expect(JSON.parse(r3.body).cached).toBe(true);
    expect(r3.headers['x-cache-policy']).toBe('mandatory');
    expect(fetchMock).toHaveBeenCalledTimes(1);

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

    // Browser tab favicon: /favicon.ico returns uploaded image and HTML injects versioned logo URL
    const favAfterUpload = await app.inject({ method: 'GET', url: '/favicon.ico' });
    expect(favAfterUpload.statusCode).toBe(200);
    expect(favAfterUpload.headers['content-type']).toContain('image/jpeg');
    const htmlAfterUpload = await app.inject({ method: 'GET', url: '/' });
    expect(htmlAfterUpload.statusCode).toBe(200);
    expect(htmlAfterUpload.body).toContain(`href="${pubAfterUpload.siteLogoUrl}"`);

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

  it('sends event notifications for admin entrypoint, login, IP block, API key abuse, source failure, and respects event toggles', async () => {
    const db = createDatabase(':memory:');
    migrate(db);
    const app = buildApp({
      config: {
        ...baseConfig,
        publicBaseUrl: 'https://wall.example.test',
        apiRatePerMinute: 1,
        apiRatePerHour: 100,
        apiRatePerDay: 1000,
        pixabayApiKey: 'test-key'
      },
      db,
      logger: false
    });

    const delivered = [];
    const origSend = app.notificationService.send;
    app.notificationService.send = async (provider, message) => {
      delivered.push({ provider, ...message });
      return { ok: true };
    };

    const { cookie, csrf } = await loginAdmin(app);

    // Enable a notification channel in DB so eventNotifier dispatches
    const putChan = await app.inject({
      method: 'PUT',
      url: '/api/admin/notifications/webhook',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { enabled: true, config: { url: 'https://hooks.example.test/notify' } }
    });
    expect(putChan.statusCode).toBe(200);

    // 1. Entrypoint rotation notifies latest admin URL + public site URL
    const rot = await app.inject({
      method: 'POST',
      url: '/api/admin/entrypoint/rotate',
      headers: { cookie, 'x-csrf-token': csrf }
    });
    expect(rot.statusCode).toBe(200);
    const rotData = JSON.parse(rot.body);
    await new Promise((r) => setTimeout(r, 20));
    expect(delivered.some((m) => m.text.includes('https://wall.example.test') && m.text.includes(rotData.path))).toBe(true);

    // 2. Failed login triggers admin_login alert
    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/admin/login',
      remoteAddress: '198.51.100.77',
      payload: { username: 'admin', password: 'wrong-password' }
    });
    expect(badLogin.statusCode).toBe(401);
    await new Promise((r) => setTimeout(r, 20));
    expect(delivered.some((m) => m.text.includes('198.51.100.77') && m.text.includes('密码错误'))).toBe(true);

    // 3. API rate limit triggers ip_blocked alert
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      hits: [{ largeImageURL: 'https://cdn.example.test/p1.jpg', tags: 'test', user: 'alice', user_id: 1, pageURL: 'https://pixabay.com/p1' }]
    }), { status: 200, headers: { 'content-type': 'application/json' } }));

    const r1 = await app.inject({ method: 'GET', url: '/api/random?source=pixabay&info=true', remoteAddress: '203.0.113.55' });
    expect(r1.statusCode).toBe(200);
    const r2 = await app.inject({ method: 'GET', url: '/api/random?source=pixabay&info=true', remoteAddress: '203.0.113.55' });
    expect(r2.statusCode).toBe(429);
    await new Promise((r) => setTimeout(r, 20));
    expect(delivered.some((m) => m.text.includes('203.0.113.55') && m.text.includes('临时拦截'))).toBe(true);

    // 4. API key over-limit triggers api_key_abuse alert
    const createKey = await app.inject({
      method: 'POST',
      url: '/api/admin/api-keys',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { name: 'quota-bot', rateLimit: 1, unlimited: false }
    });
    const apiKey = JSON.parse(createKey.body).key;
    const k1 = await app.inject({ method: 'GET', url: '/api/random?source=pixabay&info=true', headers: { 'x-api-key': apiKey }, remoteAddress: '203.0.113.56' });
    expect(k1.statusCode).toBe(200);
    const k2 = await app.inject({ method: 'GET', url: '/api/random?source=pixabay&info=true', headers: { 'x-api-key': apiKey }, remoteAddress: '203.0.113.56' });
    expect(k2.statusCode).toBe(429);
    await new Promise((r) => setTimeout(r, 20));
    expect(delivered.some((m) => m.text.includes('quota-bot') && m.text.includes('过量使用'))).toBe(true);

    // 5. Upstream source failure triggers source_down alert
    fetchMock.mockImplementation(async () => new Response('upstream error', { status: 502 }));
    const monCheck = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/monitor/check',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { source: 'pixabay' }
    });
    expect(monCheck.statusCode).toBe(200);
    await new Promise((r) => setTimeout(r, 20));
    expect(delivered.some((m) => m.text.toLowerCase().includes('pixabay') && m.text.includes('502'))).toBe(true);

    // 6. Disabling admin_entrypoint suppresses future rotation notifications
    const beforeCount = delivered.length;
    const toggleOff = await app.inject({
      method: 'PUT',
      url: '/api/admin/notifications/events',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { events: { admin_entrypoint: false } }
    });
    expect(toggleOff.statusCode).toBe(200);
    expect(JSON.parse(toggleOff.body).events.admin_entrypoint).toBe(false);

    await app.inject({
      method: 'POST',
      url: '/api/admin/entrypoint/rotate',
      headers: { cookie, 'x-csrf-token': csrf }
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(delivered.length).toBe(beforeCount);

    app.notificationService.send = origSend;
    fetchMock.mockRestore();
    await app.close();
  });

  it('lists cached pool & daily images, supports single-item delete, scoped clear, TTL update, and stale-if-error fallback', async () => {
    const db = createDatabase(':memory:');
    migrate(db);
    const app = buildApp({
      config: { ...baseConfig, pixabayApiKey: 'test-key', imageCacheTtlSeconds: 1800, imageRecentTtlSeconds: 600 },
      db,
      logger: false
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      hits: [
        { largeImageURL: 'https://cdn.example.test/cache1.jpg', tags: 'forest', user: 'bob', user_id: 2, pageURL: 'https://pixabay.com/1' },
        { largeImageURL: 'https://cdn.example.test/cache2.jpg', tags: 'lake', user: 'carol', user_id: 3, pageURL: 'https://pixabay.com/2' }
      ]
    }), { status: 200, headers: { 'content-type': 'application/json' } }));

    // Populate pool cache & daily cache
    const rPool = await app.inject({ method: 'GET', url: '/api/random?source=pixabay&query=forest&info=true', remoteAddress: '198.51.100.10' });
    expect(rPool.statusCode).toBe(200);
    const rDaily = await app.inject({ method: 'GET', url: '/api/daily?source=pixabay&info=true', remoteAddress: '198.51.100.11' });
    expect(rDaily.statusCode).toBe(200);

    const { cookie, csrf } = await loginAdmin(app);
    const cacheRes = await app.inject({ method: 'GET', url: '/api/admin/cache', headers: { cookie } });
    expect(cacheRes.statusCode).toBe(200);
    const cacheData = JSON.parse(cacheRes.body);
    expect(cacheData.summary).toMatchObject({ poolCount: 2, dailyCount: 1, cacheTtlSeconds: 1800, recentTtlSeconds: 600 });
    expect(cacheData.poolImages).toHaveLength(2);
    expect(cacheData.dailyImages).toHaveLength(1);

    // Delete single pool image
    const firstPool = cacheData.poolImages[0];
    const delItem = await app.inject({
      method: 'DELETE',
      url: '/api/admin/cache/item',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { kind: 'pool', cacheKey: firstPool.cache_key, url: firstPool.url }
    });
    expect(delItem.statusCode).toBe(200);
    const afterDel = JSON.parse((await app.inject({ method: 'GET', url: '/api/admin/cache', headers: { cookie } })).body);
    expect(afterDel.summary.poolCount).toBe(1);

    // Update cache TTL via settings and verify reflected in summary immediately
    const setRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { settings: { imageCacheTtlSeconds: 7200, imageRecentTtlSeconds: 900 } }
    });
    expect(setRes.statusCode).toBe(200);
    const afterTtl = JSON.parse((await app.inject({ method: 'GET', url: '/api/admin/cache', headers: { cookie } })).body);
    expect(afterTtl.summary.cacheTtlSeconds).toBe(7200);
    expect(afterTtl.summary.recentTtlSeconds).toBe(900);

    // Expire remaining pool item and simulate upstream outage -> stale-if-error fallback serves cached image
    db.prepare("UPDATE image_cache_pool SET expires_at = datetime('now', '-60 seconds')").run();
    fetchMock.mockImplementation(async () => new Response('down', { status: 503 }));
    const staleRes = await app.inject({ method: 'GET', url: '/api/random?source=pixabay&query=forest&info=true', remoteAddress: '198.51.100.12' });
    expect(staleRes.statusCode).toBe(200);
    expect(JSON.parse(staleRes.body).cached).toBe(true);

    // Scoped clear: pool only leaves daily intact
    const clearPool = await app.inject({
      method: 'POST',
      url: '/api/admin/cache/clear',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { scope: 'pool' }
    });
    expect(clearPool.statusCode).toBe(200);
    const afterPoolClear = JSON.parse((await app.inject({ method: 'GET', url: '/api/admin/cache', headers: { cookie } })).body);
    expect(afterPoolClear.summary.poolCount).toBe(0);
    expect(afterPoolClear.summary.dailyCount).toBe(1);

    // Clear all removes remaining daily cache
    const clearAll = await app.inject({
      method: 'POST',
      url: '/api/admin/cache/clear',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { scope: 'all' }
    });
    expect(clearAll.statusCode).toBe(200);
    const afterAllClear = JSON.parse((await app.inject({ method: 'GET', url: '/api/admin/cache', headers: { cookie } })).body);
    expect(afterAllClear.summary.dailyCount).toBe(0);

    fetchMock.mockRestore();
    await app.close();
  });

  it('tracks daily rotated source monitor logs, exposes public monitor & live IP quota, enforces mandatory cache on API keys, and supports full key application/approval/rotation/expiry/scopes', async () => {
    const db = createDatabase(':memory:');
    migrate(db);
    const app = buildApp({
      config: { ...baseConfig, pixabayApiKey: 'test-key', apiRatePerMinute: 10, apiRatePerHour: 100, apiRatePerDay: 500 },
      db,
      logger: false
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes('bing.com')) {
        return new Response(JSON.stringify({ images: [{ url: '/bing1.jpg', copyright: 'Bing' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        hits: [
          { largeImageURL: 'https://cdn.example.test/ocean1.jpg', tags: 'ocean', user: 'dan', user_id: 4, pageURL: 'https://pixabay.com/4' },
          { largeImageURL: 'https://cdn.example.test/ocean2.jpg', tags: 'wave', user: 'eve', user_id: 5, pageURL: 'https://pixabay.com/5' }
        ]
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    });

    const { cookie, csrf } = await loginAdmin(app);

    // 1. Daily rotation of source_monitor_logs + public monitor summary
    db.prepare("INSERT INTO source_monitor_logs(source,day,configured,reachable,status_code,latency_ms,error) VALUES('pixabay','2020-01-01',1,1,200,50,'')").run();
    const monCheck = await app.inject({ method: 'POST', url: '/api/admin/sources/monitor/check', headers: { cookie, 'x-csrf-token': csrf } });
    expect(monCheck.statusCode).toBe(200);
    const oldRows = db.prepare("SELECT COUNT(*) AS cnt FROM source_monitor_logs WHERE day = '2020-01-01'").get().cnt;
    expect(oldRows).toBe(0);

    const pubMon = await app.inject({ method: 'GET', url: '/api/public/monitor' });
    expect(pubMon.statusCode).toBe(200);
    const pubMonData = JSON.parse(pubMon.body);
    const pixMon = pubMonData.sources.find((s) => s.source === 'pixabay');
    expect(pixMon).toMatchObject({ configured: true, reachable: true, uptimePercent: 100, totalChecks: 1, okChecks: 1 });
    expect(pixMon.history).toHaveLength(1);

    // 2. Public IP quota inspection (read-only)
    const ip = '198.51.100.88';
    const q0 = JSON.parse((await app.inject({ method: 'GET', url: '/api/public/quota', remoteAddress: ip })).body);
    expect(q0.windows.minute.used).toBe(0);
    expect(q0.cache.mandatory).toBe(true);
    await app.inject({ method: 'GET', url: '/api/random?source=pixabay&query=ocean&info=true', remoteAddress: ip });
    const q1 = JSON.parse((await app.inject({ method: 'GET', url: '/api/public/quota', remoteAddress: ip })).body);
    const q1Again = JSON.parse((await app.inject({ method: 'GET', url: '/api/public/quota', remoteAddress: ip })).body);
    expect(q1.windows.minute.used).toBe(1);
    expect(q1Again.windows.minute.used).toBe(1);

    // 3. Self-service API key application -> admin approval -> claim -> ack
    const applyRes = await app.inject({
      method: 'POST',
      url: '/api/public/api-key-requests',
      remoteAddress: '198.51.100.89',
      payload: {
        applicantName: 'MyWallpaperApp',
        contact: 'dev@example.test',
        website: 'https://app.example.test',
        purpose: 'Desktop wallpaper widget',
        requestedDurationDays: 30
      }
    });
    expect(applyRes.statusCode).toBe(201);
    const applied = JSON.parse(applyRes.body);
    expect(applied.applicationCode).toMatch(/^AK-[A-F0-9]{8}$/);
    expect(applied.claimSecret).toBeTruthy();

    const stPending = JSON.parse((await app.inject({
      method: 'POST',
      url: '/api/public/api-key-requests/status',
      payload: { applicationCode: applied.applicationCode, claimSecret: applied.claimSecret }
    })).body);
    expect(stPending.application.status).toBe('pending');
    expect(stPending.application.issuedKey).toBeNull();

    const adminApps = JSON.parse((await app.inject({ method: 'GET', url: '/api/admin/api-key-requests', headers: { cookie } })).body);
    expect(adminApps.counts.pending).toBe(1);

    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/admin/api-key-requests/${applied.id}/approve`,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: {
        unlimited: true,
        expiresInDays: 30,
        allowedSources: ['pixabay'],
        allowedOrigins: ['app.example.test'],
        reviewNote: 'Approved for 30 days'
      }
    });
    expect(approveRes.statusCode).toBe(200);
    const approved = JSON.parse(approveRes.body);
    expect(approved.key).toMatch(/^owk_/);

    // Claim issued key using applicationCode + claimSecret
    const stApproved = JSON.parse((await app.inject({
      method: 'POST',
      url: '/api/public/api-key-requests/status',
      payload: { applicationCode: applied.applicationCode, claimSecret: applied.claimSecret }
    })).body);
    expect(stApproved.application.status).toBe('approved');
    expect(stApproved.application.issuedKey).toBe(approved.key);

    // Ack clears temporary server copy
    const ackRes = await app.inject({
      method: 'POST',
      url: '/api/public/api-key-requests/ack',
      payload: { applicationCode: applied.applicationCode, claimSecret: applied.claimSecret }
    });
    expect(ackRes.statusCode).toBe(200);
    const stAcked = JSON.parse((await app.inject({
      method: 'POST',
      url: '/api/public/api-key-requests/status',
      payload: { applicationCode: applied.applicationCode, claimSecret: applied.claimSecret }
    })).body);
    expect(stAcked.application.issuedKey).toBeNull();

    // 4. Enforce origin allowlist, source scope, mandatory cache (cannot bypass!), and call count
    const badOrigin = await app.inject({
      method: 'GET',
      url: '/api/random?source=pixabay&query=ocean&info=true',
      headers: { 'x-api-key': approved.key, origin: 'https://evil.test' }
    });
    expect(badOrigin.statusCode).toBe(403);

    const badSource = await app.inject({
      method: 'GET',
      url: '/api/random?source=bing&info=true',
      headers: { 'x-api-key': approved.key, origin: 'https://app.example.test' }
    });
    expect(badSource.statusCode).toBe(403);

    // Populate cache for restricted key once, then try to force reload/noStore -> MUST still hit cache!
    const callsBefore = fetchMock.mock.calls.length;
    const firstKeyCall = await app.inject({
      method: 'GET',
      url: '/api/random?source=pixabay&query=ocean&info=true',
      headers: { 'x-api-key': approved.key, origin: 'https://app.example.test' }
    });
    expect(firstKeyCall.statusCode).toBe(200);
    expect(firstKeyCall.headers['x-cache-policy']).toBe('mandatory');
    const callsAfterFirst = fetchMock.mock.calls.length;
    expect(callsAfterFirst).toBe(callsBefore + 1);

    const bypassAttempt = await app.inject({
      method: 'GET',
      url: '/api/random?source=pixabay&query=ocean&info=true&reload=true&noStore=true',
      headers: { 'x-api-key': approved.key, origin: 'https://app.example.test', 'cache-control': 'no-cache, no-store' }
    });
    expect(bypassAttempt.statusCode).toBe(200);
    expect(JSON.parse(bypassAttempt.body).cached).toBe(true);
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirst);

    // 5. Key rotation invalidates old key immediately & expired key returns 401
    const rotKey = await app.inject({
      method: 'POST',
      url: `/api/admin/api-keys/${approved.apiKeyId}/rotate`,
      headers: { cookie, 'x-csrf-token': csrf }
    });
    expect(rotKey.statusCode).toBe(200);
    const rotated = JSON.parse(rotKey.body);
    const oldUse = await app.inject({
      method: 'GET',
      url: '/api/random?source=pixabay&query=ocean&info=true',
      headers: { 'x-api-key': approved.key, origin: 'https://app.example.test' }
    });
    expect(oldUse.statusCode).toBe(401);

    const newUse = await app.inject({
      method: 'GET',
      url: '/api/random?source=pixabay&query=ocean&info=true',
      headers: { 'x-api-key': rotated.key, origin: 'https://app.example.test' }
    });
    expect(newUse.statusCode).toBe(200);

    // Expire key and confirm 401 api_key_expired
    db.prepare("UPDATE api_keys SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(approved.apiKeyId);
    const expUse = await app.inject({
      method: 'GET',
      url: '/api/random?source=pixabay&query=ocean&info=true',
      headers: { 'x-api-key': rotated.key, origin: 'https://app.example.test' }
    });
    expect(expUse.statusCode).toBe(401);
    expect(JSON.parse(expUse.body).error).toBe('api_key_expired');

    fetchMock.mockRestore();
    await app.close();
  });

  it('proactively auto-rotates expired admin entrypoint with real observed origin, persists encrypted token across restarts, and falls back Telegram MarkdownV2 400 to plain text', async () => {
    const db = createDatabase(':memory:');
    migrate(db);
    const app = buildApp({ config: { ...baseConfig, publicBaseUrl: '' }, db, logger: false });

    // 1. Learn real external origin from incoming traffic (even when PUBLIC_BASE_URL is empty)
    await app.inject({
      method: 'GET',
      url: '/healthz',
      headers: { host: 'wall.doge99.me', 'x-forwarded-proto': 'https' }
    });

    // 2. Configure Telegram with MarkdownV2 and mock HTTP 400 entity error -> auto plain-text retry succeeds!
    const tgCalls = [];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const parsed = JSON.parse(String(init?.body || '{}'));
      tgCalls.push({ url: String(url), payload: parsed });
      if (parsed.parse_mode === 'MarkdownV2') {
        return new Response(JSON.stringify({ ok: false, description: "Bad Request: can't parse entities" }), {
          status: 400,
          headers: { 'content-type': 'application/json' }
        });
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    });

    const { cookie, csrf } = await loginAdmin(app);
    const putTg = await app.inject({
      method: 'PUT',
      url: '/api/admin/notifications/telegram',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { enabled: true, config: { token: '123:ABC', chatId: '-10099', parseMode: 'MarkdownV2' } }
    });
    expect(putTg.statusCode).toBe(200);

    // 3. Expire the entrypoint in DB and trigger background auto-rotation (no HTTP request!)
    const oldToken = app.adminEntrypoint.token;
    db.prepare('UPDATE admin_entrypoints SET expires_at = ? WHERE id = 1').run(Math.floor(Date.now() / 1000) - 5);
    const rotResult = app.adminEntrypoint.checkAndRotate('auto_rotated');
    expect(rotResult.rotated).toBe(true);
    expect(rotResult.entry.path_token).toBeTruthy();
    expect(rotResult.entry.path_token).not.toBe(oldToken);

    // Wait for async notification + fallback retry
    await new Promise((r) => setTimeout(r, 80));

    // Telegram received MarkdownV2 (400) followed by automatic plain-text fallback (200) containing real domain + new token!
    expect(tgCalls.length).toBeGreaterThanOrEqual(2);
    const plainCall = tgCalls.find((c) => !c.payload.parse_mode && c.payload.text?.includes(rotResult.entry.path_token));
    expect(plainCall).toBeTruthy();
    expect(plainCall.payload.text).toContain('https://wall.doge99.me/admin/');

    // DB keeps path_token NULL and stores AES-256-GCM encrypted copy in settings['admin.entrypointCiphertext'], never plaintext!
    const storedRow = db.prepare('SELECT path_token FROM admin_entrypoints WHERE id = 1').get();
    expect(storedRow.path_token).toBeNull();
    const cipherRow = db.prepare("SELECT value FROM settings WHERE key = 'admin.entrypointCiphertext'").get();
    expect(cipherRow.value).toMatch(/^enc:v1:/);
    expect(cipherRow.value).not.toContain(rotResult.entry.path_token);

    // Delivery audit record persisted
    const deliveryAudit = db.prepare("SELECT * FROM security_audit WHERE event = 'notification_delivery' ORDER BY id DESC LIMIT 1").get();
    expect(deliveryAudit).toBeTruthy();
    expect(JSON.parse(deliveryAudit.metadata).sent).toBe(1);

    // Old URL returns 404, new URL returns 200
    const oldVisit = await app.inject({ method: 'GET', url: `/admin/${oldToken}` });
    expect(oldVisit.statusCode).toBe(404);
    const newVisit = await app.inject({ method: 'GET', url: `/admin/${rotResult.entry.path_token}` });
    expect(newVisit.statusCode).toBe(200);

    // Simulate restart on the same DB: encrypted token decrypts cleanly without losing path!
    const app2 = buildApp({ config: { ...baseConfig, publicBaseUrl: '' }, db, logger: false });
    expect(app2.adminEntrypoint.token).toBe(rotResult.entry.path_token);

    fetchMock.mockRestore();
    await app2.close();
  });

  it('protects unified /api/ui/wallpaper with rotating paired encryption (AES-GCM & S20-HMAC), grace overlap, anti-replay, same-origin checks, and zero public API quota consumption', async () => {
    const db = createDatabase(':memory:');
    migrate(db);
    const app = buildApp({
      config: { ...baseConfig, pixabayApiKey: 'test-key', apiRatePerMinute: 2, uiKeyRotationSeconds: 120 },
      db,
      logger: false
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      hits: [
        { largeImageURL: 'https://cdn.example.test/ui1.jpg', tags: 'sky', user: 'u1', user_id: 1, pageURL: 'https://pixabay.com/u1' },
        { largeImageURL: 'https://cdn.example.test/ui2.jpg', tags: 'cloud', user: 'u2', user_id: 2, pageURL: 'https://pixabay.com/u2' }
      ]
    }), { status: 200, headers: { 'content-type': 'application/json' } }));

    const uiIp = '198.51.100.201';
    const uiHeaders = { 'x-requested-with': 'OmniWall-UI', host: 'wall.example.test', origin: 'https://wall.example.test' };

    // 1. Rejects missing header, cross-site request, and missing bind cookie
    const noHdr = await app.inject({ method: 'POST', url: '/api/ui/handshake', remoteAddress: uiIp, payload: {} });
    expect(noHdr.statusCode).toBe(403);
    const crossSite = await app.inject({
      method: 'POST',
      url: '/api/ui/handshake',
      remoteAddress: uiIp,
      headers: { ...uiHeaders, 'sec-fetch-site': 'cross-site' },
      payload: {}
    });
    expect(crossSite.statusCode).toBe(403);
    const noCookie = await app.inject({ method: 'POST', url: '/api/ui/handshake', remoteAddress: uiIp, headers: uiHeaders, payload: {} });
    expect(noCookie.statusCode).toBe(403);

    // 2. Page load issues HttpOnly SameSite=Strict bind cookie -> handshake succeeds
    const pageRes = await app.inject({ method: 'GET', url: '/', remoteAddress: uiIp, headers: { host: 'wall.example.test' } });
    expect(pageRes.statusCode).toBe(200);
    const setCookies = Array.isArray(pageRes.headers['set-cookie']) ? pageRes.headers['set-cookie'] : [pageRes.headers['set-cookie']];
    const bindRaw = setCookies.find((c) => String(c).startsWith('omniwall_ui_bind='));
    expect(bindRaw).toContain('HttpOnly');
    expect(bindRaw).toContain('SameSite=Strict');
    const bindCookie = bindRaw.split(';')[0];

    const hs1 = await app.inject({
      method: 'POST',
      url: '/api/ui/handshake',
      remoteAddress: uiIp,
      headers: { ...uiHeaders, cookie: bindCookie },
      payload: {}
    });
    expect(hs1.statusCode).toBe(200);
    const k1 = JSON.parse(hs1.body);
    expect(k1.keyId).toMatch(/^uik_/);
    const keyBuf1 = Buffer.from(k1.key, 'base64');

    // 3. AES-256-GCM encrypted request succeeds
    const envAes = encryptUiPayloadAesGcm(keyBuf1, k1.keyId, { mode: 'random', query: 'sky', source: 'pixabay', ts: Date.now(), nonce: 'nonce_aes_0001' });
    const w1 = await app.inject({
      method: 'POST',
      url: '/api/ui/wallpaper',
      remoteAddress: uiIp,
      headers: { ...uiHeaders, cookie: bindCookie },
      payload: envAes
    });
    expect(w1.statusCode).toBe(200);
    expect(JSON.parse(w1.body)).toMatchObject({ ok: true, source: 'pixabay' });

    // 4. Replay of identical encrypted envelope is rejected (403)
    const replay = await app.inject({
      method: 'POST',
      url: '/api/ui/wallpaper',
      remoteAddress: uiIp,
      headers: { ...uiHeaders, cookie: bindCookie },
      payload: envAes
    });
    expect(replay.statusCode).toBe(403);
    expect(JSON.parse(replay.body).error).toBe('ui_replay_detected');

    // 5. Pure-JS S20-HMAC fallback (plain HTTP mode) also succeeds
    const envS20 = encryptUiPayloadS20(keyBuf1, k1.keyId, { mode: 'daily', orientation: 'landscape', ts: Date.now(), nonce: 'nonce_s20_0002' });
    const w2 = await app.inject({
      method: 'POST',
      url: '/api/ui/wallpaper',
      remoteAddress: uiIp,
      headers: { ...uiHeaders, cookie: bindCookie },
      payload: envS20
    });
    expect(w2.statusCode).toBe(200);
    expect(JSON.parse(w2.body).ok).toBe(true);

    // 6. Active user during key rotation: first rotation enters 90s grace window -> STILL 200 OK with X-UI-Key-Refresh: 1!
    app.uiKeyService.rotateNow();
    const envGrace = encryptUiPayloadAesGcm(keyBuf1, k1.keyId, { mode: 'random', query: 'sky', source: 'pixabay', ts: Date.now(), nonce: 'nonce_grace_0003' });
    const wGrace = await app.inject({
      method: 'POST',
      url: '/api/ui/wallpaper',
      remoteAddress: uiIp,
      headers: { ...uiHeaders, cookie: bindCookie },
      payload: envGrace
    });
    expect(wGrace.statusCode).toBe(200);
    expect(wGrace.headers['x-ui-key-refresh']).toBe('1');
    expect(JSON.parse(wGrace.body).keyRefreshRequired).toBe(true);

    // 7. After second rotation (old key evicted past grace), returns 401 retryWithHandshake -> fresh handshake works!
    app.uiKeyService.rotateNow();
    const envStale = encryptUiPayloadAesGcm(keyBuf1, k1.keyId, { mode: 'random', query: 'sky', source: 'pixabay', ts: Date.now(), nonce: 'nonce_stale_0004' });
    const wStale = await app.inject({
      method: 'POST',
      url: '/api/ui/wallpaper',
      remoteAddress: uiIp,
      headers: { ...uiHeaders, cookie: bindCookie },
      payload: envStale
    });
    expect(wStale.statusCode).toBe(401);
    expect(JSON.parse(wStale.body)).toMatchObject({ error: 'ui_key_expired', retryWithHandshake: true });

    const hs2 = await app.inject({
      method: 'POST',
      url: '/api/ui/handshake',
      remoteAddress: uiIp,
      headers: { ...uiHeaders, cookie: bindCookie },
      payload: {}
    });
    const k2 = JSON.parse(hs2.body);
    expect(k2.keyId).not.toBe(k1.keyId);
    const envFresh = encryptUiPayloadAesGcm(Buffer.from(k2.key, 'base64'), k2.keyId, { mode: 'random', query: 'sky', source: 'pixabay', ts: Date.now(), nonce: 'nonce_fresh_0005' });
    const wFresh = await app.inject({
      method: 'POST',
      url: '/api/ui/wallpaper',
      remoteAddress: uiIp,
      headers: { ...uiHeaders, cookie: bindCookie },
      payload: envFresh
    });
    expect(wFresh.statusCode).toBe(200);

    // 8. Public API IP quota remains 0 after all UI requests!
    const quota = JSON.parse((await app.inject({ method: 'GET', url: '/api/public/quota', remoteAddress: uiIp })).body);
    expect(quota.windows.minute.used).toBe(0);
    expect(quota.windows.hour.used).toBe(0);
    expect(quota.windows.day.used).toBe(0);

    // 9. Admin validates uiKeyRotationSeconds range (60-300)
    const { cookie, csrf } = await loginAdmin(app);
    const badRot = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { settings: { uiKeyRotationSeconds: 999 } }
    });
    expect(badRot.statusCode).toBe(400);
    const okRot = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { settings: { uiKeyRotationSeconds: 60 } }
    });
    expect(okRot.statusCode).toBe(200);
    expect(app.uiKeyService.getState().rotationSeconds).toBe(60);

    fetchMock.mockRestore();
    await app.close();
  });
});
