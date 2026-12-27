(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const store = {
    lang: localStorage.getItem('omniwall_lang') || ((navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en'),
    theme: localStorage.getItem('omniwall_theme') || 'dark',
    explore: { query: 'wallpaper', source: 'random', orientation: '', reload: false, current: null, history: [] },
    featured: { category: 'nature', items: [] },
    daily: { orientation: '', current: null },
    builder: { endpoint: '/api/random', query: 'nature', source: 'random', orientation: '', info: true, reload: false, noStore: false, apiKey: '', snippetTab: 'curl', lastJson: '', lastImage: '' },
    admin: { authenticated: false, username: '', csrf: '', tab: 'overview', createdKey: '', totpEnabled: false, needTotp: false }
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

  function applyChrome() {
    document.documentElement.lang = store.lang === 'zh' ? 'zh-CN' : 'en';
    document.documentElement.dataset.theme = store.theme;
    const langBtn = $('#lang-toggle');
    if (langBtn) langBtn.textContent = store.lang === 'zh' ? 'EN' : '中文';
    const themeBtn = $('#theme-toggle');
    if (themeBtn) themeBtn.textContent = store.theme === 'dark' ? '☀' : '☾';
    $$('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    const path = location.pathname;
    $$('.main-nav a').forEach((a) => {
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

  async function adminApi(path, opts = {}) {
    const method = opts.method || 'GET';
    const headers = {
      Accept: 'application/json',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(method !== 'GET' && store.admin.csrf ? { 'x-csrf-token': store.admin.csrf } : {})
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
          <div class="pill-badge">
            <span class="status-dot" id="health-dot"></span>
            <span id="health-text">${esc(t('home.badge'))}</span>
          </div>
          <h1>${esc(t('home.title1'))}<br><span class="gradient-text">${esc(t('home.title2'))}</span></h1>
          <p class="hero-lede">${esc(t('home.lede'))}</p>
          <div class="hero-actions">
            <a class="btn btn-primary" href="/explore" data-nav="/explore">${esc(t('home.ctaExplore'))}</a>
            <a class="btn btn-glass" href="/url-builder" data-nav="/url-builder">${esc(t('home.ctaBuilder'))}</a>
            <a class="btn btn-glass" href="/docs" data-nav="/docs">${esc(t('home.ctaDocs'))}</a>
          </div>
        </div>
        <div class="glass-panel hero-preview-card">
          <div class="preview-stage" id="home-stage">
            <div class="skeleton">${esc(t('common.loading'))}</div>
          </div>
          <div class="preview-bar">
            <div class="preview-meta" id="home-meta">
              <strong>${esc(t('home.previewTitle'))}</strong>
              <span>/api/random?info=true</span>
            </div>
            <button type="button" class="btn btn-glass btn-sm" id="home-shuffle">${esc(t('common.refresh'))}</button>
          </div>
        </div>
      </section>

      <section class="bento-grid">
        <article class="glass-card bento-card">
          <span class="tag tag-accent">01 · /api/random</span>
          <h3>${esc(t('home.f1Title'))}</h3>
          <p>${esc(t('home.f1Desc'))}</p>
          <a class="card-link" href="/explore" data-nav="/explore">${esc(t('home.f1Link'))}</a>
        </article>
        <article class="glass-card bento-card">
          <span class="tag tag-ok">02 · /api/daily</span>
          <h3>${esc(t('home.f2Title'))}</h3>
          <p>${esc(t('home.f2Desc'))}</p>
          <a class="card-link" href="/daily" data-nav="/daily">${esc(t('home.f2Link'))}</a>
        </article>
        <article class="glass-card bento-card">
          <span class="tag">03 · Builder</span>
          <h3>${esc(t('home.f3Title'))}</h3>
          <p>${esc(t('home.f3Desc'))}</p>
          <a class="card-link" href="/url-builder" data-nav="/url-builder">${esc(t('home.f3Link'))}</a>
        </article>
        <article class="glass-card bento-card">
          <span class="tag">04 · Ops</span>
          <h3>${esc(t('home.f4Title'))}</h3>
          <p>${esc(t('home.f4Desc'))}</p>
          <a class="card-link" href="/feedback" data-nav="/feedback">${esc(t('home.f4Link'))}</a>
        </article>
      </section>
    `;

    const loadHeroImage = async (reload = false) => {
      const stage = $('#home-stage');
      const meta = $('#home-meta');
      if (!stage) return;
      stage.innerHTML = `<div class="skeleton">${esc(t('common.loading'))}</div>`;
      const { ok, data } = await fetchJson(`/api/random?info=true${reload ? '&reload=true' : ''}`);
      if (!ok || !data.url) {
        stage.innerHTML = `<div class="skeleton">${esc(t('common.noImage'))}</div>`;
        return;
      }
      stage.innerHTML = `<img src="${esc(data.url)}" alt="${esc(data.title || 'Wallpaper')}">`;
      if (meta) {
        meta.innerHTML = `<strong>${esc(data.title || t('home.previewTitle'))}</strong><span>${esc(data.source || '')} · ${esc(data.author || 'Unknown')}</span>`;
      }
    };

    $('#home-shuffle')?.addEventListener('click', () => loadHeroImage(true));
    loadHeroImage(false);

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
          <span class="tag tag-accent">${esc(t('explore.eyebrow'))}</span>
          <h1>${esc(t('explore.title'))}</h1>
          <p>${esc(t('explore.desc'))}</p>
        </div>
      </div>

      <form class="glass-panel filter-bar" id="explore-form">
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
        <label class="check-pill">
          <input type="checkbox" name="reload" ${st.reload ? 'checked' : ''}>
          <span>${esc(t('explore.bypass'))}</span>
        </label>
        <button type="submit" class="btn btn-primary">${esc(t('explore.fetch'))}</button>
      </form>

      <div class="glass-panel">
        <div class="preview-stage tall" id="explore-stage">
          <div class="skeleton">${esc(t('common.loading'))}</div>
        </div>
        <div class="preview-bar mt-12">
          <div class="preview-meta" id="explore-meta">
            <strong>—</strong>
            <span>—</span>
          </div>
          <div class="row-actions">
            <button type="button" class="btn btn-glass btn-sm" id="ex-copy-img">${esc(t('common.copy'))}</button>
            <button type="button" class="btn btn-glass btn-sm" id="ex-copy-api">${esc(t('explore.copyApi'))}</button>
            <a class="btn btn-primary btn-sm" id="ex-open" href="#" target="_blank" rel="noopener noreferrer">${esc(t('common.openOriginal'))}</a>
          </div>
        </div>
      </div>

      <section class="glass-panel mt-18 ${st.history.length ? '' : 'hidden'}" id="ex-history-wrap">
        <div class="row-actions">
          <strong>${esc(t('explore.history'))}</strong>
          <span class="tag" id="ex-history-count">${st.history.length}</span>
        </div>
        <div class="history-strip" id="ex-history"></div>
      </section>
    `;

    const buildApiUrl = (includeInfo = false) => {
      const u = new URL('/api/random', location.origin);
      if (st.query) u.searchParams.set('query', st.query);
      if (st.source && st.source !== 'random') u.searchParams.set('source', st.source);
      if (st.orientation) u.searchParams.set('orientation', st.orientation);
      if (st.reload) u.searchParams.set('reload', 'true');
      if (includeInfo) u.searchParams.set('info', 'true');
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
      stage.innerHTML = `<img src="${esc(img.url)}" alt="${esc(img.title || 'Wallpaper')}">`;
      if (meta) {
        const badge = img.cached ? t('common.cached') : t('common.fresh');
        meta.innerHTML = `<strong>${esc(img.title || 'Wallpaper')}</strong><span>${esc(t('common.source'))}: ${esc(img.source)} · ${esc(t('common.author'))}: ${esc(img.author || 'Unknown')} · ${esc(badge)}</span>`;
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
      const { ok, data } = await fetchJson(buildApiUrl(true));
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
      st.reload = Boolean(f.get('reload'));
      runFetch();
    });

    $('#ex-copy-img')?.addEventListener('click', () => st.current?.url && copyText(st.current.url));
    $('#ex-copy-api')?.addEventListener('click', () => copyText(buildApiUrl(false)));
    $('#ex-history')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-hidx]');
      if (!btn) return;
      const item = st.history[Number(btn.dataset.hidx)];
      if (item) {
        st.current = item;
        drawCurrent(item);
      }
    });

    if (st.current) {
      drawCurrent(st.current);
      drawHistory();
    } else {
      runFetch();
    }
  }

  /* ===================== PAGE: FEATURED ===================== */
  function renderFeatured(view) {
    const categories = ['nature', 'minimal', 'architecture', 'ocean', 'night', 'abstract'];
    const st = store.featured;

    view.innerHTML = `
      <div class="page-head">
        <div>
          <span class="tag tag-accent">${esc(t('featured.eyebrow'))}</span>
          <h1>${esc(t('featured.title'))}</h1>
          <p>${esc(t('featured.desc'))}</p>
        </div>
        <button type="button" class="btn btn-primary" id="feat-refresh">${esc(t('featured.refreshAll'))}</button>
      </div>

      <div class="chip-row" id="feat-chips">
        ${categories.map((c) => `<button type="button" class="chip ${st.category === c ? 'active' : ''}" data-cat="${c}">${esc(t(`featured.cat.${c}`))}</button>`).join('')}
      </div>

      <div class="gallery-grid" id="feat-grid"></div>
    `;

    const loadGrid = async (reload = false) => {
      const grid = $('#feat-grid');
      if (!grid) return;
      grid.innerHTML = Array.from({ length: 6 }, () => `<article class="glass-card gallery-item"><div class="gallery-thumb"><div class="skeleton">${esc(t('common.loading'))}</div></div></article>`).join('');
      const results = [];
      const seen = new Set();
      for (let i = 0; i < 6; i++) {
        const { ok, data } = await fetchJson(`/api/random?query=${encodeURIComponent(st.category)}&info=true${reload || i > 0 ? '&reload=true' : ''}`);
        if (ok && data.url && !seen.has(data.url)) {
          seen.add(data.url);
          results.push(data);
        }
      }
      st.items = results;
      if (!results.length) {
        grid.innerHTML = `<div class="glass-panel">${esc(t('common.noImage'))}</div>`;
        return;
      }
      grid.innerHTML = results.map((item, idx) => `
        <article class="glass-card gallery-item">
          <div class="gallery-thumb">
            <img src="${esc(item.url)}" alt="${esc(item.title || st.category)}" loading="lazy">
          </div>
          <div class="gallery-foot">
            <span class="gallery-title">${esc(item.title || item.source)}</span>
            <div class="row-actions">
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
      $$('#feat-chips .chip').forEach((el) => el.classList.toggle('active', el.dataset.cat === st.category));
      loadGrid(true);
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
          <span class="tag tag-ok">${esc(t('daily.eyebrow'))} · ${todayStr}</span>
          <h1>${esc(t('daily.title'))}</h1>
          <p>${esc(t('daily.desc'))}</p>
        </div>
        <div class="chip-row" id="daily-ori">
          <button type="button" class="chip ${st.orientation === '' ? 'active' : ''}" data-ori="">${esc(t('common.all'))}</button>
          <button type="button" class="chip ${st.orientation === 'landscape' ? 'active' : ''}" data-ori="landscape">${esc(t('common.landscape'))}</button>
          <button type="button" class="chip ${st.orientation === 'portrait' ? 'active' : ''}" data-ori="portrait">${esc(t('common.portrait'))}</button>
        </div>
      </div>

      <div class="glass-panel">
        <div class="preview-stage tall" id="daily-stage">
          <div class="skeleton">${esc(t('common.loading'))}</div>
        </div>
        <div class="preview-bar mt-12">
          <div class="preview-meta" id="daily-meta">
            <strong>${esc(t('daily.today'))}: ${todayStr}</strong>
            <span>—</span>
          </div>
          <div class="row-actions">
            <button type="button" class="btn btn-glass btn-sm" id="daily-copy-img">${esc(t('common.copy'))}</button>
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
      const q = st.orientation ? `&orientation=${encodeURIComponent(st.orientation)}` : '';
      const { ok, data } = await fetchJson(`/api/daily?info=true${q}`);
      if (!ok || !data.url) {
        if (stage) stage.innerHTML = `<div class="skeleton">${esc(t('common.noImage'))}</div>`;
        return;
      }
      st.current = data;
      if (stage) stage.innerHTML = `<img src="${esc(data.url)}" alt="${esc(data.title || 'Daily wallpaper')}">`;
      if (meta) {
        meta.innerHTML = `<strong>${esc(data.title || t('daily.title'))}</strong><span>${esc(data.source)} · ${esc(data.author || 'Unknown')} · ${todayStr}</span>`;
      }
      if (open) open.href = data.source_url || data.url;
    };

    $('#daily-ori')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-ori]');
      if (!chip) return;
      st.orientation = chip.dataset.ori;
      $$('#daily-ori .chip').forEach((el) => el.classList.toggle('active', el.dataset.ori === st.orientation));
      loadDaily();
    });
    $('#daily-copy-img')?.addEventListener('click', () => st.current?.url && copyText(st.current.url));
    $('#daily-copy-api')?.addEventListener('click', () => {
      const q = st.orientation ? `?orientation=${encodeURIComponent(st.orientation)}` : '';
      copyText(`${location.origin}/api/daily${q}`);
    });

    loadDaily();
  }

  /* ===================== PAGE: URL BUILDER ===================== */
  function renderBuilder(view) {
    const st = store.builder;
    view.innerHTML = `
      <div class="page-head">
        <div>
          <span class="tag tag-accent">${esc(t('builder.eyebrow'))}</span>
          <h1>${esc(t('builder.title'))}</h1>
          <p>${esc(t('builder.desc'))}</p>
        </div>
      </div>

      <div class="split-grid">
        <form class="glass-panel stack" id="builder-form">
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
          <div class="form-grid-2">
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
          <div class="row-actions">
            <label class="check-pill"><input type="checkbox" name="info" ${st.info ? 'checked' : ''}><span>${esc(t('builder.info'))}</span></label>
            <label class="check-pill"><input type="checkbox" name="reload" ${st.reload ? 'checked' : ''}><span>${esc(t('builder.reload'))}</span></label>
            <label class="check-pill"><input type="checkbox" name="noStore" ${st.noStore ? 'checked' : ''}><span>${esc(t('builder.noStore'))}</span></label>
          </div>
          <div class="field">
            <label for="b-key">${esc(t('builder.apiKey'))}</label>
            <input class="input" id="b-key" name="apiKey" value="${esc(st.apiKey)}" placeholder="${esc(t('builder.apiKeyPlaceholder'))}" autocomplete="off">
          </div>
        </form>

        <div class="stack">
          <div class="glass-panel stack">
            <div class="row-actions">
              <strong>${esc(t('builder.generated'))}</strong>
              <button type="button" class="btn btn-glass btn-sm" id="b-copy-url">${esc(t('common.copy'))}</button>
              <button type="button" class="btn btn-primary btn-sm" id="b-test">${esc(t('builder.testBtn'))}</button>
            </div>
            <div class="code-box" id="b-url-out"></div>

            <div class="chip-row" id="b-snip-tabs">
              <button type="button" class="chip ${st.snippetTab === 'curl' ? 'active' : ''}" data-snip="curl">cURL</button>
              <button type="button" class="chip ${st.snippetTab === 'js' ? 'active' : ''}" data-snip="js">Fetch JS</button>
              <button type="button" class="chip ${st.snippetTab === 'html' ? 'active' : ''}" data-snip="html">HTML</button>
              <button type="button" class="chip ${st.snippetTab === 'md' ? 'active' : ''}" data-snip="md">Markdown</button>
            </div>
            <div class="code-box" id="b-snip-out"></div>
            <div class="row-actions">
              <button type="button" class="btn btn-glass btn-sm" id="b-copy-snip">${esc(t('common.copy'))}</button>
            </div>
          </div>

          <div class="glass-panel stack ${st.lastJson ? '' : 'hidden'}" id="b-res-panel">
            <strong>${esc(t('builder.response'))}</strong>
            <div class="preview-stage ${st.lastImage ? '' : 'hidden'}" id="b-res-img"></div>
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
      const useInfo = forceInfo === null ? st.info : forceInfo;
      if (useInfo) u.searchParams.set('info', 'true');
      if (st.reload) u.searchParams.set('reload', 'true');
      if (st.noStore) u.searchParams.set('noStore', 'true');
      return u.toString();
    };

    const makeSnippet = () => {
      const url = makeUrl();
      const imgUrl = makeUrl(false);
      if (st.snippetTab === 'curl') {
        return st.apiKey
          ? `curl -H "X-API-Key: ${st.apiKey}" \\\n  "${url}"`
          : `curl "${url}"`;
      }
      if (st.snippetTab === 'js') {
        const hdr = st.apiKey ? `, {\n  headers: { 'X-API-Key': '${st.apiKey}' }\n}` : '';
        return `const res = await fetch('${url}'${hdr});\nconst data = await res.json();\nconsole.log(data);`;
      }
      if (st.snippetTab === 'html') {
        return `<img src="${imgUrl}" alt="OmniWall wallpaper" loading="lazy" />`;
      }
      return `![OmniWall](${imgUrl})`;
    };

    const syncOutput = () => {
      const urlOut = $('#b-url-out');
      const snipOut = $('#b-snip-out');
      if (urlOut) urlOut.textContent = makeUrl();
      if (snipOut) snipOut.textContent = makeSnippet();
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
      st.reload = Boolean(f.get('reload'));
      st.noStore = Boolean(f.get('noStore'));
      st.apiKey = String(f.get('apiKey') || '').trim();
      syncOutput();
    };

    $('#builder-form')?.addEventListener('input', readForm);
    $('#builder-form')?.addEventListener('change', readForm);
    $('#b-snip-tabs')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-snip]');
      if (!btn) return;
      st.snippetTab = btn.dataset.snip;
      $$('#b-snip-tabs .chip').forEach((el) => el.classList.toggle('active', el.dataset.snip === st.snippetTab));
      syncOutput();
    });
    $('#b-copy-url')?.addEventListener('click', () => copyText(makeUrl()));
    $('#b-copy-snip')?.addEventListener('click', () => copyText(makeSnippet()));
    $('#b-test')?.addEventListener('click', async () => {
      const btn = $('#b-test');
      if (btn) { btn.disabled = true; btn.textContent = t('builder.testing'); }
      try {
        const headers = st.apiKey ? { 'X-API-Key': st.apiKey } : {};
        const { data } = await fetchJson(makeUrl(true), { headers });
        st.lastJson = JSON.stringify(data, null, 2);
        st.lastImage = data.url || '';
        const panel = $('#b-res-panel');
        const imgBox = $('#b-res-img');
        const jsonBox = $('#b-res-json');
        panel?.classList.remove('hidden');
        if (imgBox) {
          imgBox.classList.toggle('hidden', !st.lastImage);
          if (st.lastImage) imgBox.innerHTML = `<img src="${esc(st.lastImage)}" alt="Preview">`;
        }
        if (jsonBox) jsonBox.textContent = st.lastJson;
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = t('builder.testBtn'); }
      }
    });

    syncOutput();
  }

  /* ===================== PAGE: DOCS ===================== */
  function renderDocs(view) {
    const base = location.origin;
    view.innerHTML = `
      <div class="page-head">
        <div>
          <span class="tag tag-accent">${esc(t('docs.eyebrow'))}</span>
          <h1>${esc(t('docs.title'))}</h1>
          <p>${esc(t('docs.desc'))}</p>
        </div>
      </div>

      <div class="stack">
        <section class="glass-panel stack">
          <h2>${esc(t('docs.endpointsTitle'))}</h2>
          <div class="code-box">GET ${esc(base)}/api/random?query=nature&amp;source=pixabay&amp;info=true
GET ${esc(base)}/api/daily?orientation=landscape&amp;info=true
GET ${esc(base)}/healthz</div>
        </section>

        <section class="glass-panel stack">
          <h2>${esc(t('docs.paramsTitle'))}</h2>
          <div class="table-scroll">
            <table class="glass-table">
              <thead>
                <tr>
                  <th>${esc(t('docs.col.param'))}</th>
                  <th>${esc(t('docs.col.default'))}</th>
                  <th>${esc(t('docs.col.desc'))}</th>
                </tr>
              </thead>
              <tbody>
                <tr><td><code>query</code></td><td><code>wallpaper</code></td><td>${esc(t('docs.p.query'))}</td></tr>
                <tr><td><code>source</code></td><td><code>random</code></td><td>${esc(t('docs.p.source'))}</td></tr>
                <tr><td><code>orientation</code></td><td><code>""</code></td><td>${esc(t('docs.p.orientation'))}</td></tr>
                <tr><td><code>info</code></td><td><code>false</code></td><td>${esc(t('docs.p.info'))}</td></tr>
                <tr><td><code>reload</code></td><td><code>false</code></td><td>${esc(t('docs.p.reload'))}</td></tr>
                <tr><td><code>noStore</code></td><td><code>false</code></td><td>${esc(t('docs.p.noStore'))}</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <div class="split-grid">
          <section class="glass-panel stack">
            <h2>${esc(t('docs.authTitle'))}</h2>
            <p class="soft">${esc(t('docs.authDesc'))}</p>
            <div class="code-box">curl -H "X-API-Key: owk_your_key" \\
  "${esc(base)}/api/random?info=true"</div>
          </section>

          <section class="glass-panel stack">
            <h2>${esc(t('docs.deployTitle'))}</h2>
            <p class="soft">${esc(t('docs.deployDesc'))}</p>
            <div class="code-box">chmod +x install.sh deploy.sh
./install.sh          # 交互式安装与管理
./install.sh --update # 一键拉取更新并清理 &lt;none&gt; 镜像</div>
          </section>
        </div>
      </div>
    `;
  }

  /* ===================== PAGE: FEEDBACK ===================== */
  function renderFeedback(view) {
    view.innerHTML = `
      <div class="page-head">
        <div>
          <span class="tag tag-accent">${esc(t('feedback.eyebrow'))}</span>
          <h1>${esc(t('feedback.title'))}</h1>
          <p>${esc(t('feedback.desc'))}</p>
        </div>
      </div>

      <form class="glass-panel stack" id="feedback-form">
        <div class="field">
          <label for="fb-type">${esc(t('feedback.type'))}</label>
          <select class="select" id="fb-type" name="type">
            <option value="bug">${esc(t('feedback.t.bug'))}</option>
            <option value="feature">${esc(t('feedback.t.feature'))}</option>
            <option value="security">${esc(t('feedback.t.security'))}</option>
            <option value="other">${esc(t('feedback.t.other'))}</option>
          </select>
        </div>
        <div class="field">
          <label for="fb-title">${esc(t('feedback.subject'))}</label>
          <input class="input" id="fb-title" name="title" maxlength="200" required placeholder="${esc(t('feedback.subjectPlaceholder'))}">
        </div>
        <div class="field">
          <label for="fb-content">${esc(t('feedback.content'))}</label>
          <textarea class="textarea" id="fb-content" name="content" maxlength="2000" required placeholder="${esc(t('feedback.contentPlaceholder'))}"></textarea>
        </div>
        <div class="field">
          <label for="fb-contact">${esc(t('feedback.contact'))}</label>
          <input class="input" id="fb-contact" name="contact" maxlength="200" placeholder="${esc(t('feedback.contactPlaceholder'))}">
        </div>
        <div class="row-actions">
          <button type="submit" class="btn btn-primary" id="fb-submit">${esc(t('feedback.submit'))}</button>
        </div>
      </form>
    `;

    $('#feedback-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#fb-submit');
      if (btn) btn.disabled = true;
      try {
        const body = Object.fromEntries(new FormData(e.target));
        const { ok, data } = await fetchJson('/api/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        if (!ok) {
          toast(data.error || 'Submit failed', 'err');
          return;
        }
        toast(`${t('feedback.success')}${data.id}`, 'ok');
        e.target.reset();
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }

  /* ===================== PAGE: ADMIN ===================== */
  function renderAdmin() {
    const view = $('#app-view');
    if (!view) return;
    if (!store.admin.authenticated) {
      view.innerHTML = `
        <div class="login-wrap glass-panel stack">
          <div>
            <span class="tag tag-accent">${esc(t('admin.eyebrow'))}</span>
            <h1 class="mt-12">${esc(t('admin.loginTitle'))}</h1>
            <p class="soft">${esc(t('admin.loginDesc'))}</p>
          </div>
          <form class="stack" id="admin-login-form">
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
            <button type="submit" class="btn btn-primary">${esc(t('admin.signIn'))}</button>
          </form>
        </div>
      `;

      $('#admin-login-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const payload = Object.fromEntries(new FormData(e.target));
          const { ok, data } = await fetchJson('/api/admin/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(payload)
          });
          if (!ok) {
            if (data.totpRequired) {
              store.admin.needTotp = true;
              $('#ad-totp-wrap')?.classList.remove('hidden');
              $('#ad-totp')?.focus();
              toast(data.error === 'totp_required' ? t('admin.totpRequired') : (data.error || 'Invalid TOTP'), 'err');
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
          toast(err.message, 'err');
        }
      });
      return;
    }

    const tabs = ['overview', 'settings', 'keys', 'sources', 'presets', 'feedback', 'notifications', 'security'];
    view.innerHTML = `
      <div class="page-head">
        <div>
          <span class="tag tag-ok">${esc(t('admin.eyebrow'))} · ${esc(store.admin.username)}</span>
          <h1>${esc(t('admin.title'))}</h1>
        </div>
        <div class="row-actions">
          <button type="button" class="btn btn-glass btn-sm" id="ad-refresh">${esc(t('common.reload'))}</button>
          <button type="button" class="btn btn-danger btn-sm" id="ad-logout">${esc(t('admin.logout'))}</button>
        </div>
      </div>

      <div class="admin-tabs" id="ad-tabs">
        ${tabs.map((tab) => `<button type="button" class="chip ${store.admin.tab === tab ? 'active' : ''}" data-atab="${tab}">${esc(t(`admin.tab.${tab}`))}</button>`).join('')}
      </div>

      <div id="ad-body" class="glass-panel stack">
        <div class="muted">${esc(t('common.loading'))}</div>
      </div>
    `;

    $('#ad-refresh')?.addEventListener('click', () => loadAdminTab(store.admin.tab));
    $('#ad-logout')?.addEventListener('click', async () => {
      try { await adminApi('/api/admin/logout', { method: 'POST' }); } catch {}
      store.admin.authenticated = false;
      store.admin.csrf = '';
      toast(t('admin.signedOut'), 'ok');
      renderAdmin();
    });
    $('#ad-tabs')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-atab]');
      if (!btn) return;
      store.admin.tab = btn.dataset.atab;
      $$('#ad-tabs .chip').forEach((el) => el.classList.toggle('active', el.dataset.atab === store.admin.tab));
      loadAdminTab(store.admin.tab);
    });

    loadAdminTab(store.admin.tab);
  }

  async function loadAdminTab(tab) {
    const body = $('#ad-body');
    if (!body) return;
    body.onclick = null;
    body.onchange = null;
    body.innerHTML = `<div class="muted">${esc(t('common.loading'))}</div>`;
    try {
      if (tab === 'overview') {
        const [s, h, k, fb, ep] = await Promise.all([
          adminApi('/api/admin/settings'),
          adminApi('/api/admin/sources/health'),
          adminApi('/api/admin/api-keys'),
          adminApi('/api/admin/feedback'),
          adminApi('/api/admin/entrypoint')
        ]);
        const fullEp = ep.available && ep.path ? `${location.origin}${ep.path}` : '';
        body.innerHTML = `
          <div class="stat-grid">
            <div class="stat-card"><strong>${h.sources.length}</strong><span>${esc(t('admin.stat.sources'))}</span></div>
            <div class="stat-card"><strong>${k.apiKeys.length}</strong><span>${esc(t('admin.stat.keys'))}</span></div>
            <div class="stat-card"><strong>${fb.feedback.length}</strong><span>${esc(t('admin.stat.feedback'))}</span></div>
            <div class="stat-card"><strong>${Object.keys(s.settings).length}</strong><span>${esc(t('admin.stat.settings'))}</span></div>
          </div>
          <div class="stack">
            <strong>${esc(t('admin.entrypoint'))}</strong>
            <div class="code-box" id="ep-box">${esc(fullEp || t('admin.entrypointHidden'))}</div>
            <div class="row-actions">
              <button type="button" class="btn btn-glass btn-sm" id="ep-copy" ${fullEp ? '' : 'disabled'}>${esc(t('common.copy'))}</button>
              <button type="button" class="btn btn-primary btn-sm" id="ep-rotate">${esc(t('admin.rotateEntry'))}</button>
              <button type="button" class="btn btn-danger btn-sm" id="ov-clear">${esc(t('admin.clearCache'))}</button>
            </div>
          </div>
        `;
        let currentEpUrl = fullEp;
        $('#ep-copy')?.addEventListener('click', () => currentEpUrl && copyText(currentEpUrl));
        $('#ep-rotate')?.addEventListener('click', async () => {
          try {
            const next = await adminApi('/api/admin/entrypoint/rotate', { method: 'POST' });
            currentEpUrl = `${location.origin}${next.path}`;
            const box = $('#ep-box');
            if (box) box.textContent = currentEpUrl;
            const copyBtn = $('#ep-copy');
            if (copyBtn) copyBtn.disabled = false;
            history.replaceState({}, '', next.path);
            toast(t('admin.rotated'), 'ok');
          } catch (err) { toast(err.message, 'err'); }
        });
        $('#ov-clear')?.addEventListener('click', async () => {
          try {
            const res = await adminApi('/api/admin/cache/clear', { method: 'POST' });
            toast(`${t('admin.cacheCleared')}${res.cleared}`, 'ok');
          } catch (err) { toast(err.message, 'err'); }
        });
        return;
      }

      if (tab === 'settings') {
        const d = await adminApi('/api/admin/settings');
        const duration = d.settings.adminPathDurationSeconds ?? 86400;
        const fieldsHtml = Object.entries(d.config || {}).map(([k, v]) => `
          <div class="field">
            <label>${esc(v.label)} <span class="tag">${esc(v.source)}</span></label>
            <input class="input" name="cfg-${esc(k)}" type="${v.secret ? 'password' : 'text'}" placeholder="${esc(v.configured ? t('admin.configuredKeep') : t('admin.notConfigured'))}" autocomplete="off">
          </div>
        `).join('');
        body.innerHTML = `
          <form class="stack" id="ad-cfg-form">
            <h3>${esc(t('admin.runtimeSecrets'))}</h3>
            <p class="soft">${esc(t('admin.runtimeHint'))}</p>
            <div class="form-grid-2">${fieldsHtml}</div>
            <div class="row-actions"><button type="submit" class="btn btn-primary">${esc(t('admin.saveConfig'))}</button></div>
          </form>
          <hr class="hidden">
          <form class="stack mt-18" id="ad-set-form">
            <h3>${esc(t('admin.generalSettings'))}</h3>
            <div class="field">
              <label>${esc(t('admin.durationLabel'))}</label>
              <input class="input" name="adminPathDurationSeconds" type="number" min="300" max="31536000" step="1" value="${esc(duration)}" required>
            </div>
            <div class="field">
              <label>${esc(t('admin.jsonSettings'))}</label>
              <textarea class="textarea code-area" name="json">${esc(JSON.stringify(d.settings, null, 2))}</textarea>
            </div>
            <div class="row-actions"><button type="submit" class="btn btn-glass">${esc(t('admin.saveSettings'))}</button></div>
          </form>
        `;
        $('#ad-cfg-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const config = {};
            for (const [k, v] of new FormData(e.target).entries()) {
              if (k.startsWith('cfg-') && String(v).trim()) config[k.slice(4)] = String(v).trim();
            }
            await adminApi('/api/admin/config', { method: 'PUT', body: JSON.stringify({ config }) });
            toast(t('admin.saved'), 'ok');
            loadAdminTab('settings');
          } catch (err) { toast(err.message, 'err'); }
        });
        $('#ad-set-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const f = new FormData(e.target);
            let settings;
            try { settings = JSON.parse(String(f.get('json') || '{}')); } catch { toast(t('admin.invalidJson'), 'err'); return; }
            settings.adminPathDurationSeconds = Number(f.get('adminPathDurationSeconds'));
            await adminApi('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ settings }) });
            toast(t('admin.saved'), 'ok');
            loadAdminTab('settings');
          } catch (err) { toast(err.message, 'err'); }
        });
        return;
      }

      if (tab === 'keys') {
        const d = await adminApi('/api/admin/api-keys');
        body.innerHTML = `
          ${store.admin.createdKey ? `<div class="secret-banner stack"><strong>${esc(t('admin.newKeyWarn'))}</strong><div class="code-box">${esc(store.admin.createdKey)}</div><div class="row-actions"><button type="button" class="btn btn-glass btn-sm" id="copy-new-key">${esc(t('common.copy'))}</button></div></div>` : ''}
          <form class="filter-bar glass-card" id="ad-key-form">
            <div class="field">
              <label>${esc(t('admin.keyName'))}</label>
              <input class="input" name="name" required placeholder="my-app">
            </div>
            <div class="field">
              <label>${esc(t('admin.keyLimit'))}</label>
              <input class="input" name="rateLimit" type="number" min="1" max="1000000" placeholder="120">
            </div>
            <label class="check-pill"><input type="checkbox" name="unlimited"><span>${esc(t('admin.keyUnlimited'))}</span></label>
            <button type="submit" class="btn btn-primary">${esc(t('admin.createKey'))}</button>
          </form>
          <div class="item-list">
            ${d.apiKeys.map((k) => `
              <div class="item-row">
                <div class="item-row-main">
                  <strong>${esc(k.name)}</strong>
                  <span class="tag ${k.enabled ? 'tag-ok' : 'tag-warn'}">${esc(k.enabled ? t('admin.enabled') : t('admin.disabled'))}</span>
                  ${k.unlimited ? '<span class="tag tag-accent">unlimited</span>' : ''}
                  <p>${esc(k.key_prefix)}… · limit: ${k.rate_limit ?? 'default'}</p>
                </div>
                <div class="row-actions">
                  <button type="button" class="btn btn-glass btn-sm" data-toggle-key="${k.id}" data-next="${k.enabled ? 0 : 1}">${esc(k.enabled ? t('admin.disable') : t('admin.enable'))}</button>
                  <button type="button" class="btn btn-danger btn-sm" data-del-key="${k.id}">${esc(t('admin.revoke'))}</button>
                </div>
              </div>
            `).join('') || `<p class="muted">—</p>`}
          </div>
        `;
        $('#copy-new-key')?.addEventListener('click', () => copyText(store.admin.createdKey));
        $('#ad-key-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const f = new FormData(e.target);
            const rl = String(f.get('rateLimit') || '').trim();
            const res = await adminApi('/api/admin/api-keys', {
              method: 'POST',
              body: JSON.stringify({
                name: String(f.get('name')).trim(),
                unlimited: Boolean(f.get('unlimited')),
                rateLimit: rl ? Number(rl) : null
              })
            });
            store.admin.createdKey = res.key || '';
            toast(t('admin.saved'), 'ok');
            loadAdminTab('keys');
          } catch (err) { toast(err.message, 'err'); }
        });
        body.onclick = async (e) => {
          try {
            const tog = e.target.closest('[data-toggle-key]');
            if (tog) {
              await adminApi(`/api/admin/api-keys/${tog.dataset.toggleKey}`, {
                method: 'PATCH',
                body: JSON.stringify({ enabled: tog.dataset.next === '1' })
              });
              loadAdminTab('keys');
            }
            const del = e.target.closest('[data-del-key]');
            if (del) {
              await adminApi(`/api/admin/api-keys/${del.dataset.delKey}`, { method: 'DELETE' });
              loadAdminTab('keys');
            }
          } catch (err) { toast(err.message, 'err'); }
        };
        return;
      }

      if (tab === 'sources') {
        const d = await adminApi('/api/admin/sources/health');
        body.innerHTML = `
          <div class="item-list">
            ${d.sources.map((s) => `
              <div class="item-row">
                <div class="item-row-main">
                  <strong>${esc(s.source)}</strong>
                  <span class="tag tag-ok">configured</span>
                </div>
                <button type="button" class="btn btn-glass btn-sm" data-test-src="${esc(s.source)}">${esc(t('admin.testSource'))}</button>
              </div>
            `).join('')}
          </div>
        `;
        body.onclick = async (e) => {
          const btn = e.target.closest('[data-test-src]');
          if (!btn) return;
          btn.disabled = true;
          try {
            const { ok, data } = await fetchJson(`/api/random?source=${encodeURIComponent(btn.dataset.testSrc)}&info=true&reload=true`);
            toast(ok && data.url ? `${btn.dataset.testSrc}: ${t('admin.sourceOk')}` : `${btn.dataset.testSrc}: ${data.error || 'failed'}`, ok ? 'ok' : 'err');
          } finally {
            btn.disabled = false;
          }
        };
        return;
      }

      if (tab === 'presets') {
        const d = await adminApi('/api/admin/presets');
        body.innerHTML = `
          <form class="filter-bar glass-card" id="ad-preset-form">
            <div class="field"><label>${esc(t('admin.presetName'))}</label><input class="input" name="name" required placeholder="hero-nature"></div>
            <div class="field"><label>${esc(t('admin.presetJson'))}</label><input class="input" name="config" placeholder='{"query":"nature","source":"pixabay"}'></div>
            <button type="submit" class="btn btn-primary">${esc(t('admin.addPreset'))}</button>
          </form>
          <div class="item-list">
            ${d.presets.map((p) => `
              <div class="item-row">
                <div class="item-row-main"><strong>${esc(p.name)}</strong><p>${esc(JSON.stringify(p.config))}</p></div>
                <button type="button" class="btn btn-danger btn-sm" data-del-preset="${p.id}">${esc(t('common.delete'))}</button>
              </div>
            `).join('') || `<p class="muted">—</p>`}
          </div>
        `;
        $('#ad-preset-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const f = new FormData(e.target);
            let cfg;
            try { cfg = JSON.parse(String(f.get('config') || '{}')); } catch { toast(t('admin.invalidJson'), 'err'); return; }
            await adminApi('/api/admin/presets', {
              method: 'POST',
              body: JSON.stringify({ name: String(f.get('name')).trim(), config: cfg })
            });
            toast(t('admin.saved'), 'ok');
            loadAdminTab('presets');
          } catch (err) { toast(err.message, 'err'); }
        });
        body.onclick = async (e) => {
          const del = e.target.closest('[data-del-preset]');
          if (!del) return;
          try {
            await adminApi(`/api/admin/presets/${del.dataset.delPreset}`, { method: 'DELETE' });
            loadAdminTab('presets');
          } catch (err) { toast(err.message, 'err'); }
        };
        return;
      }

      if (tab === 'feedback') {
        const d = await adminApi('/api/admin/feedback');
        body.innerHTML = `
          <div class="item-list">
            ${d.feedback.map((x) => `
              <div class="item-row">
                <div class="item-row-main">
                  <strong>#${x.id} [${esc(x.type)}] ${esc(x.title || 'Feedback')}</strong>
                  <p>${esc(x.content)}</p>
                  ${x.contact ? `<p class="muted">${esc(x.contact)}</p>` : ''}
                </div>
                <select class="select select-auto" data-fb-id="${x.id}">
                  ${['pending', 'in_progress', 'resolved', 'closed'].map((s) => `<option value="${s}" ${x.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                </select>
              </div>
            `).join('') || `<p class="muted">${esc(t('admin.noFeedback'))}</p>`}
          </div>
        `;
        body.onchange = async (e) => {
          const sel = e.target.closest('[data-fb-id]');
          if (!sel) return;
          try {
            await adminApi(`/api/admin/feedback/${sel.dataset.fbId}`, {
              method: 'PATCH',
              body: JSON.stringify({ status: sel.value })
            });
            toast(t('admin.feedbackUpdated'), 'ok');
          } catch (err) { toast(err.message, 'err'); }
        };
        return;
      }

      if (tab === 'notifications') {
        const d = await adminApi('/api/admin/notifications');
        body.innerHTML = `
          <form class="stack" id="ad-notify-form">
            <div class="form-grid-2">
              <div class="field">
                <label>${esc(t('admin.notifyProvider'))}</label>
                <select class="select" name="provider">
                  <option value="telegram">Telegram</option>
                  <option value="lark">Lark / 飞书</option>
                  <option value="dingtalk">DingTalk / 钉钉</option>
                  <option value="webhook">Webhook</option>
                  <option value="resend">Resend</option>
                  <option value="sendgrid">SendGrid</option>
                </select>
              </div>
              <div class="field">
                <label>${esc(t('admin.notifyJson'))}</label>
                <input class="input" name="config" placeholder='{"url":"https://..."}' required>
              </div>
            </div>
            <div class="row-actions"><button type="submit" class="btn btn-primary btn-sm">${esc(t('admin.saveNotify'))}</button></div>
          </form>
          <div class="item-list mt-12">
            ${d.notifications.map((n) => `
              <div class="item-row">
                <div class="item-row-main">
                  <strong>${esc(n.provider)}</strong>
                  <span class="tag ${n.enabled ? 'tag-ok' : 'tag-warn'}">${n.enabled ? 'enabled' : 'disabled'}</span>
                  ${n.source ? `<span class="tag">${esc(n.source)}</span>` : ''}
                </div>
                <button type="button" class="btn btn-glass btn-sm" data-test-notify="${esc(n.provider)}">${esc(t('admin.sendTest'))}</button>
              </div>
            `).join('') || `<p class="muted">${esc(t('admin.noNotifications'))}</p>`}
          </div>
        `;
        $('#ad-notify-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const f = new FormData(e.target);
            let cfg;
            try { cfg = JSON.parse(String(f.get('config') || '{}')); } catch { toast(t('admin.invalidJson'), 'err'); return; }
            await adminApi(`/api/admin/notifications/${encodeURIComponent(String(f.get('provider')))}`, {
              method: 'PUT',
              body: JSON.stringify({ config: cfg, enabled: true })
            });
            toast(t('admin.saved'), 'ok');
            loadAdminTab('notifications');
          } catch (err) { toast(err.message, 'err'); }
        });
        body.onclick = async (e) => {
          const btn = e.target.closest('[data-test-notify]');
          if (!btn) return;
          try {
            await adminApi(`/api/admin/notifications/${encodeURIComponent(btn.dataset.testNotify)}/test`, {
              method: 'POST',
              body: JSON.stringify({ message: { text: 'OmniWall test notification' } })
            });
            toast(t('admin.testSent'), 'ok');
          } catch (err) { toast(err.message, 'err'); }
        };
        return;
      }

      if (tab === 'security') {
        const sess = await adminApi('/api/admin/session');
        store.admin.totpEnabled = Boolean(sess.totpEnabled);
        body.innerHTML = `
          <div class="row-actions">
            <h3>${esc(t('admin.totpTitle'))}</h3>
            <span class="tag ${store.admin.totpEnabled ? 'tag-ok' : 'tag-warn'}">${esc(store.admin.totpEnabled ? t('admin.enabled') : t('admin.disabled'))}</span>
          </div>
          <p class="soft">${esc(t('admin.totpDesc'))}</p>
          <div class="row-actions">
            <button type="button" class="btn btn-primary btn-sm" id="totp-gen">${esc(t('admin.totpGen'))}</button>
            ${store.admin.totpEnabled ? `<button type="button" class="btn btn-danger btn-sm" id="totp-disable">${esc(t('admin.totpDisable'))}</button>` : ''}
          </div>
          <div class="code-box hidden" id="totp-out"></div>
          <form class="filter-bar glass-card mt-12" id="totp-verify-form">
            <div class="field">
              <label>${esc(t('admin.totpCode'))}</label>
              <input class="input" name="code" inputmode="numeric" placeholder="123456" required>
            </div>
            <button type="submit" class="btn btn-glass">${esc(t('admin.totpVerify'))}</button>
          </form>
        `;
        $('#totp-gen')?.addEventListener('click', async () => {
          try {
            const d = await adminApi('/api/admin/totp/setup', { method: 'POST' });
            const out = $('#totp-out');
            if (out) {
              out.classList.remove('hidden');
              out.textContent = `Secret (Base32): ${d.secret}\nURI: ${d.otpauth}`;
            }
          } catch (err) { toast(err.message, 'err'); }
        });
        $('#totp-disable')?.addEventListener('click', async () => {
          try {
            await adminApi('/api/admin/totp', { method: 'DELETE' });
            store.admin.totpEnabled = false;
            toast(t('admin.totpDisabled'), 'ok');
            loadAdminTab('security');
          } catch (err) { toast(err.message, 'err'); }
        });
        $('#totp-verify-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const code = String(new FormData(e.target).get('code') || '').trim();
            await adminApi('/api/admin/totp/verify', { method: 'POST', body: JSON.stringify({ code }) });
            store.admin.totpEnabled = true;
            toast(t('admin.totpEnabled'), 'ok');
            loadAdminTab('security');
          } catch (err) { toast(err.message, 'err'); }
        });
      }
    } catch (err) {
      toast(err.message, 'err');
      body.innerHTML = `<p class="muted">${esc(err.message)}</p>`;
    }
  }

  /* ===================== ROUTER & BOOT ===================== */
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

  if (isAdminRoute()) {
    fetchJson('/api/admin/session').then(({ ok, data }) => {
      if (ok && data.authenticated) {
        store.admin.authenticated = true;
        store.admin.username = data.username || 'admin';
        store.admin.csrf = data.csrfToken || '';
        store.admin.totpEnabled = Boolean(data.totpEnabled);
      }
      render();
    });
  } else {
    render();
  }
})();
