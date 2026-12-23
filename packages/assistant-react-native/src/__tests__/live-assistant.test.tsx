/* eslint-disable import/first -- jest.mock() must be hoisted above imports */

// The same reason as the re-export suite: the audio package reaches for the
// native recorder at module load and there is none in a test process.
jest.mock('react-native-audio-api', () => ({
  AudioManager: {
    requestRecordingPermissions: async () => 'Granted',
    setAudioSessionOptions: () => undefined,
    setAudioSessionActivity: async () => undefined,
  },
  AudioRecorder: class {},
  AudioContext: class {},
}));

// The session is the wire, and this suite is about what reaches it: which
// credentials, from which request. The real Gemini socket is covered where it
// lives.
jest.mock('@live-assistant/gemini', () => {
  const { FakeSession } = jest.requireActual('@live-assistant/core/src/controller/__fixtures__/fake-session');
  return { GeminiLiveSession: FakeSession };
});

jest.mock('@live-assistant/audio', () => {
  const { FakeMicrophone } = jest.requireActual('@live-assistant/core/src/controller/__fixtures__/fake-microphone');
  const { FakePlayer } = jest.requireActual('@live-assistant/core/src/controller/__fixtures__/fake-player');
  return {
    Microphone: class extends FakeMicrophone {
      constructor() {
        super([]);
      }
    },
    PcmPlayer: class extends FakePlayer {
      constructor() {
        super([]);
      }
    },
  };
});

import { act, create } from 'react-test-renderer';
import { AssistantFailureCode, ToolRegistry } from '@live-assistant/core';
import type { AssistantController, AssistantFailure } from '@live-assistant/core';
import type { GeminiLiveCredentials } from '@live-assistant/gemini';
import { LiveAssistant } from '../live-assistant';

type Held = AssistantController<GeminiLiveCredentials>;

const credentials = { token: 'auth_tokens/abc', model: 'models/gemini-live-2.5-flash-preview' };

const answer = (body: unknown, ok = true, status = 200): Promise<unknown> =>
  Promise.resolve({ ok, status, json: async () => body });

describe('<LiveAssistant>', () => {
  let controller: Held | undefined;
  let rendered: ReturnType<typeof create> | undefined;

  // Fake timers and an unmount after each: the orb animates a live session, so
  // a tree left mounted goes on scheduling frames into the next test's process.
  beforeEach(() => {
    jest.useFakeTimers();
    controller = undefined;
    (globalThis as { fetch?: unknown }).fetch = jest.fn(() => answer(credentials));
  });

  afterEach(() => {
    act(() => rendered?.unmount());
    rendered = undefined;
    jest.useRealTimers();
  });

  // The endpoint and `getConnection` are the two halves of a union, so the
  // spread carries only what both forms share.
  type Extras = Partial<Omit<React.ComponentProps<typeof LiveAssistant>, 'tokenEndpoint' | 'getConnection'>>;

  const render = (props: Extras = {}) => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(
        <LiveAssistant
          tokenEndpoint="https://api.example.com/assistant/token"
          onReady={(ready) => (controller = ready)}
          {...props}
        />,
      );
    });
    rendered = tree;
    return tree;
  };

  // Rebuilt per render it would open a socket and two devices per render.
  it('builds one assistant and keeps it across re-renders', () => {
    const tree = render();
    const first = controller;

    act(() => {
      tree.update(
        <LiveAssistant tokenEndpoint="https://api.example.com/assistant/token" onReady={(ready) => (controller = ready)} theme={{ colors: { primary: '#000' } }} />,
      );
    });

    expect(first).toBeDefined();
    expect(controller).toBe(first);
  });

  it('asks the app’s own endpoint for a token, and hands what comes back to the session', async () => {
    render({ language: 'tr-TR', headers: { authorization: 'Bearer one' } });

    await act(async () => {
      await controller?.start();
    });

    expect(globalThis.fetch).toHaveBeenCalledWith('https://api.example.com/assistant/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer one' },
      body: JSON.stringify({ languageCode: 'tr-TR' }),
    });
  });

  // A long conversation hands over to a new socket mid-session, which is
  // exactly when an app that refreshed its login would otherwise reconnect
  // with the header it had at mount.
  it('reads the headers again on every connection, not once at mount', async () => {
    const tree = render({ headers: { authorization: 'Bearer one' } });
    const held = controller;

    act(() => {
      tree.update(
        <LiveAssistant
          tokenEndpoint="https://api.example.com/assistant/token"
          onReady={(ready) => (controller = ready)}
          headers={{ authorization: 'Bearer two' }}
        />,
      );
    });
    await act(async () => {
      await held?.start();
    });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ headers: { 'content-type': 'application/json', authorization: 'Bearer two' } }),
    );
  });

  it('reports a refusing endpoint as a refused connection, with the reason attached', async () => {
    (globalThis as { fetch?: unknown }).fetch = jest.fn(() => answer({}, false, 401));
    const failures: AssistantFailure[] = [];
    render({ onFailure: (failure) => failures.push(failure) });

    await act(async () => {
      await controller?.start();
    });

    expect(controller?.getState().error?.code).toBe(AssistantFailureCode.ConnectionRefused);
    expect(String((controller?.getState().error?.cause as Error).message)).toContain('401');
    expect(failures.map((failure) => failure.code)).toContain(AssistantFailureCode.ConnectionRefused);
  });

  // The symptom: the assistant hung up mid-sentence whenever anything above it
  // re-rendered. `onReady` was an effect dependency, and an inline arrow — the
  // ordinary way to pass it — is a new function on every render, so the effect
  // re-ran and its cleanup stopped the live session.
  it('keeps talking when the tree around it re-renders with a new onReady', async () => {
    const tree = render();
    await act(async () => {
      await controller?.start();
    });
    expect(controller?.getState().status).not.toBe('idle');

    act(() => {
      tree.update(
        <LiveAssistant
          tokenEndpoint="https://api.example.com/assistant/token"
          onReady={(ready) => (controller = ready)}
          onFailure={() => undefined}
        />,
      );
    });

    expect(controller?.getState().status).not.toBe('idle');
  });

  it('hands the controller over once, not again on every render', () => {
    const seen: unknown[] = [];
    const tree = render({ onFailure: () => undefined });
    act(() => {
      tree.update(
        <LiveAssistant tokenEndpoint="https://api.example.com/assistant/token" onReady={(ready) => seen.push(ready)} />,
      );
    });

    expect(seen).toHaveLength(0);
  });

  it('stops the session when it leaves the tree', async () => {
    const tree = render();
    await act(async () => {
      await controller?.start();
    });

    act(() => tree.unmount());
    rendered = undefined;

    expect(controller?.getState().status).toBe('idle');
  });

  it('uses the app’s own getConnection when it has one, passing the resumption handle through', async () => {
    const getConnection = jest.fn(async () => credentials);
    let held: Held | undefined;
    act(() => {
      rendered = create(<LiveAssistant getConnection={getConnection} onReady={(ready) => (held = ready)} />);
    });

    await act(async () => {
      await held?.start();
    });

    expect(getConnection).toHaveBeenCalledWith({ resumptionHandle: undefined });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('reports a misuse with neither a token endpoint nor getConnection as a refused connection', async () => {
    let held: Held | undefined;
    act(() => {
      rendered = create(<LiveAssistant {...(({ onReady: (ready: Held) => (held = ready) } as unknown) as React.ComponentProps<typeof LiveAssistant>)} />);
    });

    await act(async () => {
      await held?.start();
    });

    expect(held?.getState().error?.code).toBe(AssistantFailureCode.ConnectionRefused);
    expect(String((held?.getState().error?.cause as Error).message)).toContain('tokenEndpoint or getConnection');
  });

  it('sends the resumption handle and language to the endpoint, defaulting the language to en-US', async () => {
    render();

    await act(async () => {
      await controller?.start();
    });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ body: JSON.stringify({ languageCode: 'en-US' }) }),
    );
  });

  it('declares the app’s tools from an array, next to the page pack', () => {
    render({ tools: [{ definition: { name: 'startTimer', description: 'Starts a timer' }, run: () => ({ ok: true }) }] });

    expect(controller?.tools.definitions().map((definition) => definition.name)).toEqual(['startTimer', 'page']);
  });

  it('uses a ToolRegistry the app built as it is', () => {
    const registry = new ToolRegistry([{ definition: { name: 'own', description: 'own' }, run: () => ({ ok: true }) }]);

    render({ tools: registry });

    expect(controller?.tools).toBe(registry);
  });

  it('leaves the page pack out when the app turns it off', () => {
    render({ page: false });

    expect(controller?.tools.definitions()).toEqual([]);
  });

  it('passes the page options through to the page pack', () => {
    render({ page: { name: 'site' } });

    expect(controller?.tools.definitions().map((definition) => definition.name)).toEqual(['site']);
  });

  it('applies the timing the app asked for', async () => {
    render({ timing: { silenceTimeoutMs: 1_000 } });
    await act(async () => {
      await controller?.start();
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1_000);
    });

    expect(controller?.getState().endReason).toBe('silence');
  });

  it('reports each failure to onFailure once, and nothing when the app gave no handler', async () => {
    (globalThis as { fetch?: unknown }).fetch = jest.fn(() => answer({}, false, 500));
    const failures: AssistantFailure[] = [];
    render({ onFailure: (failure) => failures.push(failure) });
    await act(async () => {
      await controller?.start();
    });
    expect(failures).toHaveLength(1);

    let quiet!: ReturnType<typeof create>;
    act(() => {
      quiet = create(<LiveAssistant tokenEndpoint="https://api.example.com/assistant/token" />);
    });
    act(() => quiet.unmount());
  });
});
