/**
 * The screen path's failure and edge answers, and the registry's own rules:
 * what the model hears when a phone screen cannot do what it asked.
 */
import { createPageTools } from '../../page/create-page-tools';
import { PageAction } from '../../page/page-action';
import type { PageRouter } from '../../page/page-router';
import type { ScreenElement } from '../screen-element';
import { ScreenRegistry } from '../screen-registry';
import { sharedScreen } from '../shared-screen';

const CALL = { id: '1', name: 'page', args: {} };

const setup = (router?: PageRouter) => {
  const screen = new ScreenRegistry();
  const tool = createPageTools({ screen, ...(router === undefined ? {} : { router }) })[0];
  if (tool === undefined) throw new Error('the page tool was not offered');
  return { screen, run: (args: Record<string, unknown>) => tool.run(args, CALL) };
};

describe('the screen path: scrolling', () => {
  it('answers nothing_to_scroll when no scroller is registered', async () => {
    const { screen, run } = setup();
    screen.register({ kind: 'text', label: () => 'Hello' });

    expect(await run({ action: PageAction.Scroll })).toEqual({ ok: false, error: 'nothing_to_scroll' });
  });

  it('scrolls the scroller the model named, not just the first', async () => {
    const { screen, run } = setup();
    const moved: string[] = [];
    screen.register({ kind: 'scroller', label: () => 'Feed', scroll: () => moved.push('feed') });
    screen.register({ kind: 'scroller', label: () => 'Comments', scroll: () => moved.push('comments') });

    await run({ action: PageAction.Scroll, target: 'comments', value: 'bottom' });

    expect(moved).toEqual(['comments']);
  });

  it('falls back to the first scroller when the named one does not exist', async () => {
    const { screen, run } = setup();
    const moved: string[] = [];
    screen.register({ kind: 'scroller', label: () => 'Feed', scroll: (way) => moved.push(way) });

    await run({ action: PageAction.Scroll, target: 'sidebar', value: 'up' });

    expect(moved).toEqual(['up']);
  });

  it('reports scrolled even when the scroller has no scroll handler', async () => {
    const { screen, run } = setup();
    screen.register({ kind: 'scroller', label: () => 'Feed' });

    expect(await run({ action: PageAction.Scroll })).toEqual({ ok: true, scrolled: 'down' });
  });
});

describe('the screen path: targets and values', () => {
  it.each([PageAction.Navigate, PageAction.Press, PageAction.Type])('asks for a target on %s', async (action) => {
    const { screen, run } = setup();
    screen.register({ kind: 'button', label: () => 'Save' });

    expect(await run({ action })).toEqual({ ok: false, error: 'missing_target' });
  });

  it('answers no_match with the links on screen when a name matches nothing and there is no router', async () => {
    const { screen, run } = setup();
    screen.register({ kind: 'link', label: () => 'Privacy' });

    expect(await run({ action: PageAction.Navigate, target: 'billing' })).toEqual({
      ok: false,
      error: 'no_match',
      links: ['Privacy'],
    });
  });

  it('answers no_match for a path on an empty link list, with the router absent', async () => {
    const { screen, run } = setup();
    screen.register({ kind: 'text', label: () => 'Hello' });

    expect(await run({ action: PageAction.Navigate, target: '/notes' })).toEqual({ ok: false, error: 'no_match', links: [] });
  });

  it('follows a link that has no press handler without failing', async () => {
    const { screen, run } = setup();
    screen.register({ kind: 'link', label: () => 'Privacy' });

    expect(await run({ action: PageAction.Navigate, target: 'privacy' })).toMatchObject({ ok: true, followed: 'Privacy' });
  });

  it('presses a link when no button has the name', async () => {
    const { screen, run } = setup();
    const pressed: string[] = [];
    screen.register({ kind: 'link', label: () => 'Privacy', press: () => pressed.push('privacy') });

    expect(await run({ action: PageAction.Press, target: 'privacy' })).toMatchObject({ ok: true, pressed: 'Privacy' });
    expect(pressed).toEqual(['privacy']);
  });

  it('presses a button that has no press handler without failing', async () => {
    const { screen, run } = setup();
    screen.register({ kind: 'button', label: () => 'Save' });

    expect(await run({ action: PageAction.Press, target: 'save' })).toMatchObject({ ok: true, pressed: 'Save' });
  });

  it('asks for a value when only the field was named', async () => {
    const { screen, run } = setup();
    screen.register({ kind: 'field', label: () => 'Search' });

    expect(await run({ action: PageAction.Type, target: 'search' })).toEqual({ ok: false, error: 'missing_value' });
  });

  it('answers no_match with the fields on screen', async () => {
    const { screen, run } = setup();
    screen.register({ kind: 'field', label: () => 'Search' });

    expect(await run({ action: PageAction.Type, target: 'email', value: 'a' })).toEqual({
      ok: false,
      error: 'no_match',
      fields: ['Search'],
    });
  });

  it('types into a field that has no setter without failing, and echoes the value', async () => {
    const { screen, run } = setup();
    screen.register({ kind: 'field', label: () => 'Search' });

    expect(await run({ action: PageAction.Type, target: 'search', value: 'çorba' })).toEqual({
      ok: true,
      field: 'Search',
      value: 'çorba',
    });
  });

  it('echoes the value when isSecret says no', async () => {
    const { screen, run } = setup();
    screen.register({ kind: 'field', label: () => 'Nick', isSecret: () => false });

    expect(await run({ action: PageAction.Type, target: 'nick', value: 'ada' })).toMatchObject({ value: 'ada' });
  });

  it('hands a navigate path to the router and names where it ended', async () => {
    const router: PageRouter = { go: jest.fn(), back: jest.fn(), current: () => '/notes' };
    const { screen, run } = setup(router);
    screen.register({ kind: 'text', label: () => 'Hello' });

    expect(await run({ action: PageAction.Navigate, target: '/notes' })).toMatchObject({ ok: true, followed: '/notes', url: '/notes' });
  });

  it('can navigate through the router while the screen is still empty, but cannot read', async () => {
    const router: PageRouter = { go: jest.fn(), back: jest.fn() };
    const { run } = setup(router);

    expect(await run({ action: PageAction.Navigate, target: '/home' })).toMatchObject({ ok: true });
    expect(await run({ action: PageAction.Read })).toEqual({ ok: false, error: 'no_page' });
  });
});

describe('the default screen', () => {
  it('uses the shared registry when none is passed, and offers every action but back without a router', () => {
    const tools = createPageTools();

    expect(tools).toHaveLength(1);
    expect(tools[0]?.definition.parameters?.properties).toMatchObject({
      action: { enum: ['read', 'list', 'navigate', 'press', 'type', 'scroll'] },
    });
  });

  it('reads what registered on the shared registry', async () => {
    const remove = sharedScreen.register({ kind: 'text', label: () => 'On the shared screen' });
    const tool = createPageTools()[0];

    expect(await tool?.run({ action: PageAction.Read }, CALL)).toMatchObject({ ok: true, text: 'On the shared screen' });
    remove();
  });
});

describe('ScreenRegistry', () => {
  const text = (label: string, extras: Partial<ScreenElement> = {}): ScreenElement => ({ kind: 'text', label: () => label, ...extras });

  it('is empty until something registers and empty again once it unregisters', () => {
    const registry = new ScreenRegistry();
    expect(registry.isEmpty).toBe(true);

    const remove = registry.register(text('a'));
    expect(registry.isEmpty).toBe(false);

    remove();
    expect(registry.isEmpty).toBe(true);
  });

  it('reads in the order elements asked for, then registration order for the rest', () => {
    const registry = new ScreenRegistry();
    registry.register(text('unordered one'));
    registry.register(text('second', { order: 2 }));
    registry.register(text('first', { order: 1 }));
    registry.register(text('unordered two'));

    expect(registry.read(1000)).toBe('first\nsecond\nunordered one\nunordered two');
  });

  it('cuts the reading before the part that would pass the cap, and marks the cut', () => {
    const registry = new ScreenRegistry();
    registry.register(text('abcde'));
    registry.register(text('fghij'));

    expect(registry.read(7)).toBe('abcde\n…');
  });

  it('reads exactly up to the cap without marking a cut', () => {
    const registry = new ScreenRegistry();
    registry.register(text('abcde'));

    expect(registry.read(5)).toBe('abcde');
  });

  it('reads an empty string from an empty screen', () => {
    expect(new ScreenRegistry().read(100)).toBe('');
  });

  it('skips elements that are not text or fields and texts that are blank', () => {
    const registry = new ScreenRegistry();
    registry.register({ kind: 'button', label: () => 'Save' });
    registry.register(text('   '));
    registry.register(text('Visible'));

    expect(registry.read(100)).toBe('Visible');
  });

  it('reads a field as its name alone when it is empty, and as name and value otherwise', () => {
    const registry = new ScreenRegistry();
    registry.register({ kind: 'field', label: () => 'Empty', value: () => '  ' });
    registry.register({ kind: 'field', label: () => 'Name', value: () => ' Ada ' });
    registry.register({ kind: 'field', label: () => 'Bare' });

    expect(registry.read(100)).toBe('Empty\nName: Ada\nBare');
  });

  it('keeps a value out of the reading when isSecret throws', () => {
    const registry = new ScreenRegistry();
    registry.register({
      kind: 'field',
      label: () => 'Code',
      value: () => '123456',
      isSecret: () => {
        throw new Error('gone');
      },
    });

    expect(registry.read(100)).toBe('Code');
  });

  it('treats an element whose isVisible throws as hidden', () => {
    const registry = new ScreenRegistry();
    registry.register(
      text('Ghost', {
        isVisible: () => {
          throw new Error('gone');
        },
      }),
    );

    expect(registry.read(100)).toBe('');
  });

  it('leaves out an element whose isEnabled throws, one with a blank name, and a repeated name', () => {
    const registry = new ScreenRegistry();
    registry.register({
      kind: 'button',
      label: () => 'Broken',
      isEnabled: () => {
        throw new Error('gone');
      },
    });
    registry.register({ kind: 'button', label: () => '  ' });
    registry.register({ kind: 'button', label: () => 'Save' });
    registry.register({ kind: 'button', label: () => ' Save ' });

    expect(registry.targets(['button']).map((t) => t.name)).toEqual(['Save']);
  });

  it('collapses inner whitespace in a name', () => {
    const registry = new ScreenRegistry();
    registry.register({ kind: 'button', label: () => 'Save \n  recipe' });

    expect(registry.targets(['button'])[0]?.name).toBe('Save recipe');
  });

  it('stops at the limit and returns nothing for a limit of zero', () => {
    const registry = new ScreenRegistry();
    registry.register({ kind: 'button', label: () => 'A' });
    registry.register({ kind: 'button', label: () => 'B' });

    expect(registry.targets(['button'], 1)).toHaveLength(1);
    expect(registry.targets(['button'], 0)).toEqual([]);
  });

  it('only returns the kinds asked for', () => {
    const registry = new ScreenRegistry();
    registry.register({ kind: 'button', label: () => 'Save' });
    registry.register({ kind: 'link', label: () => 'Privacy' });

    expect(registry.targets(['link']).map((t) => t.name)).toEqual(['Privacy']);
  });
});
