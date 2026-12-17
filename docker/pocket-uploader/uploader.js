#!/usr/bin/env node
/**
 * Polls pocket_upload_jobs, renders allowlisted markdown files, uploads via rclone copy.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ensureSchema } from '../../lib/store.js';
import { claimNextUploadJob, completeUploadJob, requeueStuckJobs } from '../../lib/pocket-store.js';
import { ALLOWED_FILES, filesFromRecord } from '../../lib/pocket/format.js';

const POLL_MS = Number(process.env.POCKET_UPLOADER_POLL_MS) || 3000;
const TARGET = (process.env.POCKET_GDRIVE_TARGET || 'gdrive:Obsidian/llm-wiki/raw/Pocket').replace(/\/$/, '');
const RCLONE_CONFIG = process.env.RCLONE_CONFIG || '/config/rclone/rclone.conf';
const SKIP_UPLOAD = process.env.RCLONE_SKIP_UPLOAD === 'true';

function runRclone(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('rclone', [...args, '--config', RCLONE_CONFIG], { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(err.trim() || `rclone exit ${code}`));
    });
  });
}

async function uploadDir(localDir, remoteDir) {
  if (SKIP_UPLOAD) {
    console.log(`[pocket-uploader] RCLONE_SKIP_UPLOAD: would copy ${localDir} -> ${remoteDir}`);
    return;
  }
  await runRclone(['copy', localDir, remoteDir, '--create-empty-src-dirs']);
}

async function processOne() {
  await requeueStuckJobs();
  const row = await claimNextUploadJob();
  if (!row) return false;
  const { job, recording } = row;
  if (!recording) {
    await completeUploadJob(job.id, { ok: false, error: 'recording missing' });
    return true;
  }
  const work = path.join('/tmp/pocket-upload', recording.pocket_id);
  try {
    await fs.rm(work, { recursive: true, force: true });
    await fs.mkdir(work, { recursive: true });
    const files = filesFromRecord(recording);
    if (!files.length) {
      await completeUploadJob(job.id, { ok: true });
      return true;
    }
    for (const f of files) {
      if (!ALLOWED_FILES.includes(f.name)) continue;
      await fs.writeFile(path.join(work, f.name), f.content, 'utf8');
    }
    const remote = `${TARGET}/${recording.folder_rel_path}`;
    await uploadDir(work, remote);
    await completeUploadJob(job.id, { ok: true });
    console.log(`[pocket-uploader] uploaded ${recording.pocket_id} -> ${remote}`);
  } catch (e) {
    console.error(`[pocket-uploader] job ${job.id} failed:`, e.message);
    await completeUploadJob(job.id, { ok: false, error: String(e.message || e) });
  } finally {
    await fs.rm(work, { recursive: true, force: true }).catch(() => {});
  }
  return true;
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('[pocket-uploader] DATABASE_URL required');
    process.exit(1);
  }
  await ensureSchema();
  console.log(`[pocket-uploader] polling every ${POLL_MS}ms; target=${TARGET}`);
  for (;;) {
    const worked = await processOne();
    if (!worked) await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});