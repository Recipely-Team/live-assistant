import type { ToolDefinition } from '@live-assistant/core';

/**
 * How the session a secret opens is configured. It is set at mint time, so the
 * client sends no `session.update`.
 */
export interface MintOpenAIRealtimeSecretOptions {
  /** Your OpenAI API key. Server-side only. */
  readonly apiKey: string;
  /** e.g. `gpt-realtime-2.1`, `gpt-realtime-2.1-mini`. */
  readonly model: string;
  readonly systemInstruction?: string;
  /** The tools the model may call; the same definitions your client registers handlers for. */
  readonly tools?: readonly ToolDefinition[];
  /** A built-in voice. Default `marin` (with `cedar`, the two the docs recommend). */
  readonly voice?: string;
  /** BCP-47 (`tr-TR`) or ISO-639-1 (`tr`); its language part is a hint to input transcription. Unset: auto-detect. */
  readonly languageCode?: string;
  /** The input transcription model. Default `gpt-transcribe`; it must work with `server_vad`. */
  readonly transcriptionModel?: string;
  /**
   * How long a pause ends the user's turn, in ms. Default 500 (matching Gemini's
   * `endOfTurnSilenceMs`): below ~300 one sentence with a breath in it is cut in two.
   */
  readonly endOfTurnSilenceMs?: number;
  /** How long the client has to START the session, in seconds (API range 10–7200). Default 60. */
  readonly secretLifetimeSeconds?: number;
  /** Default 10 s. */
  readonly timeoutMs?: number;
  /** Injected for tests; defaults to the global `fetch`. */
  readonly fetch?: typeof fetch;
}
