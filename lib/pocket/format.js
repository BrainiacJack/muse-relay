export const MAX_MD_CHARS = Number(process.env.POCKET_MAX_FILE_CHARS) || 512_000;

export function capText(text) {
  if (text == null || text === '') return null;
  const s = String(text);
  if (s.length <= MAX_MD_CHARS) return s;
  return `${s.slice(0, MAX_MD_CHARS)}\n\n<!-- truncated at ${MAX_MD_CHARS} chars -->\n`;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatTimestamp(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return `${pad2(h)}:${pad2(m)}:${pad2(sec)}`;
}

/** Transcript lines: [HH:MM:SS] SPEAKER: text */
export function formatTranscript(transcript, speakers = {}) {
  if (!Array.isArray(transcript) || !transcript.length) return null;
  const lines = [];
  for (const seg of transcript) {
    if (!seg || typeof seg !== 'object') continue;
    const label = seg.speakerName || speakers[seg.speaker]?.name || seg.speaker || 'SPEAKER';
    const start = formatTimestamp(seg.start ?? 0);
    const text = String(seg.text ?? '').trim();
    if (!text) continue;
    lines.push(`[${start}] ${label}: ${text}`);
  }
  return capText(lines.join('\n'));
}

export function formatActionItems(actionItemsRoot) {
  if (!actionItemsRoot) return null;
  const items = actionItemsRoot.actionItems ?? actionItemsRoot.items ?? (Array.isArray(actionItemsRoot) ? actionItemsRoot : []);
  if (!Array.isArray(items) || !items.length) return null;
  const lines = [];
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    const title = String(it.title ?? it.text ?? '').trim();
    if (!title) continue;
    const done = it.isCompleted === true || it.is_completed === true || String(it.status || '').toUpperCase() === 'DONE';
    lines.push(`${done ? '- [x]' : '- [ ]'} ${title}`);
  }
  return capText(lines.join('\n'));
}

export function formatSummary(summarizations) {
  if (!summarizations || typeof summarizations !== 'object') return null;
  for (const val of Object.values(summarizations)) {
    if (!val || typeof val !== 'object') continue;
    const v2 = val.v2 || val;
    const sum = v2.summary || val.summary;
    if (!sum) continue;
    if (sum.markdown && String(sum.markdown).trim()) return capText(String(sum.markdown).trim());
    const bullets = sum.bulletPoints || sum.bullet_points;
    if (Array.isArray(bullets) && bullets.length) {
      return capText(bullets.map((b) => `- ${String(b).trim()}`).join('\n'));
    }
    if (sum.title) return capText(String(sum.title));
  }
  return null;
}

export function formatMindMap(summarizations) {
  if (!summarizations || typeof summarizations !== 'object') return null;
  for (const val of Object.values(summarizations)) {
    const v2 = val?.v2 || val;
    const mm = v2?.mindMap || v2?.mind_map || val?.mindMap;
    if (!mm) continue;
    const md = mindMapToMarkdown(mm);
    if (md) return capText(md);
  }
  return null;
}

function mindMapToMarkdown(mm) {
  const nodes = mm.nodes;
  if (Array.isArray(nodes) && nodes.length) {
    const lines = [];
    const walk = (id, depth) => {
      const node = nodes.find((n) => n.id === id) || nodes[depth];
      if (!node) return;
      const label = node.label || node.title || node.text || node.name || id;
      lines.push(`${'  '.repeat(depth)}- ${String(label).trim()}`);
      const children = node.children || [];
      if (Array.isArray(children)) {
        for (const c of children) walk(typeof c === 'string' ? c : c?.id, depth + 1);
      }
    };
    const root = nodes.find((n) => n.type === 'root') || nodes[0];
    if (root) walk(root.id ?? root.label, 0);
    else nodes.slice(0, 50).forEach((n, i) => lines.push(`- ${n.label || n.title || n.id || `node-${i}`}`));
    if (lines.length) return lines.join('\n');
  }
  if (mm.markdown && String(mm.markdown).trim()) return String(mm.markdown).trim();
  return null;
}

export const ALLOWED_FILES = ['summary.md', 'transcript.md', 'action-items.md', 'mindmap.md'];

export function filesFromRecord(rec) {
  const out = [];
  if (rec.summary_md) out.push({ name: 'summary.md', content: rec.summary_md });
  if (rec.transcript_md) out.push({ name: 'transcript.md', content: rec.transcript_md });
  if (rec.action_items_md) out.push({ name: 'action-items.md', content: rec.action_items_md });
  if (rec.mindmap_md) out.push({ name: 'mindmap.md', content: rec.mindmap_md });
  return out;
}