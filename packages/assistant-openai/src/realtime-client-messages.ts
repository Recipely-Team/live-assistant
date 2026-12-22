import { RealtimeClientEvent } from './realtime-client-event';
import { RealtimeProtocol } from './realtime-protocol';

/**
 * The client events this package sends, as the objects the session serialises.
 *
 * @remarks
 * - **A tool answer is two events.** `function_call_output` only adds the
 *   result to the conversation; the model speaks again only after a
 *   `response.create`, which the session sends separately so it can wait for
 *   the running response to end.
 * - **`output` is a JSON string**, as the API requires, not an object.
 */
export const audioAppend = (base64Pcm: string): Record<string, unknown> => ({
  type: RealtimeClientEvent.AudioAppend,
  audio: base64Pcm,
});

export const userTextItem = (text: string): Record<string, unknown> => ({
  type: RealtimeClientEvent.ItemCreate,
  item: {
    type: RealtimeProtocol.messageItem,
    role: RealtimeProtocol.userRole,
    content: [{ type: RealtimeProtocol.inputTextPart, text }],
  },
});

export const functionCallOutput = (callId: string, output: Readonly<Record<string, unknown>>): Record<string, unknown> => ({
  type: RealtimeClientEvent.ItemCreate,
  item: {
    type: RealtimeProtocol.functionCallOutputItem,
    call_id: callId,
    output: JSON.stringify(output),
  },
});

export const responseCreate = (): Record<string, unknown> => ({ type: RealtimeClientEvent.ResponseCreate });

export const itemTruncate = (itemId: string, audioEndMs: number): Record<string, unknown> => ({
  type: RealtimeClientEvent.ItemTruncate,
  item_id: itemId,
  content_index: RealtimeProtocol.audioContentIndex,
  audio_end_ms: audioEndMs,
});
