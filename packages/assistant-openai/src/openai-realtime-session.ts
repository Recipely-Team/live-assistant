import { AssistantFailureCode, SessionEventKind, fail, float32ToPcm16Base64, ok } from '@live-assistant/core';
import type { AssistantFailure, AssistantSession, AudioFormat, Result, SessionEvent, ToolCall } from '@live-assistant/core';
import { AudioItemTracker } from './audio-item-tracker';
import type { RealtimeServerMessageDto } from './dtos/realtime-server-message-dto';
import { isNonEmptyString, isRecord, isString } from './guards';
import type { OpenAIRealtimeCredentials } from './openai-realtime-credentials';
import { audioAppend, functionCallOutput, itemTruncate, responseCreate, userTextItem } from './realtime-client-messages';
import { mapRealtimeServerMessage } from './realtime-message-mapper';
import { RealtimeProtocol } from './realtime-protocol';
import { RealtimeServerEvent } from './realtime-server-event';
import { parseToolArguments } from './tool-arguments';

/**
 * The OpenAI Realtime transport: one WebSocket, and the JSON events in both
 * directions.
 *
 * @remarks
 * - **The secret rides in a subprotocol, and nothing else authenticates.** A
 *   browser WebSocket cannot set a header, so the documented browser route is
 *   `new WebSocket(url, ['realtime', 'openai-insecure-api-key.<secret>'])`.
 *   (React Native's WebSocket also accepts headers; the subprotocol form works
 *   on both and is what this class uses.)
 * - **Connected means `session.created`, not open.** `connect` resolves on it,
 *   so a caller that awaits can start the microphone knowing frames land;
 *   audio sent earlier is dropped here, before it is even encoded.
 * - **One response at a time.** `response.create` while a response is running
 *   is an error, and the model's own tool call is part of a running response,
 *   so a tool answer or typed turn that arrives mid-response is added to the
 *   conversation at once and its `response.create` waits for `response.done`.
 * - **Barge-in is a truncate as well as a flush.** On `speech_started` the
 *   server keeps the whole reply in its context unless told how much was heard,
 *   so a `conversation.item.truncate` goes out with an ESTIMATE of that (see
 *   `AudioItemTracker`).
 * - **Every tool call is answered.** A call whose arguments are not a JSON
 *   object is answered with an error output instead of being dropped.
 * - **No resumption, no `goAway`.** A session ends at 60 minutes and has no
 *   handle; continuing means a new session with the context replayed, which is
 *   the controller's concern, not this transport's.
 * - **Errors after ready are not events.** The port has no kind for them; they
 *   are dropped. Before ready an `error` fails `connect`.
 * - **A listener that throws must not kill the socket**, and whether a close
 *   was expected is tracked per socket, as in the Gemini session.
 */
// Injected so the whole state machine can be driven against a fake.
type SocketFactory = (url: string, protocols: string[]) => WebSocket;

const SOCKET_OPEN = 1;
const CONNECT_TIMEOUT_MS = 15_000;
const QUERY_START = '?';
const QUERY_JOIN = '&';
const INVALID_ARGUMENTS_ERROR = 'The arguments were not a JSON object.';

function socketUrl(credentials: OpenAIRealtimeCredentials): string {
  const base = credentials.url ?? RealtimeProtocol.wsUrl;
  const separator = base.includes(QUERY_START) ? QUERY_JOIN : QUERY_START;
  return `${base}${separator}${RealtimeProtocol.modelParam}=${encodeURIComponent(credentials.model)}`;
}

function parseFrame(data: unknown): RealtimeServerMessageDto | null {
  if (!isString(data)) return null;

  try {
    const parsed: unknown = JSON.parse(data);
    return isRecord(parsed) ? (parsed as RealtimeServerMessageDto) : null;
  } catch {
    // A frame we cannot read is not a reason to drop a live conversation.
    return null;
  }
}

export class OpenAIRealtimeSession implements AssistantSession<OpenAIRealtimeCredentials> {
  readonly audioFormat: AudioFormat = {
    inputSampleRate: RealtimeProtocol.inputSampleRate,
    outputSampleRate: RealtimeProtocol.outputSampleRate,
  };

  private socket: WebSocket | null = null;
  private isReady = false;
  private isResponseActive = false;
  private isResponseWaiting = false;
  private readonly tracker = new AudioItemTracker();
  private readonly listeners = new Set<(event: SessionEvent) => void>();
  private readonly deliberatelyClosed = new WeakSet<WebSocket>();

  constructor(private readonly createSocket: SocketFactory = (url, protocols) => new WebSocket(url, protocols)) {}

  connect(credentials: OpenAIRealtimeCredentials): Promise<Result<void, AssistantFailure>> {
    this.close();
    this.isReady = false;
    this.isResponseActive = false;
    this.isResponseWaiting = false;
    this.tracker.reset();

    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        // Settled BEFORE closing, so a synchronous `onclose` cannot answer first.
        settle(fail({ code: AssistantFailureCode.ConnectTimedOut }));
        this.close();
      }, CONNECT_TIMEOUT_MS);

      const settle = (result: Result<void, AssistantFailure>): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };

      const socket = this.createSocket(socketUrl(credentials), [
        RealtimeProtocol.subprotocol,
        `${RealtimeProtocol.secretSubprotocolPrefix}${credentials.clientSecret}`,
      ]);
      this.socket = socket;

      socket.onmessage = (event) => {
        const dto = parseFrame(event.data);
        if (dto === null) return;

        if (dto.type === RealtimeServerEvent.Error && !this.isReady) {
          settle(fail({ code: AssistantFailureCode.SocketFailed, ...(dto.error?.message !== undefined ? { detail: dto.error.message } : {}) }));
          this.close();
          return;
        }

        this.track(dto);
        for (const mapped of mapRealtimeServerMessage(dto)) {
          if (mapped.kind === SessionEventKind.Ready) {
            this.isReady = true;
            settle(ok(undefined));
          }
          this.emit(mapped);
        }
      };

      socket.onerror = () => {
        settle(fail({ code: AssistantFailureCode.SocketFailed }));
      };

      socket.onclose = () => {
        const expected = this.deliberatelyClosed.has(socket);
        if (this.socket === socket) {
          this.socket = null;
          this.isReady = false;
        }
        settle(fail({ code: AssistantFailureCode.ClosedBeforeReady }));
        this.emit({ kind: SessionEventKind.Closed, expected });
      };
    });
  }

  sendAudio(samples: Float32Array<ArrayBuffer>): void {
    // Checked before encoding: frames before `session.created` are not heard.
    if (samples.length === 0 || !this.isReady) return;

    this.send(audioAppend(float32ToPcm16Base64(samples)));
  }

  sendText(text: string): void {
    if (text === '') return;

    this.send(userTextItem(text));
    this.requestResponse();
  }

  respondToTool(call: Pick<ToolCall, 'id' | 'name'>, response: Readonly<Record<string, unknown>>): void {
    this.send(functionCallOutput(call.id, response));
    this.requestResponse();
  }

  subscribe(listener: (event: SessionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  close(): void {
    const socket = this.socket;
    this.socket = null;
    this.isReady = false;
    if (socket === null) return;

    this.deliberatelyClosed.add(socket);
    socket.close();
  }

  /** The session-level bookkeeping a frame causes, beyond the events it maps to. */
  private track(dto: RealtimeServerMessageDto): void {
    switch (dto.type) {
      case RealtimeServerEvent.ResponseCreated:
        this.isResponseActive = true;
        break;

      case RealtimeServerEvent.ResponseDone:
        this.isResponseActive = false;
        this.tracker.reset();
        if (this.isResponseWaiting) {
          this.isResponseWaiting = false;
          this.startResponse();
        }
        break;

      case RealtimeServerEvent.AudioDelta:
        if (isNonEmptyString(dto.item_id) && isNonEmptyString(dto.delta)) this.tracker.record(dto.item_id, dto.delta);
        break;

      case RealtimeServerEvent.SpeechStarted: {
        const heard = this.tracker.truncation();
        if (heard !== null) this.send(itemTruncate(heard.itemId, heard.audioEndMs));
        this.tracker.reset();
        break;
      }

      case RealtimeServerEvent.FunctionCallDone:
        if (isNonEmptyString(dto.call_id) && parseToolArguments(dto.arguments) === null) {
          this.respondToTool({ id: dto.call_id, name: dto.name ?? '' }, { error: INVALID_ARGUMENTS_ERROR });
        }
        break;
    }
  }

  private requestResponse(): void {
    if (this.isResponseActive) {
      this.isResponseWaiting = true;
      return;
    }
    this.startResponse();
  }

  // Marked active at once: `response.created` arrives a round trip later, and a second request in between would be an error.
  private startResponse(): void {
    this.isResponseActive = true;
    this.send(responseCreate());
  }

  private send(message: Record<string, unknown>): void {
    // A frame produced after the socket went away is dropped.
    const socket = this.socket;
    if (socket === null || socket.readyState !== SOCKET_OPEN) return;

    socket.send(JSON.stringify(message));
  }

  private emit(event: SessionEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // One listener's failure must not take down the audio session.
      }
    }
  }
}
