const BASE = (process.env.POCKET_API_BASE || 'https://public.heypocketai.com/api/v1').replace(/\/$/, '');
const TIMEOUT_MS = Number(process.env.POCKET_API_TIMEOUT_MS) || 15_000;

/**
 * Fetch full recording payload from Pocket Public API when webhook omits text.
 * No-op when POCKET_API_KEY is unset (returns null).
 */
export async function fetchRecordingDetails(recordingId, { apiKey = process.env.POCKET_API_KEY } = {}) {
  if (!apiKey?.trim() || !recordingId) return null;
  const url = `${BASE}/public/recordings/${encodeURIComponent(recordingId)}`;
  try {
    const r = await fetch(url, {
      headers: { authorization: `Bearer ${apiKey.trim()}`, accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!r.ok) {
      console.warn(`[pocket] API ${recordingId}: HTTP ${r.status}`);
      return null;
    }
    return await r.json();
  } catch (e) {
    console.warn(`[pocket] API ${recordingId}: ${e?.name || e}`);
    return null;
  }
}