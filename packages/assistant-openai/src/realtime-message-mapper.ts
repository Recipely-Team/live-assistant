import { SessionEventKind, Speaker, pcm16Base64ToFloat32 } from '@live-assistant/core';
import type { SessionEvent } from '@live-assistant/core';
import type { RealtimeServerMessageDto } from './dtos/realtime-server-message-dto';
import { isNonEmptyString } from './guards';
import { RealtimeProtocol } from './realtime-protocol';
import { RealtimeServerEvent } from './realtime-server-event';
import { parseToolArguments } from './tool-arguments';

/**
 * Turns one Realtime server event into the events a consumer acts on.
 *
 * @remarks
 * - **Ready is `session.created`.** The docs say to wait for it before sending.
 *   With an ephemeral secret the session is already configured server-side, so
 *   no `session.updated` is awaited.
 * - **`interrupted` comes from `input_audio_buffer.speech_started`** — the
 *   server's VAD heard the user over the assistant. The truncate that must
 *   accompany it needs state (what was played), so the session sends it; this
 *   function stays pure.
 * - **A tool call is `response.function_call_arguments.done`**, which carries
 *   `call_id`, `name` and the whole `arguments` string. The copy of the call in
 *   `response.done` is ignored, or every call would run twice. A call whose
 *   arguments are not a JSON object is dropped here; the session answers it
 *   with an error (`parseToolArguments`).
 * - **`response.done` is the end of the turn and carries usage.** A response
 *   the user's speech cancelled reports `status: cancelled` and is not a
 *   completed turn: only `interrupted` is emitted for it.
 * - **The user's transcript is one whole piece** (`…transcription.completed`);
 *   the assistant's arrives in deltas. Consumers join fragments either way.
 * - **Unknown events map to nothing**, so a server-side release adding a type
 *   cannot break a session. `error` is the session's business, not an event.
 */
export function mapRealtimeServerMessage(dto: RealtimeServerMessageDto): SessionEvent[] {
  switch (dto.type) {
    case RealtimeServerEvent.SessionCreated:
      return [{ kind: SessionEventKind.Ready }];

    case RealtimeServerEvent.SpeechStarted:
      return [{ kind: SessionEventKind.Interrupted }];

    case RealtimeServerEvent.AudioDelta:
      return isNonEmptyString(dto.delta)
        ? [{ kind: SessionEventKind.Audio, samples: pcm16Base64ToFloat32(dto.delta) }]
        : [];

    case RealtimeServerEvent.AudioTranscriptDelta:
      return isNonEmptyString(dto.delta)
        ? [{ kind: SessionEventKind.Transcript, speaker: Speaker.Assistant, text: dto.delta }]
        : [];

    case RealtimeServerEvent.InputTranscriptionCompleted:
      return isNonEmptyString(dto.transcript)
        ? [{ kind: SessionEventKind.Transcript, speaker: Speaker.User, text: dto.transcript }]
        : [];

    case RealtimeServerEvent.FunctionCallDone: {
      const args = parseToolArguments(dto.arguments);
      if (!isNonEmptyString(dto.call_id) || !isNonEmptyString(dto.name) || args === null) return [];
      return [{ kind: SessionEventKind.ToolCall, call: { id: dto.call_id, name: dto.name, args } }];
    }

    case RealtimeServerEvent.ResponseDone: {
      const events: SessionEvent[] = [];
      if (dto.response?.status !== RealtimeProtocol.cancelledStatus) events.push({ kind: SessionEventKind.TurnComplete });
      const totalTokens = dto.response?.usage?.total_tokens;
      if (typeof totalTokens === 'number') events.push({ kind: SessionEventKind.Usage, totalTokens });
      return events;
    }

    default:
      return [];
  }
}
