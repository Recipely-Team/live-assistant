/**
 * The page pack's failure and edge paths: what the model is told when a call
 * cannot be done, which is the only thing standing between it and a stalled
 * live session.
 */
import { createPageTools } from '../create-page-tools';
import { PageAction } from '../page-action';
import type { PageDocument } from '../page-document';
import type { PageElement } from '../page-element';
import type { PageWindow } from '../page-window';

const LINKS = 'a[href]';
const BUTTONS = 'button, [role="button"], input[type="submit"], input[type="button"]';
const FIELDS = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select';

const element = (name: string, clicked: string[] = []): PageElement => ({
  tagName: 'A',
  textContent: name,
  getAttribute: () => null,
  click: () => clicked.push(name),
  dispatchEvent: () => true,
});

const page = (bySelector: Record<string, PageElement[]> = {}): PageDocument => ({
  title: 'Example',
  querySelector: () => null,
  querySelectorAll: (selectors) => bySelector[selectors] ?? [],
});

const call = { id: '1', name: 'page', args: {} };

const only = <T,>(tools: readonly T[]): T => {
  expect(tools).toHaveLength(1);
  return tools[0] as T;
};

describe('page tools: back', () => {
  it('answers no_history when the window has none and there is no router', async () => {
    const tool = only(createPageTools({ document: page(), window: {} }));

    expect(await tool.run({ action: PageAction.Back }, call)).toEqual({ ok: false, error: 'no_history' });
  });

  it('answers no_history when there is no window at all', async () => {
    const tool = only(createPageTools({ document: page(), window: {} as PageWindow }));

    expect(await tool.run({ action: PageAction.Back }, call)).toMatchObject({ ok: false, error: 'no_history' });
  });

  it('names where the router says the user is after going back', async () => {
    const router = { go: jest.fn(), back: jest.fn(), current: () => '/home' };
    const tool = only(createPageTools({ document: page(), window: {}, router }));

    expect(await tool.run({ action: PageAction.Back }, call)).toMatchObject({ ok: true, url: '/home', title: 'Example' });
  });

  it('is not offered, and no tool exists, when there is neither a document nor a router', () => {
    expect(createPageTools({ actions: [PageAction.Back] })).toEqual([]);
  });
});

describe('page tools: navigate', () => {
  it('asks for a target when none was given', async () => {
    const tool = only(createPageTools({ document: page(), window: {} }));

    expect(await tool.run({ action: PageAction.Navigate }, call)).toEqual({ ok: false, error: 'missing_target' });
  });

  it('ignores a target that is not a string', async () => {
    const tool = only(createPageTools({ document: page(), window: {} }));

    expect(await tool.run({ action: PageAction.Navigate, target: 7 }, call)).toEqual({ ok: false, error: 'missing_target' });
  });

  it('hands an unmatched path to the router when there is one', async () => {
    const router = { go: jest.fn(), back: jest.fn() };
    const tool = only(createPageTools({ document: page({ [LINKS]: [element('Notes')] }), window: {}, router }));

    const answer = await tool.run({ action: PageAction.Navigate, target: '/settings' }, call);

    expect(router.go).toHaveBeenCalledWith('/settings');
    expect(answer).toMatchObject({ ok: true, followed: '/settings' });
  });

  it.each(['/settings', 'https://example.com/a', '//cdn.example.com/x'])('assigns the location for the path %s when nothing else can follow it', async (path) => {
    const assign = jest.fn();
    const tool = only(createPageTools({ document: page(), window: { location: { assign } } }));

    const answer = await tool.run({ action: PageAction.Navigate, target: path }, call);

    expect(assign).toHaveBeenCalledWith(path);
    expect(answer).toEqual({ ok: true, followed: path });
  });

  it('answers no_page for a path when the window cannot assign a location', async () => {
    const tool = only(createPageTools({ document: page(), window: { location: { href: 'x' } } }));

    expect(await tool.run({ action: PageAction.Navigate, target: '/settings' }, call)).toEqual({ ok: false, error: 'no_page' });
  });

  it('answers no_match with the links that exist for a plain name nothing matches', async () => {
    const tool = only(createPageTools({ document: page({ [LINKS]: [element('Notes'), element('Settings')] }), window: {} }));

    expect(await tool.run({ action: PageAction.Navigate, target: 'billing' }, call)).toEqual({
      ok: false,
      error: 'no_match',
      links: ['Notes', 'Settings'],
    });
  });
});

describe('page tools: press', () => {
  it('asks for a target when none was given', async () => {
    const tool = only(createPageTools({ document: page(), window: {} }));

    expect(await tool.run({ action: PageAction.Press }, call)).toEqual({ ok: false, error: 'missing_target' });
  });

  it('answers no_match with the buttons and links that are there', async () => {
    const document = page({ [BUTTONS]: [element('Save')], [LINKS]: [element('Notes')] });
    const tool = only(createPageTools({ document, window: {} }));

    expect(await tool.run({ action: PageAction.Press, target: 'delete' }, call)).toEqual({
      ok: false,
      error: 'no_match',
      buttons: ['Save', 'Notes'],
    });
  });

  it('presses a link when no button matches', async () => {
    const clicked: string[] = [];
    const document = page({ [BUTTONS]: [], [LINKS]: [element('Notes', clicked)] });
    const tool = only(createPageTools({ document, window: {} }));

    const answer = await tool.run({ action: PageAction.Press, target: 'notes' }, call);

    expect(clicked).toEqual(['Notes']);
    expect(answer).toMatchObject({ ok: true, pressed: 'Notes' });
  });
});

describe('page tools: type', () => {
  const field = (): PageElement => ({ ...element('Search'), tagName: 'INPUT' });

  it('asks for a target before a value', async () => {
    const tool = only(createPageTools({ document: page(), window: {} }));

    expect(await tool.run({ action: PageAction.Type, value: 'x' }, call)).toEqual({ ok: false, error: 'missing_target' });
  });

  it('asks for a value when only the field was named', async () => {
    const tool = only(createPageTools({ document: page(), window: {} }));

    expect(await tool.run({ action: PageAction.Type, target: 'search' }, call)).toEqual({ ok: false, error: 'missing_value' });
  });

  it('answers no_match with the fields that exist', async () => {
    const tool = only(createPageTools({ document: page({ [FIELDS]: [field()] }), window: {} }));

    expect(await tool.run({ action: PageAction.Type, target: 'email', value: 'a' }, call)).toEqual({
      ok: false,
      error: 'no_match',
      fields: ['Search'],
    });
  });

  it('types Turkish text into the matching field', async () => {
    const target = field();
    const tool = only(createPageTools({ document: page({ [FIELDS]: [target] }), window: {} }));

    const answer = await tool.run({ action: PageAction.Type, target: 'search', value: 'çorba' }, call);

    expect(answer).toMatchObject({ ok: true, field: 'Search', value: 'çorba' });
    expect(target.value).toBe('çorba');
  });
});

describe('page tools: scroll', () => {
  const win = (over: Partial<PageWindow> = {}): PageWindow => ({
    innerHeight: 1000,
    scrollY: 40,
    scrollTo: jest.fn(),
    scrollBy: jest.fn(),
    ...over,
  });

  it('scrolls up by 90 percent of the viewport', async () => {
    const window = win();
    const tool = only(createPageTools({ document: page(), window }));

    await tool.run({ action: PageAction.Scroll, value: 'up' }, call);

    expect(window.scrollBy).toHaveBeenCalledWith(0, -900);
  });

  it('scrolls down when no direction was given, and reports where it ended', async () => {
    const window = win();
    const tool = only(createPageTools({ document: page(), window }));

    const answer = await tool.run({ action: PageAction.Scroll }, call);

    expect(window.scrollBy).toHaveBeenCalledWith(0, 900);
    expect(answer).toEqual({ ok: true, scrolled: 'down', y: 40 });
  });

  it('scrolls to the very bottom', async () => {
    const window = win();
    const tool = only(createPageTools({ document: page(), window }));

    await tool.run({ action: PageAction.Scroll, value: 'bottom' }, call);

    expect(window.scrollTo).toHaveBeenCalledWith(0, 1_000_000);
  });

  it('answers a window that cannot scroll without throwing', async () => {
    const tool = only(createPageTools({ document: page(), window: {} }));

    await expect(tool.run({ action: PageAction.Scroll, value: 'top' }, call)).resolves.toMatchObject({ ok: true, scrolled: 'top' });
  });
});

describe('page tools: reading and limits', () => {
  it('lists names capped at maxTargets', async () => {
    const links = ['A', 'B', 'C'].map((name) => element(name));
    const tool = only(createPageTools({ document: page({ [LINKS]: links }), window: {}, maxTargets: 2 }));

    expect(await tool.run({ action: PageAction.List }, call)).toMatchObject({ links: ['A', 'B'] });
  });

  it('cuts what it reads at maxCharacters', async () => {
    const document: PageDocument = {
      querySelector: () => ({ ...element('root'), innerText: 'abcdefghij' }),
      querySelectorAll: () => [],
    };
    const tool = only(createPageTools({ document, window: {}, maxCharacters: 3 }));

    expect(await tool.run({ action: PageAction.Read }, call)).toMatchObject({ text: 'abc…' });
  });

  it('refuses an action it was never given, naming those it has', async () => {
    const tool = only(createPageTools({ document: page(), window: {}, actions: [PageAction.Read, PageAction.List] }));

    expect(await tool.run({ action: 'delete' }, call)).toEqual({ ok: false, error: 'unknown_action', actions: ['read', 'list'] });
  });
});
