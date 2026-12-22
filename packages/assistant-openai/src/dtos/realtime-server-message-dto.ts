/**
 * One server event as the Realtime API sends it, before anything is trusted about it.
 *
 * @remarks
 * - **Every field is optional because the wire says so.** `type` discriminates,
 *   but which of the other fields a given type carries is the server's to
 *   change; modelling it as a union would be asserting a shape rather than
 *   describing one.
 * - **`arguments` is a JSON string**, not an object — the model wrote it, so the
 *   mapper parses it and never trusts it.
 */
export interface RealtimeServerMessageDto {
  type?: string;
  delta?: string;
  transcript?: string;
  item_id?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  error?: { type?: string; code?: string; message?: string };
  response?: { status?: string; usage?: { total_tokens?: number } };
}
