import { isRecord } from './guards';

/**
 * Reads a function call's `arguments` string.
 *
 * Returns `null` for anything that is not a JSON object — the model wrote it,
 * and a call with unreadable arguments must still be answered (with an error)
 * or the turn stalls, so the caller needs to tell "no arguments" (`{}`) from
 * "garbage" (`null`).
 */
export function parseToolArguments(raw: string | undefined): Record<string, unknown> | null {
  if (raw === undefined || raw === '') return {};

  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
