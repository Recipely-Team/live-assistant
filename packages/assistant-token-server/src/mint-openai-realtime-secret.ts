import { fail, ok } from '@live-assistant/core';
import type { Result } from '@live-assistant/core';
import { buildOpenAISession } from './build-openai-session';
import type { MintOpenAIRealtimeSecretOptions } from './mint-openai-realtime-secret-options';
import type { MintedOpenAISecret } from './minted-openai-secret';
import { OpenAIEndpoints } from './openai-endpoints';
import type { TokenFailure } from './token-failure';
import { TokenFailureCode } from './token-failure-code';

const SECRET_LIFETIME_SECONDS = 60;
const REQUEST_TIMEOUT_MS = 10_000;
const DETAIL_CHARS = 500;
const MS_PER_SECOND = 1000;

interface SecretResponse {
  readonly value: string;
  readonly expiresAt: string;
}

function readSecret(payload: string): SecretResponse | null {
  try {
    const parsed: unknown = JSON.parse(payload);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { value, expires_at: expiresAt } = parsed as { value?: unknown; expires_at?: unknown };
    if (typeof value !== 'string' || value === '' || typeof expiresAt !== 'number') return null;
    return { value, expiresAt: new Date(expiresAt * MS_PER_SECOND).toISOString() };
  } catch {
    return null;
  }
}

/**
 * Mints an OpenAI Realtime client secret — call it from your own endpoint,
 * after your own auth and quota checks, and return the result to the client's
 * `getConnection`.
 *
 * @remarks
 * - **The secret is a short START window, not the session's life.** The API
 *   bounds a secret by `expires_after`; a session opened with it runs up to
 *   OpenAI's own 60-minute cap. A short window keeps a leaked secret worthless.
 * - **Never throws.** An OpenAI outage is a `TokenFailure` your endpoint turns
 *   into its own status code; `detail` carries OpenAI's message for your logs
 *   (never for a client), `cause` what the transport threw.
 * - **Written from the API reference, not yet run against it.** Whether the
 *   session's tools and instructions are locked against a client `session.update`
 *   is not stated in the docs; this client never sends one.
 */
export async function mintOpenAIRealtimeSecret(
  options: MintOpenAIRealtimeSecretOptions,
): Promise<Result<MintedOpenAISecret, TokenFailure>> {
  const body = {
    expires_after: { anchor: 'created_at', seconds: options.secretLifetimeSeconds ?? SECRET_LIFETIME_SECONDS },
    session: buildOpenAISession(options),
  };

  let response: Response;
  let text: string;
  try {
    response = await (options.fetch ?? fetch)(OpenAIEndpoints.clientSecrets, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${options.apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS),
    });
    // Inside the try: a body read the timeout aborts rejects too.
    text = await response.text();
  } catch (error) {
    return fail({
      code: TokenFailureCode.Unreachable,
      cause: error,
      ...(error instanceof Error ? { detail: error.message } : {}),
    });
  }

  if (!response.ok) {
    return fail({ code: TokenFailureCode.Rejected, status: response.status, detail: text.slice(0, DETAIL_CHARS) });
  }

  const secret = readSecret(text);
  if (secret === null) return fail({ code: TokenFailureCode.Malformed, detail: text.slice(0, DETAIL_CHARS) });

  return ok({ provider: 'openai', clientSecret: secret.value, model: options.model, expiresAt: secret.expiresAt });
}
