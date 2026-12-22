import { AssistantFailureCode, SessionEventKind, Speaker } from '@live-assistant/core';
import type { SessionEvent } from '@live-assistant/core';
import { OpenAIRealtimeSession } from '../openai-realtime-session';
import type { OpenAIRealtimeCredentials } from '../openai-realtime-credentials';

/** A WebSocket with the wire replaced by test control. Only what the session touches exists. */
class FakeSocket {
  static readonly OPEN = 1;
  static readonly CLOSED = 3;

  readyState = FakeSocket.OPEN;
  readonly sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(
    readonly url: string,
    readonly protocols: string[],
  ) {}

  send(payload: string): void {
    this.sent.push(payload);
  }

  close(): void {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.();
  }

  /** Delivers an event as the real server does: a TEXT frame. */
  deliver(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }

  parsedSends(): Record<string, any>[] {
    return this.sent.map((s) => JSON.parse(s));
  }
}

// 24 000 samples = exactly 1000 ms at 24 kHz.
const ONE_SECOND_B64 = Buffer.from(new Int16Array(24_000).buffer).toString('base64');
const SOME_B64 = Buffer.from(new Int16Array([0, 100]).buffer).toString('base64');

describe('OpenAIRealtimeSession', () => {
  const credentials: OpenAIRealtimeCredentials = { clientSecret: 'ek_1', model: 'gpt-realtime-2.1', url: 'wss://example.test/rt' };

  // A session that never settles holds its connect timer; closing settles it.
  const opened: OpenAIRealtimeSession[] = [];
  afterEach(() => {
    for (const session of opened.splice(0)) session.close();
  });

  const start = () => {
    const sockets: FakeSocket[] = [];
    const session = new OpenAIRealtimeSession((url, protocols) => {
      const socket = new FakeSocket(url, protocols);
      sockets.push(socket);
      return socket as unknown as WebSocket;
    });
    opened.push(session);
    const events: SessionEvent[] = [];
    session.subscribe((event) => events.push(event));
    const pending = session.connect(credentials);
    return { session, sockets, socket: sockets[0]!, events, pending };
  };

  const connected = async () => {
    const started = start();
    started.socket.deliver({ type: 'session.created', session: { id: 'sess_1' } });
    const result = await started.pending;
    return { ...started, result };
  };

  const audioDelta = (itemId: string, delta = ONE_SECOND_B64) => ({
    type: 'response.output_audio.delta',
    item_id: itemId,
    content_index: 0,
    delta,
  });

  it('opens the socket with the model on the URL and the secret as a subprotocol', () => {
    const { socket } = start();
    expect(socket.url).toBe('wss://example.test/rt?model=gpt-realtime-2.1');
    expect(socket.protocols).toEqual(['realtime', 'openai-insecure-api-key.ek_1']);
  });

  it('defaults to the OpenAI endpoint', () => {
    const urls: string[] = [];
    const session = new OpenAIRealtimeSession((url, protocols) => {
      urls.push(url);
      return new FakeSocket(url, protocols) as unknown as WebSocket;
    });
    opened.push(session);
    void session.connect({ clientSecret: 's', model: 'm' });
    expect(urls).toEqual(['wss://api.openai.com/v1/realtime?model=m']);
  });

  it('declares 24 kHz both ways', () => {
    expect(new OpenAIRealtimeSession().audioFormat).toEqual({ inputSampleRate: 24_000, outputSampleRate: 24_000 });
  });

  describe('connect', () => {
    it('resolves on session.created and emits ready', async () => {
      const { result, events } = await connected();
      expect(result).toEqual({ ok: true, value: undefined });
      expect(events).toEqual([{ kind: SessionEventKind.Ready }]);
    });

    it('does not resolve when the socket merely opens', async () => {
      const { socket, pending } = start();
      socket.onopen?.();
      let settled = false;
      void pending.then(() => (settled = true));
      await Promise.resolve();
      expect(settled).toBe(false);
    });

    it('fails with the server message when an error arrives first', async () => {
      const { socket, pending } = start();
      socket.deliver({ type: 'error', error: { type: 'invalid_request_error', message: 'bad secret' } });
      await expect(pending).resolves.toEqual({
        ok: false,
        failure: { code: AssistantFailureCode.SocketFailed, detail: 'bad secret' },
      });
      expect(socket.readyState).toBe(FakeSocket.CLOSED);
    });

    it('fails on a socket error', async () => {
      const { socket, pending } = start();
      socket.onerror?.();
      await expect(pending).resolves.toMatchObject({ ok: false, failure: { code: AssistantFailureCode.SocketFailed } });
    });

    it('fails when the socket closes before ready', async () => {
      const { socket, pending, events } = start();
      socket.readyState = FakeSocket.CLOSED;
      socket.onclose?.();
      await expect(pending).resolves.toMatchObject({ ok: false, failure: { code: AssistantFailureCode.ClosedBeforeReady } });
      expect(events).toEqual([{ kind: SessionEventKind.Closed, expected: false }]);
    });

    it('gives up on a socket that opens and says nothing', async () => {
      jest.useFakeTimers();
      try {
        const { socket, pending } = start();
        await jest.advanceTimersByTimeAsync(30_000);
        await expect(pending).resolves.toMatchObject({ ok: false, failure: { code: AssistantFailureCode.ConnectTimedOut } });
        expect(socket.readyState).toBe(FakeSocket.CLOSED);
      } finally {
        jest.useRealTimers();
      }
    });

    it('ignores frames it cannot read', async () => {
      const { socket, result } = await connected();
      socket.onmessage?.({ data: '{nope' });
      socket.onmessage?.({ data: new ArrayBuffer(2) });
      expect(result.ok).toBe(true);
    });
  });

  describe('audio in', () => {
    it('sends PCM16 base64 appends once ready', async () => {
      const { session, socket } = await connected();
      session.sendAudio(new Float32Array([0, 0.5]));
      expect(socket.parsedSends()).toEqual([{ type: 'input_audio_buffer.append', audio: expect.any(String) }]);
      expect(Buffer.from(socket.parsedSends()[0]!['audio'], 'base64')).toHaveLength(4);
    });

    it('drops audio before the session is ready, and empty frames', async () => {
      const { session, socket } = start();
      session.sendAudio(new Float32Array([0.1, 0.2]));
      socket.deliver({ type: 'session.created' });
      session.sendAudio(new Float32Array(0));
      expect(socket.sent).toEqual([]);
    });
  });

  describe('text turn', () => {
    it('adds a user input_text item then asks for a response', async () => {
      const { session, socket } = await connected();
      session.sendText('hello');
      expect(socket.parsedSends()).toEqual([
        {
          type: 'conversation.item.create',
          item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hello' }] },
        },
        { type: 'response.create' },
      ]);
    });

    it('ignores an empty text', async () => {
      const { session, socket } = await connected();
      session.sendText('');
      expect(socket.sent).toEqual([]);
    });

    it('holds response.create until the running response is done', async () => {
      const { session, socket } = await connected();
      socket.deliver({ type: 'response.created' });
      session.sendText('one');
      session.sendText('two');
      expect(socket.parsedSends().map((m) => m['type'])).toEqual(['conversation.item.create', 'conversation.item.create']);

      socket.deliver({ type: 'response.done', response: { status: 'completed' } });
      expect(socket.parsedSends().map((m) => m['type'])).toEqual([
        'conversation.item.create',
        'conversation.item.create',
        'response.create',
      ]);
    });

    it('does not send a second response.create before response.created arrives', async () => {
      const { session, socket } = await connected();
      session.sendText('one');
      session.sendText('two');
      expect(socket.parsedSends().filter((m) => m['type'] === 'response.create')).toHaveLength(1);
    });
  });

  describe('tools', () => {
    const callFrame = (args: string) => ({
      type: 'response.function_call_arguments.done',
      call_id: 'call_1',
      name: 'go',
      arguments: args,
    });

    it('emits the call and answers with function_call_output + response.create', async () => {
      const { session, socket, events } = await connected();
      socket.deliver(callFrame('{"to":"home"}'));
      expect(events[1]).toEqual({
        kind: SessionEventKind.ToolCall,
        call: { id: 'call_1', name: 'go', args: { to: 'home' } },
      });

      session.respondToTool({ id: 'call_1', name: 'go' }, { ok: true });
      expect(socket.parsedSends()).toEqual([
        { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: 'call_1', output: '{"ok":true}' } },
        { type: 'response.create' },
      ]);
    });

    it('answers a call with bad JSON by itself, and emits nothing', async () => {
      const { socket, events } = await connected();
      socket.deliver(callFrame('{not json'));
      expect(events).toEqual([{ kind: SessionEventKind.Ready }]);
      const sends = socket.parsedSends();
      expect(sends[0]).toMatchObject({ item: { type: 'function_call_output', call_id: 'call_1' } });
      expect(JSON.parse(sends[0]!['item'].output)).toHaveProperty('error');
      expect(sends[1]).toEqual({ type: 'response.create' });
    });

    it('defers the answer’s response.create while the call’s own response runs', async () => {
      const { session, socket } = await connected();
      socket.deliver({ type: 'response.created' });
      socket.deliver(callFrame('{}'));
      session.respondToTool({ id: 'call_1', name: 'go' }, {});
      expect(socket.parsedSends().map((m) => m['type'])).toEqual(['conversation.item.create']);
      socket.deliver({ type: 'response.done', response: { status: 'completed' } });
      expect(socket.parsedSends().map((m) => m['type'])).toEqual(['conversation.item.create', 'response.create']);
    });
  });

  describe('barge-in', () => {
    it('emits interrupted and truncates the playing item at the received audio', async () => {
      const { socket, events } = await connected();
      socket.deliver(audioDelta('item_9'));
      socket.deliver(audioDelta('item_9', SOME_B64));
      events.length = 0;

      socket.deliver({ type: 'input_audio_buffer.speech_started', audio_start_ms: 1, item_id: 'msg_2' });

      expect(events).toEqual([{ kind: SessionEventKind.Interrupted }]);
      expect(socket.parsedSends()).toEqual([
        { type: 'conversation.item.truncate', item_id: 'item_9', content_index: 0, audio_end_ms: 1000 },
      ]);
    });

    it('does not truncate when no assistant audio is in flight', async () => {
      const { socket, events } = await connected();
      socket.deliver({ type: 'input_audio_buffer.speech_started' });
      expect(events.at(-1)).toEqual({ kind: SessionEventKind.Interrupted });
      expect(socket.sent).toEqual([]);
    });

    it('truncates only once per interruption and forgets finished responses', async () => {
      const { socket } = await connected();
      socket.deliver(audioDelta('a'));
      socket.deliver({ type: 'input_audio_buffer.speech_started' });
      socket.deliver({ type: 'input_audio_buffer.speech_started' });
      socket.deliver(audioDelta('b'));
      socket.deliver({ type: 'response.done', response: { status: 'completed' } });
      socket.deliver({ type: 'input_audio_buffer.speech_started' });
      expect(socket.parsedSends().filter((m) => m['type'] === 'conversation.item.truncate')).toHaveLength(1);
    });

    it('starts counting again for a new item', async () => {
      const { socket } = await connected();
      socket.deliver(audioDelta('a'));
      socket.deliver(audioDelta('b', SOME_B64));
      socket.deliver({ type: 'input_audio_buffer.speech_started' });
      expect(socket.parsedSends()[0]).toMatchObject({ item_id: 'b', audio_end_ms: 0 });
    });
  });

  describe('events out', () => {
    it('emits audio, both transcripts, turn complete and usage', async () => {
      const { socket, events } = await connected();
      events.length = 0;

      socket.deliver(audioDelta('i', SOME_B64));
      socket.deliver({ type: 'response.output_audio_transcript.delta', delta: 'Hel' });
      socket.deliver({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Hi there' });
      socket.deliver({ type: 'response.done', response: { status: 'completed', usage: { total_tokens: 42 } } });

      expect(events.map((e) => e.kind)).toEqual([
        SessionEventKind.Audio,
        SessionEventKind.Transcript,
        SessionEventKind.Transcript,
        SessionEventKind.TurnComplete,
        SessionEventKind.Usage,
      ]);
      expect(events[1]).toMatchObject({ speaker: Speaker.Assistant, text: 'Hel' });
      expect(events[2]).toMatchObject({ speaker: Speaker.User, text: 'Hi there' });
      expect(events[4]).toEqual({ kind: SessionEventKind.Usage, totalTokens: 42 });
    });

    it('keeps delivering when a listener throws', async () => {
      const { session, socket, events } = await connected();
      session.subscribe(() => {
        throw new Error('render');
      });
      socket.deliver({ type: 'response.done', response: { status: 'completed' } });
      expect(events.at(-1)).toEqual({ kind: SessionEventKind.TurnComplete });
    });

    it('stops notifying an unsubscribed listener', async () => {
      const { session, socket } = await connected();
      const seen: SessionEvent[] = [];
      const off = session.subscribe((e) => seen.push(e));
      off();
      socket.deliver({ type: 'response.done', response: {} });
      expect(seen).toEqual([]);
    });
  });

  describe('close', () => {
    it('reports a deliberate close as expected', async () => {
      const { session, events } = await connected();
      session.close();
      expect(events.at(-1)).toEqual({ kind: SessionEventKind.Closed, expected: true });
    });

    it('reports a server close as unexpected', async () => {
      const { socket, events } = await connected();
      socket.readyState = FakeSocket.CLOSED;
      socket.onclose?.();
      expect(events.at(-1)).toEqual({ kind: SessionEventKind.Closed, expected: false });
    });

    it('is safe with nothing open, and stops sending afterwards', async () => {
      new OpenAIRealtimeSession().close();
      const { session, socket } = await connected();
      session.close();
      session.sendText('late');
      session.sendAudio(new Float32Array([0.1]));
      expect(socket.sent).toEqual([]);
    });

    it('does not call a reconnect’s deliberate close unexpected', async () => {
      const { session, sockets, events } = await connected();
      const again = session.connect(credentials);
      sockets[1]!.deliver({ type: 'session.created' });
      await again;
      expect(events.filter((e) => e.kind === SessionEventKind.Closed)).toEqual([
        { kind: SessionEventKind.Closed, expected: true },
      ]);
    });
  });
});
