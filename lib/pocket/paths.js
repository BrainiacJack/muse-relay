const DEFAULT_TZ = process.env.POCKET_TIMEZONE || 'America/Louisville';
const MAX_TITLE_LEN = Number(process.env.POCKET_MAX_TITLE_LEN) || 120;

/**
 * Resolve calendar parts in POCKET_TIMEZONE for folder layout:
 * Conversations/YYYY/MM/YYYY-MM-DD/{title}/
 */
export function recordingDateParts(isoOrDate, timeZone = DEFAULT_TZ) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate || Date.now());
  if (Number.isNaN(d.getTime())) return recordingDateParts(new Date(), timeZone);
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = Object.fromEntries(fmt.formatToParts(d).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  const yyyy = parts.year;
  const mm = parts.month;
  const yyyyMmDd = `${yyyy}-${mm}-${parts.day}`;
  return { yyyy, mm, yyyyMmDd };
}

export function sanitizeTitle(title, pocketId) {
  let t = String(title ?? '').normalize('NFKC');
  t = t.replace(/[\0-\x1f\x7f]/g, '');
  t = t.replace(/[\\/]+/g, ' ');
  t = t.replace(/\.\./g, '');
  t = t.replace(/\s+/g, ' ').trim();
  if (t.length > MAX_TITLE_LEN) t = t.slice(0, MAX_TITLE_LEN).trim();
  if (!t) t = `recording-${pocketId}`;
  return t;
}

export function buildFolderRelPath({ recordingAt, title, pocketId, timeZone = DEFAULT_TZ }) {
  const { yyyy, mm, yyyyMmDd } = recordingDateParts(recordingAt, timeZone);
  const safeTitle = sanitizeTitle(title, pocketId);
  return `Conversations/${yyyy}/${mm}/${yyyyMmDd}/${safeTitle}`;
}