import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const UI_BIND_COOKIE = 'omniwall_ui_bind';
const MIN_ROTATION_SEC = 60;
const MAX_ROTATION_SEC = 300;
const DEFAULT_ROTATION_SEC = 180;
const GRACE_MS = 90 * 1000;
const MAX_CLOCK_SKEW_MS = 120 * 1000;
const MAX_REPLAY_ENTRIES = 10000;

export function clampUiRotationSeconds(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_ROTATION_SEC;
  return Math.max(MIN_ROTATION_SEC, Math.min(MAX_ROTATION_SEC, Math.round(n)));
}

function sha256Buf(buf) {
  return createHash('sha256').update(buf).digest();
}

function hmacSha256(keyBuf, dataBuf) {
  return createHmac('sha256', keyBuf).update(dataBuf).digest();
}

// Pure stream cipher using SHA-256 counter mode (matches browser fallback when SubtleCrypto is unavailable on plain HTTP)
export function sha256CtrXor(keyBuf, ivBuf, inputBuf) {
  const out = Buffer.allocUnsafe(inputBuf.length);
  const counter = Buffer.alloc(4);
  let offset = 0;
  let blockIndex = 0;
  while (offset < inputBuf.length) {
    counter.writeUInt32BE(blockIndex, 0);
    const keystream = sha256Buf(Buffer.concat([keyBuf, ivBuf, counter]));
    const take = Math.min(keystream.length, inputBuf.length - offset);
    for (let i = 0; i < take; i++) {
      out[offset + i] = inputBuf[offset + i] ^ keystream[i];
    }
    offset += take;
    blockIndex += 1;
  }
  return out;
}

export function encryptUiPayloadS20(keyBuf, keyId, plainObj) {
  const iv = randomBytes(12);
  const pt = Buffer.from(JSON.stringify(plainObj), 'utf8');
  const ct = sha256CtrXor(keyBuf, iv, pt);
  const macInput = Buffer.concat([Buffer.from('v1-s20hmac:', 'utf8'), Buffer.from(keyId, 'utf8'), iv, ct]);
  const tag = hmacSha256(keyBuf, macInput);
  return {
    alg: 'v1-s20hmac',
    keyId,
    iv: iv.toString('base64'),
    ct: ct.toString('base64'),
    tag: tag.toString('base64')
  };
}

export function encryptUiPayloadAesGcm(keyBuf, keyId, plainObj) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyBuf, iv);
  cipher.setAAD(Buffer.from(keyId, 'utf8'));
  const ct = Buffer.concat([cipher.update(JSON.stringify(plainObj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    alg: 'v1-aesgcm',
    keyId,
    iv: iv.toString('base64'),
    ct: Buffer.concat([ct, tag]).toString('base64')
  };
}

export function decryptUiPayload(keyBuf, envelope) {
  if (!envelope || typeof envelope !== 'object') return { ok: false, error: 'invalid_envelope' };
  const alg = String(envelope.alg || '');
  const keyId = String(envelope.keyId || '');
  if (!keyId || !envelope.iv || !envelope.ct) return { ok: false, error: 'invalid_envelope' };

  let iv;
  let ctRaw;
  try {
    iv = Buffer.from(String(envelope.iv), 'base64');
    ctRaw = Buffer.from(String(envelope.ct), 'base64');
  } catch {
    return { ok: false, error: 'invalid_encoding' };
  }
  if (iv.length !== 12 || ctRaw.length < 1 || ctRaw.length > 16384) {
    return { ok: false, error: 'invalid_cipher_size' };
  }

  try {
    let plaintext;
    if (alg === 'v1-aesgcm') {
      if (ctRaw.length < 17) return { ok: false, error: 'invalid_cipher_size' };
      const ct = ctRaw.subarray(0, ctRaw.length - 16);
      const tag = ctRaw.subarray(ctRaw.length - 16);
      const decipher = createDecipheriv('aes-256-gcm', keyBuf, iv);
      decipher.setAAD(Buffer.from(keyId, 'utf8'));
      decipher.setAuthTag(tag);
      plaintext = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    } else if (alg === 'v1-s20hmac') {
      if (!envelope.tag) return { ok: false, error: 'missing_mac' };
      const tag = Buffer.from(String(envelope.tag), 'base64');
      if (tag.length !== 32) return { ok: false, error: 'invalid_mac' };
      const macInput = Buffer.concat([Buffer.from('v1-s20hmac:', 'utf8'), Buffer.from(keyId, 'utf8'), iv, ctRaw]);
      const expected = hmacSha256(keyBuf, macInput);
      if (!timingSafeEqual(tag, expected)) return { ok: false, error: 'mac_mismatch' };
      plaintext = sha256CtrXor(keyBuf, iv, ctRaw).toString('utf8');
    } else {
      return { ok: false, error: 'unsupported_alg' };
    }
    const parsed = JSON.parse(plaintext);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'invalid_payload' };
    }
    return { ok: true, payload: parsed };
  } catch {
    return { ok: false, error: 'decrypt_failed' };
  }
}

export function createUiKeyService({ getRotationSeconds, getCookieSecret }) {
  let current = null;
  let previous = null;
  let timer = null;
  let closed = false;
  const seenNonces = new Map();

  const rotationMs = () => clampUiRotationSeconds(getRotationSeconds?.()) * 1000;
  const cookieSecretBuf = () => sha256Buf(Buffer.from(String(getCookieSecret?.() || 'omniwall-ui-bind'), 'utf8'));

  const makeSlot = (now = Date.now()) => {
    const dur = rotationMs();
    return {
      keyId: `uik_${randomBytes(6).toString('hex')}`,
      secret: randomBytes(32),
      createdAt: now,
      expiresAt: now + dur,
      graceUntil: now + dur + GRACE_MS
    };
  };

  const pruneNonces = (now = Date.now()) => {
    if (seenNonces.size < 256) return;
    for (const [k, exp] of seenNonces.entries()) {
      if (exp <= now) seenNonces.delete(k);
    }
    if (seenNonces.size > MAX_REPLAY_ENTRIES) {
      const excess = seenNonces.size - MAX_REPLAY_ENTRIES;
      let i = 0;
      for (const k of seenNonces.keys()) {
        seenNonces.delete(k);
        if (++i >= excess) break;
      }
    }
  };

  const scheduleNext = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (closed || !current) return;
    const waitMs = Math.max(1000, current.expiresAt - Date.now() + 250);
    timer = setTimeout(() => {
      if (closed) return;
      ensureFresh();
      scheduleNext();
    }, waitMs);
    timer.unref?.();
  };

  const rotateNow = (now = Date.now()) => {
    if (current) {
      previous = { ...current, graceUntil: Math.max(current.graceUntil, now + GRACE_MS) };
    }
    current = makeSlot(now);
    pruneNonces(now);
    scheduleNext();
    return current;
  };

  const ensureFresh = (now = Date.now()) => {
    if (!current || now >= current.expiresAt) {
      rotateNow(now);
    }
    if (previous && now >= previous.graceUntil) {
      previous = null;
    }
    return current;
  };

  // Cookie binding: HttpOnly SameSite=Strict cookie containing "<nonce>.<hmac>" (survives container restarts!)
  const createBindCookieValue = () => {
    const nonce = randomBytes(18).toString('base64url');
    const sig = hmacSha256(cookieSecretBuf(), Buffer.from(`bind:${nonce}`, 'utf8')).toString('base64url');
    return `${nonce}.${sig}`;
  };

  const verifyBindCookieValue = (raw) => {
    if (!raw || typeof raw !== 'string') return null;
    const dot = raw.indexOf('.');
    if (dot <= 0) return null;
    const nonce = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    if (!nonce || !sig || nonce.length > 64) return null;
    const expected = hmacSha256(cookieSecretBuf(), Buffer.from(`bind:${nonce}`, 'utf8')).toString('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    return nonce;
  };

  const deriveClientKey = (slot, clientNonce) =>
    hmacSha256(slot.secret, Buffer.from(`ui-client:${slot.keyId}:${clientNonce}`, 'utf8'));

  const handshake = (clientNonce) => {
    const now = Date.now();
    const slot = ensureFresh(now);
    const clientKey = deriveClientKey(slot, clientNonce);
    return {
      keyId: slot.keyId,
      key: clientKey.toString('base64'),
      expiresAt: slot.expiresAt,
      rotateInSeconds: Math.max(5, Math.ceil((slot.expiresAt - now) / 1000)),
      graceSeconds: Math.round(GRACE_MS / 1000),
      serverTime: now
    };
  };

  const verifyAndDecrypt = (envelope, clientNonce) => {
    const now = Date.now();
    ensureFresh(now);
    const keyId = String(envelope?.keyId || '');
    let slot = null;
    let isGrace = false;
    if (current && current.keyId === keyId) {
      slot = current;
    } else if (previous && previous.keyId === keyId && now < previous.graceUntil) {
      slot = previous;
      isGrace = true;
    } else {
      return { ok: false, status: 401, error: 'ui_key_expired', retryWithHandshake: true };
    }

    const clientKey = deriveClientKey(slot, clientNonce);
    const dec = decryptUiPayload(clientKey, envelope);
    if (!dec.ok) {
      return { ok: false, status: 401, error: 'ui_decrypt_failed', retryWithHandshake: true };
    }

    const { ts, nonce } = dec.payload;
    if (!Number.isFinite(Number(ts)) || Math.abs(now - Number(ts)) > MAX_CLOCK_SKEW_MS) {
      return { ok: false, status: 401, error: 'ui_timestamp_skew', retryWithHandshake: true };
    }
    const cleanNonce = String(nonce || '').trim();
    if (!cleanNonce || cleanNonce.length < 8 || cleanNonce.length > 64) {
      return { ok: false, status: 400, error: 'invalid_ui_nonce' };
    }
    const replayKey = `${keyId}:${cleanNonce}`;
    if (seenNonces.has(replayKey)) {
      return { ok: false, status: 403, error: 'ui_replay_detected' };
    }
    seenNonces.set(replayKey, now + MAX_CLOCK_SKEW_MS * 2);
    pruneNonces(now);

    return { ok: true, payload: dec.payload, keyRefreshRequired: isGrace };
  };

  // Initialize first key slot on creation
  ensureFresh();

  return {
    createBindCookieValue,
    verifyBindCookieValue,
    handshake,
    verifyAndDecrypt,
    rotateNow,
    reschedule() {
      const now = Date.now();
      if (current) {
        const nextMaxExp = now + rotationMs();
        if (current.expiresAt > nextMaxExp) {
          current.expiresAt = nextMaxExp;
          current.graceUntil = nextMaxExp + GRACE_MS;
        }
      }
      ensureFresh(now);
      scheduleNext();
    },
    getState() {
      const now = Date.now();
      ensureFresh(now);
      return {
        currentKeyId: current?.keyId || null,
        previousKeyId: previous?.keyId || null,
        rotationSeconds: clampUiRotationSeconds(getRotationSeconds?.()),
        expiresAt: current?.expiresAt || 0
      };
    },
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      seenNonces.clear();
    }
  };
}
