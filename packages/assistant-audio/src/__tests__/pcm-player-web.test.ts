import { AssistantFailureCode } from '@live-assistant/core';
import { PcmPlayer } from '../pcm-player.web';

/**
 * The browser half of the player pair. A fake Web Audio graph records when
 * each chunk was scheduled, and its clock is moved by hand.
 */
class FakeSource {
  buffer: { duration: number } | null = null;
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  stopped = false;
  connect(): void {}
  start(when: number): void {
    this.startedAt = when;
  }
  stop(): void {
    this.stopped = true;
  }
}

class FakeContext {
  static last: FakeContext | null = null;
  currentTime = 0;
  readonly destination = {};
  readonly sources: FakeSource[] = [];
  constructor() {
    FakeContext.last = this;
  }
  static failResume = false;
  static failWith: unknown = new Error('autoplay blocked');
  async resume(): Promise<void> {
    if (FakeContext.failResume) throw FakeContext.failWith;
  }
  closed = false;
  async close(): Promise<void> {
    this.closed = true;
  }
  createBuffer(_channels: number, length: number, rate: number) {
    return { duration: length / rate, copyToChannel: () => undefined };
  }
  createBufferSource(): FakeSource {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }
}

const RATE = 24_000;
const context = (): FakeContext => FakeContext.last!;

beforeEach(() => {
  FakeContext.failResume = false;
  FakeContext.failWith = new Error('autoplay blocked');
  (globalThis as unknown as { AudioContext: unknown }).AudioContext = FakeContext;
});

describe('web PcmPlayer', () => {
  // Starting each chunk "now" leaves a seam the length of the socket's jitter.
  it('schedules each chunk exactly where the previous one ends', async () => {
    const player = new PcmPlayer();
    await player.prepare(RATE);

    player.enqueue(new Float32Array(2_400));
    player.enqueue(new Float32Array(2_400));

    expect(context().sources.map((s) => s.startedAt)).toEqual([0, 0.1]);
  });

  it('reports the level of what is playing, not of what arrived last', async () => {
    const player = new PcmPlayer();
    await player.prepare(RATE);
    player.enqueue(new Float32Array(2_400).fill(0.1));
    player.enqueue(new Float32Array(2_400).fill(0.9));

    context().currentTime = 0.05;
    expect(player.level()).toBeCloseTo(0.7);
    context().currentTime = 0.15;
    expect(player.level()).toBe(1);
  });

  it('stops everything scheduled and goes silent on flush', async () => {
    const player = new PcmPlayer();
    await player.prepare(RATE);
    player.enqueue(new Float32Array(24_000).fill(0.9));

    player.flush();

    expect(context().sources.every((s) => s.stopped)).toBe(true);
    expect(player.level()).toBe(0);
  });
});

describe('web PcmPlayer lifecycle', () => {
  it('reports an unavailable player without a detail when the failure is not an Error', async () => {
    FakeContext.failResume = true;
    FakeContext.failWith = 'blocked';

    const result = await new PcmPlayer().prepare(RATE);

    expect(result).toEqual({ ok: false, failure: { code: AssistantFailureCode.PlayerUnavailable } });
  });

  it('reports silence and nothing queued before it is prepared', () => {
    const player = new PcmPlayer();

    expect(player.level()).toBe(0);
    expect(player.remainingSeconds()).toBe(0);
  });

  it('ignores audio that arrives before it is prepared and empty chunks', async () => {
    const player = new PcmPlayer();
    player.enqueue(new Float32Array(2_400).fill(0.5));
    await player.prepare(RATE);

    player.enqueue(new Float32Array(0));

    expect(context().sources).toHaveLength(0);
  });

  it('reports how much queued audio is still unheard', async () => {
    const player = new PcmPlayer();
    await player.prepare(RATE);
    player.enqueue(new Float32Array(24_000).fill(0.5));

    context().currentTime = 0.25;

    expect(player.remainingSeconds()).toBeCloseTo(0.75);
  });

  it('reuses the open context when prepared a second time', async () => {
    const player = new PcmPlayer();
    await player.prepare(RATE);
    const first = context();

    const result = await player.prepare(RATE);

    expect(result.ok).toBe(true);
    expect(context()).toBe(first);
  });

  it('reports the player unavailable when the browser blocks the context', async () => {
    FakeContext.failResume = true;

    const result = await new PcmPlayer().prepare(RATE);

    expect(result).toEqual({
      ok: false,
      failure: { code: AssistantFailureCode.PlayerUnavailable, detail: 'autoplay blocked' },
    });
    expect(context().closed).toBe(true);
  });

  it('starts a chunk at the clock when the queue has drained', async () => {
    const player = new PcmPlayer();
    await player.prepare(RATE);
    player.enqueue(new Float32Array(2_400));
    context().currentTime = 5;

    player.enqueue(new Float32Array(2_400));

    expect(context().sources.map((s) => s.startedAt)).toEqual([0, 5]);
  });

  it('forgets a chunk once it has finished playing, so a later flush skips it', async () => {
    const player = new PcmPlayer();
    await player.prepare(RATE);
    player.enqueue(new Float32Array(2_400));
    const [finished] = context().sources;
    finished?.onended?.();

    player.flush();

    expect(finished?.stopped).toBe(false);
  });

  it('closes the context on stop and goes silent', async () => {
    const player = new PcmPlayer();
    await player.prepare(RATE);
    player.enqueue(new Float32Array(24_000).fill(0.9));
    const open = context();

    await player.stop();

    expect(open.closed).toBe(true);
    expect(player.level()).toBe(0);
  });

  it('flushes and stops safely when it was never prepared', async () => {
    const player = new PcmPlayer();

    player.flush();

    await expect(player.stop()).resolves.toBeUndefined();
  });
});
