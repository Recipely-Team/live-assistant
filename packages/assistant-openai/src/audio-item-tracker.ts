import { RealtimeProtocol } from './realtime-protocol';

const BASE64_PAD = '=';
const BASE64_BYTES_PER_QUAD = 3;
const BASE64_CHARS_PER_QUAD = 4;

function decodedBytes(base64: string): number {
  let padding = 0;
  while (base64.charAt(base64.length - 1 - padding) === BASE64_PAD) padding++;
  return Math.floor((base64.length * BASE64_BYTES_PER_QUAD) / BASE64_CHARS_PER_QUAD) - padding;
}

/**
 * How much of the assistant's current audio item the server has SENT, in ms.
 *
 * @remarks
 * - **An estimate of what the user heard, and an over-estimate.** The Realtime
 *   API wants `audio_end_ms` = the audio actually played when the user spoke
 *   over it, and the core port does not yet report a playback position
 *   (`providers-research.md` §4.1, leak L4). Audio arrives faster than it plays,
 *   so "received" is at least "played"; truncating there at worst keeps a
 *   little text the user never heard.
 * - **TODO(§4.1 core change):** replace this with the player's `playedMs` once
 *   `AssistantSession.onPlaybackInterrupted?(playedMs)` exists.
 * - **One item at a time.** Responses are sequential, and a truncate names a
 *   single item; the tracker follows the newest item and forgets after a
 *   truncate or the end of the response.
 */
export class AudioItemTracker {
  private itemId: string | null = null;
  private receivedMs = 0;

  record(itemId: string, base64Pcm: string): void {
    if (itemId !== this.itemId) {
      this.itemId = itemId;
      this.receivedMs = 0;
    }
    const samples = decodedBytes(base64Pcm) / RealtimeProtocol.bytesPerSample;
    this.receivedMs += (samples / RealtimeProtocol.outputSampleRate) * RealtimeProtocol.msPerSecond;
  }

  /** The item to truncate and where, or `null` when no assistant audio is in flight. */
  truncation(): { itemId: string; audioEndMs: number } | null {
    if (this.itemId === null) return null;
    return { itemId: this.itemId, audioEndMs: Math.floor(this.receivedMs) };
  }

  reset(): void {
    this.itemId = null;
    this.receivedMs = 0;
  }
}
