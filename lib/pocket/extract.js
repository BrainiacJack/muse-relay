import { fetchRecordingDetails } from './api.js';
import { formatActionItems, formatMindMap, formatSummary, formatTranscript } from './format.js';

const CONTENT_EVENTS = new Set([
  'transcription.completed',
  'transcript.edited',
  'speakers.labeled',
  'summary.completed',
  'summary.regenerated',
  'summary.updated',
  'mind_map.completed',
  'action_items.regenerated',
  'action_items.updated',
  'translation.completed',
]);

export function isPocketContentEvent(event) {
  return CONTENT_EVENTS.has(event);
}

/**
 * Merge webhook JSON (and optional API supplement) into markdown fields.
 */
export async function extractMarkdownFields(payload) {
  const event = payload?.event;
  const recording = payload?.recording || {};
  const pocketId = recording.id;
  if (!pocketId) return { error: 'missing_recording_id' };

  let data = payload;
  const needsFetch =
    process.env.POCKET_API_KEY?.trim() &&
    (!payload.transcript?.length || !payload.summarizations || event === 'transcription.completed');
  if (needsFetch) {
    const api = await fetchRecordingDetails(pocketId);
    if (api && typeof api === 'object') {
      data = {
        ...api,
        event: payload.event,
        timestamp: payload.timestamp,
        recording: { ...recording, ...(api.recording || api) },
        transcript: payload.transcript?.length ? payload.transcript : api.transcript,
        summarizations: payload.summarizations || api.summarizations,
        speakers: payload.speakers || api.speakers,
      };
    }
  }

  const speakers = data.speakers || {};
  let summaryMd = formatSummary(data.summarizations);
  let transcriptMd = formatTranscript(data.transcript, speakers);
  let actionItemsMd = null;
  let mindmapMd = formatMindMap(data.summarizations);

  for (const val of Object.values(data.summarizations || {})) {
    const v2 = val?.v2 || val;
    if (!actionItemsMd && v2?.actionItems) actionItemsMd = formatActionItems(v2.actionItems);
  }

  return {
    pocketId,
    title: recording.title,
    recordingAt: recording.recordingAt || recording.createdAt || payload.timestamp,
    event,
    patches: {
      summary_md: summaryMd,
      transcript_md: transcriptMd,
      action_items_md: actionItemsMd,
      mindmap_md: mindmapMd,
    },
  };
}