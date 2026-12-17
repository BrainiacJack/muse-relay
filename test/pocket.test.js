import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { buildFolderRelPath, sanitizeTitle } from '../lib/pocket/paths.js';
import { formatTranscript, formatActionItems } from '../lib/pocket/format.js';
import { verifyPocketSignature, pocketRouteRejectsApiKey } from '../lib/pocket/signature.js';

describe('pocket paths', () => {
  it('sanitizes titles', () => {
    assert.equal(sanitizeTitle('../evil/../../x', 'rec_1'), 'evil x');
    assert.equal(sanitizeTitle('  ', 'rec_abc'), 'recording-rec_abc');
  });

  it('builds folder rel path', () => {
    const p = buildFolderRelPath({
      recordingAt: '2026-06-15T18:00:00.000Z',
      title: 'Team Sync',
      pocketId: 'rec_1',
      timeZone: 'UTC',
    });
    assert.match(p, /^Conversations\/2026\/06\/2026-06-15\/Team Sync$/);
  });
});

describe('pocket format', () => {
  it('formats transcript lines', () => {
    const md = formatTranscript([
      { speaker: 'SPEAKER_00', speakerName: 'Alice', text: 'Hi', start: 1 },
    ]);
    assert.match(md, /^\[00:00:01\] Alice: Hi$/);
  });

  it('formats action items', () => {
    const md = formatActionItems({
      actionItems: [{ title: 'Ship it', isCompleted: false }, { title: 'Done', is_completed: true }],
    });
    assert.match(md, /^- \[ \] Ship it/m);
    assert.match(md, /- \[x\] Done/);
  });
});

describe('pocket signature', () => {
  it('verifies valid HMAC', () => {
    const secret = 'test-secret';
    const ts = String(Date.now());
    const body = Buffer.from('{"event":"test"}');
    const sig = crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
    const v = verifyPocketSignature({ secret, timestampHeader: ts, rawBody: body, signatureHeader: sig });
    assert.equal(v.ok, true);
  });

  it('rejects bad signature', () => {
    const v = verifyPocketSignature({
      secret: 'x',
      timestampHeader: String(Date.now()),
      rawBody: Buffer.from('{}'),
      signatureHeader: 'deadbeef',
    });
    assert.equal(v.ok, false);
  });

  it('isolates muse/grok keys on pocket route', () => {
    const env = { MUSE_KEY: 'muse-abc', GROK_KEY: 'grok-xyz' };
    assert.equal(pocketRouteRejectsApiKey('muse-abc', env), true);
    assert.equal(pocketRouteRejectsApiKey('other', env), false);
  });
});