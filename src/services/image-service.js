const SOURCES = ['unsplash', 'pexels', 'pixabay', 'bing'];

function sourceConfig(config) {
  return {
    unsplash: { key: config.unsplashAccessKey, url: 'https://api.unsplash.com/photos/random' },
    pexels: { key: config.pexelsApiKey, url: 'https://api.pexels.com/v1/search', curatedUrl: 'https://api.pexels.com/v1/curated' },
    pixabay: { key: config.pixabayApiKey, url: 'https://pixabay.com/api/' },
    bing: { key: config.bingApiKey, url: config.bingApiUrl || 'https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=en-US' }
  };
}

export const ALL_SOURCES = ['pixabay', 'unsplash', 'pexels', 'bing'];

export function configuredSources(config) {
  const map = sourceConfig(config);
  return SOURCES.filter((s) => Boolean(map[s].key) || s === 'bing');
}

export async function checkSourceConnectivity(config, name) {
  const map = sourceConfig(config);
  const cfg = map[name];
  const checkedAt = new Date().toISOString();
  if (!cfg) {
    return { source: name, configured: false, reachable: false, statusCode: null, latencyMs: 0, error: 'unknown_source', checkedAt };
  }
  if (name !== 'bing' && !cfg.key) {
    return { source: name, configured: false, reachable: false, statusCode: null, latencyMs: 0, error: 'not_configured', checkedAt };
  }

  const started = Date.now();
  try {
    let url;
    let headers = {};
    if (name === 'bing') {
      url = new URL(cfg.url);
      if (url.hostname.endsWith('bing.com')) url.searchParams.set('n', '1');
    } else if (name === 'pixabay') {
      url = new URL(cfg.url);
      url.searchParams.set('key', cfg.key);
      url.searchParams.set('q', 'nature');
      url.searchParams.set('per_page', '3');
    } else if (name === 'unsplash') {
      url = new URL(cfg.url);
      url.searchParams.set('client_id', cfg.key);
      url.searchParams.set('count', '1');
    } else if (name === 'pexels') {
      url = new URL(cfg.curatedUrl);
      url.searchParams.set('per_page', '1');
      headers = { Authorization: cfg.key };
    }
    const r = await fetchWithTimeout(url, { headers }, Math.min(6000, config.imageFetchTimeoutMs || 6000));
    const latencyMs = Date.now() - started;
    if (!r.ok) {
      return { source: name, configured: true, reachable: false, statusCode: r.status, latencyMs, error: `HTTP ${r.status}`, checkedAt };
    }
    return { source: name, configured: true, reachable: true, statusCode: r.status, latencyMs, error: '', checkedAt };
  } catch (error) {
    return {
      source: name,
      configured: true,
      reachable: false,
      statusCode: null,
      latencyMs: Date.now() - started,
      error: error?.name === 'AbortError' ? 'timeout' : (error?.message || 'network_error'),
      checkedAt
    };
  }
}

export async function checkAllSourcesConnectivity(config) {
  return Promise.all(ALL_SOURCES.map((name) => checkSourceConnectivity(config, name)));
}

function shuffle(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const asImage = (r) => r && ({
  url: r.url,
  source: r.source,
  title: r.title || '',
  author: r.author || '',
  author_url: r.author_url || '',
  source_url: r.source_url || ''
});

const cacheKey = ({ query, source, orientation, preset, allowedSources }) => {
  const scope = Array.isArray(allowedSources) && allowedSources.length ? [...allowedSources].sort().join(',') : '';
  return scope ? JSON.stringify([query, source, orientation, preset || '', scope]) : JSON.stringify([query, source, orientation, preset || '']);
};
const today = () => new Date().toISOString().slice(0, 10);

function pool(db, key) {
  try {
    return db.prepare('SELECT * FROM image_cache_pool WHERE cache_key=? AND expires_at>CURRENT_TIMESTAMP ORDER BY created_at DESC').all(key).map(asImage);
  } catch {
    return [];
  }
}

function stalePool(db, key) {
  try {
    return db.prepare('SELECT * FROM image_cache_pool WHERE cache_key=? ORDER BY created_at DESC LIMIT 20').all(key).map(asImage);
  } catch {
    return [];
  }
}

function pruneExpiredCache(db) {
  if (!db) return;
  try {
    db.prepare('DELETE FROM image_cache_pool WHERE expires_at <= CURRENT_TIMESTAMP').run();
    db.prepare('DELETE FROM recent_images WHERE expires_at <= CURRENT_TIMESTAMP').run();
  } catch {}
}

function excluded(db, key) {
  try {
    return new Set(db.prepare('SELECT url FROM recent_images WHERE mode=? AND expires_at>CURRENT_TIMESTAMP').all(key).map((r) => r.url));
  } catch {
    return new Set();
  }
}

function remember(db, key, image, seconds) {
  try {
    db?.prepare("INSERT OR REPLACE INTO recent_images(mode,url,source,query,expires_at) VALUES(?,?,?,?,datetime('now',?))")
      .run(key, image.url, image.source, key, `+${Math.max(1, Number(seconds) || 300)} seconds`);
  } catch {}
}

function writePoolBatch(db, key, images, query, orientation, ttl) {
  if (!db || !images.length) return;
  try {
    const ttlExpr = `+${Math.max(1, Number(ttl) || 900)} seconds`;
    const stmt = db.prepare("INSERT OR REPLACE INTO image_cache_pool(cache_key,url,source,title,author,author_url,source_url,query,orientation,expires_at) VALUES(?,?,?,?,?,?,?,?,?,datetime('now',?))");
    const tx = db.transaction((items) => {
      for (const image of items) {
        if (!image?.url) continue;
        stmt.run(key, image.url, image.source, image.title || '', image.author || '', image.author_url || '', image.source_url || '', query, orientation, ttlExpr);
      }
    });
    tx(images);
    pruneExpiredCache(db);
  } catch {}
}

function readDaily(db, orientation) {
  try {
    return asImage(db?.prepare('SELECT * FROM daily_images WHERE day=? AND orientation=?').get(today(), orientation));
  } catch {
    return null;
  }
}

function writeDaily(db, orientation, image) {
  try {
    db?.prepare('INSERT OR REPLACE INTO daily_images(day,orientation,url,source,title,author,author_url,source_url) VALUES(?,?,?,?,?,?,?,?)')
      .run(today(), orientation, image.url, image.source, image.title || '', image.author || '', image.author_url || '', image.source_url || '');
  } catch {}
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(500, Number(timeoutMs) || 8000));
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchRandomImage({
  config,
  db,
  query = 'wallpaper',
  source = 'random',
  orientation = '',
  preset = '',
  reload = false,
  daily = false,
  noStore = false,
  allowedSources = null
}) {
  const key = cacheKey({ query, source, orientation, preset, allowedSources });

  if (!reload && !noStore && daily) {
    const image = readDaily(db, orientation);
    if (image) return { ok: true, image, cached: true };
  }

  const seen = daily ? new Set() : excluded(db, key);

  if (!reload && !noStore && !daily) {
    const cachedPool = pool(db, key);
    if (cachedPool.length) {
      const unseen = cachedPool.filter((i) => !seen.has(i.url));
      const available = unseen.length ? unseen : cachedPool;
      const image = available[Math.floor(Math.random() * available.length)];
      if (image) {
        remember(db, key, image, config.imageRecentTtlSeconds || config.imageCacheTtlSeconds);
        return { ok: true, image, cached: true };
      }
    }
  }

  const configured = configuredSources(config);
  const permitted = Array.isArray(allowedSources) && allowedSources.length
    ? configured.filter((s) => allowedSources.includes(s))
    : configured;
  const sources = source === 'random' ? shuffle(permitted) : [source];
  if (!sources.length) return { ok: false, status: 503, error: 'No image source is configured' };

  const timeoutMs = config.imageFetchTimeoutMs || 8000;
  for (const name of sources) {
    if (!SOURCES.includes(name)) continue;
    try {
      const images = await fetchSource(name, sourceConfig(config)[name], { query, orientation, daily, timeoutMs });
      if (!images.length) continue;

      if (!daily && !noStore) {
        writePoolBatch(db, key, images, query, orientation, config.imageCacheTtlSeconds);
      }

      const unseen = images.filter((img) => img && !seen.has(img.url));
      const candidates = unseen.length ? unseen : images;
      const chosen = daily ? candidates[0] : candidates[Math.floor(Math.random() * candidates.length)];
      if (!chosen) continue;

      if (daily && !noStore) {
        writeDaily(db, orientation, chosen);
      } else if (!daily && !noStore) {
        remember(db, key, chosen, config.imageRecentTtlSeconds || config.imageCacheTtlSeconds);
      }
      return { ok: true, image: chosen, cached: false };
    } catch (error) {
      config.logger?.warn?.({ source: name, err: error }, 'image source failed');
      config.onSourceError?.({ source: name, error: error?.name === 'AbortError' ? 'timeout' : (error?.message || 'network_error') });
    }
  }

  if (!reload && !noStore) {
    if (daily) {
      try {
        const latestDaily = asImage(db?.prepare('SELECT * FROM daily_images WHERE orientation=? ORDER BY day DESC LIMIT 1').get(orientation));
        if (latestDaily) return { ok: true, image: latestDaily, cached: true, stale: true };
      } catch {}
    } else {
      const fallback = stalePool(db, key);
      if (fallback.length) {
        const chosen = fallback[Math.floor(Math.random() * fallback.length)];
        return { ok: true, image: chosen, cached: true, stale: true };
      }
    }
  }

  return { ok: false, status: 503, error: 'Configured image sources returned no image' };
}

async function fetchSource(source, cfg, params) {
  if (source === 'bing') {
    const u = new URL(cfg.url);
    if (params.daily && u.hostname.endsWith('bing.com')) {
      u.searchParams.set('n', '1');
    }
    const r = await fetchWithTimeout(u, {}, params.timeoutMs);
    if (!r.ok) throw new Error(`Bing responded ${r.status}`);
    const data = await r.json();
    const list = Array.isArray(data?.images) ? data.images : [];
    return list.filter((i) => i?.url).map((i) => ({
      url: i.url.startsWith('http') ? i.url : `https://www.bing.com${i.url}`,
      source,
      title: i.copyright || i.title || 'Bing daily image',
      author: 'Bing',
      author_url: 'https://www.bing.com',
      source_url: i.copyrightlink || ''
    }));
  }

  if (!cfg.key) return [];

  let targetUrl = cfg.url;
  if (source === 'pexels' && !params.query) {
    targetUrl = cfg.curatedUrl;
  }
  const u = new URL(targetUrl);
  let headers = {};

  if (source === 'unsplash') {
    u.searchParams.set('client_id', cfg.key);
    if (params.query) u.searchParams.set('query', params.query);
    if (['landscape', 'portrait', 'squarish'].includes(params.orientation)) {
      u.searchParams.set('orientation', params.orientation);
    }
    u.searchParams.set('count', '10');
  } else if (source === 'pexels') {
    u.searchParams.set('per_page', '10');
    if (params.query) u.searchParams.set('query', params.query);
    if (['landscape', 'portrait', 'square'].includes(params.orientation)) {
      u.searchParams.set('orientation', params.orientation);
    }
    headers = { Authorization: cfg.key };
  } else if (source === 'pixabay') {
    u.searchParams.set('key', cfg.key);
    u.searchParams.set('q', params.query || 'wallpaper');
    u.searchParams.set('per_page', '10');
    u.searchParams.set('safesearch', 'true');
    if (params.orientation === 'landscape') u.searchParams.set('orientation', 'horizontal');
    if (params.orientation === 'portrait') u.searchParams.set('orientation', 'vertical');
  }

  const r = await fetchWithTimeout(u, { headers }, params.timeoutMs);
  if (!r.ok) throw new Error(`${source} responded ${r.status}`);
  const d = await r.json();
  const items = source === 'unsplash'
    ? (Array.isArray(d) ? d : (d ? [d] : []))
    : source === 'pexels'
      ? (d.photos || [])
      : (d.hits || []);

  return items.map((i) => {
    const url = source === 'unsplash'
      ? (i.urls?.regular || i.urls?.full)
      : source === 'pexels'
        ? (i.src?.large2x || i.src?.large)
        : (i.largeImageURL || i.webformatURL);
    if (!url) return null;

    const author = source === 'pixabay'
      ? (typeof i.user === 'string' && i.user ? i.user : 'Pixabay')
      : (i.user?.name || i.photographer || 'Unknown');

    const authorUrl = source === 'pixabay'
      ? (typeof i.user === 'string' && i.user_id ? `https://pixabay.com/users/${encodeURIComponent(i.user)}-${i.user_id}/` : '')
      : (i.user?.links?.html || i.photographer_url || '');

    return {
      url,
      source,
      title: i.alt_description || i.alt || i.tags || 'Random image',
      author,
      author_url: authorUrl,
      source_url: i.links?.html || i.url || i.pageURL || ''
    };
  }).filter(Boolean);
}
