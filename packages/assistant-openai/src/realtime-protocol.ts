/**
 * The Realtime API's fixed wire values, defined once.
 *
 * @remarks
 * - **24 kHz PCM16 both ways.** The session declares `audio/pcm` at 24000 for
 *   input and output (the mint does the same), so the audio layer resamples the
 *   microphone to it and the player receives it as is.
 * - **A browser WebSocket cannot set `Authorization`.** The documented browser
 *   route passes the ephemeral secret as a second subprotocol,
 *   `openai-insecure-api-key.<secret>`, after `realtime`. The name says
 *   "insecure" because it is meant for short-lived secrets only.
 */
export const RealtimeProtocol = {
  wsUrl: 'wss://api.openai.com/v1/realtime',
  modelParam: 'model',
  subprotocol: 'realtime',
  secretSubprotocolPrefix: 'openai-insecure-api-key.',
  inputSampleRate: 24_000,
  outputSampleRate: 24_000,
  /** The wire `role` of a typed turn. */
  userRole: 'user',
  messageItem: 'message',
  inputTextPart: 'input_text',
  functionCallOutputItem: 'function_call_output',
  /** What `response.done` calls a response the user's speech cut off. */
  cancelledStatus: 'cancelled',
  /** Only the first content part of an item carries audio. */
  audioContentIndex: 0,
  bytesPerSample: 2,
  msPerSecond: 1000,
} as const;
