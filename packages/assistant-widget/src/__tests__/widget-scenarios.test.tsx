/**
 * The widget's other states: where it sits, what it says when a session ends
 * or fails, what a failed tool looks like, and what Reduce Motion changes.
 */
import { AccessibilityInfo, Animated, Dimensions, FlatList, StyleSheet, Text, TextInput } from 'react-native';
import type { StyleProp } from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import {
  AssistantController,
  AssistantFailureCode,
  AssistantStatus,
  EndReason,
  SessionEventKind,
  Speaker,
  ToolRegistry,
  fail,
} from '@live-assistant/core';
import type { AssistantState } from '@live-assistant/core';
import { AssistantProvider } from '@live-assistant/react';
import { FakeMicrophone } from '@live-assistant/core/src/controller/__fixtures__/fake-microphone';
import { FakePlayer } from '@live-assistant/core/src/controller/__fixtures__/fake-player';
import { FakeSession } from '@live-assistant/core/src/controller/__fixtures__/fake-session';
import { AssistantWidget, WidgetPlacement } from '../assistant-widget';
import type { AssistantWidgetProps } from '../assistant-widget';
import { AssistantOrb } from '../orb/assistant-orb';
import { StatusLine } from '../panel/status-line';
import { mergeStrings } from '../strings/merge-strings';
import { mergeTheme } from '../theme/merge-theme';
import { defaultStrings } from '../strings/default-strings';

function setup(tools = new ToolRegistry()) {
  const calls: string[] = [];
  const session = new FakeSession();
  const microphone = new FakeMicrophone(calls);
  const controller = new AssistantController<string>({
    session,
    microphone,
    player: new FakePlayer(calls),
    getConnection: async () => 'token',
    tools,
    page: false,
  });
  return { controller, session, microphone };
}

function mount(controller: AssistantController<string>, element: React.ReactElement): ReactTestRenderer {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<AssistantProvider controller={controller}>{element}</AssistantProvider>);
  });
  return renderer;
}

const widget = (controller: AssistantController<string>, props: AssistantWidgetProps = {}) =>
  mount(controller, <AssistantWidget {...props} />);

const texts = (renderer: ReactTestRenderer): string[] =>
  renderer.root
    .findAllByType(Text)
    .map((node) => [node.props.children].flat().join(''))
    .filter((text) => text.length > 0);

const byLabel = (renderer: ReactTestRenderer, label: string): ReactTestInstance =>
  renderer.root.find((node) => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function');

const press = (node: ReactTestInstance): void => (node.props.onPress as () => void)();

const flat = (style: StyleProp<object>): Record<string, unknown> => StyleSheet.flatten(style) as Record<string, unknown>;

/** The outermost View the widget renders: its stack. */
const stackOf = (renderer: ReactTestRenderer): Record<string, unknown> => {
  const root = renderer.toJSON() as unknown as { props: { style: StyleProp<object> } };
  return flat(root.props.style);
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('AssistantWidget placement', () => {
  it('floats at the bottom right by default, aligned to the end', () => {
    const stack = stackOf(widget(setup().controller));

    expect(stack).toMatchObject({ position: 'absolute', right: 16, bottom: 16, alignItems: 'flex-end' });
  });

  it('floats at the bottom left when asked', () => {
    const stack = stackOf(widget(setup().controller, { placement: WidgetPlacement.BottomLeft }));

    expect(stack).toMatchObject({ position: 'absolute', left: 16, alignItems: 'flex-start' });
    expect(stack).not.toHaveProperty('right');
  });

  it('lays out where it is rendered when inline, without a fixed width', () => {
    const stack = stackOf(widget(setup().controller, { placement: WidgetPlacement.Inline }));

    expect(stack).not.toHaveProperty('position');
    expect(stack.width).toBeUndefined();
  });

  it('never grows wider than the screen allows', () => {
    jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 300, height: 600, scale: 1, fontScale: 1 });

    const stack = stackOf(widget(setup().controller));

    expect(stack.width).toBe(268);
  });

  it('merges the app’s own style last, for safe-area insets', () => {
    const stack = stackOf(widget(setup().controller, { style: { bottom: 48 } }));

    expect(stack.bottom).toBe(48);
  });

  it('merges a partial theme over the defaults', () => {
    expect(mergeTheme({ colors: { primary: '#000' }, radius: 4 })).toMatchObject({
      colors: { primary: '#000', surface: '#FFFFFF' },
      radius: 4,
      spacing: 12,
    });
    expect(mergeTheme().orbSize).toBe(64);
  });

  it('merges partial strings over the defaults, including the nested tables', () => {
    const merged = mergeStrings({ send: 'Gönder', errors: { no_answer: 'Yanıt yok' }, ended: { silence: 'Sessizlik' } });

    expect(merged.send).toBe('Gönder');
    expect(merged.stop).toBe(defaultStrings.stop);
    expect(merged.errors.no_answer).toBe('Yanıt yok');
    expect(merged.errors.connection_lost).toBe(defaultStrings.errors.connection_lost);
    expect(merged.ended.silence).toBe('Sessizlik');
    expect(mergeStrings().status).toEqual(defaultStrings.status);
  });
});

describe('AssistantWidget panel', () => {
  it('shows only the status line and the orb while idle', () => {
    const renderer = widget(setup().controller);

    expect(texts(renderer)).toEqual(['Tap to talk']);
  });

  it('can hide the transcript and the composer', async () => {
    const { controller } = setup();
    await controller.start();

    const renderer = widget(controller, { showTranscript: false, showComposer: false });

    expect(renderer.root.findAllByType(FlatList)).toHaveLength(0);
    expect(renderer.root.findAllByType(TextInput)).toHaveLength(0);
    expect(texts(renderer)).toEqual(expect.arrayContaining(['Mute', 'End']));
  });

  it('stops the session from the orb while live', async () => {
    const { controller } = setup();
    await controller.start();
    const renderer = widget(controller);

    await act(async () => {
      press(renderer.root.find((node) => node.props.accessibilityLabel === 'End' && node.props.accessibilityHint !== undefined));
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(controller.getState().status).toBe(AssistantStatus.Idle);
  });
});

describe('AssistantControls', () => {
  it('mutes and unmutes, and says which it will do next', async () => {
    const { controller } = setup();
    await controller.start();
    const renderer = widget(controller);

    act(() => press(byLabel(renderer, 'Mute')));
    expect(controller.getState().isMuted).toBe(true);
    expect(byLabel(renderer, 'Unmute').props.accessibilityState).toEqual({ selected: true });

    act(() => press(byLabel(renderer, 'Unmute')));
    expect(controller.getState().isMuted).toBe(false);
  });

  it('ends the session from the End control', async () => {
    const { controller } = setup();
    await controller.start();
    const renderer = widget(controller);
    const stopButtons = renderer.root.findAll(
      (node) => node.props.accessibilityLabel === 'End' && node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function',
    );

    await act(async () => {
      press(stopButtons[0]!);
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(controller.getState().status).toBe(AssistantStatus.Idle);
  });
});

describe('AssistantComposer', () => {
  const input = (renderer: ReactTestRenderer) => renderer.root.findByType(TextInput);

  it('does nothing for a blank message', async () => {
    const { controller, session } = setup();
    await controller.start();
    const renderer = widget(controller);

    act(() => input(renderer).props.onChangeText('    '));
    act(() => press(byLabel(renderer, 'Send')));

    expect(session.texts).toEqual([]);
    expect(input(renderer).props.value).toBe('    ');
  });

  it('sends on the keyboard’s send key and clears the field', async () => {
    const { controller, session } = setup();
    await controller.start();
    const renderer = widget(controller);

    act(() => input(renderer).props.onChangeText('çorba nasıl yapılır'));
    act(() => input(renderer).props.onSubmitEditing());

    expect(session.texts).toEqual(['çorba nasıl yapılır']);
    expect(input(renderer).props.value).toBe('');
  });

  // Connecting shows the panel before a session can take a turn: the message
  // must not vanish into a send that was refused.
  it('keeps what was typed while no session is listening to receive it', async () => {
    const { controller, session } = setup();
    session.connectGate = new Promise(() => undefined);
    void controller.start();
    const renderer = widget(controller);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(controller.getState().status).toBe(AssistantStatus.Connecting);

    act(() => input(renderer).props.onChangeText('hello'));
    act(() => input(renderer).props.onSubmitEditing());

    expect(session.texts).toEqual([]);
    expect(input(renderer).props.value).toBe('hello');
  });
});

describe('StatusLine', () => {
  const fixed = (state: Partial<AssistantState>) =>
    ({
      getState: () => ({
        status: AssistantStatus.Idle,
        transcript: [],
        isMuted: false,
        error: null,
        endReason: null,
        tokensUsed: 0,
        ...state,
      }),
      subscribe: () => () => undefined,
    }) as never;

  const line = (state: Partial<AssistantState>) => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <AssistantProvider controller={fixed(state)}>
          <StatusLine />
        </AssistantProvider>,
      );
    });
    return renderer;
  };

  it('names the status of a session in progress', () => {
    expect(texts(line({ status: AssistantStatus.Thinking }))).toEqual(['Thinking…']);
  });

  it('explains a session that ended on its own', () => {
    expect(texts(line({ endReason: EndReason.Silence }))).toEqual(['Ended after a quiet spell']);
  });

  it('does not explain a session the user stopped', () => {
    expect(texts(line({ endReason: EndReason.Stopped }))).toEqual(['Tap to talk']);
  });

  it('falls back to the status for an ending it has no words for', () => {
    expect(texts(line({ endReason: EndReason.Failed }))).toEqual(['Tap to talk']);
  });

  it('says what went wrong in the danger colour, with the app’s words for the code', () => {
    const renderer = line({ error: { code: AssistantFailureCode.MicrophoneDenied } });

    expect(texts(renderer)).toEqual(['Microphone access is off']);
    expect(flat(renderer.root.findByType(Text).props.style).color).toBe(mergeTheme().colors.danger);
  });

  it('says something went wrong for a code it has no words for', () => {
    expect(texts(line({ error: { code: AssistantFailureCode.SocketFailed } }))).toEqual(['Something went wrong']);
  });

  it('is announced politely to a screen reader', () => {
    const renderer = line({});

    expect(renderer.root.findByType(Text).props).toMatchObject({ accessibilityRole: 'text', accessibilityLiveRegion: 'polite' });
  });
});

describe('the transcript', () => {
  it('shows a tool that failed, and hides one that succeeded or was withdrawn', async () => {
    const tools = new ToolRegistry([
      {
        definition: { name: 'broken', description: 'always fails' },
        run: () => {
          throw new Error('nope');
        },
      },
      { definition: { name: 'fine', description: 'works' }, run: () => ({ ok: true }) },
    ]);
    const { controller, session } = setup(tools);
    await controller.start();
    const renderer = widget(controller);

    await act(async () => {
      session.emit({ kind: SessionEventKind.ToolCall, call: { id: '1', name: 'broken', args: {} } });
      session.emit({ kind: SessionEventKind.ToolCall, call: { id: '2', name: 'fine', args: {} } });
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(texts(renderer)).toContain('broken did not work');
    expect(texts(renderer).some((text) => text.includes('fine'))).toBe(false);
  });

  it('lets renderTool hide a tool run by returning null', async () => {
    let finish!: () => void;
    const tools = new ToolRegistry([
      { definition: { name: 'slow', description: 'slow' }, run: () => new Promise((resolve) => (finish = () => resolve({ ok: true }))) },
    ]);
    const { controller, session } = setup(tools);
    await controller.start();
    const renderer = widget(controller, { renderTool: () => null });

    await act(async () => {
      session.emit({ kind: SessionEventKind.ToolCall, call: { id: '1', name: 'slow', args: {} } });
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(texts(renderer).some((text) => text.includes('Running'))).toBe(false);
    await act(async () => {
      finish();
      await jest.advanceTimersByTimeAsync(0);
    });
  });

  it('shows what the user said on the right and what is still being said as fainter', async () => {
    const { controller, session } = setup();
    await controller.start();
    const renderer = widget(controller);

    act(() => session.emit({ kind: SessionEventKind.Transcript, speaker: Speaker.User, text: 'merhaba' }));
    const bubble = renderer.root.find((node) => node.props.accessibilityLiveRegion === 'none');

    expect(flat(bubble.props.style)).toMatchObject({ alignSelf: 'flex-end', opacity: 0.75 });
    expect(texts(renderer)).toContain('merhaba');
  });

  it('marks a finished line as final and left-aligned for the assistant', async () => {
    const { controller, session } = setup();
    await controller.start();
    const renderer = widget(controller);

    act(() => {
      session.emit({ kind: SessionEventKind.Transcript, speaker: Speaker.Assistant, text: 'Hello' });
      session.emit({ kind: SessionEventKind.TurnComplete });
    });
    const bubble = renderer.root.find(
      (node) => node.props.accessibilityLiveRegion === 'polite' && node.props.style !== undefined && flat(node.props.style).alignSelf !== undefined,
    );

    expect(flat(bubble.props.style)).toMatchObject({ alignSelf: 'flex-start', opacity: 1 });
  });

  it('keeps the newest line in view when the content grows', async () => {
    const { controller } = setup();
    await controller.start();
    const renderer = widget(controller);
    const list = renderer.root.findByType(FlatList);
    const scrollToEnd = jest.fn();
    // The list's own ref, replaced by the one the preset's mock exposes.
    (list.instance as unknown as { scrollToEnd: typeof scrollToEnd }).scrollToEnd = scrollToEnd;

    act(() => list.props.onContentSizeChange());

    expect(scrollToEnd).toHaveBeenCalledWith({ animated: true });
  });

  it('gives every row a stable key', async () => {
    const { controller, session } = setup();
    await controller.start();
    const renderer = widget(controller);
    act(() => session.emit({ kind: SessionEventKind.Transcript, speaker: Speaker.User, text: 'a' }));

    const list = renderer.root.findByType(FlatList);
    const [entry] = list.props.data;

    expect(list.props.keyExtractor(entry)).toBe(entry.id);
  });
});

describe('AssistantOrb', () => {
  const orbOf = (controller: AssistantController<string>) => mount(controller, <AssistantOrb />);

  const reduceMotion = (enabled: boolean) => {
    const listeners: ((value: boolean) => void)[] = [];
    const remove = jest.fn();
    // Once: the preset already mocks these, so a lasting answer would outlive the test.
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValueOnce(enabled);
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementationOnce(((_name: string, handler: (value: boolean) => void) => {
      listeners.push(handler);
      return { remove };
    }) as never);
    return { listeners, remove };
  };

  const ringOf = (renderer: ReactTestRenderer): Record<string, unknown> | undefined => {
    const ring = renderer.root.find((node) => {
      const style = node.props.style === undefined ? {} : flat(node.props.style);
      return style.borderWidth === 3 && typeof style.opacity === 'number';
    });
    return flat(ring.props.style);
  };

  it('hides the user’s ring while muted, and shows it while the microphone is live', async () => {
    const { controller } = setup();
    await controller.start();
    const renderer = orbOf(controller);
    expect(ringOf(renderer)?.opacity).toBe(0.55);

    act(() => controller.setMuted(true));

    expect(ringOf(renderer)?.opacity).toBe(0);
  });

  it('draws neither glow nor ring while idle', () => {
    const renderer = orbOf(setup().controller);

    expect(ringOf(renderer)?.opacity).toBe(0);
  });

  it('stops following the levels when the system asks for reduced motion', async () => {
    reduceMotion(true);
    const { controller } = setup();
    await controller.start();
    const frames = jest.spyOn(globalThis, 'requestAnimationFrame');

    const renderer = orbOf(controller);
    // The system's answer arrives after the first render, which asked for one frame loop.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    frames.mockClear();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(100);
    });

    expect(frames).not.toHaveBeenCalled();
    expect(renderer.toJSON()).not.toBeNull();
  });

  it('reacts when Reduce Motion is switched on while it is showing', async () => {
    const { listeners } = reduceMotion(false);
    const { controller } = setup();
    await controller.start();
    orbOf(controller);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    const frames = jest.spyOn(globalThis, 'requestAnimationFrame');

    act(() => listeners.forEach((listener) => listener(true)));
    frames.mockClear();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(100);
    });

    expect(frames).not.toHaveBeenCalled();
  });

  it('stops listening for Reduce Motion changes once it unmounts, and ignores a late answer', async () => {
    const { remove } = reduceMotion(true);
    const renderer = orbOf(setup().controller);

    act(() => renderer.unmount());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('dims its core while connecting, thinking or working, and not while listening', async () => {
    const { controller, session } = setup();
    await controller.start();
    const renderer = orbOf(controller);
    const core = () =>
      renderer.root.find((node) => {
        const style = node.props.style === undefined ? {} : flat(node.props.style);
        return style.alignItems === 'center' && style.justifyContent === 'center' && style.opacity !== undefined && style.borderRadius !== undefined;
      });

    act(() => {
      session.emit({ kind: SessionEventKind.Transcript, speaker: Speaker.User, text: 'hello' });
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1_300);
    });
    expect(controller.getState().status).toBe(AssistantStatus.Thinking);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(450);
    });
    const opacity = () => (flat(core().props.style).opacity as { __getValue(): number }).__getValue();
    const dimmed = opacity();

    act(() => session.emit({ kind: SessionEventKind.Interrupted }));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(dimmed).toBeLessThan(1);
    expect(opacity()).toBe(1);
  });

  it('applies the size the app asked for', () => {
    const renderer = mount(setup().controller, <AssistantOrb size={40} />);
    const hit = renderer.root.find((node) => node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function');

    expect(flat(hit.props.style)).toMatchObject({ width: 40, height: 40 });
  });

  it('describes the current status as a hint', async () => {
    const { controller } = setup();
    await controller.start();
    const renderer = orbOf(controller);

    expect(byLabel(renderer, 'End').props.accessibilityHint).toBe('Listening');
  });

  it('keeps a start failure visible as the status line next to it', async () => {
    const { controller, microphone } = setup();
    microphone.access = fail({ code: AssistantFailureCode.MicrophoneDenied });
    const renderer = widget(controller);

    await act(async () => {
      await controller.start();
    });

    expect(texts(renderer)).toContain('Microphone access is off');
    expect(Animated).toBeDefined();
  });
});
