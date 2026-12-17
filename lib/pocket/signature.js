import crypto from 'node:crypto';

const DEFAULT_MAX_SKEW_SECONDS = Number(process.env.POCKET_WEBHOOK_MAX_SKEW_SECONDS) || 300;

/** Read a header case-insensitively from Node's IncomingMessage headers object. */
export function header(req, name) {
  const want = name.toLowerCase();
  for (const [k, v] of Object.entries(req.headers || {})) {
    if (k.toLowerCase() === want) return Array.isArray(v) ? v[0] : v;
  }
  return undefined;
}

/**
 * Verify HeyPocket webhook signature: HMAC-SHA256(secret, `${timestamp}.${rawBody}`) as hex.
 * Timestamp header is Unix milliseconds.
 */
export function verifyPocketSignature({ secret, timestampHeader, rawBody, signatureHeader, nowMs = Date.now(), maxSkewSeconds = DEFAULT_MAX_SKEW_SECONDS }) {
  if (!secret || !String(secret).trim()) return { ok: false, reason: 'secret_not_configured' };
  if (!signatureHeader || !timestampHeader) return { ok: false, reason: 'missing_headers' };
  const tsRaw = String(timestampHeader).trim();
  const tsMs = Number(tsRaw);
  if (!Number.isFinite(tsMs)) return { ok: false, reason: 'invalid_timestamp' };
  const skewMs = maxSkewSeconds * 1000;
  if (Math.abs(nowMs - tsMs) > skewMs) return { ok: false, reason: 'timestamp_stale' };

  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody ?? ''), 'utf8');
  const expected = crypto.createHmac('sha256', secret).update(`${tsRaw}.${body}`).digest('hex');
  const got = String(signatureHeader).trim().replace(/^sha256=/i, '');
  try {
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(got, 'hex');
    if (a.length !== b.length) return { ok: false, reason: 'bad_signature' };
    if (!crypto.timingSafeEqual(a, b)) return { ok: false, reason: 'bad_signature' };
  } catch {
    return { ok: false, reason: 'bad_signature' };
  }
  return { ok: true };
}

/** Reject Muse/Grok API keys on the Pocket route (isolation). */
export function pocketRouteRejectsApiKey(presentedBearer, env = process.env) {
  if (!presentedBearer) return false;
  const muse = env.MUSE_KEY;
  const grok = env.GROK_KEY;
  if (!muse && !grok) return false;
  const hashEq = (a, b) => {
    if (!a || !b) return false;
    const x = crypto.createHash('sha256').update(a).digest();
    const y = crypto.createHash('sha256').update(b).digest();
    return crypto.timingSafeEqual(x, y);
  };
  return hashEq(presentedBearer, muse) || hashEq(presentedBearer, grok);
}