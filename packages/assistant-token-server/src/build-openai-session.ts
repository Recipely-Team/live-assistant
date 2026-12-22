import type { MintOpenAIRealtimeSecretOptions } from './mint-openai-realtime-secret-options';
import { toOpenAITools } from './to-openai-tools';

const NONE = 0;
const PCM_FORMAT = { type: 'audio/pcm', rate: 24_000 } as const;
const DEFAULT_VOICE = 'marin';
const DEFAULT_TRANSCRIPTION_MODEL = 'gpt-transcribe';
// The API's own default is 500 too; stated so a change on their side cannot move ours.
const DEFAULT_END_OF_TURN_SILENCE_MS = 500;
const LANGUAGE_SEPARATOR = '-';

/**
 * The `session` object minted into a client secret.
 *
 * @remarks
 * - **`type: "realtime"` is required** by the GA API, and the audio output is
 *   the default modality, so no `output_modalities` is sent.
 * - **Audio is 24 kHz PCM both ways**, which is what `OpenAIRealtimeSession`
 *   declares; input transcription is always on, because the UI's "you said"
 *   line comes from it.
 * - **`server_vad` with `silence_duration_ms`.** Server turn detection answers
 *   when the pause ends; `interrupt_response` stays at its default `true`, which
 *   is what produces `speech_started` for barge-in.
 * - **Tools are fixed at mint time**, as with Gemini, so the app declares them
 *   once, here.
 */
export function buildOpenAISession(options: MintOpenAIRealtimeSecretOptions): Record<string, unknown> {
  const tools = options.tools ?? [];
  const language = options.languageCode?.split(LANGUAGE_SEPARATOR)[0];

  return {
    type: 'realtime',
    model: options.model,
    ...(options.systemInstruction !== undefined ? { instructions: options.systemInstruction } : {}),
    ...(tools.length > NONE ? { tools: toOpenAITools(tools) } : {}),
    audio: {
      input: {
        format: PCM_FORMAT,
        transcription: {
          model: options.transcriptionModel ?? DEFAULT_TRANSCRIPTION_MODEL,
          ...(language !== undefined && language !== '' ? { language } : {}),
        },
        turn_detection: {
          type: 'server_vad',
          silence_duration_ms: options.endOfTurnSilenceMs ?? DEFAULT_END_OF_TURN_SILENCE_MS,
        },
      },
      output: { format: PCM_FORMAT, voice: options.voice ?? DEFAULT_VOICE },
    },
  };
}
