/**
 * What a client needs to open an OpenAI Realtime session. Hand it to
 * `OpenAIRealtimeSession.connect` — `provider` is for a client that picks the
 * session class by it; `connect` ignores it.
 */
export interface MintedOpenAISecret {
  readonly provider: 'openai';
  readonly clientSecret: string;
  readonly model: string;
  /** When the secret stops being usable to START a session. */
  readonly expiresAt: string;
}
