(() => {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);

  function sha256(bytes) {
    const len = bytes.length;
    const bitLen = len * 8;
    const paddedLen = (((len + 9 + 63) >> 6) << 6);
    const buf = new Uint8Array(paddedLen);
    buf.set(bytes);
    buf[len] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
    dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Uint32Array(64);

    for (let off = 0; off < paddedLen; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
        const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ ((~e) & g);
        const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }

    const out = new Uint8Array(32);
    const odv = new DataView(out.buffer);
    [h0, h1, h2, h3, h4, h5, h6, h7].forEach((v, i) => odv.setUint32(i * 4, v, false));
    return out;
  }

  function concatBytes(...parts) {
    let total = 0;
    for (const p of parts) total += p.length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const p of parts) { out.set(p, pos); pos += p.length; }
    return out;
  }

  function hmacSha256(keyBytes, dataBytes) {
    const block = new Uint8Array(64);
    block.set(keyBytes.length > 64 ? sha256(keyBytes) : keyBytes);
    const ipad = new Uint8Array(64);
    const opad = new Uint8Array(64);
    for (let i = 0; i < 64; i++) {
      ipad[i] = block[i] ^ 0x36;
      opad[i] = block[i] ^ 0x5c;
    }
    return sha256(concatBytes(opad, sha256(concatBytes(ipad, dataBytes))));
  }

  function sha256CtrXor(keyBytes, ivBytes, inputBytes) {
    const out = new Uint8Array(inputBytes.length);
    const ctr = new Uint8Array(4);
    const dv = new DataView(ctr.buffer);
    let off = 0;
    let blk = 0;
    while (off < inputBytes.length) {
      dv.setUint32(0, blk, false);
      const ks = sha256(concatBytes(keyBytes, ivBytes, ctr));
      const take = Math.min(ks.length, inputBytes.length - off);
      for (let i = 0; i < take; i++) out[off + i] = inputBytes[off + i] ^ ks[i];
      off += take;
      blk += 1;
    }
    return out;
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bytesToB64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function randomBytes(n) {
    const out = new Uint8Array(n);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(out);
    } else {
      for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
    }
    return out;
  }

  function randomNonceHex() {
    return Array.from(randomBytes(12), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  const encoder = new TextEncoder();

  async function encryptEnvelope(session, plainObj) {
    const iv = randomBytes(12);
    const pt = encoder.encode(JSON.stringify(plainObj));
    const subtle = window.crypto && window.crypto.subtle;
    if (subtle && session.cryptoKey) {
      const ctBuf = await subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: encoder.encode(session.keyId) },
        session.cryptoKey,
        pt
      );
      return {
        alg: 'v1-aesgcm',
        keyId: session.keyId,
        iv: bytesToB64(iv),
        ct: bytesToB64(new Uint8Array(ctBuf))
      };
    }
    const ct = sha256CtrXor(session.keyBytes, iv, pt);
    const macInput = concatBytes(encoder.encode('v1-s20hmac:'), encoder.encode(session.keyId), iv, ct);
    const tag = hmacSha256(session.keyBytes, macInput);
    return {
      alg: 'v1-s20hmac',
      keyId: session.keyId,
      iv: bytesToB64(iv),
      ct: bytesToB64(ct),
      tag: bytesToB64(tag)
    };
  }

  let currentSession = null;
  let clockOffsetMs = 0;
  let refreshPromise = null;
  let refreshTimer = null;

  function clearTimer() {
    if (refreshTimer) {
      clearTimeout(refreshTimer);
      refreshTimer = null;
    }
  }

  function scheduleProactiveRefresh() {
    clearTimer();
    if (!currentSession || document.visibilityState === 'hidden') return;
    const nowServer = Date.now() + clockOffsetMs;
    const leadMs = 15 * 1000;
    const delayMs = Math.max(5000, (currentSession.expiresAt - nowServer) - leadMs);
    refreshTimer = setTimeout(() => {
      if (document.visibilityState === 'visible') {
        ensureSession(true).catch(() => {});
      }
    }, delayMs);
  }

  async function performHandshake(rebindAttempted = false) {
    const res = await fetch('/api/ui/handshake', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'OmniWall-UI',
        Accept: 'application/json'
      },
      body: '{}'
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 403 && data.error === 'ui_bind_required' && !rebindAttempted) {
      // Re-establish HttpOnly bind cookie via /api/public/config once
      await fetch('/api/public/config', { credentials: 'same-origin' }).catch(() => {});
      return performHandshake(true);
    }
    if (!res.ok || !data.ok || !data.keyId || !data.key) {
      throw new Error(data.error || 'ui_handshake_failed');
    }
    if (Number.isFinite(Number(data.serverTime))) {
      clockOffsetMs = Number(data.serverTime) - Date.now();
    }
    const keyBytes = b64ToBytes(data.key);
    let cryptoKey = null;
    if (window.crypto && window.crypto.subtle) {
      try {
        cryptoKey = await window.crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt']);
      } catch {
        cryptoKey = null;
      }
    }
    currentSession = {
      keyId: data.keyId,
      keyBytes,
      cryptoKey,
      expiresAt: Number(data.expiresAt || (Date.now() + 180000))
    };
    scheduleProactiveRefresh();
    return currentSession;
  }

  function ensureSession(force = false) {
    const nowServer = Date.now() + clockOffsetMs;
    if (!force && currentSession && nowServer < currentSession.expiresAt - 5000) {
      return Promise.resolve(currentSession);
    }
    if (!refreshPromise) {
      refreshPromise = performHandshake(false).finally(() => {
        refreshPromise = null;
      });
    }
    return refreshPromise;
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      clearTimer();
      return;
    }
    if (!currentSession) return;
    const nowServer = Date.now() + clockOffsetMs;
    if (nowServer >= currentSession.expiresAt - 20000) {
      ensureSession(true).catch(() => {});
    } else {
      scheduleProactiveRefresh();
    }
  });

  async function fetchWallpaper(params = {}, attempt = 0) {
    try {
      const session = await ensureSession(attempt > 0);
      const payload = {
        mode: params.mode === 'daily' ? 'daily' : 'random',
        query: String(params.query || '').trim(),
        source: String(params.source || 'random').trim().toLowerCase(),
        orientation: String(params.orientation || '').trim().toLowerCase(),
        preset: String(params.preset || '').trim(),
        ts: Date.now() + clockOffsetMs,
        nonce: randomNonceHex()
      };
      const envelope = await encryptEnvelope(session, payload);
      const res = await fetch('/api/ui/wallpaper', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'OmniWall-UI',
          Accept: 'application/json'
        },
        body: JSON.stringify(envelope)
      });
      const data = await res.json().catch(() => ({}));

      // Transparent single retry when rotating key expired past grace window or server restarted
      if ((res.status === 401 && data.retryWithHandshake) || (res.status === 403 && data.error === 'ui_bind_required')) {
        if (attempt < 1) {
          currentSession = null;
          return fetchWallpaper(params, attempt + 1);
        }
      }

      // If served inside overlap grace window, quietly refresh key in background for subsequent clicks
      if (res.ok && (res.headers.get('X-UI-Key-Refresh') === '1' || data.keyRefreshRequired)) {
        ensureSession(true).catch(() => {});
      }

      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      return { ok: false, status: 0, data: { error: err?.message || 'ui_request_failed' } };
    }
  }

  window.OmniWallUiApi = {
    fetchWallpaper,
    ensureSession,
    getKeyId: () => currentSession?.keyId || null
  };
})();
