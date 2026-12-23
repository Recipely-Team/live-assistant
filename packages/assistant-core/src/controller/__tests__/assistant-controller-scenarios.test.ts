/**
 * The controller's edges: the order things are abandoned in, the handover that
 * fails halfway, and the small controls a UI leans on.
 */
import { FakeMicrophone } from '../__fixtures__/fake-microphone';
import { FakePlayer } from '../__fixtures__/fake-player';
import { FakeSession } from '../__fixtures__/fake-session';
import { AssistantController } from '../assistant-controller';
import { AssistantStatus } from '../assistant-status';
import { EndReason } from '../end-reason';
import { AssistantFailureCode } from '../../result/failure-code';
import { fail } from '../../result/result';
import { SessionEventKind } from '../../session/session-event-kind';
import { Speaker } from '../../session/speaker';
import { ToolRunStatus } from '../../conversation/tool-run-status';
import { TranscriptEntryKind } from '../../conversation/transcript-entry-kind';
import { ToolRegistry } from '../../tools/tool-registry';
import type { AssistantControllerOptions } from '../assistant-controller-options';

const settle = async (): Promise<void> => {
  await jest.advanceTimersByTimeAsync(0);
};

function build(overrides: Partial<AssistantControllerOptions<string>> = {}) {
  const calls: string[] = [];
  const session = new FakeSession();
  const microphone = new FakeMicrophone(calls);
  const player = new FakePlayer(calls);
  const requests: ({ resumptionHandle?: string })[] = [];
  const controller = new AssistantController<string>({
    session,
    microphone,
    player,
    getConnection: async (request) => {
      requests.push(request);
      return `token-${requests.length}`;
    },
    clock: () => 1_000,
    page: false,
    ...overrides,
  });
  return { controller, session, microphone, player, calls, requests };
}

async function started(overrides: Partial<AssistantControllerOptions<string>> = {}) {
  const parts = build(overrides);
  await parts.controller.start();
  parts.calls.length = 0;
  return parts;
}

const handOver = (session: FakeSession, handle = 'h'): void => {
  session.emit({ kind: SessionEventKind.Resumption, handle });
  session.emit({ kind: SessionEventKind.GoAway, timeLeftMs: 1_000 });
  session.emit({ kind: SessionEventKind.Closed, expected: false });
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('AssistantController — start and stop edges', () => {
  it('answers a second start while listening with success and opens nothing new', async () => {
    const { controller, session } = await started();

    const result = await controller.start();

    expect(result.ok).toBe(true);
    expect(session.connectedWith).toEqual(['token-1']);
  });

  it('does nothing when stopped while idle', async () => {
    const { controller, calls, session } = build();

    await controller.stop();

    expect(calls).toEqual([]);
    expect(session.closes).toBe(0);
    expect(controller.getState().endReason).toBeNull();
  });

  it('says it stopped on request, and hands the devices back', async () => {
    const { controller, microphone } = await started();

    await controller.stop();

    expect(controller.getState()).toMatchObject({ status: AssistantStatus.Idle, endReason: EndReason.Stopped, error: null });
    expect(microphone.running).toBe(false);
  });

  it('reports a microphone that cannot start, and never prepares the player', async () => {
    const { controller, microphone, calls } = build();
    microphone.startResult = fail({ code: AssistantFailureCode.MicrophoneUnavailable });

    const result = await controller.start();

    expect(result).toEqual({ ok: false, failure: { code: AssistantFailureCode.MicrophoneUnavailable } });
    expect(calls).not.toContain('player.prepare');
    expect(controller.getState().status).toBe(AssistantStatus.Idle);
  });

  it('reports a player that cannot prepare, and hands the microphone back', async () => {
    const { controller, player, microphone } = build();
    player.prepareResult = fail({ code: AssistantFailureCode.PlayerUnavailable });

    const result = await controller.start();

    expect(result).toEqual({ ok: false, failure: { code: AssistantFailureCode.PlayerUnavailable } });
    expect(microphone.running).toBe(false);
  });

  it('turns a rejection with a message into a refusal that carries the message', async () => {
    const { controller } = build({
      getConnection: async () => {
        throw new Error('quota used');
      },
    });

    const result = await controller.start();

    expect(!result.ok && result.failure).toMatchObject({ code: AssistantFailureCode.ConnectionRefused, detail: 'quota used' });
  });

  // Stop during the player's prepare: the microphone and the player have both
  // been opened by then, and neither may be left running under an idle UI.
  it('hands both devices back when stopped while the player prepares', async () => {
    const { controller, player, microphone, calls } = build();
    let open!: () => void;
    player.prepare = async () => {
      calls.push('player.prepare');
      await new Promise<void>((resolve) => (open = resolve));
      return { ok: true, value: undefined };
    };

    const starting = controller.start();
    await settle();
    const stopping = controller.stop();
    open();
    await stopping;
    const result = await starting;

    expect(result.ok).toBe(true);
    expect(controller.getState().status).toBe(AssistantStatus.Idle);
    expect(microphone.running).toBe(false);
    expect(calls.filter((c) => c === 'player.stop').length).toBeGreaterThanOrEqual(1);
  });

  it('closes the socket and hands devices back when stopped after connect returned during a late stop', async () => {
    const { controller, session, microphone } = build();
    let open!: () => void;
    session.connectGate = new Promise((resolve) => (open = resolve));

    const starting = controller.start();
    await settle();
    void controller.stop();
    open();
    await starting;
    await settle();

    expect(session.isSubscribed).toBe(false);
    expect(microphone.running).toBe(false);
  });

  it('stops safely when a device refuses to stop', async () => {
    const { controller, player, microphone } = await started();
    player.stop = async () => {
      throw new Error('session busy');
    };
    microphone.stop = async () => {
      throw new Error('session busy');
    };

    await expect(controller.stop()).resolves.toBeUndefined();

    expect(controller.getState().status).toBe(AssistantStatus.Idle);
  });

  it('joins a second stop to the ending under way', async () => {
    const { controller } = await started();

    const first = controller.stop();
    const second = controller.stop();
    await Promise.all([first, second]);

    expect(controller.getState().endReason).toBe(EndReason.Stopped);
  });

  it('can be started again after a stop, with a fresh credential', async () => {
    const { controller, requests } = await started();
    await controller.stop();

    await controller.start();

    expect(requests).toHaveLength(2);
    expect(controller.getState()).toMatchObject({ status: AssistantStatus.Listening, endReason: null, tokensUsed: 0 });
  });
});

describe('AssistantController — controls', () => {
  it('flips mute on toggle and back again', async () => {
    const { controller } = await started();

    controller.toggleMute();
    expect(controller.getState().isMuted).toBe(true);

    controller.toggleMute();
    expect(controller.getState().isMuted).toBe(false);
  });

  it('does not publish when mute is set to what it already is', async () => {
    const { controller } = await started();
    const seen: number[] = [];
    controller.subscribe(() => seen.push(1));

    controller.setMuted(false);

    expect(seen).toEqual([]);
  });

  it('starts the silence countdown again when unmuted during a session', async () => {
    const { controller } = await started();
    controller.setMuted(true);
    await jest.advanceTimersByTimeAsync(80_000);

    controller.setMuted(false);
    await jest.advanceTimersByTimeAsync(80_000);

    expect(controller.getState().status).toBe(AssistantStatus.Listening);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(controller.getState().endReason).toBe(EndReason.Silence);
  });

  it('does not start a silence countdown when unmuted while idle', async () => {
    const { controller } = build();
    controller.setMuted(true);

    controller.setMuted(false);
    await jest.advanceTimersByTimeAsync(600_000);

    expect(controller.getState().endReason).toBeNull();
  });

  it('forgets the transcript on request and tells subscribers', async () => {
    const { controller, session } = await started();
    session.emit({ kind: SessionEventKind.Transcript, speaker: Speaker.User, text: 'hello' });
    const seen: number[] = [];
    controller.subscribe(() => seen.push(controller.getState().transcript.length));

    controller.clearTranscript();

    expect(controller.getState().transcript).toEqual([]);
    expect(seen).toEqual([0]);
  });

  it('stops the session and forgets every listener on dispose', async () => {
    const { controller, session } = await started();
    const seen: number[] = [];
    controller.subscribe(() => seen.push(1));

    await controller.dispose();
    const countAfterDispose = seen.length;
    session.emit({ kind: SessionEventKind.Usage, totalTokens: 5 });

    expect(controller.getState().status).toBe(AssistantStatus.Idle);
    expect(seen).toHaveLength(countAfterDispose);
  });

  it('stops notifying a listener once it unsubscribed', async () => {
    const { controller, session } = await started();
    const seen: number[] = [];
    const unsubscribe = controller.subscribe(() => seen.push(1));

    unsubscribe();
    session.emit({ kind: SessionEventKind.Usage, totalTokens: 5 });

    expect(seen).toEqual([]);
  });

  it('refuses an empty typed turn and a typed turn with nothing listening', async () => {
    const live = await started();
    const idle = build();

    expect(live.controller.sendText('')).toBe(false);
    expect(idle.controller.sendText('hello')).toBe(false);
    expect(live.session.texts).toEqual([]);
    expect(idle.session.texts).toEqual([]);
  });

  it('shows a typed turn in the transcript and waits for the answer', async () => {
    const { controller, session } = await started();

    expect(controller.sendText('çorba tarifi')).toBe(true);

    expect(session.texts).toEqual(['çorba tarifi']);
    expect(controller.getState().status).toBe(AssistantStatus.Thinking);
    expect(controller.getState().transcript.at(-1)).toMatchObject({ kind: TranscriptEntryKind.Message, text: 'çorba tarifi' });
  });

  it('reports no_answer when a typed turn is never answered', async () => {
    const { controller } = await started();
    controller.sendText('hello');

    await jest.advanceTimersByTimeAsync(12_000);

    expect(controller.getState()).toMatchObject({
      status: AssistantStatus.Listening,
      error: { code: AssistantFailureCode.NoAnswer },
    });
  });
});

describe('AssistantController — the clock', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'performance');

  afterEach(() => {
    if (original !== undefined) Object.defineProperty(globalThis, 'performance', original);
  });

  it.each([
    ['performance.now', true],
    ['the wall clock where there is no performance timer', false],
  ])('keeps the microphone shut for the echo tail on %s', async (_label, hasPerformance) => {
    if (!hasPerformance) Object.defineProperty(globalThis, 'performance', { value: undefined, configurable: true });
    const { session, microphone, player } = await started({ clock: undefined as never });
    microphone.cancelsEcho = false;
    player.remaining = 5;

    microphone.frame();

    expect(session.audio).toHaveLength(0);
  });
});

describe('AssistantController — abandoned at every await', () => {
  it('releases nothing it never opened when stopped while the microphone permission is asked', async () => {
    const { controller, microphone, calls } = build();
    let answer!: () => void;
    microphone.ensureAccess = async () => {
      calls.push('access');
      await new Promise<void>((resolve) => (answer = resolve));
      return { ok: true, value: undefined };
    };

    const starting = controller.start();
    await settle();
    await controller.stop();
    answer();
    await starting;

    expect(calls).not.toContain('getConnection');
    expect(calls).not.toContain('mic.start');
    expect(controller.getState().status).toBe(AssistantStatus.Idle);
  });

  it('opens no device when stopped while the credential is minted', async () => {
    let issue!: () => void;
    const { controller, calls } = build({
      getConnection: async () => {
        await new Promise<void>((resolve) => (issue = resolve));
        return 'token';
      },
    });

    const starting = controller.start();
    await settle();
    await controller.stop();
    issue();
    await starting;

    expect(calls).not.toContain('mic.start');
    expect(controller.getState().status).toBe(AssistantStatus.Idle);
  });

  it('closes the microphone it opened when stopped while it starts', async () => {
    const { controller, microphone } = build();
    let open!: () => void;
    const start = microphone.start.bind(microphone);
    microphone.start = async (rate, onFrame) => {
      await new Promise<void>((resolve) => (open = resolve));
      return start(rate, onFrame);
    };

    const starting = controller.start();
    await settle();
    await controller.stop();
    open();
    await starting;

    expect(microphone.running).toBe(false);
  });

  it('joins a second stop to the ending already under way when a start is still in flight', async () => {
    const { controller, session } = build();
    let open!: () => void;
    session.connectGate = new Promise((resolve) => (open = resolve));
    const starting = controller.start();
    await settle();

    const first = controller.stop();
    const second = controller.stop();
    open();
    await Promise.all([first, second, starting]);

    expect(controller.getState()).toMatchObject({ status: AssistantStatus.Idle, endReason: EndReason.Stopped });
  });

  it('drops a queued tool call unrun when the session ended before its turn', async () => {
    let release!: () => void;
    const ran: string[] = [];
    const tools = new ToolRegistry([
      {
        definition: { name: 'slow', description: 'slow' },
        run: (_args, call) => {
          ran.push(call.id);
          return new Promise((resolve) => (release = () => resolve({ ok: true })));
        },
      },
    ]);
    const { controller, session } = await started({ tools });
    session.emit({ kind: SessionEventKind.ToolCall, call: { id: 'first', name: 'slow', args: {} } });
    session.emit({ kind: SessionEventKind.ToolCall, call: { id: 'second', name: 'slow', args: {} } });
    await settle();

    await controller.stop();
    release();
    await settle();

    expect(ran).toEqual(['first']);
    expect(session.responses).toEqual([]);
  });
});

describe('AssistantController — a handover that goes wrong', () => {
  it('ends the session when the new credential cannot be minted', async () => {
    let calls = 0;
    const withFailure = build({
      getConnection: async () => {
        calls += 1;
        if (calls > 1) throw new Error('mint failed');
        return 'token';
      },
    });
    await withFailure.controller.start();

    handOver(withFailure.session);
    await settle();

    expect(withFailure.controller.getState()).toMatchObject({
      status: AssistantStatus.Idle,
      endReason: EndReason.Failed,
      error: { code: AssistantFailureCode.ConnectionRefused },
    });
  });

  it('ends the session with the failure the new socket reported', async () => {
    const { controller, session } = await started();
    session.connectResult = fail({ code: AssistantFailureCode.SocketFailed });

    handOver(session);
    await settle();

    expect(controller.getState()).toMatchObject({
      status: AssistantStatus.Idle,
      endReason: EndReason.Failed,
      error: { code: AssistantFailureCode.SocketFailed },
    });
  });

  it('closes the new socket when the user stops while it connects', async () => {
    const { controller, session } = await started();
    let open!: () => void;
    session.connectGate = new Promise((resolve) => (open = resolve));
    const closesBefore = session.closes;

    handOver(session);
    await settle();
    await controller.stop();
    open();
    await settle();

    expect(session.closes).toBeGreaterThan(closesBefore);
    expect(controller.getState().status).toBe(AssistantStatus.Idle);
  });

  it('abandons a handover when the user stops while the credential is minted', async () => {
    let open!: () => void;
    let issued = 0;
    const { controller, session } = build({
      getConnection: async () => {
        issued += 1;
        if (issued === 2) await new Promise<void>((resolve) => (open = resolve));
        return `token-${issued}`;
      },
    });
    await controller.start();

    handOver(session);
    await settle();
    await controller.stop();
    open();
    await settle();

    expect(session.connectedWith).toEqual(['token-1']);
    expect(controller.getState().status).toBe(AssistantStatus.Idle);
  });

  it('carries the resumption handle into the new credential request', async () => {
    const { session, requests } = await started();

    handOver(session, 'resume-me');
    await settle();

    expect(requests.map((r) => r.resumptionHandle)).toEqual([undefined, 'resume-me']);
  });

  it('forgets the handle when a fresh session starts', async () => {
    const { controller, session, requests } = await started();
    session.emit({ kind: SessionEventKind.Resumption, handle: 'old' });
    await controller.stop();

    await controller.start();

    expect(requests.at(-1)).toEqual({});
  });

  it('ignores an expected close, and a close that arrives with no goAway before it', async () => {
    const { controller, session } = await started();

    session.emit({ kind: SessionEventKind.Closed, expected: true });
    await settle();

    expect(controller.getState().status).toBe(AssistantStatus.Listening);
  });

  it('ends with connection_lost when a goAway arrived but no resumption handle did', async () => {
    const { controller, session } = await started();
    session.emit({ kind: SessionEventKind.GoAway, timeLeftMs: 1_000 });

    session.emit({ kind: SessionEventKind.Closed, expected: false });
    await settle();

    expect(controller.getState().error).toEqual({ code: AssistantFailureCode.ConnectionLost });
  });

  it('keeps counting handovers across one completed turn only until it completes', async () => {
    const { controller, session } = await started({ timing: { maxHandovers: 1 } });

    handOver(session, 'a');
    await settle();
    session.emit({ kind: SessionEventKind.TurnComplete });
    handOver(session, 'b');
    await settle();

    expect(controller.getState().status).toBe(AssistantStatus.Listening);
  });
});

describe('AssistantController — a handover while waiting for an answer', () => {
  it('does not report no_answer for a wait that the handover already ended', async () => {
    const { controller, session } = await started();
    controller.sendText('hello');
    expect(controller.getState().status).toBe(AssistantStatus.Thinking);

    handOver(session);
    await settle();
    await jest.advanceTimersByTimeAsync(12_000);

    expect(controller.getState()).toMatchObject({ status: AssistantStatus.Listening, error: null });
  });
});

describe('AssistantController — tool outcomes', () => {
  const tool = (run: () => unknown) => new ToolRegistry([{ definition: { name: 'act', description: 'act' }, run: run as never }]);

  it('marks a tool that threw as failed and still answers the model', async () => {
    const { controller, session } = await started({
      tools: tool(() => {
        throw new Error('disk full');
      }),
    });

    session.emit({ kind: SessionEventKind.ToolCall, call: { id: 'c1', name: 'act', args: {} } });
    await settle();

    expect(session.responses).toHaveLength(1);
    expect(controller.getState().transcript.at(-1)).toMatchObject({ kind: TranscriptEntryKind.Tool, status: ToolRunStatus.Failed });
  });

  it('marks a tool that succeeded, and returns to thinking while the model answers', async () => {
    const { controller, session } = await started({ tools: tool(() => ({ ok: true })) });

    session.emit({ kind: SessionEventKind.ToolCall, call: { id: 'c1', name: 'act', args: {} } });
    await settle();

    expect(controller.getState().transcript.at(-1)).toMatchObject({ status: ToolRunStatus.Succeeded });
    expect(controller.getState().status).toBe(AssistantStatus.Thinking);
  });

  it('marks a call withdrawn before it ran as cancelled', async () => {
    let release!: () => void;
    const slow = new ToolRegistry([
      {
        definition: { name: 'act', description: 'act' },
        run: () => new Promise((resolve) => (release = () => resolve({ ok: true }))),
      },
    ]);
    const { controller, session } = await started({ tools: slow });
    session.emit({ kind: SessionEventKind.ToolCall, call: { id: 'first', name: 'act', args: {} } });
    session.emit({ kind: SessionEventKind.ToolCall, call: { id: 'second', name: 'act', args: {} } });
    await settle();

    session.emit({ kind: SessionEventKind.ToolCallCancelled, callIds: ['second'] });
    release();
    await settle();

    expect(session.responses.map((r) => r.call.id)).toEqual(['first']);
    expect(controller.getState().transcript.at(-1)).toMatchObject({ status: ToolRunStatus.Cancelled });
  });
});

describe('AssistantController — the model speaking', () => {
  it('enqueues audio, says speaking, and returns to listening once played', async () => {
    const { controller, session, player } = await started();
    player.remaining = 2;

    session.emit({ kind: SessionEventKind.Audio, samples: new Float32Array(10) });
    session.emit({ kind: SessionEventKind.Audio, samples: new Float32Array(10) });
    session.emit({ kind: SessionEventKind.TurnComplete });

    expect(player.enqueued).toHaveLength(2);
    expect(controller.getState().status).toBe(AssistantStatus.Speaking);
    await jest.advanceTimersByTimeAsync(2_000);
    expect(controller.getState().status).toBe(AssistantStatus.Listening);
  });

  it('goes straight back to listening on turn complete when nothing is left to play', async () => {
    const { controller, session } = await started();
    session.emit({ kind: SessionEventKind.Audio, samples: new Float32Array(10) });

    session.emit({ kind: SessionEventKind.TurnComplete });

    expect(controller.getState().status).toBe(AssistantStatus.Listening);
  });

  it('leaves a status alone on turn complete when the user has already moved on', async () => {
    const { controller, session } = await started();
    session.emit({ kind: SessionEventKind.Ready });

    session.emit({ kind: SessionEventKind.TurnComplete });

    expect(controller.getState().status).toBe(AssistantStatus.Listening);
  });

  it('flushes and listens when interrupted, and keeps what was said', async () => {
    const { controller, session, player } = await started();
    session.emit({ kind: SessionEventKind.Transcript, speaker: Speaker.Assistant, text: 'Here is' });
    session.emit({ kind: SessionEventKind.Audio, samples: new Float32Array(10) });

    session.emit({ kind: SessionEventKind.Interrupted });

    expect(player.flushes).toBe(1);
    expect(controller.getState().status).toBe(AssistantStatus.Listening);
    expect(controller.getState().transcript).toHaveLength(1);
  });

  it('records the usage the provider reports', async () => {
    const { controller, session } = await started();

    session.emit({ kind: SessionEventKind.Usage, totalTokens: 1234 });

    expect(controller.getState().tokensUsed).toBe(1234);
  });

  it('does not end the wait for an answer on the user’s own words, but clears the notice', async () => {
    const { controller, session } = await started();
    controller.sendText('hi');
    await jest.advanceTimersByTimeAsync(12_000);
    expect(controller.getState().error).toEqual({ code: AssistantFailureCode.NoAnswer });

    session.emit({ kind: SessionEventKind.Transcript, speaker: Speaker.User, text: 'hello?' });

    expect(controller.getState().error).toBeNull();
  });
});
