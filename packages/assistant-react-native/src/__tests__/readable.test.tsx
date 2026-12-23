/**
 * The drop-in components on a phone: what they register, and what the page
 * pack can then do with the screen they are on.
 */
import { act, create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';
import { Text, View } from 'react-native';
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
