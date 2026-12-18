import { buildFolderRelPath } from './pocket/paths.js';
import { db } from './store.js';

const TZ = () => process.env.POCKET_TIMEZONE || 'America/Louisville';

/**
 * Upsert recording metadata + merge non-null markdown patches; enqueue upload when content changes.
 */
export async function upsertPocketRecording({ pocketId, title, recordingAt, event, patches }) {
  const [existing] = await db`SELECT pocket_id, folder_rel_path, title, recording_at,
    summary_md, transcript_md, action_items_md, mindmap_md FROM pocket_recordings WHERE pocket_id = ${pocketId}`;

  let folderRel = existing?.folder_rel_path;
  if (!folderRel) {
    folderRel = buildFolderRelPath({
      recordingAt: recordingAt || new Date().toISOString(),
      title: title || existing?.title,
      pocketId,
      timeZone: TZ(),
    });
  }

  const merged = {
    summary_md: existing?.summary_md ?? null,
    transcript_md: existing?.transcript_md ?? null,
    action_items_md: existing?.action_items_md ?? null,
    mindmap_md: existing?.mindmap_md ?? null,
  };

  if (patches.summary_md) merged.summary_md = patches.summary_md;
  if (patches.transcript_md) merged.transcript_md = patches.transcript_md;
  if (patches.action_items_md) merged.action_items_md = patches.action_items_md;
  if (patches.mindmap_md) merged.mindmap_md = patches.mindmap_md;

  const recAt = recordingAt ? new Date(recordingAt) : existing?.recording_at || new Date();
  const titleVal = title || existing?.title || null;

  let contentChanged = !existing;
  if (existing) {
    contentChanged =
      !!(patches.summary_md && patches.summary_md !== existing.summary_md) ||
      !!(patches.transcript_md && patches.transcript_md !== existing.transcript_md) ||
      !!(patches.action_items_md && patches.action_items_md !== existing.action_items_md) ||
      !!(patches.mindmap_md && patches.mindmap_md !== existing.mindmap_md);
  } else {
    contentChanged = !!(merged.summary_md || merged.transcript_md || merged.action_items_md || merged.mindmap_md);
  }

  await db`
    INSERT INTO pocket_recordings (
      pocket_id, title, recording_at, folder_rel_path,
      summary_md, transcript_md, action_items_md, mindmap_md, last_event
    ) VALUES (
      ${pocketId}, ${titleVal}, ${recAt}, ${folderRel},
      ${merged.summary_md}, ${merged.transcript_md}, ${merged.action_items_md}, ${merged.mindmap_md}, ${event}
    )
    ON CONFLICT (pocket_id) DO UPDATE SET
      title = COALESCE(EXCLUDED.title, pocket_recordings.title),
      recording_at = COALESCE(EXCLUDED.recording_at, pocket_recordings.recording_at),
      folder_rel_path = pocket_recordings.folder_rel_path,
      summary_md = COALESCE(EXCLUDED.summary_md, pocket_recordings.summary_md),
      transcript_md = COALESCE(EXCLUDED.transcript_md, pocket_recordings.transcript_md),
      action_items_md = COALESCE(EXCLUDED.action_items_md, pocket_recordings.action_items_md),
      mindmap_md = COALESCE(EXCLUDED.mindmap_md, pocket_recordings.mindmap_md),
      last_event = EXCLUDED.last_event,
      updated_at = now()`;

  let jobId = null;
  if (contentChanged) {
    const [job] = await db`
      INSERT INTO pocket_upload_jobs (pocket_id, status) VALUES (${pocketId}, 'pending')
      RETURNING id`;
    jobId = job?.id;
  }

  return { pocket_id: pocketId, folder_rel_path: folderRel, enqueued_job_id: jobId ? String(jobId) : null };
}

export async function getPocketRecording(pocketId) {
  const rows = await db`SELECT * FROM pocket_recordings WHERE pocket_id = ${pocketId}`;
  return rows[0] || null;
}

/** Claim next pending job for the uploader sidecar. */
export async function claimNextUploadJob() {
  const claimed = await db`
    WITH next AS (
      SELECT id FROM pocket_upload_jobs
      WHERE status = 'pending'
      ORDER BY id ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    UPDATE pocket_upload_jobs j
    SET status = 'processing', attempts = attempts + 1, updated_at = now()
    FROM next
    WHERE j.id = next.id
    RETURNING j.*`;
  if (!claimed.length) return null;
  const job = claimed[0];
  const [rec] = await db`SELECT * FROM pocket_recordings WHERE pocket_id = ${job.pocket_id}`;
  return { job, recording: rec };
}

export async function completeUploadJob(jobId, { ok, error = null } = {}) {
  await db`
    UPDATE pocket_upload_jobs
    SET status = ${ok ? 'done' : 'failed'}, last_error = ${error}, updated_at = now()
    WHERE id = ${Number(jobId)}`;
}

export async function requeueStuckJobs(maxAttempts = 5) {
  await db`
    UPDATE pocket_upload_jobs
    SET status = 'pending', updated_at = now()
    WHERE status = 'processing' AND updated_at < now() - interval '30 minutes' AND attempts < ${maxAttempts}`;
}