/**
 * The page pack on a phone: the same tool, answered from what the screen's
 * components registered instead of from a DOM.
 */
import { createPageTools } from '../../page/create-page-tools';
import { PageAction } from '../../page/page-action';
import { ScreenRegistry } from '../screen-registry';
import type { ScreenElement } from '../screen-element';
import { foldLabel } from '../fold-label';

const CALL = { id: '1', name: 'page', args: {} };

function setup() {
  const screen = new ScreenRegistry();
  const pressed: string[] = [];
  const typed: Record<string, string> = {};
  const scrolled: string[] = [];
  const add = (element: ScreenElement): (() => void) => screen.register(element);
  const tool = createPageTools({ screen, router: { go: jest.fn(), back: jest.fn(), current: () => '/settings' } })[0];
  if (tool === undefined) throw new Error('the page tool was not offered');
  const run = (args: Record<string, unknown>) => tool.run(args, CALL);
  return { screen, add, run, pressed, typed, scrolled };
}

describe('the page pack on a screen registry', () => {
  it('reads texts and field contents in order, never a secret, and says where it is', async () => {
    const { add, run } = setup();
    add({ kind: 'text', label: () => 'Account' });
    add({ kind: 'field', label: () => 'Email', value: () => 'ada@example.com' });
    add({ kind: 'field', label: () => 'Password', value: () => 'hunter2', isSecret: () => true });
    add({ kind: 'text', label: () => 'Account' });

    const answer = await run({ action: PageAction.Read });

    expect(answer).toEqual({ ok: true, url: '/settings', title: undefined, text: 'Account\nEmail: ada@example.com\nPassword\nAccount' });
    expect(JSON.stringify(answer)).not.toContain('hunter2');
  });

  it('leaves out a screen behind the one in front, and an element that unmounted', async () => {
    const { add, run } = setup();
    add({ kind: 'text', label: () => 'Behind', isVisible: () => false });
    const gone = add({ kind: 'text', label: () => 'Gone' });
    add({ kind: 'text', label: () => 'In front' });
    gone();

    expect(await run({ action: PageAction.Read })).toMatchObject({ text: 'In front' });
  });

  it('lists links, buttons and fields by the name a person would say, without disabled ones', async () => {
    const { add, run } = setup();
    add({ kind: 'link', label: () => 'Privacy' });
    add({ kind: 'button', label: () => 'Save' });
    add({ kind: 'button', label: () => 'Delete', isEnabled: () => false });
    add({ kind: 'field', label: () => 'Name' });

    expect(await run({ action: PageAction.List })).toMatchObject({ links: ['Privacy'], buttons: ['Save'], fields: ['Name'] });
  });

  it('presses a button named the way speech-to-text spells it, accents and case aside', async () => {
    const { add, run, pressed } = setup();
    add({ kind: 'button', label: () => 'Kayıt ol', press: () => pressed.push('kayit') });
    add({ kind: 'button', label: () => 'Café', press: () => pressed.push('cafe') });

    expect(await run({ action: PageAction.Press, target: 'kayit ol' })).toMatchObject({ ok: true, pressed: 'Kayıt ol' });
    await run({ action: PageAction.Press, target: 'CAFE' });
    expect(pressed).toEqual(['kayit', 'cafe']);
  });

  it('answers a miss with the names that are there, so the model picks one instead of guessing again', async () => {
    const { add, run } = setup();
    add({ kind: 'button', label: () => 'Save' });

    expect(await run({ action: PageAction.Press, target: 'Publish' })).toEqual({ ok: false, error: 'no_match', buttons: ['Save'] });
  });

  it('types into a field, and does not echo what went into a secret one', async () => {
    const { add, run, typed } = setup();
    add({ kind: 'field', label: () => 'Search', setValue: (value) => (typed.search = value) });
    add({ kind: 'field', label: () => 'Code', isSecret: () => true, setValue: (value) => (typed.code = value) });

    expect(await run({ action: PageAction.Type, target: 'search', value: 'soup' })).toEqual({ ok: true, field: 'Search', value: 'soup' });
    expect(await run({ action: PageAction.Type, target: 'code', value: '123456' })).toEqual({ ok: true, field: 'Code' });
    expect(typed).toEqual({ search: 'soup', code: '123456' });
  });

  it('follows a registered link first, and falls back to the router for a path', async () => {
    const { add, run, pressed } = setup();
    add({ kind: 'link', label: () => 'Privacy', press: () => pressed.push('privacy') });

    expect(await run({ action: PageAction.Navigate, target: 'privacy' })).toMatchObject({ ok: true, followed: 'Privacy' });
    expect(await run({ action: PageAction.Navigate, target: '/notes' })).toMatchObject({ ok: true, followed: '/notes' });
    expect(pressed).toEqual(['privacy']);
  });

  it('scrolls the visible scroller', async () => {
    const { add, run, scrolled } = setup();
    add({ kind: 'scroller', label: () => 'Feed', scroll: (way) => scrolled.push(way) });

    expect(await run({ action: PageAction.Scroll, value: 'top' })).toEqual({ ok: true, scrolled: 'top' });
    await run({ action: PageAction.Scroll });
    expect(scrolled).toEqual(['top', 'down']);
  });

  it('survives an element whose getter throws', async () => {
    const { add, run } = setup();
    add({ kind: 'text', label: () => { throw new Error('unmounted mid-read'); } });
    add({ kind: 'text', label: () => 'Still here' });

    expect(await run({ action: PageAction.Read })).toMatchObject({ ok: true, text: 'Still here' });
  });
});

describe('foldLabel', () => {
  it.each([
    ['  Kayıt   Ol ', 'kayit ol'],
    ['İSTANBUL', 'istanbul'],
    ['Café crème', 'cafe creme'],
    ['Straße', 'straße'],
  ])('folds %p to %p', (label, folded) => expect(foldLabel(label)).toBe(folded));
});
