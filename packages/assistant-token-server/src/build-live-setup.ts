import type { MintGeminiLiveTokenOptions } from './mint-gemini-live-token-options';
import { toGeminiTools } from './to-gemini-tools';

const AUDIO = 'AUDIO';
const NONE = 0;
// The server's default is ~800 ms of silence; 500 answers sooner and still lets a breath pass.
const DEFAULT_END_OF_TURN_SILENCE_MS = 500;

/**
 * The `bidiGenerateContentSetup` baked into a token.
 *
 * @remarks
 * - **Audio out, text through transcription.** Native-audio models accept only
 *   the `AUDIO` modality; a UI's transcript comes from the two transcription
 *   streams, which is why both are always on.
 * - **A sliding window, always.** Without one the whole conversation is re-sent
 *   as context every turn, so a long session costs with the square of its length.
 * - **Resumption is always enabled**, with the handle when there is one: the
 *   socket is dropped roughly every ten minutes, and a handle is what lets the
 *   next one continue without paying setup and context again.
 * - **The end of a turn is set, not left to the server.** By default the Live
 *   API waits about 800 ms of silence before it answers. High end-of-speech
 *   sensitivity and a 500 ms pause answer sooner; the start of speech stays at
 *   the server's default, so background noise does not interrupt the reply.
 * - **Tools are declared in the measured form.** `parameters` is ordinary JSON
 *   Schema in a `ToolDefinition`; `toGeminiTools` spells its types the way the
 *   Live API is known to accept them. It is exported, because an app with a typed
 *   mode alongside its voice mode sends the same array to `generateContent`.
 */
export function buildLiveSetup(options: MintGeminiLiveTokenOptions): Record<string, unknown> {
  const tools = options.tools ?? [];
  return {
    model: options.model,
    generationConfig: {
      responseModalities: [AUDIO],
      ...(options.languageCode !== undefined || options.voiceName !== undefined
        ? {
            speechConfig: {
              ...(options.languageCode !== undefined ? { languageCode: options.languageCode } : {}),
              ...(options.voiceName !== undefined
                ? { voiceConfig: { prebuiltVoiceConfig: { voiceName: options.voiceName } } }
                : {}),
            },
          }
        : {}),
    },
    ...(options.systemInstruction !== undefined ? { systemInstruction: { parts: [{ text: options.systemInstruction }] } } : {}),
    ...(tools.length > NONE ? { tools: toGeminiTools(tools) } : {}),
    realtimeInputConfig: {
      automaticActivityDetection: {
        endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
        silenceDurationMs: options.endOfTurnSilenceMs ?? DEFAULT_END_OF_TURN_SILENCE_MS,
      },
    },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    contextWindowCompression: { slidingWindow: {} },
    sessionResumption: options.resumptionHandle !== undefined ? { handle: options.resumptionHandle } : {},
  };
}
