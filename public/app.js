(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const ICONS = {
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.5"/><path d="m21 15-5-5L5 20"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 7v5c0 5 3.4 8.7 8 10 4.6-1.3 8-5 8-10V7l-8-4Z"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
    key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m11 12 9-9M17 6l3 3M14 9l2 2"/></svg>',
    sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="11" cy="18" r="2"/></svg>',
    inbox: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>'
  };

  const DEFAULT_LOGO_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="4"/><circle cx="9" cy="10" r="1.6"/><path d="M21 15.5 16.5 11 7 20"/></svg>';
  const DEFAULT_FAVICON_URL = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#0071e3"/><rect x="12" y="15" width="40" height="34" rx="8" fill="none" stroke="#fff" stroke-width="4"/><circle cx="24" cy="27" r="3.5" fill="#fff"/><path d="M52 40 41 29 19 49" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>');

  const store = {
    lang: localStorage.getItem('omniwall_lang') || ((navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en'),
    theme: localStorage.getItem('omniwall_theme') || 'light',
    pub: {
      siteName: 'OmniWall',
      siteFavicon: '',
      siteLogoUrl: '',
      siteLogoSource: 'default',
      captchaProvider: 'none',
      captchaEnabled: false,
      turnstileSiteKey: '',
      capServerUrl: '',
      capSiteKey: '',
      rateLimits: { perMinute: 30, perHour: 300, perDay: 1500 }
    },
    ambientUrl: '',
    explore: { query: 'wallpaper', source: 'random', orientation: '', current: null, history: [] },
    featured: { category: 'nature', items: [] },
    daily: { orientation: '', current: null },
    builder: { endpoint: '/api/random', query: 'nature', source: 'random', orientation: '', info: true, apiKey: '', snippetTab: 'curl', lastJson: '', lastImage: '' },
    admin: {
      authenticated: false,
      username: '',
      csrf: '',
      tab: 'overview',
      createdKey: '',
      totpEnabled: false,
      needTotp: false,
      notifySelected: 'telegram',
      cacheTab: 'pool',
      keysSubTab: 'list',
      editingKeyId: null,
      feedbackFilter: '',
      feedbackType: '',
      feedbackSearch: ''
    }
  };

  function t(key) {
    const dict = window.OMNIWALL_I18N || {};
    return (dict[store.lang] && dict[store.lang][key]) || (dict.zh && dict.zh[key]) || key;
  }

  function toast(msg, type = 'ok') {
    const root = $('#toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast(t('common.copied'), 'ok');
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        toast(t('common.copied'), 'ok');
      } catch {
        toast(t('common.copyFail'), 'err');
      }
    }
  }

  function setAmbientWallpaper(url) {
    if (!url || url === store.ambientUrl) return;
    store.ambientUrl = url;
    const img = $('#ambient-wall');
    if (!img) return;
    img.classList.remove('loaded');
    img.onload = () => img.classList.add('loaded');
    img.src = url;
  }

  function applyChrome() {
    document.documentElement.lang = store.lang === 'zh' ? 'zh-CN' : 'en';
    document.documentElement.dataset.theme = store.theme;
    const brandName = store.pub.siteName || 'OmniWall';
    document.title = brandName;
    const bn = $('#brand-name');
    const fb = $('#footer-brand');
    if (bn) bn.textContent = brandName;
    if (fb) fb.textContent = brandName;

    const logoUrl = store.pub.siteLogoUrl || '';
    const iconHref = logoUrl || DEFAULT_FAVICON_URL;
    if (store.lastFaviconHref !== iconHref) {
      store.lastFaviconHref = iconHref;
      $$('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]', document.head).forEach((el) => el.remove());
      for (const rel of ['icon', 'shortcut icon', 'apple-touch-icon']) {
        const link = document.createElement('link');
        link.rel = rel;
        link.href = iconHref;
        document.head.appendChild(link);
      }
    }
    const glyph = $('#brand-glyph');
    if (glyph) {
      if (logoUrl) {
        glyph.classList.add('has-logo');
        glyph.innerHTML = `<img src="${esc(logoUrl)}" alt="${esc(brandName)}">`;
        const imgEl = glyph.querySelector('img');
        if (imgEl) {
          imgEl.onerror = () => {
            glyph.classList.remove('has-logo');
            glyph.innerHTML = DEFAULT_LOGO_SVG;
          };
        }
      } else {
        glyph.classList.remove('has-logo');
        glyph.innerHTML = DEFAULT_LOGO_SVG;
      }
    }
    const langBtn = $('#lang-toggle');
    if (langBtn) langBtn.textContent = store.lang === 'zh' ? 'EN' : '中文';
    const themeBtn = $('#theme-toggle');
    if (themeBtn) themeBtn.innerHTML = store.theme === 'dark' ? ICONS.sun : ICONS.moon;
    $$('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    const path = location.pathname;
    $$('.nav-pill a').forEach((a) => {
      const target = a.dataset.nav;
      a.classList.toggle('active', target === '/' ? path === '/' : path === target || path.startsWith(target + '/'));
    });
  }

  function isAdminRoute(pathname = location.pathname) {
    return pathname === '/admin' || pathname.startsWith('/admin/');
  }

  function navigate(path) {
    if (path === location.pathname) return;
    history.pushState({}, '', path);
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function fetchJson(url, opts = {}) {
    const r = await fetch(url, { credentials: 'same-origin', ...opts });
    let data = {};
    try { data = await r.json(); } catch {}
    return { ok: r.ok, status: r.status, data };
  }

  function isCaptchaEnabledUi() {
    const p = String(store.pub.captchaProvider || 'none').toLowerCase();
    if (!store.pub.captchaEnabled) return false;
    if (p === 'turnstile') return Boolean(store.pub.turnstileSiteKey);
    if (p === 'cap') return Boolean(store.pub.capServerUrl && store.pub.capSiteKey);
    return false;
  }

  function mountCaptchaWidget(hostEl, { onToken, onClear } = {}) {
    if (!hostEl || !isCaptchaEnabledUi()) return { getToken: () => '', reset: () => {} };
    const mode = String(store.pub.captchaProvider || 'none').toLowerCase();
    let token = '';
    let tsWidgetId = null;

    if (mode === 'turnstile') {
      const siteKey = store.pub.turnstileSiteKey;
      hostEl.innerHTML = '';
      loadTurnstileScript().then(() => {
        if (window.turnstile && hostEl.isConnected) {
          tsWidgetId = window.turnstile.render(hostEl, {
            sitekey: siteKey,
            theme: store.theme,
            callback: (tk) => { token = tk; onToken?.(tk); },
            'expired-callback': () => { token = ''; onClear?.(); }
          });
        }
      });
      return {
        getToken: () => token,
        reset: () => {
          token = '';
          if (tsWidgetId !== null && window.turnstile) window.turnstile.reset(tsWidgetId);
        }
      };
    }

    if (mode === 'cap') {
      const base = String(store.pub.capServerUrl || '').replace(/\/$/, '');
      const siteKey = String(store.pub.capSiteKey || '').trim();
      hostEl.innerHTML = `<cap-widget data-cap-api-endpoint="${esc(`${base}/${encodeURIComponent(siteKey)}/`)}"></cap-widget>`;
      const widget = hostEl.querySelector('cap-widget');
      loadCapWidgetScript(base).then(() => {
        if (widget && widget.isConnected) {
          widget.addEventListener('solve', (ev) => {
            token = ev?.detail?.token || '';
            if (token) onToken?.(token);
          });
          widget.addEventListener('error', () => { token = ''; onClear?.(); });
        }
      });
      return {
        getToken: () => token || widget?.token || hostEl.querySelector('input[name="cap-token"]')?.value || '',
        reset: () => { token = ''; widget?.reset?.(); }
      };
    }

    return { getToken: () => '', reset: () => {} };
  }

  function promptCaptchaModal() {
    if (!isCaptchaEnabledUi()) return Promise.resolve('');
    return new Promise((resolve, reject) => {
      const overlay = document.createElement('div');
      overlay.className = 'modal-backdrop';
      overlay.innerHTML = `
        <div class="lg-panel modal-card stack">
          <div>
            <strong>${esc(t('admin.captcha.modalTitle'))}</strong>
            <p class="section-sub mt-8">${esc(t('admin.captcha.modalDesc'))}</p>
          </div>
          <div class="captcha-host" id="modal-cap-host"></div>
          <div class="row">
            <button type="button" class="btn btn-glass btn-sm" id="modal-cap-cancel">${esc(t('admin.captcha.cancel'))}</button>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);
      const cleanup = () => overlay.remove();
      const cancel = () => { cleanup(); reject(new Error(t('admin.captcha.cancelled'))); };
      overlay.addEventListener('click', (e) => { if (e.target === overlay) cancel(); });
      overlay.querySelector('#modal-cap-cancel')?.addEventListener('click', cancel);
      mountCaptchaWidget(overlay.querySelector('#modal-cap-host'), {
        onToken: (tk) => {
          setTimeout(() => { cleanup(); resolve(tk); }, 180);
        }
      });
    });
  }

  async function adminApi(path, opts = {}) {
    const method = opts.method || 'GET';
    let captchaToken = opts.captchaToken || '';
    if (opts.requireCaptcha && isCaptchaEnabledUi() && !captchaToken) {
      captchaToken = await promptCaptchaModal();
    }
    const headers = {
      Accept: 'application/json',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(method !== 'GET' && store.admin.csrf ? { 'x-csrf-token': store.admin.csrf } : {}),
      ...(captchaToken ? { 'x-captcha-token': captchaToken } : {})
    };
    const { ok, status, data } = await fetchJson(path, { ...opts, method, headers });
    if (status === 401) {
      store.admin.authenticated = false;
      store.admin.csrf = '';
      renderAdmin();
      throw new Error(t('admin.sessionExpired'));
    }
    if (!ok) throw new Error(data.message || data.error || `HTTP ${status}`);
    return data;
  }

  /* ===================== PAGE: HOME ===================== */
  function renderHome(view) {
    view.innerHTML = `
      <section class="hero-grid">
        <div class="hero-copy">
          <div class="status-chip">
            <span class="dot" id="health-dot"></span>
            <span id="health-text">${esc(t('home.badge'))}</span>
          </div>
          <h1>${esc(t('home.title1'))}<br><span>${esc(t('home.title2'))}</span></h1>
          <p class="hero-lede">${esc(t('home.lede'))}</p>
          <div class="hero-actions">
            <a class="btn btn-primary" href="/explore" data-nav="/explore">${esc(t('home.ctaExplore'))}</a>
            <a class="btn btn-glass" href="/url-builder" data-nav="/url-builder">${esc(t('home.ctaBuilder'))}</a>
            <a class="btn btn-glass" href="/docs" data-nav="/docs">${esc(t('home.ctaDocs'))}</a>
          </div>
        </div>
        <div class="lg-panel stage-card">
          <div class="stage-frame" id="home-stage">
            <div class="skeleton">${esc(t('common.loading'))}</div>
          </div>
          <div class="stage-bar">
            <div class="stage-meta" id="home-meta">
              <strong>${esc(t('home.previewTitle'))}</strong>
              <span>/api/random?info=true</span>
            </div>
            <button type="button" class="btn btn-glass btn-sm" id="home-shuffle">${esc(t('common.refresh'))}</button>
          </div>
        </div>
      </section>

      <section class="bento-grid">
        <article class="lg-card interactive bento-card">
          <span class="badge badge-blue">/api/random</span>
          <h3>${esc(t('home.f1Title'))}</h3>
          <p>${esc(t('home.f1Desc'))}</p>
          <a class="link-arrow" href="/explore" data-nav="/explore">${esc(t('home.f1Link'))}</a>
        </article>
        <article class="lg-card interactive bento-card">
          <span class="badge badge-ok">/api/daily</span>
          <h3>${esc(t('home.f2Title'))}</h3>
          <p>${esc(t('home.f2Desc'))}</p>
          <a class="link-arrow" href="/daily" data-nav="/daily">${esc(t('home.f2Link'))}</a>
        </article>
        <article class="lg-card interactive bento-card">
          <span class="badge">Playground</span>
          <h3>${esc(t('home.f3Title'))}</h3>
          <p>${esc(t('home.f3Desc'))}</p>
          <a class="link-arrow" href="/url-builder" data-nav="/url-builder">${esc(t('home.f3Link'))}</a>
        </article>
        <article class="lg-card interactive bento-card">
          <span class="badge">Security</span>
          <h3>${esc(t('home.f4Title'))}</h3>
          <p>${esc(t('home.f4Desc'))}</p>
          <a class="link-arrow" href="/feedback" data-nav="/feedback">${esc(t('home.f4Link'))}</a>
        </article>
      </section>
    `;

    const loadHero = async () => {
      const stage = $('#home-stage');
      const meta = $('#home-meta');
      if (!stage) return;
      stage.innerHTML = `<div class="skeleton">${esc(t('common.loading'))}</div>`;
      const { ok, data } = await window.OmniWallUiApi.fetchWallpaper({ mode: 'random', query: 'wallpaper', source: 'random' });
      if (!ok || !data.url) {
        stage.innerHTML = `<div class="skeleton">${esc(t('common.noImage'))}</div>`;
        return;
      }
      setAmbientWallpaper(data.url);
      stage.innerHTML = `<img src="${esc(data.url)}" alt="${esc(data.title || 'Wallpaper')}">`;
      if (meta) {
        meta.innerHTML = `<strong>${esc(data.title || t('home.previewTitle'))}</strong><span>${esc(data.source || '')} · ${esc(data.author || '')}</span>`;
      }
    };

    $('#home-shuffle')?.addEventListener('click', () => loadHero());
    loadHero();

    fetchJson('/healthz').then(({ ok }) => {
      const dot = $('#health-dot');
      const txt = $('#health-text');
      if (dot && !ok) dot.classList.add('err');
      if (txt) txt.textContent = `${ok ? t('common.serviceOnline') : t('common.serviceOffline')} · ${t('home.badge')}`;
    });
  }

  /* ===================== PAGE: EXPLORE ===================== */
  function renderExplore(view) {
    const st = store.explore;
    view.innerHTML = `
      <div class="page-head">
        <div>
          <h1>${esc(t('explore.title'))}</h1>
          <p>${esc(t('explore.desc'))}</p>
        </div>
      </div>

      <form class="lg-panel filter-bar" id="explore-form">
        <div class="field">
          <label for="ex-query">${esc(t('explore.query'))}</label>
          <input class="input" id="ex-query" name="query" value="${esc(st.query)}" placeholder="${esc(t('explore.queryPlaceholder'))}">
        </div>
        <div class="field">
          <label for="ex-source">${esc(t('explore.source'))}</label>
          <select class="select" id="ex-source" name="source">
            <option value="random" ${st.source === 'random' ? 'selected' : ''}>${esc(t('common.random'))}</option>
            <option value="pixabay" ${st.source === 'pixabay' ? 'selected' : ''}>Pixabay</option>
            <option value="unsplash" ${st.source === 'unsplash' ? 'selected' : ''}>Unsplash</option>
            <option value="pexels" ${st.source === 'pexels' ? 'selected' : ''}>Pexels</option>
            <option value="bing" ${st.source === 'bing' ? 'selected' : ''}>Bing</option>
          </select>
        </div>
        <div class="field">
          <label for="ex-ori">${esc(t('explore.orientation'))}</label>
          <select class="select" id="ex-ori" name="orientation">
            <option value="" ${st.orientation === '' ? 'selected' : ''}>${esc(t('common.all'))}</option>
            <option value="landscape" ${st.orientation === 'landscape' ? 'selected' : ''}>${esc(t('common.landscape'))}</option>
            <option value="portrait" ${st.orientation === 'portrait' ? 'selected' : ''}>${esc(t('common.portrait'))}</option>
          </select>
        </div>
        <button type="submit" class="btn btn-primary">${esc(t('explore.fetch'))}</button>
      </form>

      <div class="lg-panel stage-card">
        <div class="stage-frame wide" id="explore-stage">
          <div class="skeleton">${esc(t('common.loading'))}</div>
        </div>
        <div class="stage-bar">
          <div class="stage-meta" id="explore-meta"><strong>—</strong><span>—</span></div>
          <div class="row">
            <button type="button" class="btn btn-glass btn-sm" id="ex-copy-img">${esc(t('common.copyLink'))}</button>
            <button type="button" class="btn btn-glass btn-sm" id="ex-copy-api">${esc(t('explore.copyApi'))}</button>
            <a class="btn btn-primary btn-sm" id="ex-open" href="#" target="_blank" rel="noopener noreferrer">${esc(t('common.openOriginal'))}</a>
          </div>
        </div>
      </div>

      <section class="lg-panel mt-12 ${st.history.length ? '' : 'hidden'}" id="ex-history-wrap">
        <div class="row">
          <strong>${esc(t('explore.history'))}</strong>
          <span class="badge" id="ex-history-count">${st.history.length}</span>
        </div>
        <div class="history-strip" id="ex-history"></div>
      </section>
    `;

    const buildUrl = (info = false) => {
      const u = new URL('/api/random', location.origin);
      if (st.query) u.searchParams.set('query', st.query);
      if (st.source && st.source !== 'random') u.searchParams.set('source', st.source);
      if (st.orientation) u.searchParams.set('orientation', st.orientation);
      if (info) u.searchParams.set('info', 'true');
      return u.toString();
    };

    const drawCurrent = (img) => {
      const stage = $('#explore-stage');
      const meta = $('#explore-meta');
      const open = $('#ex-open');
      if (!stage) return;
      if (!img) {
        stage.innerHTML = `<div class="skeleton">${esc(t('common.noImage'))}</div>`;
        return;
      }
      setAmbientWallpaper(img.url);
      stage.innerHTML = `<img src="${esc(img.url)}" alt="${esc(img.title || 'Wallpaper')}">`;
      if (meta) {
        const badge = img.cached ? t('common.cached') : t('common.fresh');
        meta.innerHTML = `<strong>${esc(img.title || 'Wallpaper')}</strong><span>${esc(img.source)} · ${esc(img.author || '')} · ${esc(badge)}</span>`;
      }
      if (open) open.href = img.source_url || img.url;
    };

    const drawHistory = () => {
      const wrap = $('#ex-history-wrap');
      const grid = $('#ex-history');
      const count = $('#ex-history-count');
      if (!wrap || !grid) return;
      wrap.classList.toggle('hidden', !st.history.length);
      if (count) count.textContent = String(st.history.length);
      grid.innerHTML = st.history.map((item, idx) => `<button type="button" class="history-btn" data-hidx="${idx}" title="${esc(item.title || '')}"><img src="${esc(item.url)}" alt=""></button>`).join('');
    };

    const runFetch = async () => {
      const stage = $('#explore-stage');
      if (stage) stage.innerHTML = `<div class="skeleton">${esc(t('common.loading'))}</div>`;
      const { ok, data } = await window.OmniWallUiApi.fetchWallpaper({
        mode: 'random',
        query: st.query || 'wallpaper',
        source: st.source || 'random',
        orientation: st.orientation || ''
      });
      if (!ok || !data.url) {
        drawCurrent(null);
        toast(data.error || t('common.noImage'), 'err');
        return;
      }
      st.current = data;
      if (!st.history.some((x) => x.url === data.url)) {
        st.history.unshift(data);
        if (st.history.length > 12) st.history.pop();
      }
      drawCurrent(data);
      drawHistory();
    };

    $('#explore-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      st.query = String(f.get('query') || 'wallpaper').trim();
      st.source = String(f.get('source') || 'random');
      st.orientation = String(f.get('orientation') || '');
      runFetch();
    });
    $('#ex-copy-img')?.addEventListener('click', () => st.current?.url && copyText(st.current.url));
    $('#ex-copy-api')?.addEventListener('click', () => copyText(buildUrl(false)));
    $('#ex-history')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-hidx]');
      if (!btn) return;
      const item = st.history[Number(btn.dataset.hidx)];
      if (item) { st.current = item; drawCurrent(item); }
    });

    if (st.current) { drawCurrent(st.current); drawHistory(); } else runFetch();
  }

  /* ===================== PAGE: FEATURED ===================== */
  function renderFeatured(view) {
    const categories = ['nature', 'minimal', 'architecture', 'ocean', 'night', 'abstract'];
    const st = store.featured;
    view.innerHTML = `
      <div class="page-head">
        <div>
          <h1>${esc(t('featured.title'))}</h1>
          <p>${esc(t('featured.desc'))}</p>
        </div>
        <button type="button" class="btn btn-primary" id="feat-refresh">${esc(t('featured.refreshAll'))}</button>
      </div>
      <div class="segmented" id="feat-chips">
        ${categories.map((c) => `<button type="button" class="seg-btn ${st.category === c ? 'active' : ''}" data-cat="${c}">${esc(t(`featured.cat.${c}`))}</button>`).join('')}
      </div>
      <div class="gallery-grid" id="feat-grid"></div>
    `;

    const loadGrid = async () => {
      const grid = $('#feat-grid');
      if (!grid) return;
      grid.innerHTML = Array.from({ length: 6 }, () => `<article class="lg-card gallery-card"><div class="gallery-thumb"><div class="skeleton">${esc(t('common.loading'))}</div></div></article>`).join('');
      const results = [];
      const seen = new Set();
      for (let i = 0; i < 6; i++) {
        const { ok, data } = await window.OmniWallUiApi.fetchWallpaper({
          mode: 'random',
          query: st.category,
          source: 'random'
        });
        if (ok && data.url && !seen.has(data.url)) {
          seen.add(data.url);
          results.push(data);
        }
      }
      st.items = results;
      if (!results.length) {
        grid.innerHTML = `<div class="lg-panel">${esc(t('common.noImage'))}</div>`;
        return;
      }
      setAmbientWallpaper(results[0].url);
      grid.innerHTML = results.map((item, idx) => `
        <article class="lg-card interactive gallery-card">
          <div class="gallery-thumb"><img src="${esc(item.url)}" alt="${esc(item.title || st.category)}" loading="lazy"></div>
          <div class="gallery-foot">
            <span class="gallery-title">${esc(item.author || item.source)}</span>
            <div class="row">
              <button type="button" class="btn btn-glass btn-sm" data-fcopy="${idx}">${esc(t('common.copy'))}</button>
              <a class="btn btn-glass btn-sm" href="${esc(item.source_url || item.url)}" target="_blank" rel="noopener noreferrer">↗</a>
            </div>
          </div>
        </article>
      `).join('');
    };

    $('#feat-chips')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-cat]');
      if (!chip) return;
      st.category = chip.dataset.cat;
      $$('#feat-chips .seg-btn').forEach((el) => el.classList.toggle('active', el.dataset.cat === st.category));
      loadGrid(false);
    });
    $('#feat-refresh')?.addEventListener('click', () => loadGrid(true));
    $('#feat-grid')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-fcopy]');
      if (!btn) return;
      const item = st.items[Number(btn.dataset.fcopy)];
      if (item?.url) copyText(item.url);
    });
    loadGrid(false);
  }

  /* ===================== PAGE: DAILY ===================== */
  function renderDaily(view) {
    const st = store.daily;
    const todayStr = new Date().toISOString().slice(0, 10);
    view.innerHTML = `
      <div class="page-head">
        <div>
          <span class="badge badge-ok">${esc(t('daily.today'))} · ${todayStr}</span>
          <h1>${esc(t('daily.title'))}</h1>
          <p>${esc(t('daily.desc'))}</p>
        </div>
        <div class="segmented" id="daily-ori">
          <button type="button" class="seg-btn ${st.orientation === '' ? 'active' : ''}" data-ori="">${esc(t('common.all'))}</button>
          <button type="button" class="seg-btn ${st.orientation === 'landscape' ? 'active' : ''}" data-ori="landscape">${esc(t('common.landscape'))}</button>
          <button type="button" class="seg-btn ${st.orientation === 'portrait' ? 'active' : ''}" data-ori="portrait">${esc(t('common.portrait'))}</button>
        </div>
      </div>

      <div class="lg-panel stage-card">
        <div class="stage-frame wide" id="daily-stage"><div class="skeleton">${esc(t('common.loading'))}</div></div>
        <div class="stage-bar">
          <div class="stage-meta" id="daily-meta"><strong>${todayStr}</strong><span>—</span></div>
          <div class="row">
            <button type="button" class="btn btn-glass btn-sm" id="daily-copy-img">${esc(t('common.copyLink'))}</button>
            <button type="button" class="btn btn-glass btn-sm" id="daily-copy-api">${esc(t('daily.copyDirect'))}</button>
            <a class="btn btn-primary btn-sm" id="daily-open" href="#" target="_blank" rel="noopener noreferrer">${esc(t('common.openOriginal'))}</a>
          </div>
        </div>
      </div>
    `;

    const loadDaily = async () => {
      const stage = $('#daily-stage');
      const meta = $('#daily-meta');
      const open = $('#daily-open');
      if (stage) stage.innerHTML = `<div class="skeleton">${esc(t('common.loading'))}</div>`;
      const { ok, data } = await window.OmniWallUiApi.fetchWallpaper({
        mode: 'daily',
        orientation: st.orientation || ''
      });
      if (!ok || !data.url) {
        if (stage) stage.innerHTML = `<div class="skeleton">${esc(t('common.noImage'))}</div>`;
        return;
      }
      st.current = data;
      setAmbientWallpaper(data.url);
      if (stage) stage.innerHTML = `<img src="${esc(data.url)}" alt="${esc(data.title || 'Daily wallpaper')}">`;
      if (meta) meta.innerHTML = `<strong>${esc(data.title || t('daily.title'))}</strong><span>${esc(data.source)} · ${esc(data.author || '')} · ${todayStr}</span>`;
      if (open) open.href = data.source_url || data.url;
    };

    $('#daily-ori')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ori]');
      if (!btn) return;
      st.orientation = btn.dataset.ori;
      $$('#daily-ori .seg-btn').forEach((el) => el.classList.toggle('active', el.dataset.ori === st.orientation));
      loadDaily();
    });
    $('#daily-copy-img')?.addEventListener('click', () => st.current?.url && copyText(st.current.url));
    $('#daily-copy-api')?.addEventListener('click', () => copyText(`${location.origin}/api/daily${st.orientation ? `?orientation=${encodeURIComponent(st.orientation)}` : ''}`));
    loadDaily();
  }

  /* ===================== PAGE: URL BUILDER ===================== */
  function renderBuilder(view) {
    const st = store.builder;
    view.innerHTML = `
      <div class="page-head">
        <div>
          <h1>${esc(t('builder.title'))}</h1>
          <p>${esc(t('builder.desc'))}</p>
        </div>
      </div>

      <div class="split-grid">
        <form class="lg-panel stack" id="builder-form">
          <div class="field">
            <label for="b-ep">${esc(t('builder.endpoint'))}</label>
            <select class="select" id="b-ep" name="endpoint">
              <option value="/api/random" ${st.endpoint === '/api/random' ? 'selected' : ''}>/api/random</option>
              <option value="/api/daily" ${st.endpoint === '/api/daily' ? 'selected' : ''}>/api/daily</option>
            </select>
          </div>
          <div class="field">
            <label for="b-query">${esc(t('explore.query'))}</label>
            <input class="input" id="b-query" name="query" value="${esc(st.query)}" placeholder="${esc(t('explore.queryPlaceholder'))}">
          </div>
          <div class="grid-2">
            <div class="field">
              <label for="b-source">${esc(t('explore.source'))}</label>
              <select class="select" id="b-source" name="source">
                <option value="random" ${st.source === 'random' ? 'selected' : ''}>${esc(t('common.random'))}</option>
                <option value="pixabay" ${st.source === 'pixabay' ? 'selected' : ''}>Pixabay</option>
                <option value="unsplash" ${st.source === 'unsplash' ? 'selected' : ''}>Unsplash</option>
                <option value="pexels" ${st.source === 'pexels' ? 'selected' : ''}>Pexels</option>
                <option value="bing" ${st.source === 'bing' ? 'selected' : ''}>Bing</option>
              </select>
            </div>
            <div class="field">
              <label for="b-ori">${esc(t('explore.orientation'))}</label>
              <select class="select" id="b-ori" name="orientation">
                <option value="" ${st.orientation === '' ? 'selected' : ''}>${esc(t('common.all'))}</option>
                <option value="landscape" ${st.orientation === 'landscape' ? 'selected' : ''}>${esc(t('common.landscape'))}</option>
                <option value="portrait" ${st.orientation === 'portrait' ? 'selected' : ''}>${esc(t('common.portrait'))}</option>
              </select>
            </div>
          </div>
          <div class="row">
            <label class="ios-switch"><input type="checkbox" name="info" ${st.info ? 'checked' : ''}><span>${esc(t('builder.info'))}</span></label>
          </div>
          <div class="field">
            <label for="b-key">${esc(t('builder.apiKey'))}</label>
            <input class="input" id="b-key" name="apiKey" value="${esc(st.apiKey)}" placeholder="${esc(t('builder.apiKeyPlaceholder'))}" autocomplete="off">
          </div>
        </form>

        <div class="stack">
          <div class="lg-panel stack">
            <div class="row-between">
              <strong>${esc(t('builder.generated'))}</strong>
              <div class="row">
                <button type="button" class="btn btn-glass btn-sm" id="b-copy-url">${esc(t('common.copy'))}</button>
                <button type="button" class="btn btn-primary btn-sm" id="b-test">${esc(t('builder.testBtn'))}</button>
              </div>
            </div>
            ${isCaptchaEnabledUi() ? `
              <div class="field">
                <label>${esc(t('feedback.captcha'))} (${esc(store.pub.captchaProvider === 'turnstile' ? 'Cloudflare Turnstile' : 'CAP')})</label>
                <div class="captcha-host" id="builder-cap-host"></div>
              </div>
            ` : ''}
            <div class="code-box" id="b-url-out"></div>
            <div class="segmented" id="b-snip-tabs">
              <button type="button" class="seg-btn ${st.snippetTab === 'curl' ? 'active' : ''}" data-snip="curl">cURL</button>
              <button type="button" class="seg-btn ${st.snippetTab === 'js' ? 'active' : ''}" data-snip="js">Fetch JS</button>
              <button type="button" class="seg-btn ${st.snippetTab === 'html' ? 'active' : ''}" data-snip="html">HTML</button>
              <button type="button" class="seg-btn ${st.snippetTab === 'md' ? 'active' : ''}" data-snip="md">Markdown</button>
            </div>
            <div class="code-box" id="b-snip-out"></div>
            <div class="row"><button type="button" class="btn btn-glass btn-sm" id="b-copy-snip">${esc(t('common.copy'))}</button></div>
          </div>

          <div class="lg-panel stack ${st.lastJson ? '' : 'hidden'}" id="b-res-panel">
            <strong>${esc(t('builder.response'))}</strong>
            <div class="stage-frame ${st.lastImage ? '' : 'hidden'}" id="b-res-img"></div>
            <div class="code-box" id="b-res-json"></div>
          </div>
        </div>
      </div>
    `;

    const makeUrl = (forceInfo = null) => {
      const u = new URL(st.endpoint, location.origin);
      if (st.endpoint === '/api/random' && st.query) u.searchParams.set('query', st.query);
      if (st.endpoint === '/api/random' && st.source && st.source !== 'random') u.searchParams.set('source', st.source);
      if (st.orientation) u.searchParams.set('orientation', st.orientation);
      if (forceInfo === null ? st.info : forceInfo) u.searchParams.set('info', 'true');
      return u.toString();
    };

    const makeSnippet = () => {
      const url = makeUrl();
      const imgUrl = makeUrl(false);
      if (st.snippetTab === 'curl') return st.apiKey ? `curl -H "X-API-Key: ${st.apiKey}" \\\n  "${url}"` : `curl "${url}"`;
      if (st.snippetTab === 'js') {
        const hdr = st.apiKey ? `, {\n  headers: { 'X-API-Key': '${st.apiKey}' }\n}` : '';
        return `const res = await fetch('${url}'${hdr});\nconst data = await res.json();`;
      }
      if (st.snippetTab === 'html') return `<img src="${imgUrl}" alt="Wallpaper" loading="lazy" />`;
      return `![Wallpaper](${imgUrl})`;
    };

    const sync = () => {
      const uo = $('#b-url-out');
      const so = $('#b-snip-out');
      if (uo) uo.textContent = makeUrl();
      if (so) so.textContent = makeSnippet();
    };

    const readForm = () => {
      const form = $('#builder-form');
      if (!form) return;
      const f = new FormData(form);
      st.endpoint = String(f.get('endpoint') || '/api/random');
      st.query = String(f.get('query') || '').trim();
      st.source = String(f.get('source') || 'random');
      st.orientation = String(f.get('orientation') || '');
      st.info = Boolean(f.get('info'));
      st.apiKey = String(f.get('apiKey') || '').trim();
      sync();
    };

    $('#builder-form')?.addEventListener('input', readForm);
    $('#builder-form')?.addEventListener('change', readForm);
    $('#b-snip-tabs')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-snip]');
      if (!btn) return;
      st.snippetTab = btn.dataset.snip;
      $$('#b-snip-tabs .seg-btn').forEach((el) => el.classList.toggle('active', el.dataset.snip === st.snippetTab));
      sync();
    });
    const builderCaptcha = mountCaptchaWidget($('#builder-cap-host'));

    $('#b-copy-url')?.addEventListener('click', () => copyText(makeUrl()));
    $('#b-copy-snip')?.addEventListener('click', () => copyText(makeSnippet()));
    $('#b-test')?.addEventListener('click', async () => {
      const capTok = builderCaptcha.getToken();
      if (isCaptchaEnabledUi() && !capTok) {
        toast(t('feedback.captchaMissing'), 'err');
        return;
      }
      const btn = $('#b-test');
      if (btn) { btn.disabled = true; btn.textContent = t('builder.testing'); }
      try {
        const headers = {
          'Content-Type': 'application/json',
          ...(st.apiKey ? { 'X-API-Key': st.apiKey } : {}),
          ...(capTok ? { 'x-captcha-token': capTok } : {})
        };
        const { ok, data } = await fetchJson('/api/builder/test', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            endpoint: st.endpoint,
            query: st.query,
            source: st.source,
            orientation: st.orientation
          })
        });
        st.lastJson = JSON.stringify(data, null, 2);
        st.lastImage = ok && data.url ? data.url : '';
        $('#b-res-panel')?.classList.remove('hidden');
        const imgBox = $('#b-res-img');
        if (imgBox) {
          imgBox.classList.toggle('hidden', !st.lastImage);
          if (st.lastImage) imgBox.innerHTML = `<img src="${esc(st.lastImage)}" alt="Preview">`;
        }
        const jb = $('#b-res-json');
        if (jb) jb.textContent = st.lastJson;
        if (!ok) toast(data.error || 'Request failed', 'err');
      } finally {
        builderCaptcha.reset();
        if (btn) { btn.disabled = false; btn.textContent = t('builder.testBtn'); }
      }
    });
    sync();
  }

  function renderMonitorCardsHtml(list) {
    const SLOTS = 24;
    return (list || []).map((m) => {
      const cls = !m.configured ? '' : m.reachable === true ? 'badge-ok' : m.reachable === false ? 'badge-err' : '';
      const dotCls = !m.configured ? 'off' : m.reachable === true ? '' : m.reachable === false ? 'err' : 'off';
      const label = !m.configured
        ? t('admin.monitor.unset')
        : m.reachable === true
          ? `${t('admin.monitor.ok')} (${m.statusCode} · ${m.latencyMs}ms)`
          : m.reachable === false
            ? `${t('admin.monitor.fail')} (${m.error || m.statusCode || 'error'})`
            : t('docs.monitorNoData');
      const hist = Array.isArray(m.history) ? m.history.slice(-SLOTS) : [];
      const pad = Math.max(0, SLOTS - hist.length);
      const bars = [];
      for (let i = 0; i < pad; i++) bars.push('<span class="uptime-tick empty"></span>');
      for (const h of hist) {
        const tip = `${h.checkedAt || ''} · ${h.reachable ? `OK ${h.statusCode || 200} (${h.latencyMs ?? 0}ms)` : `FAIL ${h.error || h.statusCode || ''}`}`;
        bars.push(`<span class="uptime-tick ${h.reachable ? 'ok' : 'err'}" title="${esc(tip)}"></span>`);
      }
      const uptimeText = m.uptimePercent !== null && m.uptimePercent !== undefined ? `${m.uptimePercent}%` : '—';
      const avgText = m.avgLatencyMs !== null && m.avgLatencyMs !== undefined ? `${m.avgLatencyMs}ms` : '—';
      return `
        <div class="monitor-card">
          <div class="monitor-card-top">
            <div class="row">
              <span class="dot ${dotCls}"></span>
              <strong>${esc(m.source.toUpperCase())}</strong>
            </div>
            <span class="badge ${cls}">${esc(label)}</span>
          </div>
          <div class="uptime-strip" aria-label="${esc(m.source)} uptime">${bars.join('')}</div>
          <div class="monitor-stats-row">
            <span>${esc(t('docs.monitorUptime'))}: <strong>${esc(uptimeText)}</strong></span>
            <span>${esc(t('docs.monitorAvg'))}: <strong>${esc(avgText)}</strong></span>
            <span>${esc(t('docs.monitorChecks'))}: <strong>${m.okChecks || 0}/${m.totalChecks || 0}</strong></span>
          </div>
        </div>
      `;
    }).join('');
  }

  /* ===================== PAGE: DOCS (API REFERENCE + LIVE MONITOR + QUOTA + KEY APPLY) ===================== */
  function renderDocs(view) {
    const base = location.origin;
    const rl = store.pub.rateLimits || { perMinute: 30, perHour: 300, perDay: 1500 };
    const sampleJson = JSON.stringify({
      ok: true,
      url: 'https://pixabay.com/get/..._1280.jpg',
      source: 'pixabay',
      title: 'mountain, lake, sunrise, landscape',
      author: 'Alexas_Fotos',
      author_url: 'https://pixabay.com/users/Alexas_Fotos-686414/',
      source_url: 'https://pixabay.com/photos/...',
      cached: true
    }, null, 2);

    const loadMyKeyApps = () => {
      try {
        const arr = JSON.parse(localStorage.getItem('omniwall_my_key_apps') || '[]');
        return Array.isArray(arr) ? arr.slice(0, 6) : [];
      } catch { return []; }
    };
    const saveMyKeyApp = (entry) => {
      const list = loadMyKeyApps().filter((x) => x.code !== entry.code);
      list.unshift(entry);
      try { localStorage.setItem('omniwall_my_key_apps', JSON.stringify(list.slice(0, 6))); } catch {}
    };
    const renderRecentKeyApps = () => {
      const list = loadMyKeyApps();
      if (!list.length) return '';
      return `
        <div class="stack">
          <small class="muted">${esc(t('docs.applyMyRecent'))}</small>
          <div class="row">
            ${list.map((it) => `<button type="button" class="btn btn-glass btn-sm" data-app-pick="${esc(it.code)}">${esc(it.code)} · ${esc((it.name || '').slice(0, 14))}</button>`).join('')}
          </div>
        </div>
      `;
    };

    const formatDuration = (sec) => {
      const s = Math.max(0, Number(sec) || 0);
      if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
      if (s >= 60) return `${Math.floor(s / 60)}m ${s % 60}s`;
      return `${s}s`;
    };

    const renderCompareRows = (limits, keyCeil) => {
      const min = Math.max(1, Number(limits.perMinute || 30));
      const hr = Math.max(1, Number(limits.perHour || 300));
      const day = Math.max(1, Number(limits.perDay || 1500));
      const lowHours = Math.min(24, Number((day / 60).toFixed(1)));
      const midMinsHour = Math.min(60, Math.floor(hr / 5));
      const midHoursDay = Math.min(24, Number((day / 300).toFixed(1)));
      const isZh = store.lang === 'zh';
      return `
        <tr>
          <td><strong>${esc(t('docs.cmp.rate'))}</strong></td>
          <td>${min} / min · ${hr} / h · ${day} / day</td>
          <td><span class="badge badge-ok">${isZh ? `近乎无限制（默认防洪上限 ${keyCeil}/分）` : `Near-unlimited (${keyCeil}/min anti-flood ceiling)`}</span></td>
        </tr>
        <tr>
          <td><strong>${esc(t('docs.cmp.lowPace'))}</strong></td>
          <td>${isZh ? `每小时不限断，每天可持续约 ${lowHours} 小时（共 ${day} 次）` : `Continuous ~${lowHours} hrs/day (${day} reqs/day)`}</td>
          <td>${isZh ? '24 小时全天候稳定调用' : '24/7 uninterrupted'}</td>
        </tr>
        <tr>
          <td><strong>${esc(t('docs.cmp.midPace'))}</strong></td>
          <td>${isZh ? `连续约 ${midMinsHour} 分钟触发小时限速；每天约可用 ${midHoursDay} 小时` : `Hits hourly cap after ~${midMinsHour} min; ~${midHoursDay} hrs/day total`}</td>
          <td>${isZh ? '24 小时全天候稳定调用' : '24/7 uninterrupted'}</td>
        </tr>
        <tr>
          <td><strong>${esc(t('docs.cmp.burst'))}</strong></td>
          <td>${isZh ? `1 分钟超过 ${min} 次即返回 429` : `429 after ${min} req/min`}</td>
          <td>${isZh ? `轻松承载每秒多次并发（最高 ${keyCeil}/分）` : `Handles high concurrency (up to ${keyCeil}/min)`}</td>
        </tr>
        <tr>
          <td><strong>${esc(t('docs.cmp.cache'))}</strong></td>
          <td colspan="2"><span class="badge badge-blue">${esc(t('docs.cmp.cacheVal'))}</span></td>
        </tr>
        <tr>
          <td><strong>${esc(t('docs.cmp.scope'))}</strong></td>
          <td>${esc(t('docs.cmp.scopeAnon'))}</td>
          <td>${esc(t('docs.cmp.scopeKey'))}</td>
        </tr>
      `;
    };

    view.innerHTML = `
      <div class="page-head">
        <div>
          <h1>${esc(t('docs.title'))}</h1>
          <p>${esc(t('docs.desc'))}</p>
        </div>
        <span class="badge badge-blue">Base URL: ${esc(base)}</span>
      </div>

      <div class="stack-lg">
        <!-- LIVE SOURCE CONNECTIVITY MONITOR (PUBLIC) -->
        <section class="lg-panel stack">
          <div class="row-between">
            <div>
              <strong>${esc(t('docs.monitorTitle'))}</strong>
              <p class="section-sub mt-8">${esc(t('docs.monitorDesc'))}</p>
            </div>
            <div class="row">
              <span class="badge" id="docs-mon-meta">${esc(t('common.loading'))}</span>
              <button type="button" class="btn btn-glass btn-sm" id="docs-mon-refresh">${esc(t('common.reload'))}</button>
            </div>
          </div>
          <div class="monitor-grid" id="docs-mon-grid">
            <div class="muted">${esc(t('common.loading'))}</div>
          </div>
        </section>

        <!-- CURRENT IP LIVE QUOTA & TIER COMPARISON TABLE -->
        <section class="lg-panel stack-lg">
          <div class="row-between">
            <div>
              <strong>${esc(t('docs.quotaTitle'))}</strong>
              <p class="section-sub mt-8">${esc(t('docs.quotaDesc'))}</p>
            </div>
            <div class="row">
              <span class="badge badge-blue" id="docs-quota-ip">${esc(t('docs.quotaYourIp'))}: …</span>
              <button type="button" class="btn btn-glass btn-sm" id="docs-quota-refresh">${esc(t('common.reload'))}</button>
            </div>
          </div>
          <div class="quota-grid" id="docs-quota-grid">
            <div class="muted">${esc(t('common.loading'))}</div>
          </div>
          <div class="stack">
            <strong>${esc(t('docs.compareTitle'))}</strong>
            <div class="table-wrap">
              <table class="glass-table">
                <thead>
                  <tr>
                    <th>${esc(t('docs.compareColItem'))}</th>
                    <th>${esc(t('docs.compareColAnon'))}</th>
                    <th>${esc(t('docs.compareColKey'))}</th>
                  </tr>
                </thead>
                <tbody id="docs-compare-body">
                  ${renderCompareRows(rl, 600)}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <!-- SELF-SERVICE API KEY APPLICATION & CLAIM CENTER -->
        <section class="lg-panel stack-lg" id="docs-apply-section">
          <div>
            <strong>${esc(t('docs.applyTitle'))}</strong>
            <p class="section-sub mt-8">${esc(t('docs.applyDesc'))}</p>
          </div>
          <div class="callout">${esc(t('docs.applyCacheNote'))}</div>
          <div class="fb-layout">
            <form class="provider-card" id="key-apply-form">
              <div class="callout ok hidden stack" id="key-apply-receipt">
                <strong>${esc(t('docs.applyReceiptTitle'))}</strong>
                <div class="row-between">
                  <span>${esc(t('docs.applyCode'))}: <strong id="ka-rc-code"></strong></span>
                  <button type="button" class="btn btn-glass btn-sm" id="ka-copy-code">${esc(t('common.copy'))}</button>
                </div>
                <div class="row-between">
                  <span>${esc(t('docs.applySecret'))}: <code id="ka-rc-secret"></code></span>
                  <button type="button" class="btn btn-glass btn-sm" id="ka-copy-secret">${esc(t('common.copy'))}</button>
                </div>
              </div>
              <div class="grid-2">
                <div class="field">
                  <label>${esc(t('docs.applyName'))}</label>
                  <input class="input" name="applicantName" maxlength="100" required placeholder="${esc(t('docs.applyNamePh'))}">
                </div>
                <div class="field">
                  <label>${esc(t('docs.applyContact'))}</label>
                  <input class="input" name="contact" maxlength="200" required placeholder="${esc(t('docs.applyContactPh'))}">
                </div>
              </div>
              <div class="grid-2">
                <div class="field">
                  <label>${esc(t('docs.applyWebsite'))}</label>
                  <input class="input" name="website" maxlength="300" placeholder="${esc(t('docs.applyWebsitePh'))}">
                </div>
                <div class="field">
                  <label>${esc(t('docs.applyDuration'))}</label>
                  <select class="select" name="requestedDurationDays">
                    <option value="7">${esc(t('docs.dur.7'))}</option>
                    <option value="30" selected>${esc(t('docs.dur.30'))}</option>
                    <option value="90">${esc(t('docs.dur.90'))}</option>
                    <option value="365">${esc(t('docs.dur.365'))}</option>
                    <option value="0">${esc(t('docs.dur.0'))}</option>
                  </select>
                </div>
              </div>
              <div class="field">
                <label>${esc(t('docs.applyPurpose'))}</label>
                <textarea class="textarea fb-textarea-sm" name="purpose" maxlength="1000" required placeholder="${esc(t('docs.applyPurposePh'))}"></textarea>
              </div>
              ${isCaptchaEnabledUi() ? `
                <div class="field">
                  <label>${esc(t('feedback.captcha'))} (${esc(store.pub.captchaProvider === 'turnstile' ? 'Cloudflare Turnstile' : 'CAP')})</label>
                  <div class="captcha-host" id="ka-cap-host"></div>
                </div>
              ` : ''}
              <div class="row">
                <button type="submit" class="btn btn-primary" id="ka-submit">${esc(t('docs.applySubmit'))}</button>
              </div>
            </form>

            <aside class="provider-card">
              <div>
                <strong>${esc(t('docs.applyTrackTitle'))}</strong>
                <p class="provider-desc mt-8">${esc(t('docs.applyTrackDesc'))}</p>
              </div>
              <form class="stack" id="key-track-form">
                <input class="input" id="ka-track-code" name="applicationCode" placeholder="AK-XXXXXXXX" required>
                <input class="input" id="ka-track-secret" name="claimSecret" placeholder="${esc(t('docs.applySecret'))}" required>
                <button type="submit" class="btn btn-primary btn-sm">${esc(t('docs.applyTrackBtn'))}</button>
              </form>
              <div id="ka-recent">${renderRecentKeyApps()}</div>
              <div id="ka-track-result" class="stack hidden"></div>
            </aside>
          </div>
        </section>

        <section class="lg-panel stack">
          <strong>${esc(t('docs.endpointsTitle'))}</strong>
          <div class="table-wrap">
            <table class="glass-table">
              <thead><tr><th>${esc(t('docs.ep.colMethod'))}</th><th>${esc(t('docs.ep.colPath'))}</th><th>${esc(t('docs.ep.colDesc'))}</th></tr></thead>
              <tbody>
                <tr><td><span class="badge badge-ok">GET</span></td><td><code>/api/random</code></td><td>${esc(t('docs.ep.random'))}</td></tr>
                <tr><td><span class="badge badge-ok">GET</span></td><td><code>/random</code></td><td>${esc(t('docs.ep.randomAlias'))}</td></tr>
                <tr><td><span class="badge badge-ok">GET</span></td><td><code>/api/daily</code></td><td>${esc(t('docs.ep.daily'))}</td></tr>
                <tr><td><span class="badge badge-ok">GET</span></td><td><code>/api/bg</code></td><td>${esc(t('docs.ep.bg'))}</td></tr>
                <tr><td><span class="badge badge-blue">POST</span></td><td><code>/api/feedback</code></td><td>${esc(t('docs.ep.feedback'))}</td></tr>
                <tr><td><span class="badge">GET</span></td><td><code>/healthz</code></td><td>${esc(t('docs.ep.healthz'))}</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="lg-panel stack">
          <strong>${esc(t('docs.paramsTitle'))}</strong>
          <div class="table-wrap">
            <table class="glass-table">
              <thead><tr><th>${esc(t('docs.col.param'))}</th><th>${esc(t('docs.col.type'))}</th><th>${esc(t('docs.col.default'))}</th><th>${esc(t('docs.col.desc'))}</th></tr></thead>
              <tbody>
                <tr><td><code>query</code></td><td>string</td><td><code>wallpaper</code></td><td>${esc(t('docs.p.query'))}</td></tr>
                <tr><td><code>source</code></td><td>string</td><td><code>random</code></td><td>${esc(t('docs.p.source'))}</td></tr>
                <tr><td><code>orientation</code></td><td>string</td><td><code>""</code></td><td>${esc(t('docs.p.orientation'))}</td></tr>
                <tr><td><code>preset</code></td><td>string</td><td><code>""</code></td><td>${esc(t('docs.p.preset'))}</td></tr>
                <tr><td><code>info</code></td><td>boolean</td><td><code>false</code></td><td>${esc(t('docs.p.info'))}</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="lg-panel stack">
          <strong>${esc(t('docs.responseTitle'))}</strong>
          <p class="soft">${esc(t('docs.responseDesc'))}</p>
          <div class="split-grid">
            <div class="code-box">${esc(sampleJson)}</div>
            <div class="table-wrap">
              <table class="glass-table">
                <thead><tr><th>${esc(t('docs.field.colField'))}</th><th>${esc(t('docs.col.type'))}</th><th>${esc(t('docs.col.desc'))}</th></tr></thead>
                <tbody>
                  <tr><td><code>ok</code></td><td>boolean</td><td>${esc(t('docs.field.ok'))}</td></tr>
                  <tr><td><code>url</code></td><td>string</td><td>${esc(t('docs.field.url'))}</td></tr>
                  <tr><td><code>source</code></td><td>string</td><td>${esc(t('docs.field.source'))}</td></tr>
                  <tr><td><code>title</code></td><td>string</td><td>${esc(t('docs.field.title'))}</td></tr>
                  <tr><td><code>author</code></td><td>string</td><td>${esc(t('docs.field.author'))}</td></tr>
                  <tr><td><code>author_url</code></td><td>string</td><td>${esc(t('docs.field.authorUrl'))}</td></tr>
                  <tr><td><code>source_url</code></td><td>string</td><td>${esc(t('docs.field.sourceUrl'))}</td></tr>
                  <tr><td><code>cached</code></td><td>boolean</td><td>${esc(t('docs.field.cached'))}</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section class="lg-panel stack">
          <strong>${esc(t('docs.examplesTitle'))}</strong>
          <div class="grid-2">
            <div class="stack">
              <span class="badge">cURL</span>
              <div class="code-box"># 302 图片直链
curl -I "${esc(base)}/api/random?query=nature&amp;orientation=landscape"

# JSON 元数据
curl "${esc(base)}/api/random?query=minimal&amp;info=true"

# 使用预设
curl "${esc(base)}/api/random?preset=hero-nature&amp;info=true"</div>
            </div>
            <div class="stack">
              <span class="badge">JavaScript (Fetch)</span>
              <div class="code-box">const res = await fetch('${esc(base)}/api/random?query=ocean&amp;info=true');
const photo = await res.json();
if (photo.ok) {
  document.querySelector('img').src = photo.url;
}</div>
            </div>
            <div class="stack">
              <span class="badge">Python (requests)</span>
              <div class="code-box">import requests

r = requests.get(
    "${esc(base)}/api/daily",
    params={"orientation": "landscape", "info": "true"},
    timeout=10,
)
print(r.json()["url"])</div>
            </div>
            <div class="stack">
              <span class="badge">HTML / Markdown</span>
              <div class="code-box">&lt;img src="${esc(base)}/api/random?query=nature" alt="Wallpaper" /&gt;

![Daily Wallpaper](${esc(base)}/api/daily)</div>
            </div>
          </div>
        </section>

        <div class="split-grid">
          <section class="lg-panel stack">
            <strong>${esc(t('docs.authTitle'))}</strong>
            <p class="soft">${esc(t('docs.authDesc'))}</p>
            <div class="code-box">curl -H "X-API-Key: owk_your_key" \\
  "${esc(base)}/api/random?info=true"

curl -H "Authorization: Bearer owk_your_key" \\
  "${esc(base)}/api/random?info=true"</div>
          </section>

          <section class="lg-panel stack">
            <strong>${esc(t('docs.rateTitle'))}</strong>
            <p class="soft">${esc(t('docs.rateDesc'))}</p>
            <div class="grid-3">
              <div class="stat-tile"><strong>${rl.perMinute}</strong><span>${esc(t('docs.rate.min'))} (${esc(t('docs.rate.unit'))})</span></div>
              <div class="stat-tile"><strong>${rl.perHour}</strong><span>${esc(t('docs.rate.hour'))} (${esc(t('docs.rate.unit'))})</span></div>
              <div class="stat-tile"><strong>${rl.perDay}</strong><span>${esc(t('docs.rate.day'))} (${esc(t('docs.rate.unit'))})</span></div>
            </div>
            <div class="code-box">HTTP/1.1 429 Too Many Requests
Retry-After: 42
{"error":"rate_limited","window":"minute","limit":${rl.perMinute},"retryAfterSeconds":42}</div>
          </section>
        </div>

        <section class="lg-panel stack">
          <strong>${esc(t('docs.statusTitle'))}</strong>
          <div class="table-wrap">
            <table class="glass-table">
              <thead><tr><th>Code</th><th>${esc(t('docs.col.desc'))}</th></tr></thead>
              <tbody>
                <tr><td><code>200</code></td><td>${esc(t('docs.st.200'))}</td></tr>
                <tr><td><code>302</code></td><td>${esc(t('docs.st.302'))}</td></tr>
                <tr><td><code>400</code></td><td>${esc(t('docs.st.400'))}</td></tr>
                <tr><td><code>401</code></td><td>${esc(t('docs.st.401'))}</td></tr>
                <tr><td><code>403</code></td><td>${esc(t('docs.st.403'))}</td></tr>
                <tr><td><code>404</code></td><td>${esc(t('docs.st.404'))}</td></tr>
                <tr><td><code>429</code></td><td>${esc(t('docs.st.429'))}</td></tr>
                <tr><td><code>503</code></td><td>${esc(t('docs.st.503'))}</td></tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    `;

    const loadDocsMonitor = async () => {
      const grid = $('#docs-mon-grid');
      const meta = $('#docs-mon-meta');
      const { ok, data } = await fetchJson('/api/public/monitor');
      if (!ok || !data) return;
      if (meta) meta.textContent = `${t('docs.monitorDay')}: ${data.day} · ${t('docs.monitorInterval')}: ${formatDuration(data.intervalSeconds)}`;
      if (grid) grid.innerHTML = renderMonitorCardsHtml(data.sources || []);
    };

    const loadDocsQuota = async () => {
      const grid = $('#docs-quota-grid');
      const ipBadge = $('#docs-quota-ip');
      const cmpBody = $('#docs-compare-body');
      const { ok, data } = await fetchJson('/api/public/quota');
      if (!ok || !data) return;
      if (ipBadge) ipBadge.textContent = `${t('docs.quotaYourIp')}: ${data.ip}`;
      const wins = [
        { key: 'minute', label: t('docs.rate.min'), w: data.windows.minute },
        { key: 'hour', label: t('docs.rate.hour'), w: data.windows.hour },
        { key: 'day', label: t('docs.rate.day'), w: data.windows.day }
      ];
      if (grid) {
        grid.innerHTML = wins.map(({ label, w }) => {
          const ratio = w.limit > 0 ? w.used / w.limit : 0;
          const mCls = ratio >= 0.9 ? 'danger' : ratio >= 0.7 ? 'warn' : '';
          return `
            <div class="quota-card">
              <div class="row-between">
                <strong>${esc(label)}</strong>
                <span class="badge ${ratio >= 0.9 ? 'badge-err' : ratio >= 0.7 ? 'badge-warn' : 'badge-ok'}">${w.used} / ${w.limit}</span>
              </div>
              <progress class="quota-meter ${mCls}" value="${w.used}" max="${w.limit}"></progress>
              <div class="row-between">
                <small class="muted">${esc(t('docs.quotaRemain'))}: <strong>${w.remaining}</strong></small>
                <small class="muted">${esc(t('docs.quotaReset'))}: ${esc(formatDuration(w.resetInSeconds))}</small>
              </div>
            </div>
          `;
        }).join('');
      }
      if (cmpBody) {
        cmpBody.innerHTML = renderCompareRows(
          { perMinute: data.windows.minute.limit, perHour: data.windows.hour.limit, perDay: data.windows.day.limit },
          data.apiKeyTier?.unlimitedCeilPerMinute || 600
        );
      }
    };

    loadDocsMonitor();
    loadDocsQuota();
    $('#docs-mon-refresh')?.addEventListener('click', loadDocsMonitor);
    $('#docs-quota-refresh')?.addEventListener('click', loadDocsQuota);

    const applyCaptcha = mountCaptchaWidget($('#ka-cap-host'));
    let lastApp = { code: '', secret: '' };
    $('#ka-copy-code')?.addEventListener('click', () => lastApp.code && copyText(lastApp.code));
    $('#ka-copy-secret')?.addEventListener('click', () => lastApp.secret && copyText(lastApp.secret));

    const checkAppStatus = async (code, secret) => {
      const c = String(code || '').trim().toUpperCase();
      const s = String(secret || '').trim();
      if (!c || !s) return;
      const cin = $('#ka-track-code'); const sin = $('#ka-track-secret');
      if (cin) cin.value = c;
      if (sin) sin.value = s;
      const box = $('#ka-track-result');
      if (!box) return;
      box.classList.remove('hidden');
      box.innerHTML = `<div class="muted">${esc(t('common.loading'))}</div>`;
      const { ok, data } = await fetchJson('/api/public/api-key-requests/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicationCode: c, claimSecret: s })
      });
      if (!ok || !data.application) {
        box.innerHTML = `<div class="callout warn">${esc(t('docs.applyNotFound'))}</div>`;
        return;
      }
      const ap = data.application;
      const stCls = ap.status === 'approved' ? 'badge-ok' : ap.status === 'rejected' ? 'badge-err' : 'badge-warn';
      const stTxt = ap.status === 'approved' ? t('docs.applyStatusApproved') : ap.status === 'rejected' ? t('docs.applyStatusRejected') : t('docs.applyStatusPending');
      box.innerHTML = `
        <div class="provider-card">
          <div class="row-between">
            <strong>${esc(ap.applicationCode)} · ${esc(ap.applicantName)}</strong>
            <span class="badge ${stCls}">${esc(stTxt)}</span>
          </div>
          ${ap.reviewNote ? `<div class="callout">${esc(ap.reviewNote)}</div>` : ''}
          ${ap.status === 'approved' && ap.issuedKey ? `
            <div class="callout ok stack">
              <strong>${esc(t('docs.applyIssuedTitle'))}</strong>
              <div class="code-box">${esc(ap.issuedKey)}</div>
              <div class="row">
                <button type="button" class="btn btn-primary btn-sm" id="ka-copy-issued">${esc(t('common.copy'))}</button>
                <button type="button" class="btn btn-glass btn-sm" id="ka-copy-curl">${esc(t('admin.keyCopyCurl'))}</button>
                <button type="button" class="btn btn-danger btn-sm" id="ka-ack-issued">${esc(t('docs.applyAckBtn'))}</button>
              </div>
            </div>
          ` : ap.status === 'approved' ? `<p class="muted">${esc(t('docs.applyClaimedHint'))}</p>` : ''}
          ${ap.keyMeta ? `
            <div class="key-meta-grid">
              <span>${esc(t('admin.keyExpiresIn'))}: <strong>${esc(ap.keyMeta.expiresAt ? ap.keyMeta.expiresAt.slice(0, 10) : t('admin.keyNeverExpires'))}</strong></span>
              <span>${esc(t('admin.keyCalls'))}: <strong>${ap.keyMeta.requestCount}</strong></span>
              <span class="badge badge-blue">${esc(t('admin.keyCacheBadge'))}</span>
            </div>
          ` : ''}
        </div>
      `;
      $('#ka-copy-issued')?.addEventListener('click', () => copyText(ap.issuedKey));
      $('#ka-copy-curl')?.addEventListener('click', () => copyText(`curl -H "X-API-Key: ${ap.issuedKey}" "${base}/api/random?info=true"`));
      $('#ka-ack-issued')?.addEventListener('click', async () => {
        const ackRes = await fetchJson('/api/public/api-key-requests/ack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ applicationCode: c, claimSecret: s })
        });
        if (ackRes.ok) {
          toast(t('docs.applyAckDone'), 'ok');
          checkAppStatus(c, s);
        }
      });
    };

    $('#key-apply-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const capTok = applyCaptcha.getToken();
      if (isCaptchaEnabledUi() && !capTok) {
        toast(t('feedback.captchaMissing'), 'err');
        return;
      }
      const f = new FormData(e.target);
      const btn = $('#ka-submit');
      if (btn) { btn.disabled = true; btn.textContent = t('docs.applySubmitting'); }
      try {
        const { ok, data } = await fetchJson('/api/public/api-key-requests', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(capTok ? { 'x-captcha-token': capTok } : {})
          },
          body: JSON.stringify({
            applicantName: String(f.get('applicantName') || '').trim(),
            contact: String(f.get('contact') || '').trim(),
            website: String(f.get('website') || '').trim(),
            purpose: String(f.get('purpose') || '').trim(),
            requestedDurationDays: Number(f.get('requestedDurationDays') ?? 30)
          })
        });
        if (!ok) {
          toast(data.error || 'Submit failed', 'err');
          applyCaptcha.reset();
          return;
        }
        lastApp = { code: data.applicationCode, secret: data.claimSecret };
        saveMyKeyApp({ code: data.applicationCode, secret: data.claimSecret, name: String(f.get('applicantName') || '').trim() });
        const rc = $('#key-apply-receipt');
        const rcc = $('#ka-rc-code');
        const rcs = $('#ka-rc-secret');
        if (rcc) rcc.textContent = data.applicationCode;
        if (rcs) rcs.textContent = data.claimSecret;
        rc?.classList.remove('hidden');
        const recBox = $('#ka-recent');
        if (recBox) recBox.innerHTML = renderRecentKeyApps();
        toast(t('docs.applySuccess'), 'ok');
        e.target.reset();
        applyCaptcha.reset();
        checkAppStatus(data.applicationCode, data.claimSecret);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = t('docs.applySubmit'); }
      }
    });

    $('#key-track-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      checkAppStatus(f.get('applicationCode'), f.get('claimSecret'));
    });
    $('#ka-recent')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-app-pick]');
      if (!btn) return;
      const found = loadMyKeyApps().find((x) => x.code === btn.dataset.appPick);
      if (found) checkAppStatus(found.code, found.secret);
    });
  }

  /* ===================== PAGE: FEEDBACK (TURNSTILE + REAL CAP WIDGET!) ===================== */
  function loadExternalScript(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) { resolve(); return; }
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.head.appendChild(s);
    });
  }

  function loadTurnstileScript() {
    if (window.turnstile) return Promise.resolve();
    return loadExternalScript('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit').catch(() => {});
  }

  async function loadCapWidgetScript(capServerUrl) {
    if (customElements.get('cap-widget')) return true;
    const base = String(capServerUrl || '').replace(/\/$/, '');
    const candidates = [
      ...(base ? [`${base}/assets/widget.js`] : []),
      'https://cdn.jsdelivr.net/npm/@cap.js/widget'
    ];
    for (const url of candidates) {
      try {
        await loadExternalScript(url);
        if (customElements.get('cap-widget')) return true;
      } catch {}
    }
    return Boolean(customElements.get('cap-widget'));
  }

  function readMyTickets() {
    try {
      const list = JSON.parse(localStorage.getItem('omniwall_my_tickets') || '[]');
      return Array.isArray(list) ? list : [];
    } catch { return []; }
  }

  function saveMyTicket(item) {
    const list = readMyTickets().filter((x) => x.code !== item.code);
    list.unshift(item);
    localStorage.setItem('omniwall_my_tickets', JSON.stringify(list.slice(0, 8)));
  }

  function renderFeedback(view) {
    const capMode = store.pub.captchaProvider || 'none';
    const tsSiteKey = store.pub.turnstileSiteKey || '';
    const capServerUrl = String(store.pub.capServerUrl || '').replace(/\/$/, '');
    const capSiteKey = String(store.pub.capSiteKey || '').trim();
    const capReady = capMode === 'cap' && Boolean(capServerUrl && capSiteKey);
    const tsReady = capMode === 'turnstile' && Boolean(tsSiteKey);
    let selectedType = 'bug';
    let turnstileToken = '';
    let capToken = '';
    let widgetId = null;

    const types = [
      { id: 'bug', name: 'feedback.t.bug', desc: 'feedback.t.bugDesc' },
      { id: 'feature', name: 'feedback.t.feature', desc: 'feedback.t.featureDesc' },
      { id: 'security', name: 'feedback.t.security', desc: 'feedback.t.securityDesc' },
      { id: 'other', name: 'feedback.t.other', desc: 'feedback.t.otherDesc' }
    ];

    const renderRecentTickets = () => {
      const list = readMyTickets();
      if (!list.length) return '';
      return `
        <div class="stack mt-12">
          <span class="field-hint">${esc(t('feedback.trackMyRecent'))}</span>
          <div class="row">
            ${list.map((x) => `<button type="button" class="btn btn-glass btn-sm" data-track-pick="${esc(x.code)}">${esc(x.code)}</button>`).join('')}
          </div>
        </div>
      `;
    };

    view.innerHTML = `
      <div class="page-head">
        <div>
          <h1>${esc(t('feedback.title'))}</h1>
          <p>${esc(t('feedback.desc'))}</p>
        </div>
      </div>

      <div class="fb-layout">
        <form class="lg-panel stack" id="feedback-form">
          <strong>${esc(t('feedback.formTitle'))}</strong>

          <div class="callout ok stack hidden" id="fb-receipt">
            <div class="row-between">
              <strong>${esc(t('feedback.receiptTitle'))}</strong>
              <button type="button" class="btn btn-glass btn-sm" id="fb-copy-code">${esc(t('common.copy'))}</button>
            </div>
            <span class="soft">${esc(t('feedback.receiptDesc'))}</span>
            <div class="code-box" id="fb-receipt-code"></div>
          </div>

          <div class="field">
            <label>${esc(t('feedback.type'))}</label>
            <div class="fb-type-grid" id="fb-type-grid">
              ${types.map((tp) => `
                <button type="button" class="fb-type-tile ${tp.id === selectedType ? 'active' : ''}" data-fbtype="${tp.id}">
                  <strong>${esc(t(tp.name))}</strong>
                  <small>${esc(t(tp.desc))}</small>
                </button>
              `).join('')}
            </div>
          </div>

          <div class="field">
            <div class="field-head">
              <label for="fb-title">${esc(t('feedback.subject'))}</label>
              <span class="char-count" id="fb-title-cnt">0 / 200</span>
            </div>
            <input class="input" id="fb-title" name="title" maxlength="200" required placeholder="${esc(t('feedback.subjectPlaceholder'))}">
          </div>

          <div class="field">
            <div class="field-head">
              <label for="fb-content">${esc(t('feedback.content'))}</label>
              <span class="char-count" id="fb-content-cnt">0 / 2000</span>
            </div>
            <textarea class="textarea" id="fb-content" name="content" maxlength="2000" required placeholder="${esc(t('feedback.contentPlaceholder'))}"></textarea>
          </div>

          <div class="grid-2">
            <div class="field">
              <label for="fb-page">${esc(t('feedback.pageUrl'))}</label>
              <input class="input" id="fb-page" name="pageUrl" maxlength="500" placeholder="${esc(t('feedback.pageUrlPlaceholder'))}">
            </div>
            <div class="field">
              <label for="fb-contact">${esc(t('feedback.contact'))}</label>
              <input class="input" id="fb-contact" name="contact" maxlength="200" placeholder="${esc(t('feedback.contactPlaceholder'))}">
            </div>
          </div>

          ${tsReady ? `
            <div class="field">
              <label>${esc(t('feedback.captcha'))} (Cloudflare Turnstile)</label>
              <div class="captcha-host" id="ts-widget-host"></div>
            </div>
          ` : capReady ? `
            <div class="field">
              <label>${esc(t('feedback.captcha'))} (CAP)</label>
              <div class="captcha-host" id="cap-widget-host">
                <cap-widget id="cap-widget" data-cap-api-endpoint="${esc(`${capServerUrl}/${encodeURIComponent(capSiteKey)}/`)}"></cap-widget>
              </div>
            </div>
          ` : capMode !== 'none' ? `
            <div class="callout warn">${esc(t('feedback.captchaMisconfigured'))}</div>
          ` : ''}

          <div class="row">
            <button type="submit" class="btn btn-primary" id="fb-submit">${esc(t('feedback.submit'))}</button>
          </div>
        </form>

        <aside class="lg-panel stack">
          <div>
            <strong>${esc(t('feedback.trackTitle'))}</strong>
            <p class="section-sub mt-8">${esc(t('feedback.trackDesc'))}</p>
          </div>
          <form class="row" id="track-form">
            <input class="input" id="track-input" name="code" placeholder="${esc(t('feedback.trackPlaceholder'))}" required>
            <button type="submit" class="btn btn-primary btn-sm">${esc(t('feedback.trackBtn'))}</button>
          </form>
          <div id="track-recent">${renderRecentTickets()}</div>
          <div id="track-result" class="stack hidden"></div>
        </aside>
      </div>
    `;

    const doTrack = async (code) => {
      const clean = String(code || '').trim().toUpperCase();
      if (!clean) return;
      const inp = $('#track-input');
      if (inp) inp.value = clean;
      const box = $('#track-result');
      if (!box) return;
      box.classList.remove('hidden');
      box.innerHTML = `<div class="muted">${esc(t('common.loading'))}</div>`;
      const { ok, data } = await fetchJson(`/api/feedback/track/${encodeURIComponent(clean)}`);
      if (!ok || !data.feedback) {
        box.innerHTML = `<div class="callout warn">${esc(t('feedback.trackNotFound'))}</div>`;
        return;
      }
      const fb = data.feedback;
      const s1 = 'done';
      const s2 = fb.status === 'pending' ? '' : fb.status === 'in_progress' ? 'current' : 'done';
      const s3 = fb.status === 'resolved' || fb.status === 'closed' ? 'done' : '';
      const stCls = fb.status === 'resolved' ? 'badge-ok' : fb.status === 'in_progress' ? 'badge-blue' : fb.status === 'pending' ? 'badge-warn' : '';
      box.innerHTML = `
        <div class="provider-card">
          <div class="row-between">
            <strong>#${fb.id} · ${esc(fb.trackingCode)}</strong>
            <span class="badge ${stCls}">${esc(t(`admin.st.${fb.status}`))}</span>
          </div>
          <div><strong>${esc(fb.title)}</strong></div>
          <div class="track-steps">
            <div class="track-step ${s1}">${esc(t('feedback.trackStep1'))}</div>
            <div class="track-step ${s2}">${esc(t('feedback.trackStep2'))}</div>
            <div class="track-step ${s3}">${esc(t('feedback.trackStep3'))}</div>
          </div>
          <div class="ticket-meta">
            <span>${esc(t('feedback.submittedAt'))}: ${esc(fb.createdAt || '')}</span>
            <span>${esc(t('feedback.updatedAt'))}: ${esc(fb.updatedAt || '')}</span>
          </div>
          ${fb.publicReply ? `
            <div class="callout ok stack">
              <strong>${esc(t('feedback.officialReply'))}</strong>
              <div>${esc(fb.publicReply)}</div>
            </div>
          ` : `<div class="muted">${esc(t('feedback.noReplyYet'))}</div>`}
        </div>
      `;
    };

    $('#fb-type-grid')?.addEventListener('click', (e) => {
      const tile = e.target.closest('[data-fbtype]');
      if (!tile) return;
      selectedType = tile.dataset.fbtype;
      $$('#fb-type-grid .fb-type-tile').forEach((el) => el.classList.toggle('active', el.dataset.fbtype === selectedType));
    });

    $('#fb-title')?.addEventListener('input', (e) => {
      const c = $('#fb-title-cnt');
      if (c) c.textContent = `${e.target.value.length} / 200`;
    });
    $('#fb-content')?.addEventListener('input', (e) => {
      const c = $('#fb-content-cnt');
      if (c) c.textContent = `${e.target.value.length} / 2000`;
    });

    $('#track-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      doTrack(new FormData(e.target).get('code'));
    });
    $('#track-recent')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-track-pick]');
      if (btn) doTrack(btn.dataset.trackPick);
    });

    let lastCode = '';
    $('#fb-copy-code')?.addEventListener('click', () => lastCode && copyText(lastCode));

    if (tsReady) {
      loadTurnstileScript().then(() => {
        const host = $('#ts-widget-host');
        if (host && window.turnstile) {
          widgetId = window.turnstile.render(host, {
            sitekey: tsSiteKey,
            theme: store.theme,
            callback: (token) => { turnstileToken = token; },
            'expired-callback': () => { turnstileToken = ''; }
          });
        }
      });
    }

    if (capReady) {
      loadCapWidgetScript(capServerUrl).then(() => {
        const widget = $('#cap-widget');
        if (widget) {
          widget.addEventListener('solve', (ev) => { capToken = ev?.detail?.token || ''; });
          widget.addEventListener('error', () => { capToken = ''; });
        }
      });
    }

    $('#feedback-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      body.type = selectedType;
      if (tsReady) {
        if (!turnstileToken) { toast(t('feedback.captchaMissing'), 'err'); return; }
        body.turnstileToken = turnstileToken;
      } else if (capReady) {
        const widget = $('#cap-widget');
        const resolved = capToken || body['cap-token'] || widget?.token || '';
        if (!resolved) { toast(t('feedback.captchaMissing'), 'err'); return; }
        body['cap-token'] = resolved;
        body.captchaToken = resolved;
      }
      const btn = $('#fb-submit');
      if (btn) { btn.disabled = true; btn.textContent = t('feedback.submitting'); }
      try {
        const { ok, data } = await fetchJson('/api/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        if (!ok) {
          toast(data.error || 'Submit failed', 'err');
          if (widgetId !== null && window.turnstile) window.turnstile.reset(widgetId);
          if (capReady) { capToken = ''; $('#cap-widget')?.reset?.(); }
          return;
        }
        lastCode = data.trackingCode || `#${data.id}`;
        toast(`${t('feedback.success')}${lastCode}`, 'ok');
        const rc = $('#fb-receipt');
        const rcc = $('#fb-receipt-code');
        if (rcc) rcc.textContent = lastCode;
        rc?.classList.remove('hidden');
        if (data.trackingCode) {
          saveMyTicket({ code: data.trackingCode, title: body.title });
          const recentBox = $('#track-recent');
          if (recentBox) recentBox.innerHTML = renderRecentTickets();
          doTrack(data.trackingCode);
        }
        e.target.reset();
        const tc = $('#fb-title-cnt'); if (tc) tc.textContent = '0 / 200';
        const cc = $('#fb-content-cnt'); if (cc) cc.textContent = '0 / 2000';
        turnstileToken = '';
        capToken = '';
        if (widgetId !== null && window.turnstile) window.turnstile.reset(widgetId);
        if (capReady) $('#cap-widget')?.reset?.();
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = t('feedback.submit'); }
      }
    });
  }

  /* ===================== PAGE: ADMIN (macOS SETTINGS WORKSPACE) ===================== */
  function renderAdmin() {
    const view = $('#app-view');
    if (!view) return;
    if (!store.admin.authenticated) {
      view.innerHTML = `
        <div class="login-shell lg-panel stack">
          <div class="login-icon">${ICONS.lock}</div>
          <div>
            <h1 class="section-title">${esc(t('admin.loginTitle'))}</h1>
            <p class="section-sub">${esc(t('admin.loginDesc'))}</p>
          </div>
          <form class="stack mt-8" id="admin-login-form">
            <div class="field">
              <label for="ad-user">${esc(t('admin.username'))}</label>
              <input class="input" id="ad-user" name="username" autocomplete="username" required>
            </div>
            <div class="field">
              <label for="ad-pass">${esc(t('admin.password'))}</label>
              <input class="input" id="ad-pass" name="password" type="password" autocomplete="current-password" required>
            </div>
            <div class="field ${store.admin.needTotp ? '' : 'hidden'}" id="ad-totp-wrap">
              <label for="ad-totp">${esc(t('admin.totpCode'))}</label>
              <input class="input" id="ad-totp" name="totpCode" inputmode="numeric" autocomplete="one-time-code" placeholder="123456">
            </div>
            ${isCaptchaEnabledUi() ? `
              <div class="field">
                <label>${esc(t('feedback.captcha'))} (${esc(store.pub.captchaProvider === 'turnstile' ? 'Cloudflare Turnstile' : 'CAP')})</label>
                <div class="captcha-host" id="login-cap-host"></div>
              </div>
            ` : ''}
            <button type="submit" class="btn btn-primary">${esc(t('admin.signIn'))}</button>
          </form>
        </div>
      `;

      const loginCaptcha = mountCaptchaWidget($('#login-cap-host'));

      $('#admin-login-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const capTok = loginCaptcha.getToken();
          if (isCaptchaEnabledUi() && !capTok) {
            toast(t('feedback.captchaMissing'), 'err');
            return;
          }
          const payload = Object.fromEntries(new FormData(e.target));
          const { ok, data } = await fetchJson('/api/admin/login', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              ...(capTok ? { 'x-captcha-token': capTok } : {})
            },
            body: JSON.stringify(payload)
          });
          if (!ok) {
            loginCaptcha.reset();
            if (data.totpRequired) {
              store.admin.needTotp = true;
              $('#ad-totp-wrap')?.classList.remove('hidden');
              $('#ad-totp')?.focus();
              toast(data.error === 'totp_required' ? t('admin.totpRequired') : (data.error || 'Invalid 2FA code'), 'err');
              return;
            }
            toast(data.message || data.error || 'Login failed', 'err');
            return;
          }
          store.admin.authenticated = true;
          store.admin.needTotp = false;
          store.admin.username = data.username || payload.username;
          store.admin.csrf = data.csrfToken || '';
          const sess = await fetchJson('/api/admin/session');
          if (sess.ok) store.admin.totpEnabled = Boolean(sess.data.totpEnabled);
          toast(t('admin.signedIn'), 'ok');
          renderAdmin();
        } catch (err) {
          loginCaptcha.reset();
          toast(err.message, 'err');
        }
      });
      return;
    }

    const navGroups = [
      { label: 'admin.grp.overview', items: [{ id: 'overview', icon: 'grid' }] },
      { label: 'admin.grp.core', items: [{ id: 'providers', icon: 'image' }, { id: 'captcha', icon: 'shield' }, { id: 'notifications', icon: 'bell' }] },
      { label: 'admin.grp.content', items: [{ id: 'keys', icon: 'key' }, { id: 'presets', icon: 'sliders' }, { id: 'cache', icon: 'layers' }, { id: 'feedback', icon: 'inbox' }] },
      { label: 'admin.grp.system', items: [{ id: 'system', icon: 'lock' }] }
    ];

    const initial = (store.admin.username || 'A').slice(0, 1).toUpperCase();
    view.innerHTML = `
      <div class="admin-workspace">
        <aside class="lg-panel admin-sidebar">
          <div class="sidebar-profile">
            <div class="avatar-orb">${esc(initial)}</div>
            <div>
              <strong>${esc(store.admin.username)}</strong>
              <small>${esc(t('admin.console'))}</small>
            </div>
          </div>
          ${navGroups.map((g) => `
            <div class="sidebar-group-label">${esc(t(g.label))}</div>
            <div class="side-nav">
              ${g.items.map((it) => `
                <button type="button" class="side-btn ${store.admin.tab === it.id ? 'active' : ''}" data-atab="${it.id}">
                  ${ICONS[it.icon]}<span>${esc(t(`admin.tab.${it.id}`))}</span>
                </button>
              `).join('')}
            </div>
          `).join('')}
          <div class="sidebar-foot">
            <button type="button" class="btn btn-danger btn-sm w-full" id="ad-logout">${esc(t('admin.logout'))}</button>
          </div>
        </aside>
        <section class="admin-main" id="ad-body">
          <div class="lg-panel muted">${esc(t('common.loading'))}</div>
        </section>
      </div>
    `;

    $('#ad-logout')?.addEventListener('click', async () => {
      try { await adminApi('/api/admin/logout', { method: 'POST' }); } catch {}
      store.admin.authenticated = false;
      store.admin.csrf = '';
      toast(t('admin.signedOut'), 'ok');
      renderAdmin();
    });

    view.querySelector('.admin-sidebar')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-atab]');
      if (!btn) return;
      store.admin.tab = btn.dataset.atab;
      $$('.side-btn').forEach((el) => el.classList.toggle('active', el.dataset.atab === store.admin.tab));
      loadAdminTab(store.admin.tab);
    });

    loadAdminTab(store.admin.tab);
  }

  function statusBadgeFor(meta, free = false) {
    if (meta?.source === 'environment') return `<span class="badge badge-blue">${esc(t('admin.src.env'))}</span>`;
    if (meta?.configured) return `<span class="badge badge-ok">${esc(t('admin.src.configured'))}</span>`;
    if (free) return `<span class="badge badge-ok">${esc(t('admin.src.free'))}</span>`;
    return `<span class="badge">${esc(t('admin.src.unset'))}</span>`;
  }

  async function loadAdminTab(tab) {
    const body = $('#ad-body');
    if (!body) return;
    body.onclick = null;
    body.onchange = null;
    body.innerHTML = `<div class="lg-panel muted">${esc(t('common.loading'))}</div>`;

    try {
      /* ---- OVERVIEW (WITH SOURCE CONNECTIVITY MONITOR!) ---- */
      if (tab === 'overview') {
        const [h, k, fb, pr, ep, mon] = await Promise.all([
          adminApi('/api/admin/sources/health'),
          adminApi('/api/admin/api-keys'),
          adminApi('/api/admin/feedback'),
          adminApi('/api/admin/presets'),
          adminApi('/api/admin/entrypoint'),
          adminApi('/api/admin/sources/monitor')
        ]);
        const fullEp = ep.available && ep.path ? `${location.origin}${ep.path}` : '';

        body.innerHTML = `
          <div class="lg-panel stack">
            <div class="row-between">
              <div>
                <h2 class="section-title">${esc(t('admin.tab.overview'))}</h2>
                <p class="section-sub">${esc(store.pub.siteName || 'OmniWall')}</p>
              </div>
              <button type="button" class="btn btn-glass btn-sm" id="ov-refresh">${esc(t('common.reload'))}</button>
            </div>
            <div class="stat-grid">
              <div class="stat-tile"><strong>${h.sources.length}</strong><span>${esc(t('admin.stat.sources'))}</span></div>
              <div class="stat-tile"><strong>${k.apiKeys.length}</strong><span>${esc(t('admin.stat.keys'))}</span></div>
              <div class="stat-tile"><strong>${fb.feedback.length}</strong><span>${esc(t('admin.stat.feedback'))}</span></div>
              <div class="stat-tile"><strong>${pr.presets.length}</strong><span>${esc(t('admin.stat.presets'))}</span></div>
            </div>
          </div>

          <div class="lg-panel stack">
            <div class="row-between">
              <div>
                <strong>${esc(t('admin.monitor.title'))}</strong>
                <p class="section-sub mt-8">${esc(t('admin.monitor.desc'))} (${esc(t('docs.monitorDay'))}: ${esc(mon.day || '')} · ${esc(t('docs.monitorInterval'))}: ${Math.round((mon.intervalSeconds || 600) / 60)}m)</p>
              </div>
              <button type="button" class="btn btn-primary btn-sm" id="mon-check-all">${esc(t('admin.monitor.checkAll'))}</button>
            </div>
            <div class="monitor-grid" id="mon-grid">${renderMonitorCardsHtml(mon.sources || [])}</div>
          </div>

          <div class="lg-panel stack">
            <div>
              <strong>${esc(t('admin.entrypoint'))}</strong>
              <p class="section-sub mt-8">${esc(t('admin.entrypointDesc'))}</p>
            </div>
            <div class="code-box" id="ep-box">${esc(fullEp || t('admin.entrypointHidden'))}</div>
            <div class="row">
              <button type="button" class="btn btn-glass btn-sm" id="ep-copy" ${fullEp ? '' : 'disabled'}>${esc(t('common.copy'))}</button>
              <button type="button" class="btn btn-primary btn-sm" id="ep-rotate">${esc(t('admin.rotateEntry'))}</button>
            </div>
          </div>

          <div class="lg-panel row-between">
            <div>
              <strong>${esc(t('admin.clearCache'))}</strong>
              <p class="section-sub mt-8">${esc(t('admin.clearCacheDesc'))}</p>
            </div>
            <button type="button" class="btn btn-danger btn-sm" id="ov-clear">${esc(t('admin.clearCache'))}</button>
          </div>
        `;
        let currentEp = fullEp;
        $('#ov-refresh')?.addEventListener('click', () => loadAdminTab('overview'));
        $('#mon-check-all')?.addEventListener('click', async () => {
          const btn = $('#mon-check-all');
          if (btn) { btn.disabled = true; btn.textContent = t('admin.monitor.checking'); }
          try {
            const res = await adminApi('/api/admin/sources/monitor/check', { method: 'POST' });
            const grid = $('#mon-grid');
            if (grid) grid.innerHTML = renderMonitorCardsHtml(res.sources || []);
          } catch (err) {
            toast(err.message, 'err');
          } finally {
            if (btn) { btn.disabled = false; btn.textContent = t('admin.monitor.checkAll'); }
          }
        });
        $('#ep-copy')?.addEventListener('click', () => currentEp && copyText(currentEp));
        $('#ep-rotate')?.addEventListener('click', async () => {
          try {
            const next = await adminApi('/api/admin/entrypoint/rotate', { method: 'POST', requireCaptcha: true });
            currentEp = `${location.origin}${next.path}`;
            const box = $('#ep-box');
            if (box) box.textContent = currentEp;
            const cb = $('#ep-copy');
            if (cb) cb.disabled = false;
            history.replaceState({}, '', next.path);
            toast(t('admin.rotated'), 'ok');
          } catch (err) { toast(err.message, 'err'); }
        });
        $('#ov-clear')?.addEventListener('click', async () => {
          try {
            const res = await adminApi('/api/admin/cache/clear', { method: 'POST', requireCaptcha: true });
            toast(`${t('admin.cacheCleared')}${res.cleared}`, 'ok');
          } catch (err) { toast(err.message, 'err'); }
        });
        return;
      }

      /* ---- IMAGE PROVIDERS ---- */
      if (tab === 'providers') {
        const { config } = await adminApi('/api/admin/config');
        const cards = [
          { id: 'pixabay', name: 'Pixabay', keyField: 'pixabayApiKey', desc: t('admin.src.pixabayDesc'), free: false },
          { id: 'unsplash', name: 'Unsplash', keyField: 'unsplashAccessKey', desc: t('admin.src.unsplashDesc'), free: false },
          { id: 'pexels', name: 'Pexels', keyField: 'pexelsApiKey', desc: t('admin.src.pexelsDesc'), free: false },
          { id: 'bing', name: 'Bing', keyField: 'bingApiKey', urlField: 'bingApiUrl', desc: t('admin.src.bingDesc'), free: true }
        ];
        body.innerHTML = `
          <div class="lg-panel stack">
            <div>
              <h2 class="section-title">${esc(t('admin.providersTitle'))}</h2>
              <p class="section-sub">${esc(t('admin.providersDesc'))}</p>
            </div>
            <div class="grid-2">
              ${cards.map((c) => {
                const m = config[c.keyField] || {};
                const um = c.urlField ? (config[c.urlField] || {}) : null;
                return `
                  <form class="provider-card" data-prov-form="${c.id}">
                    <div class="provider-head">
                      <strong>${c.name}</strong>
                      ${statusBadgeFor(m, c.free)}
                    </div>
                    <p class="provider-desc">${esc(c.desc)}</p>
                    <div class="field">
                      <label>${esc(m.label || 'API Key')}</label>
                      <input class="input" name="${c.keyField}" type="password" autocomplete="off" placeholder="${esc(m.configured ? t('admin.src.keepHint') : t('admin.src.enterKey'))}">
                    </div>
                    ${c.urlField ? `
                      <div class="field">
                        <label>${esc(t('admin.src.bingUrlLabel'))}</label>
                        <input class="input" name="${c.urlField}" type="url" value="${esc(um?.value || '')}" placeholder="https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=en-US">
                      </div>
                    ` : ''}
                    <div class="row">
                      <button type="submit" class="btn btn-primary btn-sm">${esc(t('common.save'))}</button>
                      <button type="button" class="btn btn-glass btn-sm" data-test-src="${c.id}">${esc(t('admin.testSource'))}</button>
                    </div>
                  </form>
                `;
              }).join('')}
            </div>
          </div>
        `;

        $$('[data-prov-form]', body).forEach((form) => {
          form.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
              const payload = {};
              for (const [k, v] of new FormData(form).entries()) {
                const val = String(v).trim();
                if (k === 'bingApiUrl' || val) payload[k] = val;
              }
              if (!Object.keys(payload).length) { toast(t('admin.saved'), 'ok'); return; }
              await adminApi('/api/admin/config', { method: 'PUT', body: JSON.stringify({ config: payload }), requireCaptcha: true });
              toast(t('admin.saved'), 'ok');
              loadAdminTab('providers');
            } catch (err) { toast(err.message, 'err'); }
          });
        });

        body.onclick = async (e) => {
          const btn = e.target.closest('[data-test-src]');
          if (!btn) return;
          btn.disabled = true;
          try {
            const res = await adminApi('/api/admin/sources/monitor/check', {
              method: 'POST',
              body: JSON.stringify({ source: btn.dataset.testSrc })
            });
            const m = res.result || {};
            toast(
              m.reachable
                ? `${btn.dataset.testSrc}: ${t('admin.monitor.ok')} (${m.statusCode} · ${m.latencyMs}ms)`
                : `${btn.dataset.testSrc}: ${t('admin.monitor.fail')} (${m.error || m.statusCode || 'error'})`,
              m.reachable ? 'ok' : 'err'
            );
          } catch (err) {
            toast(err.message, 'err');
          } finally { btn.disabled = false; }
        };
        return;
      }

      /* ---- CAPTCHA (WITH BOTH TURNSTILE SITE KEY + SECRET KEY!) ---- */
      if (tab === 'captcha') {
        const { config } = await adminApi('/api/admin/config');
        let selected = (config.captchaProvider?.value || store.pub.captchaProvider || 'none').toLowerCase();
        if (!['none', 'turnstile', 'cap'].includes(selected)) selected = 'none';

        const drawCaptcha = () => {
          const tsSite = config.turnstileSiteKey || {};
          const tsSec = config.turnstileSecret || {};
          const capUrl = config.capServerUrl || {};
          const capSite = config.capSiteKey || {};
          const capSec = config.capSecret || {};

          body.innerHTML = `
            <form class="lg-panel stack-lg" id="cap-form">
              <div>
                <h2 class="section-title">${esc(t('admin.captchaTitle'))}</h2>
                <p class="section-sub">${esc(t('admin.captchaDesc'))}</p>
              </div>
              <div class="callout">${esc(t('admin.captcha.exemptHint'))}</div>

              <div class="stack">
                <div class="segmented" id="cap-seg">
                  <button type="button" class="seg-btn ${selected === 'none' ? 'active' : ''}" data-cprov="none">${esc(t('admin.captcha.none'))}</button>
                  <button type="button" class="seg-btn ${selected === 'turnstile' ? 'active' : ''}" data-cprov="turnstile">${esc(t('admin.captcha.turnstile'))}</button>
                  <button type="button" class="seg-btn ${selected === 'cap' ? 'active' : ''}" data-cprov="cap">${esc(t('admin.captcha.cap'))}</button>
                </div>
              </div>

              ${selected === 'none' ? `
                <div class="callout">${esc(t('admin.captcha.noneHint'))}</div>
              ` : selected === 'turnstile' ? `
                <div class="grid-2">
                  <div class="field">
                    <label>${esc(t('admin.captcha.tsSiteKey'))} ${statusBadgeFor(tsSite)}</label>
                    <input class="input" name="turnstileSiteKey" value="${esc(tsSite.value || '')}" placeholder="0x4AAAAAAA...">
                    <span class="field-hint">${esc(t('admin.captcha.tsSiteKeyHint'))}</span>
                  </div>
                  <div class="field">
                    <label>${esc(t('admin.captcha.tsSecret'))} ${statusBadgeFor(tsSec)}</label>
                    <input class="input" name="turnstileSecret" type="password" autocomplete="off" placeholder="${esc(tsSec.configured ? t('admin.src.keepHint') : '0x4AAAAAAA...')}">
                    <span class="field-hint">${esc(t('admin.captcha.tsSecretHint'))}</span>
                  </div>
                </div>
              ` : `
                <div class="field">
                  <label>${esc(t('admin.captcha.capUrl'))} ${statusBadgeFor(capUrl)}</label>
                  <input class="input" name="capServerUrl" type="url" value="${esc(capUrl.value || '')}" placeholder="https://cap.example.com">
                  <span class="field-hint">${esc(t('admin.captcha.capUrlHint'))}</span>
                </div>
                <div class="grid-2">
                  <div class="field">
                    <label>${esc(t('admin.captcha.capSiteKey'))} ${statusBadgeFor(capSite)}</label>
                    <input class="input" name="capSiteKey" value="${esc(capSite.value || '')}" placeholder="a1b2c3d4e5">
                    <span class="field-hint">${esc(t('admin.captcha.capSiteKeyHint'))}</span>
                  </div>
                  <div class="field">
                    <label>${esc(t('admin.captcha.capSecret'))} ${statusBadgeFor(capSec)}</label>
                    <input class="input" name="capSecret" type="password" autocomplete="off" placeholder="${esc(capSec.configured ? t('admin.src.keepHint') : 'secret...')}">
                    <span class="field-hint">${esc(t('admin.captcha.capSecretHint'))}</span>
                  </div>
                </div>
              `}

              <div class="row">
                <button type="submit" class="btn btn-primary">${esc(t('common.save'))}</button>
              </div>
            </form>
          `;

          $('#cap-seg')?.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-cprov]');
            if (!btn) return;
            selected = btn.dataset.cprov;
            drawCaptcha();
          });

          $('#cap-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
              const payload = { captchaProvider: selected };
              const f = new FormData(e.target);
              if (selected === 'turnstile') {
                payload.turnstileSiteKey = String(f.get('turnstileSiteKey') || '').trim();
                const sec = String(f.get('turnstileSecret') || '').trim();
                if (sec) payload.turnstileSecret = sec;
              } else if (selected === 'cap') {
                payload.capServerUrl = String(f.get('capServerUrl') || '').trim();
                payload.capSiteKey = String(f.get('capSiteKey') || '').trim();
                const sec = String(f.get('capSecret') || '').trim();
                if (sec) payload.capSecret = sec;
              }
              await adminApi('/api/admin/config', { method: 'PUT', body: JSON.stringify({ config: payload }) });
              await refreshPublicConfig();
              toast(t('admin.saved'), 'ok');
              loadAdminTab('captcha');
            } catch (err) { toast(err.message, 'err'); }
          });
        };

        drawCaptcha();
        return;
      }

      /* ---- NOTIFICATIONS (ZERO JSON — PURE VISUAL FORMS + EVENT SUBSCRIPTIONS!) ---- */
      if (tab === 'notifications') {
        const { notifications, events } = await adminApi('/api/admin/notifications');
        const map = new Map(notifications.map((n) => [n.provider, n]));
        const eventState = {
          admin_entrypoint: true,
          admin_login: true,
          ip_blocked: true,
          source_down: true,
          api_key_abuse: true,
          api_key_request: true,
          feedback_new: true,
          ...(events || {})
        };
        const eventList = [
          'admin_entrypoint',
          'admin_login',
          'ip_blocked',
          'source_down',
          'api_key_abuse',
          'api_key_request',
          'feedback_new'
        ];
        const channels = [
          { id: 'telegram', name: 'Telegram', fields: [
            { key: 'token', label: 'admin.notify.tgToken', secret: true, ph: '123456789:AAH...' },
            { key: 'chatId', label: 'admin.notify.tgChat', secret: false, ph: '-1001234567890' },
            { key: 'parseMode', label: 'admin.notify.tgParse', secret: false, type: 'select', options: ['', 'MarkdownV2', 'HTML'] }
          ]},
          { id: 'lark', name: '飞书 / Lark', fields: [
            { key: 'url', label: 'admin.notify.webhookUrl', secret: false, type: 'url', ph: 'https://open.feishu.cn/open-apis/bot/v2/hook/...' }
          ]},
          { id: 'dingtalk', name: '钉钉 / DingTalk', fields: [
            { key: 'url', label: 'admin.notify.webhookUrl', secret: false, type: 'url', ph: 'https://oapi.dingtalk.com/robot/send?access_token=...' },
            { key: 'secret', label: 'admin.notify.dingSecret', secret: true, ph: 'SEC...' }
          ]},
          { id: 'webhook', name: 'Webhook', fields: [
            { key: 'url', label: 'admin.notify.webhookUrl', secret: false, type: 'url', ph: 'https://hooks.example.com/notify' }
          ]},
          { id: 'resend', name: 'Resend', fields: [
            { key: 'apiKey', label: 'admin.notify.apiKey', secret: true, ph: 're_...' },
            { key: 'from', label: 'admin.notify.from', secret: false, type: 'email', ph: 'OmniWall <noreply@example.com>' },
            { key: 'to', label: 'admin.notify.to', secret: false, type: 'email', ph: 'admin@example.com' }
          ]},
          { id: 'sendgrid', name: 'SendGrid', fields: [
            { key: 'apiKey', label: 'admin.notify.apiKey', secret: true, ph: 'SG....' },
            { key: 'from', label: 'admin.notify.from', secret: false, type: 'email', ph: 'noreply@example.com' },
            { key: 'to', label: 'admin.notify.to', secret: false, type: 'email', ph: 'admin@example.com' }
          ]}
        ];

        const drawNotify = () => {
          const active = channels.find((c) => c.id === store.admin.notifySelected) || channels[0];
          const saved = map.get(active.id);
          const cfg = saved?.config || {};
          const fromEnv = saved?.source === 'environment';

          body.innerHTML = `
            <div class="lg-panel stack-lg">
              <div>
                <h2 class="section-title">${esc(t('admin.notifyTitle'))}</h2>
                <p class="section-sub">${esc(t('admin.notifyDesc'))}</p>
              </div>

              <div class="channel-grid" id="ch-grid">
                ${channels.map((c) => {
                  const item = map.get(c.id);
                  return `
                    <button type="button" class="channel-tile ${c.id === active.id ? 'active' : ''}" data-ch="${c.id}">
                      <div class="row-between">
                        <strong>${esc(c.name)}</strong>
                        <span class="dot ${item?.enabled ? '' : 'off'}"></span>
                      </div>
                      <small>${esc(item ? (item.enabled ? t('admin.notify.configured') : t('admin.disabled')) : t('admin.notify.notSet'))}</small>
                    </button>
                  `;
                }).join('')}
              </div>

              <form class="provider-card" id="ch-form">
                <div class="row-between">
                  <strong>${esc(active.name)}</strong>
                  <label class="ios-switch">
                    <input type="checkbox" name="enabled" ${saved ? (saved.enabled ? 'checked' : '') : 'checked'}>
                    <span>${esc(t('admin.notify.enabled'))}</span>
                  </label>
                </div>
                ${active.fields.map((fld) => {
                  const existingVal = cfg[fld.key] || '';
                  const isRedacted = existingVal === '[REDACTED]' || (fld.key === 'url' && String(existingVal).includes('[REDACTED]'));
                  if (fld.type === 'select') {
                    return `
                      <div class="field">
                        <label>${esc(t(fld.label))}</label>
                        <select class="select" name="f-${fld.key}">
                          ${fld.options.map((opt) => `<option value="${esc(opt)}" ${existingVal === opt ? 'selected' : ''}>${esc(opt || 'Plain Text')}</option>`).join('')}
                        </select>
                      </div>
                    `;
                  }
                  return `
                    <div class="field">
                      <label>${esc(t(fld.label))}</label>
                      <input class="input" name="f-${fld.key}" type="${fld.secret ? 'password' : (fld.type || 'text')}" value="${esc(fld.secret || isRedacted ? '' : existingVal)}" autocomplete="off" placeholder="${esc(isRedacted || (fld.secret && saved) ? t('admin.src.keepHint') : (fld.ph || ''))}">
                    </div>
                  `;
                }).join('')}
                <div class="row">
                  <button type="submit" class="btn btn-primary btn-sm">${esc(t('common.save'))}</button>
                  <button type="button" class="btn btn-glass btn-sm" id="ch-test" ${saved ? '' : 'disabled'}>${esc(t('admin.notify.sendTest'))}</button>
                  ${saved && !fromEnv ? `<button type="button" class="btn btn-danger btn-sm" id="ch-del">${esc(t('common.delete'))}</button>` : ''}
                </div>
              </form>
            </div>

            <form class="lg-panel stack-lg" id="ev-form">
              <div>
                <h2 class="section-title">${esc(t('admin.notify.eventsTitle'))}</h2>
                <p class="section-sub">${esc(t('admin.notify.eventsDesc'))}</p>
              </div>
              <div class="event-toggle-grid">
                ${eventList.map((evKey) => `
                  <div class="event-toggle-card">
                    <div class="event-toggle-info">
                      <strong>${esc(t(`admin.notify.ev.${evKey}`))}</strong>
                      <p>${esc(t(`admin.notify.ev.${evKey}Desc`))}</p>
                    </div>
                    <label class="ios-switch">
                      <input type="checkbox" name="ev-${evKey}" ${eventState[evKey] ? 'checked' : ''}>
                    </label>
                  </div>
                `).join('')}
              </div>
              <div class="row">
                <button type="submit" class="btn btn-primary btn-sm">${esc(t('common.save'))}</button>
              </div>
            </form>
          `;

          $('#ch-grid')?.addEventListener('click', (e) => {
            const tile = e.target.closest('[data-ch]');
            if (!tile) return;
            store.admin.notifySelected = tile.dataset.ch;
            drawNotify();
          });

          $('#ch-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
              const f = new FormData(e.target);
              const payload = {};
              for (const fld of active.fields) {
                const v = String(f.get(`f-${fld.key}`) || '').trim();
                if (v) payload[fld.key] = v;
                else if (!fld.secret && fld.key !== 'url') payload[fld.key] = '';
              }
              await adminApi(`/api/admin/notifications/${active.id}`, {
                method: 'PUT',
                body: JSON.stringify({ config: payload, enabled: Boolean(f.get('enabled')) }),
                requireCaptcha: true
              });
              toast(t('admin.saved'), 'ok');
              loadAdminTab('notifications');
            } catch (err) { toast(err.message, 'err'); }
          });

          $('#ch-test')?.addEventListener('click', async () => {
            try {
              await adminApi(`/api/admin/notifications/${active.id}/test`, {
                method: 'POST',
                body: JSON.stringify({ message: { text: `${store.pub.siteName || 'OmniWall'} 测试通知 / Test Notification` } })
              });
              toast(t('admin.notify.testSent'), 'ok');
            } catch (err) { toast(err.message, 'err'); }
          });

          $('#ch-del')?.addEventListener('click', async () => {
            try {
              await adminApi(`/api/admin/notifications/${active.id}`, { method: 'DELETE', requireCaptcha: true });
              toast(t('admin.notify.deleted'), 'ok');
              loadAdminTab('notifications');
            } catch (err) { toast(err.message, 'err'); }
          });

          $('#ev-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
              const f = new FormData(e.target);
              const nextEvents = {};
              for (const evKey of eventList) {
                nextEvents[evKey] = Boolean(f.get(`ev-${evKey}`));
                eventState[evKey] = nextEvents[evKey];
              }
              await adminApi('/api/admin/notifications/events', {
                method: 'PUT',
                body: JSON.stringify({ events: nextEvents }),
                requireCaptcha: true
              });
              toast(t('admin.notify.eventsSaved'), 'ok');
            } catch (err) { toast(err.message, 'err'); }
          });
        };

        drawNotify();
        return;
      }

      /* ---- PRO API KEYS & APPLICATIONS APPROVAL CENTER ---- */
      if (tab === 'keys') {
        const [d, appData] = await Promise.all([
          adminApi('/api/admin/api-keys'),
          adminApi('/api/admin/api-key-requests')
        ]);
        const keys = d.apiKeys || [];
        const apps = appData.applications || [];
        const appCounts = appData.counts || { total: apps.length, pending: 0, approved: 0, rejected: 0 };
        const activeCount = keys.filter((k) => k.enabled && !k.expired).length;
        const totalCalls = keys.reduce((acc, k) => acc + Number(k.request_count || 0), 0);
        const subTab = store.admin.keysSubTab === 'apps' ? 'apps' : 'list';
        const ALL_SRC = ['pixabay', 'unsplash', 'pexels', 'bing'];

        const formatExpiryBadge = (k) => {
          if (!k.expires_at) return `<span class="badge">${esc(t('admin.keyNeverExpires'))}</span>`;
          if (k.expired) return `<span class="badge badge-err">${esc(t('admin.keyExpired'))} (${esc(k.expires_at.slice(0, 10))})</span>`;
          const daysLeft = Math.max(0, Math.ceil((Date.parse(k.expires_at) - Date.now()) / 86400000));
          return `<span class="badge ${daysLeft <= 7 ? 'badge-warn' : ''}">${esc(t('admin.keyExpiresIn'))}: ${esc(k.expires_at.slice(0, 10))} (${daysLeft}d)</span>`;
        };

        body.innerHTML = `
          <div class="lg-panel stack-lg">
            <div class="row-between">
              <div>
                <h2 class="section-title">${esc(t('admin.keysTitle'))}</h2>
                <p class="section-sub">${esc(t('admin.keysDesc'))}</p>
              </div>
              <div class="segmented" id="keys-sub-seg">
                <button type="button" class="seg-btn ${subTab === 'list' ? 'active' : ''}" data-ksub="list">${esc(t('admin.keysTabList'))} (${keys.length})</button>
                <button type="button" class="seg-btn ${subTab === 'apps' ? 'active' : ''}" data-ksub="apps">${esc(t('admin.keysTabApps'))} (${appCounts.pending})</button>
              </div>
            </div>

            <div class="stat-grid">
              <div class="stat-tile clickable" data-ksub-tile="list"><strong>${keys.length}</strong><span>${esc(t('admin.keysStatTotal'))}</span></div>
              <div class="stat-tile clickable" data-ksub-tile="list"><strong>${activeCount}</strong><span>${esc(t('admin.keysStatActive'))}</span></div>
              <div class="stat-tile"><strong>${totalCalls}</strong><span>${esc(t('admin.keysStatCalls'))}</span></div>
              <div class="stat-tile clickable" data-ksub-tile="apps"><strong>${appCounts.pending}</strong><span>${esc(t('admin.keysStatPending'))}</span></div>
            </div>

            ${store.admin.createdKey ? `
              <div class="callout ok stack">
                <strong>${esc(t('admin.newKeyWarn'))}</strong>
                <div class="code-box">${esc(store.admin.createdKey)}</div>
                <div class="row">
                  <button type="button" class="btn btn-primary btn-sm" id="copy-new-key">${esc(t('common.copy'))}</button>
                  <button type="button" class="btn btn-glass btn-sm" id="copy-new-key-curl">${esc(t('admin.keyCopyCurl'))}</button>
                </div>
              </div>
            ` : ''}

            ${subTab === 'list' ? `
              <form class="provider-card" id="ad-key-form">
                <div class="grid-2">
                  <div class="field"><label>${esc(t('admin.keyName'))}</label><input class="input" name="name" required placeholder="my-blog-prod"></div>
                  <div class="field"><label>${esc(t('admin.keyDesc'))}</label><input class="input" name="description" placeholder="${esc(t('admin.keyDescPh'))}"></div>
                </div>
                <div class="grid-2">
                  <div class="field"><label>${esc(t('admin.keyLimit'))}</label><input class="input" name="rateLimit" type="number" min="1" max="1000000" placeholder="120"></div>
                  <div class="field"><label>${esc(t('admin.keyDailyLimit'))}</label><input class="input" name="dailyLimit" type="number" min="1" max="100000000" placeholder="10000"></div>
                </div>
                <div class="grid-2">
                  <div class="field">
                    <label>${esc(t('admin.keyExpiry'))}</label>
                    <select class="select" name="expiresInDays">
                      <option value="0">${esc(t('docs.dur.0'))}</option>
                      <option value="7">${esc(t('docs.dur.7'))}</option>
                      <option value="30" selected>${esc(t('docs.dur.30'))}</option>
                      <option value="90">${esc(t('docs.dur.90'))}</option>
                      <option value="365">${esc(t('docs.dur.365'))}</option>
                    </select>
                  </div>
                  <div class="field">
                    <label>${esc(t('admin.keyCustomExpiry'))}</label>
                    <input class="input" name="expiresAt" type="datetime-local">
                  </div>
                </div>
                <div class="grid-2">
                  <div class="field">
                    <label>${esc(t('admin.keySources'))}</label>
                    <div class="chip-check-row">
                      ${ALL_SRC.map((s) => `<label class="chip-check"><input type="checkbox" name="allowedSources" value="${s}"><span>${s.toUpperCase()}</span></label>`).join('')}
                    </div>
                  </div>
                  <div class="field">
                    <label>${esc(t('admin.keyOrigins'))}</label>
                    <input class="input" name="allowedOrigins" placeholder="${esc(t('admin.keyOriginsPh'))}">
                  </div>
                </div>
                <div class="row-between">
                  <label class="ios-switch"><input type="checkbox" name="unlimited" checked><span>${esc(t('admin.keyUnlimited'))}</span></label>
                  <button type="submit" class="btn btn-primary btn-sm">${esc(t('admin.createKey'))}</button>
                </div>
              </form>

              <div class="stack">
                ${keys.map((k) => {
                  const isEditing = store.admin.editingKeyId === k.id;
                  const srcList = Array.isArray(k.allowed_sources) ? k.allowed_sources : [];
                  const oriList = Array.isArray(k.allowed_origins) ? k.allowed_origins : [];
                  return `
                    <div class="provider-card">
                      <div class="row-between">
                        <div class="row">
                          <strong>${esc(k.name)}</strong>
                          <span class="badge ${!k.enabled ? 'badge-warn' : k.expired ? 'badge-err' : 'badge-ok'}">${esc(!k.enabled ? t('admin.disabled') : k.expired ? t('admin.keyExpired') : t('admin.enabled'))}</span>
                          ${k.unlimited ? '<span class="badge badge-blue">unlimited</span>' : `<span class="badge">${k.rate_limit ?? 'default'}/m${k.daily_limit ? ` · ${k.daily_limit}/d` : ''}</span>`}
                          <span class="badge badge-blue">${esc(t('admin.keyCacheBadge'))}</span>
                          ${formatExpiryBadge(k)}
                        </div>
                        <div class="row">
                          <button type="button" class="btn btn-glass btn-sm" data-edit-key="${k.id}">${esc(t('admin.keyEdit'))}</button>
                          <button type="button" class="btn btn-glass btn-sm" data-rotate-key="${k.id}">${esc(t('admin.keyRotate'))}</button>
                          <button type="button" class="btn btn-glass btn-sm" data-toggle-key="${k.id}" data-next="${k.enabled ? 0 : 1}">${esc(k.enabled ? t('admin.disable') : t('admin.enable'))}</button>
                          <button type="button" class="btn btn-danger btn-sm" data-del-key="${k.id}">${esc(t('admin.revoke'))}</button>
                        </div>
                      </div>
                      ${k.description ? `<p class="provider-desc">${esc(k.description)}</p>` : ''}
                      <div class="key-meta-grid">
                        <span>Prefix: <code>${esc(k.key_prefix)}…</code></span>
                        <span>${esc(t('admin.keyCalls'))}: <strong>${k.request_count}</strong></span>
                        <span>${esc(t('admin.keyLastUsed'))}: ${esc(k.last_used_at || t('admin.keyNeverUsed'))}${k.last_used_ip ? ` (${esc(k.last_used_ip)})` : ''}</span>
                        ${srcList.length ? `<span>Sources: ${esc(srcList.join(', '))}</span>` : ''}
                        ${oriList.length ? `<span>Origins: ${esc(oriList.join(', '))}</span>` : ''}
                        ${k.applicant_contact ? `<span>${esc(t('feedback.contact'))}: ${esc(k.applicant_contact)}</span>` : ''}
                      </div>
                      ${isEditing ? `
                        <form class="key-edit-panel" data-key-edit-form="${k.id}">
                          <div class="grid-2">
                            <div class="field"><label>${esc(t('admin.keyName'))}</label><input class="input" name="name" value="${esc(k.name)}" required></div>
                            <div class="field"><label>${esc(t('admin.keyDesc'))}</label><input class="input" name="description" value="${esc(k.description || '')}"></div>
                          </div>
                          <div class="grid-3">
                            <div class="field"><label>${esc(t('admin.keyLimit'))}</label><input class="input" name="rateLimit" type="number" min="1" value="${esc(k.rate_limit ?? '')}"></div>
                            <div class="field"><label>${esc(t('admin.keyDailyLimit'))}</label><input class="input" name="dailyLimit" type="number" min="1" value="${esc(k.daily_limit ?? '')}"></div>
                            <div class="field">
                              <label>${esc(t('admin.keyExpiry'))}</label>
                              <select class="select" name="expiresInDays">
                                <option value="">(Keep current)</option>
                                <option value="7">+7d</option>
                                <option value="30">+30d</option>
                                <option value="90">+90d</option>
                                <option value="365">+365d</option>
                                <option value="0">${esc(t('docs.dur.0'))}</option>
                              </select>
                            </div>
                          </div>
                          <div class="grid-2">
                            <div class="field">
                              <label>${esc(t('admin.keySources'))}</label>
                              <div class="chip-check-row">
                                ${ALL_SRC.map((s) => `<label class="chip-check"><input type="checkbox" name="allowedSources" value="${s}" ${srcList.includes(s) ? 'checked' : ''}><span>${s.toUpperCase()}</span></label>`).join('')}
                              </div>
                            </div>
                            <div class="field">
                              <label>${esc(t('admin.keyOrigins'))}</label>
                              <input class="input" name="allowedOrigins" value="${esc(oriList.join(', '))}">
                            </div>
                          </div>
                          <div class="row-between">
                            <label class="ios-switch"><input type="checkbox" name="unlimited" ${k.unlimited ? 'checked' : ''}><span>${esc(t('admin.keyUnlimited'))}</span></label>
                            <button type="submit" class="btn btn-primary btn-sm">${esc(t('common.save'))}</button>
                          </div>
                        </form>
                      ` : ''}
                    </div>
                  `;
                }).join('') || `<p class="muted">${esc(t('admin.emptyKeys'))}</p>`}
              </div>
            ` : `
              <div class="stack">
                ${apps.map((ap) => {
                  const stCls = ap.status === 'approved' ? 'badge-ok' : ap.status === 'rejected' ? 'badge-err' : 'badge-warn';
                  const stTxt = ap.status === 'approved' ? t('docs.applyStatusApproved') : ap.status === 'rejected' ? t('docs.applyStatusRejected') : t('docs.applyStatusPending');
                  return `
                    <form class="provider-card" data-app-review="${ap.id}">
                      <div class="row-between">
                        <div class="row">
                          <strong>${esc(ap.application_code)} · ${esc(ap.applicant_name)}</strong>
                          <span class="badge ${stCls}">${esc(stTxt)}</span>
                          <span class="badge">${esc(ap.requested_duration_days === 0 ? t('docs.dur.0') : `${ap.requested_duration_days}d`)}</span>
                        </div>
                        <span class="field-hint">${esc(ap.created_at || '')}</span>
                      </div>
                      <p class="ticket-content">${esc(ap.purpose)}</p>
                      <div class="ticket-meta">
                        <span>${esc(t('feedback.contact'))}: <strong>${esc(ap.contact)}</strong></span>
                        ${ap.website ? `<span>URL: ${esc(ap.website)}</span>` : ''}
                        ${ap.reviewed_at ? `<span>Reviewed: ${esc(ap.reviewed_at)}</span>` : ''}
                      </div>
                      ${ap.status === 'pending' ? `
                        <div class="key-edit-panel">
                          <div class="grid-3">
                            <div class="field">
                              <label>${esc(t('admin.keyExpiry'))}</label>
                              <select class="select" name="expiresInDays">
                                <option value="7" ${ap.requested_duration_days === 7 ? 'selected' : ''}>${esc(t('docs.dur.7'))}</option>
                                <option value="30" ${ap.requested_duration_days === 30 ? 'selected' : ''}>${esc(t('docs.dur.30'))}</option>
                                <option value="90" ${ap.requested_duration_days === 90 ? 'selected' : ''}>${esc(t('docs.dur.90'))}</option>
                                <option value="365" ${ap.requested_duration_days === 365 ? 'selected' : ''}>${esc(t('docs.dur.365'))}</option>
                                <option value="0" ${ap.requested_duration_days === 0 ? 'selected' : ''}>${esc(t('docs.dur.0'))}</option>
                              </select>
                            </div>
                            <div class="field">
                              <label>${esc(t('admin.keyOrigins'))}</label>
                              <input class="input" name="allowedOrigins" placeholder="${esc(t('admin.keyOriginsPh'))}">
                            </div>
                            <div class="field">
                              <label>${esc(t('admin.appReviewNote'))}</label>
                              <input class="input" name="reviewNote" placeholder="${esc(t('admin.appReviewNotePh'))}">
                            </div>
                          </div>
                          <div class="row-between">
                            <label class="ios-switch"><input type="checkbox" name="unlimited" checked><span>${esc(t('admin.keyUnlimited'))}</span></label>
                            <div class="row">
                              <button type="submit" class="btn btn-primary btn-sm">${esc(t('admin.appApprove'))}</button>
                              <button type="button" class="btn btn-danger btn-sm" data-app-reject="${ap.id}">${esc(t('admin.appReject'))}</button>
                            </div>
                          </div>
                        </div>
                      ` : `
                        <div class="row-between">
                          <span class="field-hint">${esc(ap.review_note || '')}</span>
                          <button type="button" class="btn btn-danger btn-sm" data-app-del="${ap.id}">${esc(t('common.delete'))}</button>
                        </div>
                      `}
                    </form>
                  `;
                }).join('') || `<p class="muted">${esc(t('admin.appEmpty'))}</p>`}
              </div>
            `}
          </div>
        `;

        $('#keys-sub-seg')?.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-ksub]');
          if (!btn) return;
          store.admin.keysSubTab = btn.dataset.ksub;
          loadAdminTab('keys');
        });
        $('#copy-new-key')?.addEventListener('click', () => copyText(store.admin.createdKey));
        $('#copy-new-key-curl')?.addEventListener('click', () => copyText(`curl -H "X-API-Key: ${store.admin.createdKey}" "${location.origin}/api/random?info=true"`));

        $('#ad-key-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const f = new FormData(e.target);
            const rl = String(f.get('rateLimit') || '').trim();
            const dl = String(f.get('dailyLimit') || '').trim();
            const expCustom = String(f.get('expiresAt') || '').trim();
            const expDays = Number(f.get('expiresInDays') || 0);
            const res = await adminApi('/api/admin/api-keys', {
              method: 'POST',
              body: JSON.stringify({
                name: String(f.get('name')).trim(),
                description: String(f.get('description') || '').trim(),
                unlimited: Boolean(f.get('unlimited')),
                rateLimit: rl ? Number(rl) : null,
                dailyLimit: dl ? Number(dl) : null,
                ...(expCustom ? { expiresAt: new Date(expCustom).toISOString() } : { expiresInDays: expDays }),
                allowedSources: f.getAll('allowedSources'),
                allowedOrigins: String(f.get('allowedOrigins') || '').trim()
              }),
              requireCaptcha: true
            });
            store.admin.createdKey = res.key || '';
            toast(t('admin.saved'), 'ok');
            loadAdminTab('keys');
          } catch (err) { toast(err.message, 'err'); }
        });

        $$('[data-key-edit-form]', body).forEach((form) => {
          form.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
              const id = form.dataset.keyEditForm;
              const f = new FormData(form);
              const rl = String(f.get('rateLimit') || '').trim();
              const dl = String(f.get('dailyLimit') || '').trim();
              const expDays = String(f.get('expiresInDays') || '').trim();
              const payload = {
                name: String(f.get('name') || '').trim(),
                description: String(f.get('description') || '').trim(),
                unlimited: Boolean(f.get('unlimited')),
                rateLimit: rl ? Number(rl) : null,
                dailyLimit: dl ? Number(dl) : null,
                allowedSources: f.getAll('allowedSources'),
                allowedOrigins: String(f.get('allowedOrigins') || '').trim()
              };
              if (expDays !== '') payload.expiresInDays = Number(expDays);
              await adminApi(`/api/admin/api-keys/${id}`, { method: 'PATCH', body: JSON.stringify(payload), requireCaptcha: true });
              store.admin.editingKeyId = null;
              toast(t('admin.saved'), 'ok');
              loadAdminTab('keys');
            } catch (err) { toast(err.message, 'err'); }
          });
        });

        $$('[data-app-review]', body).forEach((form) => {
          form.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
              const id = form.dataset.appReview;
              const f = new FormData(form);
              const res = await adminApi(`/api/admin/api-key-requests/${id}/approve`, {
                method: 'POST',
                body: JSON.stringify({
                  unlimited: Boolean(f.get('unlimited')),
                  expiresInDays: Number(f.get('expiresInDays') || 0),
                  allowedOrigins: String(f.get('allowedOrigins') || '').trim(),
                  reviewNote: String(f.get('reviewNote') || '').trim()
                }),
                requireCaptcha: true
              });
              store.admin.createdKey = res.key || '';
              toast(t('admin.appApprovedMsg'), 'ok');
              loadAdminTab('keys');
            } catch (err) { toast(err.message, 'err'); }
          });
        });

        body.onclick = async (e) => {
          try {
            const tile = e.target.closest('[data-ksub-tile]');
            if (tile) {
              store.admin.keysSubTab = tile.dataset.ksubTile;
              loadAdminTab('keys');
              return;
            }
            const ed = e.target.closest('[data-edit-key]');
            if (ed) {
              const id = Number(ed.dataset.editKey);
              store.admin.editingKeyId = store.admin.editingKeyId === id ? null : id;
              loadAdminTab('keys');
              return;
            }
            const rot = e.target.closest('[data-rotate-key]');
            if (rot) {
              if (!window.confirm(t('admin.keyRotateConfirm'))) return;
              const res = await adminApi(`/api/admin/api-keys/${rot.dataset.rotateKey}/rotate`, { method: 'POST', requireCaptcha: true });
              store.admin.createdKey = res.key || '';
              toast(t('admin.keyRotated'), 'ok');
              loadAdminTab('keys');
              return;
            }
            const tog = e.target.closest('[data-toggle-key]');
            if (tog) {
              await adminApi(`/api/admin/api-keys/${tog.dataset.toggleKey}`, { method: 'PATCH', body: JSON.stringify({ enabled: tog.dataset.next === '1' }), requireCaptcha: true });
              loadAdminTab('keys');
              return;
            }
            const del = e.target.closest('[data-del-key]');
            if (del) {
              await adminApi(`/api/admin/api-keys/${del.dataset.delKey}`, { method: 'DELETE', requireCaptcha: true });
              loadAdminTab('keys');
              return;
            }
            const rej = e.target.closest('[data-app-reject]');
            if (rej) {
              const form = rej.closest('[data-app-review]');
              const note = String(form?.querySelector('input[name="reviewNote"]')?.value || '').trim();
              await adminApi(`/api/admin/api-key-requests/${rej.dataset.appReject}/reject`, {
                method: 'POST',
                body: JSON.stringify({ reviewNote: note })
              });
              toast(t('admin.appRejectedMsg'), 'ok');
              loadAdminTab('keys');
              return;
            }
            const delApp = e.target.closest('[data-app-del]');
            if (delApp) {
              await adminApi(`/api/admin/api-key-requests/${delApp.dataset.appDel}`, { method: 'DELETE' });
              loadAdminTab('keys');
            }
          } catch (err) { toast(err.message, 'err'); }
        };
        return;
      }

      /* ---- PRESETS (ZERO JSON — VISUAL DROPDOWNS!) ---- */
      if (tab === 'presets') {
        const d = await adminApi('/api/admin/presets');
        body.innerHTML = `
          <div class="lg-panel stack-lg">
            <div>
              <h2 class="section-title">${esc(t('admin.presetsTitle'))}</h2>
              <p class="section-sub">${esc(t('admin.presetsDesc'))}</p>
            </div>
            <form class="provider-card" id="ad-preset-form">
              <div class="grid-2">
                <div class="field"><label>${esc(t('admin.presetName'))}</label><input class="input" name="name" required placeholder="hero-nature"></div>
                <div class="field"><label>${esc(t('admin.presetQuery'))}</label><input class="input" name="query" placeholder="nature"></div>
              </div>
              <div class="grid-2">
                <div class="field">
                  <label>${esc(t('explore.source'))}</label>
                  <select class="select" name="source">
                    <option value="random">${esc(t('common.random'))}</option>
                    <option value="pixabay">Pixabay</option>
                    <option value="unsplash">Unsplash</option>
                    <option value="pexels">Pexels</option>
                    <option value="bing">Bing</option>
                  </select>
                </div>
                <div class="field">
                  <label>${esc(t('explore.orientation'))}</label>
                  <select class="select" name="orientation">
                    <option value="">${esc(t('common.all'))}</option>
                    <option value="landscape">${esc(t('common.landscape'))}</option>
                    <option value="portrait">${esc(t('common.portrait'))}</option>
                  </select>
                </div>
              </div>
              <div class="row"><button type="submit" class="btn btn-primary btn-sm">${esc(t('admin.addPreset'))}</button></div>
            </form>
            <div class="stack">
              ${d.presets.map((p) => `
                <div class="item-row">
                  <div class="item-row-main">
                    <strong>${esc(p.name)}</strong>
                    <p>${esc(t('explore.query'))}: ${esc(p.config.query || 'wallpaper')} · ${esc(t('common.source'))}: ${esc(p.config.source || 'random')} · ${esc(t('explore.orientation'))}: ${esc(p.config.orientation || t('common.all'))}</p>
                  </div>
                  <div class="row">
                    <button type="button" class="btn btn-glass btn-sm" data-copy-preset="${esc(p.name)}">${esc(t('admin.copyPresetUrl'))}</button>
                    <button type="button" class="btn btn-danger btn-sm" data-del-preset="${p.id}">${esc(t('common.delete'))}</button>
                  </div>
                </div>
              `).join('') || `<p class="muted">${esc(t('admin.emptyPresets'))}</p>`}
            </div>
          </div>
        `;
        $('#ad-preset-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const f = new FormData(e.target);
            const cfg = {};
            const q = String(f.get('query') || '').trim();
            const src = String(f.get('source') || 'random');
            const ori = String(f.get('orientation') || '');
            if (q) cfg.query = q;
            if (src && src !== 'random') cfg.source = src;
            if (ori) cfg.orientation = ori;
            await adminApi('/api/admin/presets', { method: 'POST', body: JSON.stringify({ name: String(f.get('name')).trim(), config: cfg }), requireCaptcha: true });
            toast(t('admin.saved'), 'ok');
            loadAdminTab('presets');
          } catch (err) { toast(err.message, 'err'); }
        });
        body.onclick = async (e) => {
          const cp = e.target.closest('[data-copy-preset]');
          if (cp) copyText(`${location.origin}/api/random?preset=${encodeURIComponent(cp.dataset.copyPreset)}`);
          const del = e.target.closest('[data-del-preset]');
          if (del) {
            try {
              await adminApi(`/api/admin/presets/${del.dataset.delPreset}`, { method: 'DELETE', requireCaptcha: true });
              loadAdminTab('presets');
            } catch (err) { toast(err.message, 'err'); }
          }
        };
        return;
      }

      /* ---- IMAGE CACHE MANAGER (VISUAL GALLERY + TTL + SCOPED CLEAR) ---- */
      if (tab === 'cache') {
        const [cacheData, settingsRes] = await Promise.all([
          adminApi('/api/admin/cache'),
          adminApi('/api/admin/settings')
        ]);
        const s = settingsRes.settings || {};
        const sum = cacheData.summary || { poolCount: 0, dailyCount: 0, recentCount: 0, cacheTtlSeconds: 900, recentTtlSeconds: 300 };
        const poolImages = cacheData.poolImages || [];
        const dailyImages = cacheData.dailyImages || [];
        const activeTab = store.admin.cacheTab === 'daily' ? 'daily' : 'pool';
        const cacheTtl = Number(s.imageCacheTtlSeconds ?? sum.cacheTtlSeconds ?? 900);
        const recentTtl = Number(s.imageRecentTtlSeconds ?? sum.recentTtlSeconds ?? 300);

        const formatTtl = (sec) => {
          if (sec >= 86400 && sec % 86400 === 0) return `${sec / 86400}d`;
          if (sec >= 3600 && sec % 3600 === 0) return `${sec / 3600}h`;
          if (sec >= 60 && sec % 60 === 0) return `${sec / 60}m`;
          return `${sec}s`;
        };

        const renderCacheItems = () => {
          if (activeTab === 'daily') {
            if (!dailyImages.length) return `<p class="muted">${esc(t('admin.cache.emptyDaily'))}</p>`;
            return `
              <div class="cache-grid">
                ${dailyImages.map((img) => `
                  <div class="cache-card">
                    <div class="cache-thumb">
                      <img src="${esc(img.url)}" alt="${esc(img.title || img.day)}" loading="lazy" referrerpolicy="no-referrer">
                      <span class="cache-thumb-badge">${esc((img.source || 'wall').toUpperCase())}</span>
                    </div>
                    <div class="cache-meta">
                      <strong>${esc(img.title || img.day)}</strong>
                      <small>${esc(t('admin.cache.day'))}: ${esc(img.day)} · ${esc(img.orientation || t('common.all'))}</small>
                      <small>${esc(t('common.author'))}: ${esc(img.author || '-')}</small>
                    </div>
                    <div class="cache-actions">
                      <a class="btn btn-glass btn-sm" href="${esc(img.url)}" target="_blank" rel="noopener noreferrer">${esc(t('common.openOriginal'))}</a>
                      <button type="button" class="btn btn-danger btn-sm" data-rm-cache="daily" data-day="${esc(img.day)}" data-ori="${esc(img.orientation || '')}">${esc(t('admin.cache.remove'))}</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            `;
          }
          if (!poolImages.length) return `<p class="muted">${esc(t('admin.cache.emptyPool'))}</p>`;
          return `
            <div class="cache-grid">
              ${poolImages.map((img) => `
                <div class="cache-card">
                  <div class="cache-thumb">
                    <img src="${esc(img.url)}" alt="${esc(img.title || img.query || 'wallpaper')}" loading="lazy" referrerpolicy="no-referrer">
                    <span class="cache-thumb-badge">${esc((img.source || 'wall').toUpperCase())}</span>
                  </div>
                  <div class="cache-meta">
                    <strong>${esc(img.title || img.query || 'Wallpaper')}</strong>
                    <small>${esc(t('admin.cache.query'))}: ${esc(img.query || 'wallpaper')} · ${esc(img.orientation || t('common.all'))}</small>
                    <small>${esc(t('admin.cache.expires'))}: ${esc(img.expires_at || '-')}</small>
                  </div>
                  <div class="cache-actions">
                    <a class="btn btn-glass btn-sm" href="${esc(img.url)}" target="_blank" rel="noopener noreferrer">${esc(t('common.openOriginal'))}</a>
                    <button type="button" class="btn btn-danger btn-sm" data-rm-cache="pool" data-ckey="${esc(img.cache_key)}" data-url="${esc(img.url)}">${esc(t('admin.cache.remove'))}</button>
                  </div>
                </div>
              `).join('')}
            </div>
          `;
        };

        body.innerHTML = `
          <div class="lg-panel stack-lg">
            <div class="row-between">
              <div>
                <h2 class="section-title">${esc(t('admin.cacheTitle'))}</h2>
                <p class="section-sub">${esc(t('admin.cacheDesc'))}</p>
              </div>
              <button type="button" class="btn btn-glass btn-sm" id="cache-refresh">${esc(t('common.reload'))}</button>
            </div>
            <div class="stat-grid">
              <div class="stat-tile"><strong>${sum.poolCount}</strong><span>${esc(t('admin.cache.poolCount'))}</span></div>
              <div class="stat-tile"><strong>${sum.dailyCount}</strong><span>${esc(t('admin.cache.dailyCount'))}</span></div>
              <div class="stat-tile"><strong>${sum.recentCount}</strong><span>${esc(t('admin.cache.recentCount'))}</span></div>
              <div class="stat-tile"><strong>${esc(formatTtl(cacheTtl))}</strong><span>${esc(t('admin.cache.ttl'))}</span></div>
            </div>
          </div>

          <form class="lg-panel stack-lg" id="cache-ttl-form">
            <div>
              <strong>${esc(t('admin.cache.ttlTitle'))}</strong>
              <p class="section-sub mt-8">${esc(t('admin.cache.ttlDesc'))}</p>
            </div>
            <div class="grid-2">
              <div class="field">
                <label>${esc(t('admin.cacheTtl'))}</label>
                <div class="row">
                  <input class="input w-short" id="c-ttl-in" name="imageCacheTtlSeconds" type="number" min="1" max="604800" value="${esc(cacheTtl)}" required>
                  <div class="segmented" id="c-ttl-presets">
                    <button type="button" class="seg-btn ${cacheTtl === 900 ? 'active' : ''}" data-cttl="900">15m</button>
                    <button type="button" class="seg-btn ${cacheTtl === 3600 ? 'active' : ''}" data-cttl="3600">1h</button>
                    <button type="button" class="seg-btn ${cacheTtl === 21600 ? 'active' : ''}" data-cttl="21600">6h</button>
                    <button type="button" class="seg-btn ${cacheTtl === 86400 ? 'active' : ''}" data-cttl="86400">24h</button>
                  </div>
                </div>
              </div>
              <div class="field">
                <label>${esc(t('admin.recentTtl'))}</label>
                <div class="row">
                  <input class="input w-short" id="r-ttl-in" name="imageRecentTtlSeconds" type="number" min="1" max="604800" value="${esc(recentTtl)}" required>
                  <div class="segmented" id="r-ttl-presets">
                    <button type="button" class="seg-btn ${recentTtl === 300 ? 'active' : ''}" data-rttl="300">5m</button>
                    <button type="button" class="seg-btn ${recentTtl === 1800 ? 'active' : ''}" data-rttl="1800">30m</button>
                    <button type="button" class="seg-btn ${recentTtl === 3600 ? 'active' : ''}" data-rttl="3600">1h</button>
                  </div>
                </div>
              </div>
            </div>
            <div class="row-between">
              <button type="submit" class="btn btn-primary btn-sm">${esc(t('common.save'))}</button>
              <div class="row">
                <button type="button" class="btn btn-glass btn-sm" data-clear-scope="pool">${esc(t('admin.cache.clearPool'))}</button>
                <button type="button" class="btn btn-glass btn-sm" data-clear-scope="daily">${esc(t('admin.cache.clearDaily'))}</button>
                <button type="button" class="btn btn-glass btn-sm" data-clear-scope="recent">${esc(t('admin.cache.clearRecent'))}</button>
                <button type="button" class="btn btn-danger btn-sm" data-clear-scope="all">${esc(t('admin.cache.clearAll'))}</button>
              </div>
            </div>
          </form>

          <div class="lg-panel stack-lg">
            <div class="row-between">
              <div class="segmented" id="cache-view-seg">
                <button type="button" class="seg-btn ${activeTab === 'pool' ? 'active' : ''}" data-ctab="pool">${esc(t('admin.cache.tabPool'))} (${poolImages.length})</button>
                <button type="button" class="seg-btn ${activeTab === 'daily' ? 'active' : ''}" data-ctab="daily">${esc(t('admin.cache.tabDaily'))} (${dailyImages.length})</button>
              </div>
            </div>
            ${renderCacheItems()}
          </div>
        `;

        $('#cache-refresh')?.addEventListener('click', () => loadAdminTab('cache'));
        $('#c-ttl-presets')?.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-cttl]');
          if (!btn) return;
          const inp = $('#c-ttl-in');
          if (inp) inp.value = btn.dataset.cttl;
          $$('#c-ttl-presets .seg-btn').forEach((el) => el.classList.toggle('active', el === btn));
        });
        $('#r-ttl-presets')?.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-rttl]');
          if (!btn) return;
          const inp = $('#r-ttl-in');
          if (inp) inp.value = btn.dataset.rttl;
          $$('#r-ttl-presets .seg-btn').forEach((el) => el.classList.toggle('active', el === btn));
        });
        $('#cache-view-seg')?.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-ctab]');
          if (!btn) return;
          store.admin.cacheTab = btn.dataset.ctab;
          loadAdminTab('cache');
        });
        $('#cache-ttl-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const f = new FormData(e.target);
            const next = {
              ...s,
              imageCacheTtlSeconds: Number(f.get('imageCacheTtlSeconds') || 900),
              imageRecentTtlSeconds: Number(f.get('imageRecentTtlSeconds') || 300)
            };
            await adminApi('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ settings: next }), requireCaptcha: true });
            toast(t('admin.saved'), 'ok');
            loadAdminTab('cache');
          } catch (err) { toast(err.message, 'err'); }
        });
        body.onclick = async (e) => {
          const clr = e.target.closest('[data-clear-scope]');
          if (clr) {
            try {
              const res = await adminApi('/api/admin/cache/clear', {
                method: 'POST',
                body: JSON.stringify({ scope: clr.dataset.clearScope }),
                requireCaptcha: true
              });
              toast(`${t('admin.cacheCleared')}${res.cleared}`, 'ok');
              loadAdminTab('cache');
            } catch (err) { toast(err.message, 'err'); }
            return;
          }
          const rm = e.target.closest('[data-rm-cache]');
          if (rm) {
            try {
              const payload = rm.dataset.rmCache === 'daily'
                ? { kind: 'daily', day: rm.dataset.day, orientation: rm.dataset.ori }
                : { kind: 'pool', cacheKey: rm.dataset.ckey, url: rm.dataset.url };
              await adminApi('/api/admin/cache/item', {
                method: 'DELETE',
                body: JSON.stringify(payload),
                requireCaptcha: true
              });
              toast(t('admin.cache.removed'), 'ok');
              loadAdminTab('cache');
            } catch (err) { toast(err.message, 'err'); }
          }
        };
        return;
      }

      /* ---- FEEDBACK (FULL ADMIN TRIAGE & REPLY CONSOLE) ---- */
      if (tab === 'feedback') {
        const params = new URLSearchParams();
        if (store.admin.feedbackFilter) params.set('status', store.admin.feedbackFilter);
        if (store.admin.feedbackType) params.set('type', store.admin.feedbackType);
        if (store.admin.feedbackSearch) params.set('q', store.admin.feedbackSearch);
        const qs = params.toString() ? `?${params.toString()}` : '';
        const d = await adminApi(`/api/admin/feedback${qs}`);
        const c = d.counts || { total: d.feedback.length, pending: 0, in_progress: 0, resolved: 0, closed: 0, security: 0 };
        const statuses = ['', 'pending', 'in_progress', 'resolved', 'closed'];
        const typeBadge = (tp) => {
          const cls = tp === 'security' ? 'badge-err' : tp === 'bug' ? 'badge-warn' : tp === 'feature' ? 'badge-blue' : '';
          return `<span class="badge ${cls}">${esc(t(`feedback.t.${tp}`) || tp)}</span>`;
        };
        const statusBadge = (st) => {
          const cls = st === 'resolved' ? 'badge-ok' : st === 'in_progress' ? 'badge-blue' : st === 'pending' ? 'badge-warn' : '';
          return `<span class="badge ${cls}">${esc(t(`admin.st.${st}`) || st)}</span>`;
        };

        body.innerHTML = `
          <div class="lg-panel stack-lg">
            <div class="row-between">
              <div>
                <h2 class="section-title">${esc(t('admin.feedbackTitle'))}</h2>
                <p class="section-sub">${esc(t('admin.feedbackDesc'))}</p>
              </div>
              ${c.security > 0 ? `<span class="badge badge-err">${esc(t('admin.fbStatSecurity'))}: ${c.security}</span>` : ''}
            </div>

            <div class="stat-grid">
              <div class="stat-tile clickable" data-fst-tile=""><strong>${c.total}</strong><span>${esc(t('admin.fbStatAll'))}</span></div>
              <div class="stat-tile clickable" data-fst-tile="pending"><strong>${c.pending}</strong><span>${esc(t('admin.st.pending'))}</span></div>
              <div class="stat-tile clickable" data-fst-tile="in_progress"><strong>${c.in_progress}</strong><span>${esc(t('admin.st.in_progress'))}</span></div>
              <div class="stat-tile clickable" data-fst-tile="resolved"><strong>${c.resolved}</strong><span>${esc(t('admin.st.resolved'))}</span></div>
            </div>

            <div class="stack">
              <div class="row-between">
                <div class="segmented" id="fb-filter">
                  ${statuses.map((st) => `<button type="button" class="seg-btn ${store.admin.feedbackFilter === st ? 'active' : ''}" data-fst="${st}">${esc(st ? t(`admin.st.${st}`) : t('common.all'))}</button>`).join('')}
                </div>
                <div class="row">
                  <select class="select select-auto" id="fb-type-filter">
                    <option value="" ${store.admin.feedbackType === '' ? 'selected' : ''}>${esc(t('common.all'))}</option>
                    <option value="bug" ${store.admin.feedbackType === 'bug' ? 'selected' : ''}>${esc(t('feedback.t.bug'))}</option>
                    <option value="feature" ${store.admin.feedbackType === 'feature' ? 'selected' : ''}>${esc(t('feedback.t.feature'))}</option>
                    <option value="security" ${store.admin.feedbackType === 'security' ? 'selected' : ''}>${esc(t('feedback.t.security'))}</option>
                    <option value="other" ${store.admin.feedbackType === 'other' ? 'selected' : ''}>${esc(t('feedback.t.other'))}</option>
                  </select>
                </div>
              </div>
              <form class="row" id="fb-search-form">
                <input class="input" id="fb-search-input" value="${esc(store.admin.feedbackSearch)}" placeholder="${esc(t('admin.feedbackSearch'))}">
                <button type="submit" class="btn btn-glass btn-sm">${esc(t('common.reload'))}</button>
              </form>
            </div>

            <div class="stack">
              ${d.feedback.map((x) => `
                <form class="provider-card" data-fb-form="${x.id}">
                  <div class="row-between">
                    <div class="row">
                      <strong>#${x.id} ${esc(x.title || 'Feedback')}</strong>
                      ${typeBadge(x.type)}
                      ${statusBadge(x.status)}
                      ${x.tracking_code ? `<button type="button" class="badge" data-copy-track="${esc(x.tracking_code)}">${esc(x.tracking_code)}</button>` : ''}
                    </div>
                    <span class="field-hint">${esc(x.created_at || '')}</span>
                  </div>

                  <p class="ticket-content">${esc(x.content)}</p>

                  <div class="ticket-meta">
                    ${x.contact ? `<span>${esc(t('feedback.contact'))}: ${esc(x.contact)}</span>` : ''}
                    ${x.page_url ? `<span>URL: ${esc(x.page_url)}</span>` : ''}
                    ${x.user_agent ? `<span>UA: ${esc(x.user_agent.slice(0, 80))}</span>` : ''}
                  </div>

                  <div class="fb-triage-box">
                    <div class="grid-2">
                      <div class="field">
                        <label>${esc(t('admin.publicReply'))}</label>
                        <textarea class="textarea fb-textarea-sm" name="publicReply" placeholder="${esc(t('admin.publicReplyPh'))}">${esc(x.public_reply || '')}</textarea>
                      </div>
                      <div class="field">
                        <label>${esc(t('admin.adminNote'))}</label>
                        <textarea class="textarea fb-textarea-sm" name="adminNote" placeholder="${esc(t('admin.adminNotePh'))}">${esc(x.admin_note || '')}</textarea>
                      </div>
                    </div>
                    <div class="row-between">
                      <div class="row">
                        <select class="select select-auto" name="status">
                          ${['pending', 'in_progress', 'resolved', 'closed'].map((s) => `<option value="${s}" ${x.status === s ? 'selected' : ''}>${esc(t(`admin.st.${s}`))}</option>`).join('')}
                        </select>
                        <button type="submit" class="btn btn-primary btn-sm">${esc(t('admin.saveTriage'))}</button>
                      </div>
                      <button type="button" class="btn btn-danger btn-sm" data-del-fb="${x.id}">${esc(t('common.delete'))}</button>
                    </div>
                  </div>
                </form>
              `).join('') || `<p class="muted">${esc(t('admin.noFeedback'))}</p>`}
            </div>
          </div>
        `;

        $('#fb-filter')?.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-fst]');
          if (!btn) return;
          store.admin.feedbackFilter = btn.dataset.fst;
          loadAdminTab('feedback');
        });
        $('#fb-type-filter')?.addEventListener('change', (e) => {
          store.admin.feedbackType = e.target.value;
          loadAdminTab('feedback');
        });
        $('#fb-search-form')?.addEventListener('submit', (e) => {
          e.preventDefault();
          store.admin.feedbackSearch = String($('#fb-search-input')?.value || '').trim();
          loadAdminTab('feedback');
        });

        $$('[data-fb-form]', body).forEach((form) => {
          form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const id = form.dataset.fbForm;
            const f = new FormData(form);
            try {
              await adminApi(`/api/admin/feedback/${id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  status: String(f.get('status') || 'pending'),
                  publicReply: String(f.get('publicReply') || ''),
                  adminNote: String(f.get('adminNote') || '')
                })
              });
              toast(t('admin.feedbackUpdated'), 'ok');
              loadAdminTab('feedback');
            } catch (err) { toast(err.message, 'err'); }
          });
        });

        body.onclick = async (e) => {
          const tile = e.target.closest('[data-fst-tile]');
          if (tile) {
            store.admin.feedbackFilter = tile.dataset.fstTile;
            loadAdminTab('feedback');
            return;
          }
          const cp = e.target.closest('[data-copy-track]');
          if (cp) {
            copyText(cp.dataset.copyTrack);
            return;
          }
          const del = e.target.closest('[data-del-fb]');
          if (del) {
            if (!window.confirm(t('admin.feedbackDeleteConfirm'))) return;
            try {
              await adminApi(`/api/admin/feedback/${del.dataset.delFb}`, { method: 'DELETE' });
              toast(t('admin.feedbackDeleted'), 'ok');
              loadAdminTab('feedback');
            } catch (err) { toast(err.message, 'err'); }
          }
        };
        return;
      }

      /* ---- SYSTEM & 2FA ---- */
      if (tab === 'system') {
        const [d, sess] = await Promise.all([adminApi('/api/admin/settings'), adminApi('/api/admin/session'), refreshPublicConfig()]);
        store.admin.totpEnabled = Boolean(sess.totpEnabled);
        const s = d.settings || {};
        const dur = Number(s.adminPathDurationSeconds ?? 86400);
        const logoUrl = store.pub.siteLogoUrl || '';
        const logoSrc = store.pub.siteLogoSource || 'default';
        body.innerHTML = `
          <form class="lg-panel stack-lg" id="sys-form">
            <div>
              <h2 class="section-title">${esc(t('admin.systemTitle'))}</h2>
              <p class="section-sub">${esc(t('admin.systemDesc'))}</p>
            </div>

            <div class="provider-card">
              <div class="row-between">
                <strong>${esc(t('admin.siteLogo'))}</strong>
                <span class="badge ${logoSrc === 'default' ? '' : 'badge-ok'}">${esc(t(`admin.logoMode.${logoSrc}`))}</span>
              </div>
              <p class="provider-desc">${esc(t('admin.siteLogoHint'))}</p>
              <div class="row">
                <div class="logo-box ${logoUrl ? 'has-logo' : ''}" id="logo-preview">
                  ${logoUrl ? `<img src="${esc(logoUrl)}" alt="Logo">` : DEFAULT_LOGO_SVG}
                </div>
                <div class="stack">
                  <div class="row">
                    <input type="file" id="logo-file-input" class="hidden" accept=".png,.jpg,.jpeg,.ico,.webp,.svg,image/png,image/jpeg,image/x-icon,image/webp,image/svg+xml">
                    <button type="button" class="btn btn-primary btn-sm" id="logo-upload-btn">${esc(t('admin.logoUpload'))}</button>
                    <button type="button" class="btn btn-glass btn-sm" id="logo-reset-btn" ${logoSrc === 'default' ? 'disabled' : ''}>${esc(t('admin.logoReset'))}</button>
                  </div>
                </div>
              </div>
              <div class="grid-2">
                <div class="field">
                  <label>${esc(t('admin.siteName'))}</label>
                  <input class="input" name="siteName" value="${esc(s.siteName ?? store.pub.siteName ?? 'OmniWall')}">
                </div>
                <div class="field">
                  <label>${esc(t('admin.siteFavicon'))}</label>
                  <input class="input" name="siteFavicon" value="${esc(s.siteFavicon ?? '')}" placeholder="https://example.com/logo.png">
                </div>
              </div>
              <div class="field">
                <label>${esc(t('admin.publicBaseUrl'))}</label>
                <input class="input" name="publicBaseUrl" type="url" value="${esc(s.publicBaseUrl ?? '')}" placeholder="https://wall.doge99.me">
                <span class="field-hint">${esc(t('admin.publicBaseUrlHint'))}</span>
              </div>
            </div>

            <div class="provider-card">
              <div class="row-between">
                <strong>${esc(t('admin.rate.title'))}</strong>
                <button type="button" class="btn btn-glass btn-sm" id="rate-default-btn">${esc(t('admin.rate.resetDefault'))}</button>
              </div>
              <p class="provider-desc">${esc(t('admin.rate.desc'))}</p>
              <div class="grid-3">
                <div class="field">
                  <label>${esc(t('admin.rate.minute'))}</label>
                  <input class="input" id="rl-min" name="apiRatePerMinute" type="number" min="1" max="10000" value="${esc(s.apiRatePerMinute ?? store.pub.rateLimits?.perMinute ?? 30)}" required>
                </div>
                <div class="field">
                  <label>${esc(t('admin.rate.hour'))}</label>
                  <input class="input" id="rl-hour" name="apiRatePerHour" type="number" min="1" max="100000" value="${esc(s.apiRatePerHour ?? store.pub.rateLimits?.perHour ?? 300)}" required>
                </div>
                <div class="field">
                  <label>${esc(t('admin.rate.day'))}</label>
                  <input class="input" id="rl-day" name="apiRatePerDay" type="number" min="1" max="1000000" value="${esc(s.apiRatePerDay ?? store.pub.rateLimits?.perDay ?? 1500)}" required>
                </div>
              </div>
            </div>

            <div class="grid-2">
              <div class="field">
                <label>${esc(t('admin.cacheTtl'))}</label>
                <input class="input" name="imageCacheTtlSeconds" type="number" min="1" max="604800" value="${esc(s.imageCacheTtlSeconds ?? 900)}">
              </div>
              <div class="field">
                <label>${esc(t('admin.recentTtl'))}</label>
                <input class="input" name="imageRecentTtlSeconds" type="number" min="1" max="604800" value="${esc(s.imageRecentTtlSeconds ?? 300)}">
              </div>
            </div>
            <div class="field">
              <label>${esc(t('admin.monitorIntervalLabel'))}</label>
              <div class="row">
                <input class="input w-short" id="mon-int-input" name="sourceMonitorIntervalSeconds" type="number" min="60" max="86400" value="${esc(s.sourceMonitorIntervalSeconds ?? store.pub.sourceMonitorIntervalSeconds ?? 600)}" required>
                <div class="segmented" id="mon-int-presets">
                  <button type="button" class="seg-btn" data-mint="300">5m</button>
                  <button type="button" class="seg-btn" data-mint="600">10m</button>
                  <button type="button" class="seg-btn" data-mint="1800">30m</button>
                  <button type="button" class="seg-btn" data-mint="3600">1h</button>
                </div>
              </div>
            </div>
            <div class="field">
              <label>${esc(t('admin.uiKeyRotationLabel'))}</label>
              <div class="row">
                <input class="input w-short" id="ui-rot-input" name="uiKeyRotationSeconds" type="number" min="60" max="300" value="${esc(s.uiKeyRotationSeconds ?? store.pub.uiKeyRotationSeconds ?? 180)}" required>
                <div class="segmented" id="ui-rot-presets">
                  <button type="button" class="seg-btn" data-urot="60">1m</button>
                  <button type="button" class="seg-btn" data-urot="120">2m</button>
                  <button type="button" class="seg-btn" data-urot="180">3m</button>
                  <button type="button" class="seg-btn" data-urot="300">5m</button>
                </div>
              </div>
              <span class="field-hint">${esc(t('admin.uiKeyRotationHint'))}</span>
            </div>
            <div class="field">
              <label>${esc(t('admin.durationLabel'))}</label>
              <div class="row">
                <input class="input w-short" id="dur-input" name="adminPathDurationSeconds" type="number" min="300" max="31536000" value="${esc(dur)}" required>
                <div class="segmented" id="dur-presets">
                  <button type="button" class="seg-btn ${dur === 3600 ? 'active' : ''}" data-dur="3600">1h</button>
                  <button type="button" class="seg-btn ${dur === 86400 ? 'active' : ''}" data-dur="86400">24h</button>
                  <button type="button" class="seg-btn ${dur === 604800 ? 'active' : ''}" data-dur="604800">7d</button>
                  <button type="button" class="seg-btn ${dur === 2592000 ? 'active' : ''}" data-dur="2592000">30d</button>
                </div>
              </div>
            </div>
            <div class="row"><button type="submit" class="btn btn-primary btn-sm">${esc(t('common.save'))}</button></div>

            <details class="adv-details">
              <summary>${esc(t('admin.advJson'))}</summary>
              <div class="stack mt-12">
                <textarea class="textarea mono" id="adv-json-box">${esc(JSON.stringify(s, null, 2))}</textarea>
                <div class="row"><button type="button" class="btn btn-glass btn-sm" id="adv-json-save">${esc(t('common.save'))}</button></div>
              </div>
            </details>
          </form>

          <div class="lg-panel stack">
            <div class="row-between">
              <div>
                <strong>${esc(t('admin.totpTitle'))}</strong>
                <p class="section-sub mt-8">${esc(t('admin.totpDesc'))}</p>
              </div>
              <span class="badge ${store.admin.totpEnabled ? 'badge-ok' : 'badge-warn'}">${esc(store.admin.totpEnabled ? t('admin.enabled') : t('admin.disabled'))}</span>
            </div>
            <div class="row">
              <button type="button" class="btn btn-primary btn-sm" id="totp-gen">${esc(t('admin.totpGen'))}</button>
              ${store.admin.totpEnabled ? `<button type="button" class="btn btn-danger btn-sm" id="totp-disable">${esc(t('admin.totpDisable'))}</button>` : ''}
            </div>
            <div class="totp-bind hidden" id="totp-out">
              <div class="qr-frame"><img id="totp-qr-img" alt="2FA QR Code"></div>
              <div class="stack">
                <p class="provider-desc">${esc(t('admin.totpScanGuide'))}</p>
                <div class="code-box" id="totp-secret-box"></div>
                <div class="row">
                  <button type="button" class="btn btn-glass btn-sm" id="totp-copy-secret">${esc(t('admin.totpCopySecret'))}</button>
                  <button type="button" class="btn btn-glass btn-sm" id="totp-copy-uri">${esc(t('admin.totpCopyUri'))}</button>
                </div>
              </div>
            </div>
            <form class="row" id="totp-verify-form">
              <input class="input" name="code" inputmode="numeric" placeholder="${esc(t('admin.totpCode'))}" required>
              <button type="submit" class="btn btn-glass btn-sm">${esc(t('admin.totpVerify'))}</button>
            </form>
          </div>
        `;

        $('#logo-upload-btn')?.addEventListener('click', () => $('#logo-file-input')?.click());
        $('#logo-file-input')?.addEventListener('change', async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          if (file.size > 512 * 1024) {
            toast(t('admin.logoTooBig'), 'err');
            e.target.value = '';
            return;
          }
          const reader = new FileReader();
          reader.onload = async () => {
            try {
              await adminApi('/api/admin/logo', { method: 'POST', body: JSON.stringify({ dataUrl: String(reader.result || '') }), requireCaptcha: true });
              await refreshPublicConfig();
              toast(t('admin.logoUploaded'), 'ok');
              loadAdminTab('system');
            } catch (err) { toast(err.message, 'err'); }
          };
          reader.readAsDataURL(file);
        });

        $('#logo-reset-btn')?.addEventListener('click', async () => {
          try {
            await adminApi('/api/admin/logo', { method: 'DELETE', requireCaptcha: true });
            await refreshPublicConfig();
            toast(t('admin.logoResetDone'), 'ok');
            loadAdminTab('system');
          } catch (err) { toast(err.message, 'err'); }
        });

        $('#rate-default-btn')?.addEventListener('click', () => {
          const m = $('#rl-min'); const h = $('#rl-hour'); const d2 = $('#rl-day');
          if (m) m.value = '30';
          if (h) h.value = '300';
          if (d2) d2.value = '1500';
        });

        $('#mon-int-presets')?.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-mint]');
          if (!btn) return;
          const inp = $('#mon-int-input');
          if (inp) inp.value = btn.dataset.mint;
        });

        $('#ui-rot-presets')?.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-urot]');
          if (!btn) return;
          const inp = $('#ui-rot-input');
          if (inp) inp.value = btn.dataset.urot;
        });

        $('#dur-presets')?.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-dur]');
          if (!btn) return;
          const inp = $('#dur-input');
          if (inp) inp.value = btn.dataset.dur;
          $$('#dur-presets .seg-btn').forEach((el) => el.classList.toggle('active', el === btn));
        });

        $('#sys-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const f = new FormData(e.target);
            const next = {
              ...s,
              siteName: String(f.get('siteName') || 'OmniWall').trim(),
              siteFavicon: String(f.get('siteFavicon') || '').trim(),
              publicBaseUrl: String(f.get('publicBaseUrl') || '').trim().replace(/\/$/, ''),
              apiRatePerMinute: Number(f.get('apiRatePerMinute') || 30),
              apiRatePerHour: Number(f.get('apiRatePerHour') || 300),
              apiRatePerDay: Number(f.get('apiRatePerDay') || 1500),
              imageCacheTtlSeconds: Number(f.get('imageCacheTtlSeconds') || 900),
              imageRecentTtlSeconds: Number(f.get('imageRecentTtlSeconds') || 300),
              sourceMonitorIntervalSeconds: Number(f.get('sourceMonitorIntervalSeconds') || 600),
              uiKeyRotationSeconds: Number(f.get('uiKeyRotationSeconds') || 180),
              adminPathDurationSeconds: Number(f.get('adminPathDurationSeconds') || 86400)
            };
            await adminApi('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ settings: next }), requireCaptcha: true });
            await refreshPublicConfig();
            toast(t('admin.saved'), 'ok');
            loadAdminTab('system');
          } catch (err) { toast(err.message, 'err'); }
        });

        $('#adv-json-save')?.addEventListener('click', async () => {
          try {
            let parsed;
            try { parsed = JSON.parse($('#adv-json-box')?.value || '{}'); } catch { toast(t('admin.invalidJson'), 'err'); return; }
            await adminApi('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ settings: parsed }), requireCaptcha: true });
            await refreshPublicConfig();
            toast(t('admin.saved'), 'ok');
            loadAdminTab('system');
          } catch (err) { toast(err.message, 'err'); }
        });

        let latestTotp = { secret: '', otpauth: '' };
        $('#totp-gen')?.addEventListener('click', async () => {
          try {
            const res = await adminApi('/api/admin/totp/setup', { method: 'POST', requireCaptcha: true });
            latestTotp = { secret: res.secret || '', otpauth: res.otpauth || '' };
            const out = $('#totp-out');
            const qrImg = $('#totp-qr-img');
            const secBox = $('#totp-secret-box');
            if (qrImg && res.qrDataUrl) qrImg.src = res.qrDataUrl;
            if (secBox) secBox.textContent = res.secret || '';
            if (out) out.classList.remove('hidden');
          } catch (err) { toast(err.message, 'err'); }
        });
        $('#totp-copy-secret')?.addEventListener('click', () => latestTotp.secret && copyText(latestTotp.secret));
        $('#totp-copy-uri')?.addEventListener('click', () => latestTotp.otpauth && copyText(latestTotp.otpauth));
        $('#totp-disable')?.addEventListener('click', async () => {
          try {
            await adminApi('/api/admin/totp', { method: 'DELETE', requireCaptcha: true });
            store.admin.totpEnabled = false;
            toast(t('admin.totpDisabled'), 'ok');
            loadAdminTab('system');
          } catch (err) { toast(err.message, 'err'); }
        });
        $('#totp-verify-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const code = String(new FormData(e.target).get('code') || '').trim();
            await adminApi('/api/admin/totp/verify', { method: 'POST', body: JSON.stringify({ code }), requireCaptcha: true });
            store.admin.totpEnabled = true;
            toast(t('admin.totpEnabled'), 'ok');
            loadAdminTab('system');
          } catch (err) { toast(err.message, 'err'); }
        });
      }
    } catch (err) {
      toast(err.message, 'err');
      body.innerHTML = `<div class="lg-panel muted">${esc(err.message)}</div>`;
    }
  }

  /* ===================== ROUTER & BOOT ===================== */
  async function refreshPublicConfig() {
    const { ok, data } = await fetchJson('/api/public/config');
    if (ok && data) {
      store.pub = { ...store.pub, ...data };
      applyChrome();
    }
  }

  function render() {
    applyChrome();
    const view = $('#app-view');
    if (!view) return;
    const p = location.pathname;
    if (isAdminRoute(p)) {
      renderAdmin();
      return;
    }
    if (p === '/explore') return renderExplore(view);
    if (p === '/featured') return renderFeatured(view);
    if (p === '/daily') return renderDaily(view);
    if (p === '/url-builder') return renderBuilder(view);
    if (p === '/docs') return renderDocs(view);
    if (p === '/feedback') return renderFeedback(view);
    renderHome(view);
  }

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-nav]');
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(link.dataset.nav);
  });

  window.addEventListener('popstate', render);

  $('#lang-toggle')?.addEventListener('click', () => {
    store.lang = store.lang === 'zh' ? 'en' : 'zh';
    localStorage.setItem('omniwall_lang', store.lang);
    render();
  });

  $('#theme-toggle')?.addEventListener('click', () => {
    store.theme = store.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('omniwall_theme', store.theme);
    applyChrome();
  });

  (async () => {
    await refreshPublicConfig();
    if (!store.ambientUrl && window.OmniWallUiApi) {
      window.OmniWallUiApi.fetchWallpaper({ mode: 'daily' }).then(({ ok, data }) => {
        if (ok && data?.url) setAmbientWallpaper(data.url);
      });
    }
    if (isAdminRoute()) {
      const { ok, data } = await fetchJson('/api/admin/session');
      if (ok && data.authenticated) {
        store.admin.authenticated = true;
        store.admin.username = data.username || 'admin';
        store.admin.csrf = data.csrfToken || '';
        store.admin.totpEnabled = Boolean(data.totpEnabled);
      }
    }
    render();
  })();
})();
