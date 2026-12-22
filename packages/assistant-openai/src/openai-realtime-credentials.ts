/**
 * What an OpenAI Realtime session needs to connect.
 *
 * @remarks
 * - **An ephemeral client secret, never an API key.** Your server holds the key
 *   and mints a short-lived `ek_…` secret per session
 *   (`mintOpenAIRealtimeSecret` in `@live-assistant/token-server`); the device
 *   only ever holds that.
 * - **The session's configuration is minted with the secret.** Instructions,
 *   tools, voice, transcription and turn detection are set server-side, so the
 *   client sends no `session.update`. `model` must be the one the secret was
 *   minted for.
 * - **`url` defaults to `wss://api.openai.com/v1/realtime`**; the model is
 *   appended as `?model=`. Override it for a proxy or a compatible endpoint.
 */
export interface OpenAIRealtimeCredentials {
  readonly clientSecret: string;
  readonly model: string;
  readonly url?: string;
}
