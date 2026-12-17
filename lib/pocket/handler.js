import { extractMarkdownFields, isPocketContentEvent } from './extract.js';
import { header, pocketRouteRejectsApiKey, verifyPocketSignature } from './signature.js';
import { upsertPocketRecording } from '../pocket-store.js';
import { HttpError } from '../store.js';

function presentedBearer(req) {
  const h = req.headers.authorization || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  return (m ? m[1] : '').trim();
}

export async function handlePocketWebhook(req, rawBody) {
  if (req.method !== 'POST') throw new HttpError(405, 'method not allowed');

  const secret = process.env.POCKET_WEBHOOK_SECRET?.trim();
  if (!secret) throw new HttpError(503, 'pocket webhook is not configured');

  if (pocketRouteRejectsApiKey(presentedBearer(req))) {
    throw new HttpError(401, 'unauthorized');
  }

  const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody ?? '', 'utf8');
  if (!raw.length) throw new HttpError(400, 'empty body');

  const ver = verifyPocketSignature({
    secret,
    timestampHeader: header(req, 'x-heypocket-timestamp'),
    signatureHeader: header(req, 'x-heypocket-signature'),
    rawBody: raw,
  });
  if (!ver.ok) throw new HttpError(401, 'invalid pocket signature');

  let payload;
  try {
    payload = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid JSON');
  }

  const event = payload?.event;
  if (event === 'test') {
    return { ok: true, event: 'test' };
  }

  if (event === 'recording.deleted') {
    return { ok: true, event, skipped: 'recording.deleted' };
  }

  if (!isPocketContentEvent(event)) {
    return { ok: true, event, skipped: 'unhandled_event' };
  }

  const extracted = await extractMarkdownFields(payload);
  if (extracted.error) throw new HttpError(400, extracted.error);

  const hasAny = Object.values(extracted.patches).some((v) => v);
  if (!hasAny) {
    return { ok: true, event, pocket_id: extracted.pocketId, skipped: 'no_content' };
  }

  const result = await upsertPocketRecording({
    pocketId: extracted.pocketId,
    title: extracted.title,
    recordingAt: extracted.recordingAt,
    event,
    patches: extracted.patches,
  });

  return { ok: true, event, ...result };
}