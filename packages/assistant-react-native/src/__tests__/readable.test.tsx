/**
 * The drop-in components on a phone: what they register, and what the page
 * pack can then do with the screen they are on.
 */
import { act, create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { createPageTools, PageAction, ScreenRegistry } from '@live-assistant/core';
import { AssistantScreenScope, ScreenRegistryContext } from '@live-assistant/react';
import { ReadablePressable } from '../readable-pressable';
import { ReadableScrollView } from '../readable-scroll-view';
import { ReadableText } from '../readable-text';
import { ReadableTextInput } from '../readable-text-input';

const CALL = { id: '1', name: 'page', args: {} };

function mount(element: React.ReactElement) {
  const screen = new ScreenRegistry();
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<ScreenRegistryContext.Provider value={screen}>{element}</ScreenRegistryContext.Provider>);
  });
  const tool = createPageTools({ screen })[0];
  if (tool === undefined) throw new Error('the page tool was not offered');
  const run = async (args: Record<string, unknown>) => {
    let answer: Readonly<Record<string, unknown>> = {};
    await act(async () => {
      answer = await tool.run(args, CALL);
    });
    return answer;
  };
  return { renderer, screen, run };
}

describe('Readable components', () => {
  it('reads text once, with nested plain Text, and a nested ReadableText not twice', async () => {
    const { run } = mount(
      <View>
        <ReadableText>
          Hello <Text>there</Text> <ReadableText>friend</ReadableText>
        </ReadableText>
      </View>,
    );

    expect(await run({ action: PageAction.Read })).toMatchObject({ text: 'Hello there\nfriend' });
  });

  it('presses a Pressable by its text, and a link by its role', async () => {
    const onSave = jest.fn();
    const onPrivacy = jest.fn();
    const { run } = mount(
      <View>
        <ReadablePressable onPress={onSave}>
          <Text>Save</Text>
        </ReadablePressable>
        <ReadablePressable accessibilityRole="link" accessibilityLabel="Privacy" onPress={onPrivacy} />
        <ReadablePressable disabled onPress={jest.fn()}>
          <Text>Delete</Text>
        </ReadablePressable>
      </View>,
    );

    expect(await run({ action: PageAction.List })).toMatchObject({ buttons: ['Save'], links: ['Privacy'] });
    await run({ action: PageAction.Press, target: 'save' });
    await run({ action: PageAction.Navigate, target: 'privacy' });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onPrivacy).toHaveBeenCalledTimes(1);
  });

  it('fills a field through onChangeText, reads it back, and never reads a secret one', async () => {
    const onChangeText = jest.fn();
    const { run } = mount(
      <View>
        <ReadableTextInput placeholder="Search" onChangeText={onChangeText} />
        <ReadableTextInput accessibilityLabel="Password" secureTextEntry defaultValue="hunter2" />
      </View>,
    );

    await run({ action: PageAction.Type, target: 'search', value: 'soup' });

    expect(onChangeText).toHaveBeenCalledWith('soup');
    const read = await run({ action: PageAction.Read });
    expect(read).toMatchObject({ text: 'Search: soup\nPassword' });
    expect(JSON.stringify(read)).not.toContain('hunter2');
  });

  it('reads only the screen in front', async () => {
    let isFront = false;
    const { run } = mount(
      <View>
        <AssistantScreenScope isFocused={() => isFront}>
          <ReadableText>Behind</ReadableText>
        </AssistantScreenScope>
        <ReadableText>Front</ReadableText>
      </View>,
    );

    expect(await run({ action: PageAction.Read })).toMatchObject({ text: 'Front' });
    isFront = true;
    expect(await run({ action: PageAction.Read })).toMatchObject({ text: 'Behind\nFront' });
  });

  it('drops what unmounted, and leaves out what is hidden from accessibility', async () => {
    const { renderer, run } = mount(<ReadableText>Gone soon</ReadableText>);
    act(() => renderer.update(<ReadableText accessibilityElementsHidden>Hidden</ReadableText>));

    expect(await run({ action: PageAction.Read })).toEqual({ ok: false, error: 'no_page' });
  });

  it('registers a scroll view the assistant can move', async () => {
    const { run } = mount(
      <ReadableScrollView>
        <ReadableText>Long list</ReadableText>
      </ReadableScrollView>,
    );

    expect(await run({ action: PageAction.Scroll, value: 'bottom' })).toEqual({ ok: true, scrolled: 'bottom' });
  });
});

describe('ReadablePressable naming', () => {
  it('lists a button whose children are a render function only when it has a label', async () => {
    const { run } = mount(
      <View>
        <ReadablePressable>{() => <Text>Unnamed</Text>}</ReadablePressable>
        <ReadablePressable accessibilityLabel="Named">{() => <Text>x</Text>}</ReadablePressable>
      </View>,
    );

    expect(await run({ action: PageAction.List })).toMatchObject({ buttons: ['Named'] });
  });

  it('is harmless to press a button that has no onPress', async () => {
    const { run } = mount(<ReadablePressable accessibilityLabel="Idle" />);

    expect(await run({ action: PageAction.Press, target: 'idle' })).toMatchObject({ ok: true, pressed: 'Idle' });
  });

  it('leaves out a button hidden from accessibility', async () => {
    const { run } = mount(<ReadablePressable accessibilityLabel="Hidden" importantForAccessibility="no-hide-descendants" />);

    expect(await run({ action: PageAction.List })).toMatchObject({ buttons: [] });
  });

  it('forwards its ref to the pressable', () => {
    const ref = { current: null as unknown };
    mount(<ReadablePressable ref={ref as never} accessibilityLabel="Go" />);

    expect(ref.current).not.toBeNull();
  });
});

describe('ReadableTextInput', () => {
  it('does not offer a field the user cannot edit', async () => {
    const { run } = mount(<ReadableTextInput placeholder="Locked" editable={false} />);

    expect(await run({ action: PageAction.List })).toMatchObject({ fields: [] });
  });

  it('does not offer a field hidden from accessibility', async () => {
    const { run } = mount(<ReadableTextInput placeholder="Hidden" accessibilityElementsHidden />);

    expect(await run({ action: PageAction.List })).toMatchObject({ fields: [] });
  });

  it('names a field by its accessibility label before its placeholder', async () => {
    const { run } = mount(<ReadableTextInput accessibilityLabel="Email address" placeholder="you@example.com" />);

    expect(await run({ action: PageAction.List })).toMatchObject({ fields: ['Email address'] });
  });

  it('leaves a field with neither label nor placeholder unnamed, and so unlisted', async () => {
    const { run } = mount(<ReadableTextInput />);

    expect(await run({ action: PageAction.List })).toMatchObject({ fields: [] });
  });

  it('reads the text a person typed in an uncontrolled field, and keeps calling onChangeText', async () => {
    const onChangeText = jest.fn();
    const { renderer, run } = mount(<ReadableTextInput placeholder="Note" onChangeText={onChangeText} />);

    act(() => renderer.root.findByType(TextInput).props.onChangeText('çorba'));

    expect(onChangeText).toHaveBeenCalledWith('çorba');
    expect(await run({ action: PageAction.Read })).toMatchObject({ text: 'Note: çorba' });
  });

  it('starts an uncontrolled field from its defaultValue', async () => {
    const { run } = mount(<ReadableTextInput placeholder="Note" defaultValue="draft" />);

    expect(await run({ action: PageAction.Read })).toMatchObject({ text: 'Note: draft' });
  });

  it('reads the value of a controlled field, and fills it only through onChangeText', async () => {
    const onChangeText = jest.fn();
    const { run } = mount(<ReadableTextInput placeholder="Note" value="current" onChangeText={onChangeText} />);

    await run({ action: PageAction.Type, target: 'note', value: 'next' });

    expect(onChangeText).toHaveBeenCalledWith('next');
    expect(await run({ action: PageAction.Read })).toMatchObject({ text: 'Note: current' });
  });

  it('writes a fill to the native view of an uncontrolled field', async () => {
    const ref = { current: null as unknown as TextInput };
    const { run } = mount(<ReadableTextInput ref={ref} placeholder="Note" />);
    const setNativeProps = jest.spyOn(ref.current, 'setNativeProps').mockImplementation(() => undefined);

    await run({ action: PageAction.Type, target: 'note', value: 'hello' });

    expect(setNativeProps).toHaveBeenCalledWith({ text: 'hello' });
  });

  it('never reads or echoes a field marked secret even without secureTextEntry', async () => {
    const { run } = mount(<ReadableTextInput accessibilityLabel="Code" isSecret defaultValue="123456" />);

    const typed = await run({ action: PageAction.Type, target: 'code', value: '654321' });

    expect(JSON.stringify(typed)).not.toContain('654321');
    expect(JSON.stringify(await run({ action: PageAction.Read }))).not.toContain('123456');
  });
});

describe('ReadableScrollView', () => {
  const setup = () => {
    const ref = { current: null as unknown as ScrollView };
    const onScroll = jest.fn();
    const onLayout = jest.fn();
    const utils = mount(<ReadableScrollView ref={ref} accessibilityLabel="Feed" onScroll={onScroll} onLayout={onLayout} />);
    const scrollTo = jest.spyOn(ref.current, 'scrollTo').mockImplementation(() => undefined);
    const scrollToEnd = jest.spyOn(ref.current, 'scrollToEnd').mockImplementation(() => undefined);
    // The preset's ScrollView mock shares these functions across instances.
    scrollTo.mockClear();
    scrollToEnd.mockClear();
    const view = utils.renderer.root.findByType(ScrollView);
    const layout = (height: number) => act(() => view.props.onLayout({ nativeEvent: { layout: { height } } }));
    const scrolled = (y: number) => act(() => view.props.onScroll({ nativeEvent: { contentOffset: { y } } }));
    return { ...utils, scrollTo, scrollToEnd, layout, scrolled, onScroll, onLayout };
  };

  it('scrolls to the top and to the end on request', async () => {
    const { run, scrollTo, scrollToEnd } = setup();

    await run({ action: PageAction.Scroll, value: 'top' });
    await run({ action: PageAction.Scroll, value: 'bottom' });

    expect(scrollTo).toHaveBeenCalledWith({ y: 0 });
    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });

  it('scrolls down by nine tenths of the visible height from where the user is', async () => {
    const { run, scrollTo, layout, scrolled } = setup();
    layout(1000);
    scrolled(500);

    await run({ action: PageAction.Scroll, value: 'down' });

    expect(scrollTo).toHaveBeenCalledWith({ y: 1400 });
  });

  it('scrolls up without going above the top', async () => {
    const { run, scrollTo, layout, scrolled } = setup();
    layout(1000);
    scrolled(300);

    await run({ action: PageAction.Scroll, value: 'up' });

    expect(scrollTo).toHaveBeenCalledWith({ y: 0 });
  });

  it('still tells the app about the scroll and layout events', () => {
    const { layout, scrolled, onScroll, onLayout } = setup();

    layout(800);
    scrolled(10);

    expect(onLayout).toHaveBeenCalledTimes(1);
    expect(onScroll).toHaveBeenCalledTimes(1);
  });

  it('is named by its accessibility label, or "page" without one', async () => {
    const { run } = mount(
      <View>
        <ReadableScrollView accessibilityLabel="Feed" />
        <ReadableScrollView />
      </View>,
    );

    expect(await run({ action: PageAction.Scroll, target: 'feed', value: 'top' })).toEqual({ ok: true, scrolled: 'top' });
    expect(await run({ action: PageAction.Scroll, target: 'page', value: 'top' })).toEqual({ ok: true, scrolled: 'top' });
  });

  it('works without app handlers for scroll and layout', () => {
    const { renderer } = mount(<ReadableScrollView />);
    const view = renderer.root.findByType(ScrollView);

    expect(() => {
      act(() => view.props.onScroll({ nativeEvent: { contentOffset: { y: 1 } } }));
      act(() => view.props.onLayout({ nativeEvent: { layout: { height: 1 } } }));
    }).not.toThrow();
  });
});
