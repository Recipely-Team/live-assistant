import { base64ToBytes, bytesToBase64 } from '../base64';

const runtime = globalThis as unknown as { btoa?: unknown; atob?: unknown };

describe('base64 with btoa and atob', () => {
  it('round-trips bytes, including a frame larger than one chunk', () => {
    const bytes = new Uint8Array(20_000).map((_, i) => i % 256);

    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });

  it('encodes the empty frame as the empty string', () => {
    expect(bytesToBase64(new Uint8Array(0))).toBe('');
    expect(base64ToBytes('')).toEqual(new Uint8Array(0));
  });

  it('encodes known bytes the way every other base64 reader expects', () => {
    expect(bytesToBase64(new Uint8Array([0, 255, 16, 128]))).toBe('AP8QgA==');
  });
});

describe('base64 in a runtime without btoa and atob', () => {
  const saved = { btoa: runtime.btoa, atob: runtime.atob };

  beforeEach(() => {
    runtime.btoa = undefined;
    runtime.atob = undefined;
  });

  afterEach(() => {
    runtime.btoa = saved.btoa;
    runtime.atob = saved.atob;
  });

  it('falls back to Buffer and agrees with the btoa encoding', () => {
    const bytes = new Uint8Array([0, 255, 16, 128]);

    expect(bytesToBase64(bytes)).toBe('AP8QgA==');
    expect(base64ToBytes('AP8QgA==')).toEqual(bytes);
  });

  it('round-trips a frame larger than one chunk', () => {
    const bytes = new Uint8Array(20_000).map((_, i) => (i * 7) % 256);

    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });
});
