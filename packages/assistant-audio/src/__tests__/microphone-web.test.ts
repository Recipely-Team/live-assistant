/**
 * The web half of the microphone pair — the half a browser check exercises and
 * a phone never touches.
 *
 * The prompt lives inside `getUserMedia`, not in `ensureAccess`: the browser
 * offers no way to ask ahead of use. So a refusal surfaces HERE, and only the
 * error's name distinguishes it from a broken device. Reported as anything
 * else, the user who just pressed Block was told to retry a network problem.
 */

import { AssistantFailureCode } from '@live-assistant/core';
import { Microphone } from '../microphone.web';

const rejectWith = (name: string): void => {
  const error = new Error('denied');
  error.name = name;
  Object.defineProperty(globalThis, 'navigator', {
    value: { mediaDevices: { getUserMedia: () => Promise.reject(error) } },
    configurable: true,
  });
};

describe('web Microphone.start', () => {
  it.each(['NotAllowedError', 'SecurityError'])('reports %s as a refusal', async (name) => {
    rejectWith(name);

    const result = await new Microphone().start(16_000, () => undefined);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.failure.code).toBe(AssistantFailureCode.MicrophoneDenied);
  });

  it('reports a broken device as something other than a refusal', async () => {
    rejectWith('NotReadableError');

    const result = await new Microphone().start(16_000, () => undefined);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.failure.code).toBe(AssistantFailureCode.MicrophoneUnavailable);
  });
});

class FakeProcessor {
  onaudioprocess: ((event: unknown) => void) | null = null;
  disconnected = false;
  connect(): void {}
  disconnect(): void {
    this.disconnected = true;
  }
}

class FakeContext {
  static last: FakeContext | null = null;
  readonly sampleRate = 48_000;
  readonly destination = {};
  closed = false;
  readonly processor = new FakeProcessor();
  readonly gain = { gain: { value: 1 }, connect: () => undefined };
  constructor() {
    FakeContext.last = this;
  }
  createMediaStreamSource(): { connect: () => void } {
    return { connect: () => undefined };
  }
  createScriptProcessor(): FakeProcessor {
    return this.processor;
  }
  createGain(): FakeContext['gain'] {
    return this.gain;
  }
  async close(): Promise<void> {
    this.closed = true;
  }
}

interface OpenDevice {
  stoppedTracks: number;
  requests: number;
}

const openDevice = (): OpenDevice => {
  const device: OpenDevice = { stoppedTracks: 0, requests: 0 };
  (globalThis as unknown as { AudioContext: unknown }).AudioContext = FakeContext;
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      mediaDevices: {
        getUserMedia: async () => {
          device.requests += 1;
          return { getTracks: () => [{ stop: () => (device.stoppedTracks += 1) }] };
        },
      },
    },
    configurable: true,
  });
  return device;
};

const block = (rate: number, amplitude: number) => ({
  inputBuffer: { getChannelData: () => new Float32Array(rate / 10).fill(amplitude) },
});

describe('web Microphone capture', () => {
  it('delivers each processed block resampled to the requested rate', async () => {
    openDevice();
    const frames: Float32Array[] = [];
    const microphone = new Microphone(() => 5);
    await microphone.start(16_000, (samples) => frames.push(samples));

    FakeContext.last?.processor.onaudioprocess?.(block(48_000, 0.2));

    expect(frames.map((f) => f.length)).toEqual([1_600]);
  });

  it('mutes the processor output so the user never hears their own voice', async () => {
    openDevice();

    await new Microphone().start(16_000, () => undefined);

    expect(FakeContext.last?.gain.gain.value).toBe(0);
  });

  it('reports the level of what was just captured, then falls silent', async () => {
    openDevice();
    let now = 5;
    const microphone = new Microphone(() => now);
    await microphone.start(16_000, () => undefined);

    FakeContext.last?.processor.onaudioprocess?.(block(48_000, 0.1));

    expect(microphone.level()).toBeGreaterThan(0);
    now = 6;
    expect(microphone.level()).toBe(0);
  });

  it('reads a level from the wall clock when no clock is injected', async () => {
    openDevice();
    const microphone = new Microphone();
    await microphone.start(16_000, () => undefined);

    FakeContext.last?.processor.onaudioprocess?.(block(48_000, 0.1));

    expect(microphone.level()).toBeGreaterThan(0);
  });

  it('keeps the open stream and swaps the callback when started again', async () => {
    const device = openDevice();
    const first: Float32Array[] = [];
    const second: Float32Array[] = [];
    const microphone = new Microphone(() => 5);
    await microphone.start(16_000, (s) => first.push(s));

    const result = await microphone.start(16_000, (s) => second.push(s));
    FakeContext.last?.processor.onaudioprocess?.(block(48_000, 0.2));

    expect(result.ok).toBe(true);
    expect(device.requests).toBe(1);
    expect(first).toHaveLength(0);
    expect(second).toHaveLength(1);
  });

  it('releases tracks, processor and context on stop', async () => {
    const device = openDevice();
    const microphone = new Microphone();
    await microphone.start(16_000, () => undefined);
    const context = FakeContext.last;

    await microphone.stop();

    expect(device.stoppedTracks).toBe(1);
    expect(context?.processor.disconnected).toBe(true);
    expect(context?.processor.onaudioprocess).toBeNull();
    expect(context?.closed).toBe(true);
    expect(microphone.level()).toBe(0);
  });

  it('stops safely when it never started', async () => {
    await expect(new Microphone().stop()).resolves.toBeUndefined();
  });

  it('can start again after a stop', async () => {
    const device = openDevice();
    const microphone = new Microphone();
    await microphone.start(16_000, () => undefined);
    await microphone.stop();

    await microphone.start(16_000, () => undefined);

    expect(device.requests).toBe(2);
  });
});

describe('web Microphone access', () => {
  it('grants when the browser offers a media API', async () => {
    openDevice();

    expect((await new Microphone().ensureAccess()).ok).toBe(true);
  });

  it('refuses when the browser has no media API at all', async () => {
    Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });

    const access = await new Microphone().ensureAccess();
    const start = await new Microphone().start(16_000, () => undefined);

    expect(access).toEqual({ ok: false, failure: { code: AssistantFailureCode.MicrophoneDenied } });
    expect(start).toEqual({ ok: false, failure: { code: AssistantFailureCode.MicrophoneDenied } });
  });

  it('carries the browser message on a refusal', async () => {
    rejectWith('NotAllowedError');

    const result = await new Microphone().start(16_000, () => undefined);

    expect(result).toEqual({ ok: false, failure: { code: AssistantFailureCode.MicrophoneDenied, detail: 'denied' } });
  });

  it('reports a non-Error rejection as unavailable without a detail', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { mediaDevices: { getUserMedia: () => Promise.reject('boom') } },
      configurable: true,
    });

    const result = await new Microphone().start(16_000, () => undefined);

    expect(result).toEqual({ ok: false, failure: { code: AssistantFailureCode.MicrophoneUnavailable } });
  });
});
