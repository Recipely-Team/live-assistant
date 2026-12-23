import type { PageDocument } from '../page-document';
import type { PageElement } from '../page-element';
import { readText } from '../page-text';

const root = (extras: Partial<PageElement>): PageElement => ({
  tagName: 'BODY',
  getAttribute: () => null,
  click: () => undefined,
  dispatchEvent: () => true,
  ...extras,
});

const documentOf = (element: PageElement | null, asked: string[] = []): PageDocument => ({
  querySelector: (selectors) => {
    asked.push(selectors);
    return element;
  },
  querySelectorAll: () => [],
});

describe('readText', () => {
  it('prefers the visible text over the raw text content', () => {
    const document = documentOf(root({ innerText: 'Visible', textContent: 'Visible hidden script()' }));

    expect(readText(document, undefined, 100)).toBe('Visible');
  });

  it('falls back to the text content where the environment has no innerText', () => {
    expect(readText(documentOf(root({ textContent: 'Only content' })), undefined, 100)).toBe('Only content');
  });

  it('reads an empty string when the element has no text at all', () => {
    expect(readText(documentOf(root({ textContent: null })), undefined, 100)).toBe('');
  });

  it('reads an empty string when the root matches nothing', () => {
    expect(readText(documentOf(null), '#missing', 100)).toBe('');
  });

  it('reads the whole body when no root is given, and the root when one is', () => {
    const asked: string[] = [];
    const document = documentOf(root({ innerText: 'x' }), asked);

    readText(document, undefined, 100);
    readText(document, 'main', 100);

    expect(asked).toEqual(['body', 'main']);
  });

  it('collapses runs of spaces and tabs and long blank stretches', () => {
    const document = documentOf(root({ innerText: '  Soup \t\t recipe\n\n\n\n\nStep   one  ' }));

    expect(readText(document, undefined, 100)).toBe('Soup recipe\n\nStep one');
  });

  it('keeps Turkish text intact', () => {
    expect(readText(documentOf(root({ innerText: 'Çorba şöyle yapılır' })), undefined, 100)).toBe('Çorba şöyle yapılır');
  });

  it('cuts a long page at the cap and marks the cut', () => {
    expect(readText(documentOf(root({ innerText: 'abcdefghij' })), undefined, 4)).toBe('abcd…');
  });

  it('leaves a page exactly at the cap whole', () => {
    expect(readText(documentOf(root({ innerText: 'abcd' })), undefined, 4)).toBe('abcd');
  });
});
