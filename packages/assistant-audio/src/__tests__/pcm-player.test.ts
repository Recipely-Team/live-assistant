/**
 * Contract tests for the assistant's playback node.
 *
 * @remarks
 * - **The queue node's `start` is the REAL one from the library**, reached by
 *   importing its module file directly (the package root installs a native
 *   module and throws under Jest). A hand-written fake would accept any
 *   arguments at all, which is exactly why the first defect below shipped
 *   twice: the validation that rejects the call lives in the library, not in
 *   our code.
 * - **The fake context runs at 48 kHz on purpose.** The model sends 24 kHz and
 *   Android hardware runs at whatever it likes; the player has to meet the
 *   device rather than dictate to it.
 */

import { AssistantFailureCode } from '@live-assistant/core';
import { PcmPlayer } from '../pcm-player';

interface Probe {
  started: unknown[][];
  opened: unknown[];
  buffers: { channels: number; length: number; rate: number }[];
  now: number;
  cleared: number;
  failOpen: boolean;
  failWith: unknown;
  closed: number;
}

const probe = (): Probe => (globalThis as never as { __probe: Probe }).__probe;

const HARDWARE_RATE = 48_000;
const MODEL_RATE = 24_000;

jest.mock('react-native-audio-api', () => {
  // 1.0 seals its subpaths behind `exports`, so the real class is reached by file.
  const Real = jest.requireActual(
    `${__dirname}/../../../../node_modules/react-native-audio-api/lib/module/core/AudioBufferQueueSourceNode`,
  ).default;
  const at = (): Probe => (globalThis as never as { __probe: Probe }).__probe;

  class FakeContext {
    readonly sampleRate = 48_000;
    readonly destination = {};
    get currentTime(): number {
      return at().now;
    }

    constructor(options?: unknown) {
      if (at().failOpen) throw at().failWith;
      at().opened.push(options);
    }

    createBufferQueueSource(): unknown {
      // Real prototype: `start` and `stop` are the library's, so their argument
      // validation runs against whatever the player passes.
      const queue = Object.create(Real.prototype) as Record<string, unknown>;
      queue.node = {
        start: (...args: unknown[]) => at().started.push(args),
        stop: () => undefined,
        enqueueBuffer: () => undefined,
      };
      queue.connect = () => undefined;
      // Class fields the skipped constructor would have set (1.0's start checks both).
      queue.state = 0;
      queue.context = { markRunningOnSourceStart: () => undefined };
      queue.clearBuffers = () => {
        at().cleared += 1;
      };
      return queue;
    }

    createBuffer(channels: number, length: number, rate: number): unknown {
      at().buffers.push({ channels, length, rate });
      return { buffer: {}, copyToChannel: () => undefined, invalidateChannelDataCache: () => undefined };
    }

    async close(): Promise<void> {
      at().closed += 1;
    }
  }

  return { AudioContext: FakeContext, AudioBufferQueueSourceNode: Real };
});

beforeEach(() => {
  (globalThis as never as { __probe: Probe }).__probe = { started: [], opened: [], buffers: [], now: 0, cleared: 0, failOpen: false, failWith: new Error('no audio hardware'), closed: 0 };
});

describe('PcmPlayer', () => {
  it('starts playback with arguments the library actually accepts', async () => {
    const result = await new PcmPlayer().prepare(MODEL_RATE);

    expect(result.ok).toBe(true);
    expect(probe().started).toEqual([[0, 0]]);
  });

  // A device reported a native SIGSEGV inside libaudioclient.so on starting
  // voice. Asking Android's audio HAL for a rate it does not run at is a
  // request it may honour, quietly refuse, or crash on.
  it('opens the output at the hardware rate rather than dictating one', async () => {
    await new PcmPlayer().prepare(MODEL_RATE);

    expect(probe().opened).toEqual([undefined]);
  });

  // Labelling 24 kHz frames with the context's rate without converting them
  // plays them at whatever ratio the two happen to have. It only ever sounded
  // right because the context was forced to match.
  it('converts the model audio to the rate the output actually runs at', async () => {
    const player = new PcmPlayer();
    await player.prepare(MODEL_RATE);

    player.enqueue(new Float32Array(2_400));

    expect(probe().buffers).toEqual([{ channels: 1, length: 4_800, rate: HARDWARE_RATE }]);
  });
});

describe('PcmPlayer level', () => {
  // The reply arrives far faster than it plays. The "speaking" animation must
  // follow what is heard: two chunks enqueued at once play one after another.
  it('follows the playhead, not the arrival of chunks', async () => {
    const player = new PcmPlayer();
    await player.prepare(MODEL_RATE);
    player.enqueue(new Float32Array(2_400).fill(0.1));
    player.enqueue(new Float32Array(2_400).fill(0.9));

    probe().now = 0.05;
    expect(player.level()).toBeCloseTo(0.7);
    probe().now = 0.15;
    expect(player.level()).toBe(1);
    probe().now = 0.25;
    expect(player.level()).toBe(0);
  });

  // The interruption: the audio is dropped, and the mouth must stop with it.
  it('goes silent the moment it is flushed', async () => {
    const player = new PcmPlayer();
    await player.prepare(MODEL_RATE);
    player.enqueue(new Float32Array(24_000).fill(0.9));

    player.flush();

    expect(probe().cleared).toBe(1);
    expect(player.level()).toBe(0);
  });
});

describe('PcmPlayer lifecycle', () => {
  it('reports an unavailable player without a detail when the failure is not an Error', async () => {
    probe().failOpen = true;
    probe().failWith = 'denied';

    const result = await new PcmPlayer().prepare(MODEL_RATE);

    expect(result).toEqual({ ok: false, failure: { code: AssistantFailureCode.PlayerUnavailable } });
  });

  it('reports silence and nothing queued before it is prepared', () => {
    const player = new PcmPlayer();

    expect(player.level()).toBe(0);
    expect(player.remainingSeconds()).toBe(0);
  });

  it('reports how much queued audio is still unheard', async () => {
    const player = new PcmPlayer();
    await player.prepare(MODEL_RATE);
    player.enqueue(new Float32Array(24_000).fill(0.5));

    probe().now = 0.25;

    expect(player.remainingSeconds()).toBeCloseTo(0.75);
  });

  it('ignores audio that arrives before it is prepared', () => {
    const player = new PcmPlayer();

    player.enqueue(new Float32Array(2_400).fill(0.5));

    expect(probe().buffers).toEqual([]);
  });

  it('ignores an empty chunk', async () => {
    const player = new PcmPlayer();
    await player.prepare(MODEL_RATE);

    player.enqueue(new Float32Array(0));

    expect(probe().buffers).toEqual([]);
  });

  it('reuses the open output when prepared a second time', async () => {
    const player = new PcmPlayer();
    await player.prepare(MODEL_RATE);

    const second = await player.prepare(16_000);

    expect(second.ok).toBe(true);
    expect(probe().started).toHaveLength(1);
  });

  it('labels later chunks with the rate of the latest prepare', async () => {
    const player = new PcmPlayer();
    await player.prepare(MODEL_RATE);
    await player.prepare(16_000);

    player.enqueue(new Float32Array(1_600));

    expect(probe().buffers).toEqual([{ channels: 1, length: 4_800, rate: HARDWARE_RATE }]);
  });

  it('reports the player unavailable when the output cannot open', async () => {
    probe().failOpen = true;

    const result = await new PcmPlayer().prepare(MODEL_RATE);

    expect(result).toEqual({
      ok: false,
      failure: { code: AssistantFailureCode.PlayerUnavailable, detail: 'no audio hardware' },
    });
  });

  it('closes the output on stop and goes silent', async () => {
    const player = new PcmPlayer();
    await player.prepare(MODEL_RATE);
    player.enqueue(new Float32Array(24_000).fill(0.9));

    await player.stop();

    expect(probe().closed).toBe(1);
    expect(player.level()).toBe(0);
    expect(player.remainingSeconds()).toBe(0);
  });

  it('stops safely when it was never prepared', async () => {
    await expect(new PcmPlayer().stop()).resolves.toBeUndefined();
  });

  it('can be prepared again after it was stopped', async () => {
    const player = new PcmPlayer();
    await player.prepare(MODEL_RATE);
    await player.stop();

    await player.prepare(MODEL_RATE);

    expect(probe().started).toHaveLength(2);
  });
});
