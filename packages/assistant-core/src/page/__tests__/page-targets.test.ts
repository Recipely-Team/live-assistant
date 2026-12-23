import type { PageDocument } from '../page-document';
import type { PageElement } from '../page-element';
import { accessibleName, findTargets, matchTarget, within } from '../page-targets';

const el = (extras: Partial<PageElement> = {}, attributes: Record<string, string> = {}): PageElement => ({
  tagName: 'A',
  getAttribute: (name) => attributes[name] ?? null,
  click: () => undefined,
  dispatchEvent: () => true,
  ...extras,
});

describe('accessibleName', () => {
  it('prefers aria-label over everything else', () => {
    const element = el({ innerText: 'Visible', labels: [{ textContent: 'Label' }] }, { 'aria-label': 'Aria' });

    expect(accessibleName(element)).toBe('Aria');
  });

  it('uses the associated label text before the element text', () => {
    expect(accessibleName(el({ innerText: 'Visible', labels: [{ textContent: 'Email' }] }))).toBe('Email');
  });

  it('uses the visible text, then the text content', () => {
    expect(accessibleName(el({ innerText: 'Visible', textContent: 'Raw' }))).toBe('Visible');
    expect(accessibleName(el({ textContent: 'Raw' }))).toBe('Raw');
  });

  it('falls through placeholder, title and name', () => {
    expect(accessibleName(el({}, { placeholder: 'Search', title: 'T', name: 'N' }))).toBe('Search');
    expect(accessibleName(el({}, { title: 'T', name: 'N' }))).toBe('T');
    expect(accessibleName(el({}, { name: 'N' }))).toBe('N');
  });

  it('is empty for an element that says nothing', () => {
    expect(accessibleName(el({ labels: null, textContent: null }))).toBe('');
    expect(accessibleName(el({ labels: [] }))).toBe('');
  });

  it('collapses whitespace and trims', () => {
    expect(accessibleName(el({ innerText: '  Save \n  recipe  ' }))).toBe('Save recipe');
  });
});

describe('within', () => {
  it('leaves the selectors alone without a root', () => {
    expect(within('a, button', undefined)).toBe('a, button');
  });

  it('confines every comma-separated part to the root', () => {
    expect(within('a[href],  button', 'main')).toBe('main a[href], main button');
  });
});

describe('findTargets', () => {
  const documentOf = (found: (PageElement | undefined)[]): PageDocument => ({
    querySelector: () => null,
    querySelectorAll: () => found as PageElement[],
  });

  it('returns named elements in document order', () => {
    const found = [el({ textContent: 'One' }), el({ textContent: 'Two' })];

    expect(findTargets(documentOf(found), 'a', undefined, 10).map((t) => t.name)).toEqual(['One', 'Two']);
  });

  it('skips disabled, nameless, repeated and missing elements', () => {
    const repeated = el({ textContent: 'Again' });
    const found = [
      el({ textContent: 'Off', disabled: true }),
      el({ textContent: '   ' }),
      repeated,
      repeated,
      undefined,
      el({ textContent: 'Ok', disabled: false }),
    ];

    expect(findTargets(documentOf(found), 'a', undefined, 10).map((t) => t.name)).toEqual(['Again', 'Ok']);
  });

  it('stops at the limit', () => {
    const found = [el({ textContent: 'A' }), el({ textContent: 'B' }), el({ textContent: 'C' })];

    expect(findTargets(documentOf(found), 'a', undefined, 2)).toHaveLength(2);
  });

  it('asks the document for the selectors confined to the root', () => {
    const asked: string[] = [];
    const document: PageDocument = {
      querySelector: () => null,
      querySelectorAll: (selectors) => {
        asked.push(selectors);
        return [];
      },
    };

    findTargets(document, 'a, button', 'main', 5);

    expect(asked).toEqual(['main a, main button']);
  });
});

describe('matchTarget', () => {
  const targets = [{ name: 'Save recipe' }, { name: 'Save' }, { name: 'Settings page' }, { name: 'Add' }];

  it('prefers an exact name over a longer one that starts with it', () => {
    expect(matchTarget(targets, 'save')).toEqual({ name: 'Save' });
  });

  it('matches a prefix', () => {
    expect(matchTarget(targets, 'sett')).toEqual({ name: 'Settings page' });
  });

  it('matches a name containing the words', () => {
    expect(matchTarget([{ name: 'My shopping list' }], 'shopping')).toEqual({ name: 'My shopping list' });
  });

  it('matches when the spoken phrase contains the name', () => {
    expect(matchTarget(targets, 'press the add button')).toEqual({ name: 'Add' });
  });

  it('matches regardless of Turkish case and accents', () => {
    expect(matchTarget([{ name: 'Çorba Tarifi' }], 'çorba')).toEqual({ name: 'Çorba Tarifi' });
  });

  it('finds nothing for an unrelated name or an empty request', () => {
    expect(matchTarget(targets, 'delete account')).toBeUndefined();
    expect(matchTarget(targets, '   ')).toBeUndefined();
    expect(matchTarget([], 'save')).toBeUndefined();
  });
});
