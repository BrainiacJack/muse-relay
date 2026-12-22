const DEFAULT_TZ = process.env.POCKET_TIMEZONE || 'America/Louisville';
const MAX_TITLE_LEN = Number(process.env.POCKET_MAX_TITLE_LEN) || 120;

/** Expected: Conversations/YYYY/MM/YYYY-MM-DD/{title} (no trailing slash). */
export const CANONICAL_FOLDER_REL_RE =
  /^Conversations\/\d{4}\/\d{2}\/\d{4}-\d{2}-\d{2}\/[^/]+$/;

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

  // Prefer ISO-like YYYY-MM-DD from format() — more reliable than formatToParts alone.
  const formatted = fmt.format(d);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(formatted);
  if (m) {
    const [, yyyy, mm, day] = m;
    return { yyyy, mm, yyyyMmDd: `${yyyy}-${mm}-${day}` };
  }

  const parts = Object.fromEntries(
    fmt.formatToParts(d).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]),
  );
  const yyyy = parts.year;
  const mm = parts.month;
  const day = parts.day;
  if (yyyy && mm && day) {
    return { yyyy, mm, yyyyMmDd: `${yyyy}-${mm}-${day}` };
  }

  // Last resort (should not happen): UTC calendar date.
  const u = new Date(d.getTime());
  const y = String(u.getUTCFullYear());
  const mo = String(u.getUTCMonth() + 1).padStart(2, '0');
  const da = String(u.getUTCDate()).padStart(2, '0');
  return { yyyy: y, mm: mo, yyyyMmDd: `${y}-${mo}-${da}` };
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

export function isCanonicalFolderRelPath(folderRel) {
  return typeof folderRel === 'string' && CANONICAL_FOLDER_REL_RE.test(folderRel);
}

/**
 * Resolve folder path for upload; upgrades legacy shallow paths (Conversations/YYYY-MM-DD/title).
 */
export function resolveFolderRelPath({ existingFolderRel, recordingAt, title, pocketId, timeZone = DEFAULT_TZ }) {
  const canonical = buildFolderRelPath({ recordingAt, title, pocketId, timeZone });
  if (!existingFolderRel) return canonical;
  if (isCanonicalFolderRelPath(existingFolderRel)) return existingFolderRel;
  return canonical;
}