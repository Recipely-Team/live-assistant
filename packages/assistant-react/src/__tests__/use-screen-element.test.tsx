import { act, create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';
import { ScreenRegistry, sharedScreen } from '@live-assistant/core';
import type { ScreenElementKindType } from '@live-assistant/core';
import { AssistantScreenScope } from '../assistant-screen-scope';
import { ScreenRegistryContext } from '../screen-registry-context';
import { useScreenElement } from '../use-screen-element';
import type { ScreenElementView } from '../use-screen-element';

interface ProbeProps {
  readonly kind: ScreenElementKindType;
  readonly view: ScreenElementView;
}

const Probe = ({ kind, view }: ProbeProps) => {
  useScreenElement(kind, view);
  return null;
};

const mount = (registry: ScreenRegistry, element: React.ReactElement): ReactTestRenderer => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<ScreenRegistryContext.Provider value={registry}>{element}</ScreenRegistryContext.Provider>);
  });
  return renderer;
};

const rerender = (renderer: ReactTestRenderer, registry: ScreenRegistry, element: React.ReactElement): void => {
  act(() => renderer.update(<ScreenRegistryContext.Provider value={registry}>{element}</ScreenRegistryContext.Provider>));
};

describe('useScreenElement', () => {
  it('puts a component on the screen while it is mounted and takes it off on unmount', () => {
    const registry = new ScreenRegistry();
    const renderer = mount(registry, <Probe kind="button" view={{ label: 'Save' }} />);
    expect(registry.targets(['button']).map((t) => t.name)).toEqual(['Save']);

    act(() => renderer.unmount());

    expect(registry.isEmpty).toBe(true);
  });

  it('reads the label from the latest render without registering again', () => {
    const registry = new ScreenRegistry();
    const renderer = mount(registry, <Probe kind="button" view={{ label: 'Save' }} />);

    rerender(renderer, registry, <Probe kind="button" view={{ label: 'Saved' }} />);

    expect(registry.targets(['button']).map((t) => t.name)).toEqual(['Saved']);
  });

  it('leaves out a component the accessibility tree hides', () => {
    const registry = new ScreenRegistry();
    mount(registry, <Probe kind="text" view={{ label: 'Ghost', isHidden: true }} />);

    expect(registry.read(100)).toBe('');
  });

  it('keeps a disabled button out of the targets', () => {
    const registry = new ScreenRegistry();
    mount(registry, <Probe kind="button" view={{ label: 'Delete', isEnabled: false }} />);

    expect(registry.targets(['button'])).toEqual([]);
  });

  it('reads a field as its current value, or as its name when it has none', () => {
    const registry = new ScreenRegistry();
    mount(
      registry,
      <>
        <Probe kind="field" view={{ label: 'Name', value: 'Ada' }} />
        <Probe kind="field" view={{ label: 'Nick' }} />
      </>,
    );

    expect(registry.read(100)).toBe('Name: Ada\nNick');
  });

  it('never reads a secret field’s value', () => {
    const registry = new ScreenRegistry();
    mount(registry, <Probe kind="field" view={{ label: 'Password', value: 'hunter2', isSecret: true }} />);

    expect(registry.read(100)).toBe('Password');
  });

  it('forwards press, setValue and scroll to the latest handlers', () => {
    const registry = new ScreenRegistry();
    const seen: string[] = [];
    mount(
      registry,
      <>
        <Probe kind="button" view={{ label: 'Go', press: () => seen.push('press') }} />
        <Probe kind="field" view={{ label: 'Q', setValue: (value) => seen.push(`set:${value}`) }} />
        <Probe kind="scroller" view={{ label: 'Feed', scroll: (way) => seen.push(`scroll:${way}`) }} />
      </>,
    );

    registry.targets(['button'])[0]?.element.press?.();
    registry.targets(['field'])[0]?.element.setValue?.('çorba');
    registry.targets(['scroller'])[0]?.element.scroll?.('top');

    expect(seen).toEqual(['press', 'set:çorba', 'scroll:top']);
  });

  it('is harmless to press a component that gave no handler', () => {
    const registry = new ScreenRegistry();
    mount(
      registry,
      <>
        <Probe kind="button" view={{ label: 'Go' }} />
        <Probe kind="field" view={{ label: 'Q' }} />
        <Probe kind="scroller" view={{ label: 'Feed' }} />
      </>,
    );

    expect(() => {
      registry.targets(['button'])[0]?.element.press?.();
      registry.targets(['field'])[0]?.element.setValue?.('x');
      registry.targets(['scroller'])[0]?.element.scroll?.('down');
    }).not.toThrow();
  });

  it('reads in the order components first rendered, parents before children', () => {
    const registry = new ScreenRegistry();
    mount(
      registry,
      <>
        <Probe kind="text" view={{ label: 'first' }} />
        <Probe kind="text" view={{ label: 'second' }} />
        <Probe kind="text" view={{ label: 'third' }} />
      </>,
    );

    expect(registry.read(100)).toBe('first\nsecond\nthird');
  });

  it('defaults to the shared registry when none is provided', () => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<Probe kind="text" view={{ label: 'On the default screen' }} />);
    });
    const whileMounted = sharedScreen.read(100);
    act(() => renderer.unmount());

    expect(whileMounted).toBe('On the default screen');
    expect(sharedScreen.read(100)).toBe('');
  });
});

describe('AssistantScreenScope', () => {
  it('hides what a screen registered while it is not the one in front', () => {
    const registry = new ScreenRegistry();
    let isFront = false;
    mount(
      registry,
      <AssistantScreenScope isFocused={() => isFront}>
        <Probe kind="text" view={{ label: 'Behind' }} />
      </AssistantScreenScope>,
    );

    expect(registry.read(100)).toBe('');
    isFront = true;
    expect(registry.read(100)).toBe('Behind');
  });

  it('asks the latest isFocused function after a re-render', () => {
    const registry = new ScreenRegistry();
    const renderer = mount(
      registry,
      <AssistantScreenScope isFocused={() => false}>
        <Probe kind="text" view={{ label: 'Screen' }} />
      </AssistantScreenScope>,
    );

    rerender(
      renderer,
      registry,
      <AssistantScreenScope isFocused={() => true}>
        <Probe kind="text" view={{ label: 'Screen' }} />
      </AssistantScreenScope>,
    );

    expect(registry.read(100)).toBe('Screen');
  });

  it('is in front only when every enclosing scope is', () => {
    const registry = new ScreenRegistry();
    mount(
      registry,
      <AssistantScreenScope isFocused={() => true}>
        <AssistantScreenScope isFocused={() => false}>
          <Probe kind="text" view={{ label: 'Inner tab' }} />
        </AssistantScreenScope>
        <Probe kind="text" view={{ label: 'Outer screen' }} />
      </AssistantScreenScope>,
    );

    expect(registry.read(100)).toBe('Outer screen');
  });
});
