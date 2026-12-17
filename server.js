#!/usr/bin/env node
/**
 * Standalone HTTP server for self-hosted Muse Relay (replaces Vercel serverless).
 */
import http from 'node:http';
import handler from './api/index.js';
import { ensureSchema } from './lib/store.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_BODY_BYTES = Number(process.env.MAX_REQUEST_BODY_BYTES) || 5 * 1024 * 1024;

function requireEnv(name) {
  const v = process.env[name];
  if (!v || !String(v).trim()) {
    console.error(`[muse-relay] FATAL: ${name} is required`);
    process.exit(1);
  }
}

for (const key of ['DATABASE_URL', 'MUSE_KEY', 'GROK_KEY']) requireEnv(key);
if (process.env.GROK_WEBHOOK_URL?.trim() && !process.env.WEBHOOK_SECRET?.trim()) {
  console.warn('[muse-relay] WARN: GROK_WEBHOOK_URL is set but WEBHOOK_SECRET is empty — webhooks will use a weak HMAC');
}

function readBodyWithLimit(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let len = 0;
    req.on('data', (chunk) => {
      len += chunk.length;
      if (len > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('request body too large'), { status: 413, type: 'entity.too.large' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      if (!raw.length) return resolve();
      req.body = raw;
      resolve();
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
      await readBodyWithLimit(req);
    }
    await handler(req, res);
  } catch (e) {
    if (!res.writableEnded) {
      if (e?.status === 413 || e?.type === 'entity.too.large') {
        res.statusCode = 413;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ error: `request body too large (limit ${MAX_BODY_BYTES} bytes)` }));
      } else {
        console.error(e);
        res.statusCode = 500;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ error: 'internal error' }));
      }
    }
  }
});

for (let attempt = 1; attempt <= 30; attempt++) {
  try {
    await ensureSchema();
    break;
  } catch (e) {
    if (attempt === 30) {
      console.error('[muse-relay] schema migration failed after retries:', e.message);
      process.exit(1);
    }
    console.warn(`[muse-relay] waiting for database (attempt ${attempt}/30): ${e.message}`);
    await new Promise((r) => setTimeout(r, 2000));
  }
}

server.listen(PORT, HOST, () => {
  console.log(`[muse-relay] listening on http://${HOST}:${PORT}`);
});

server.requestTimeout = 310_000; // slightly above MAX_WAIT_SECONDS long-polls
server.headersTimeout = 320_000;