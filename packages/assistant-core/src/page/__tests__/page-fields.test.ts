import type { PageElement } from '../page-element';
import { setFieldValue } from '../page-fields';

const fieldWith = (events: string[], extras: Partial<PageElement> = {}): PageElement => ({
  tagName: 'INPUT',
  getAttribute: () => null,
  click: () => undefined,
  dispatchEvent: (event) => {
    events.push((event as { type: string }).type);
    return true;
  },
  ...extras,
});

describe('setFieldValue', () => {
  it('assigns the value directly when the element has no prototype setter', () => {
    const events: string[] = [];
    const field = fieldWith(events);

    setFieldValue(field, 'lentils');

    expect(field.value).toBe('lentils');
    expect(events).toEqual(['input', 'change']);
  });

  it('assigns the value directly when the element has no prototype at all', () => {
    const events: string[] = [];
    const field = Object.assign(Object.create(null) as PageElement, fieldWith(events));

    setFieldValue(field, 'rice');

    expect(field.value).toBe('rice');
  });

  it('calls the prototype setter, so a framework tracking the value sees the change', () => {
    const events: string[] = [];
    const written: string[] = [];
    const prototype = {};
    Object.defineProperty(prototype, 'value', { set: (value: string) => written.push(value) });
    const field = Object.assign(Object.create(prototype) as PageElement, fieldWith(events));

    setFieldValue(field, 'çorba');

    expect(written).toEqual(['çorba']);
    expect(Object.prototype.hasOwnProperty.call(field, 'value')).toBe(false);
  });

  it('dispatches bubbling input and change events, in that order', () => {
    const seen: { type: string; bubbles: boolean }[] = [];
    const field = fieldWith([], {
      dispatchEvent: (event) => {
        seen.push(event as { type: string; bubbles: boolean });
        return true;
      },
    });

    setFieldValue(field, 'x');

    expect(seen.map((e) => e.type)).toEqual(['input', 'change']);
    expect(seen.every((e) => e.bubbles === true)).toBe(true);
  });

  describe('in a runtime without an Event constructor', () => {
    const runtime = globalThis as unknown as { Event?: unknown };
    const saved = runtime.Event;

    beforeEach(() => {
      runtime.Event = undefined;
    });

    afterEach(() => {
      runtime.Event = saved;
    });

    it('dispatches plain bubbling event objects', () => {
      const seen: unknown[] = [];
      const field = fieldWith([], {
        dispatchEvent: (event) => {
          seen.push(event);
          return true;
        },
      });

      setFieldValue(field, 'x');

      expect(seen).toEqual([
        { type: 'input', bubbles: true },
        { type: 'change', bubbles: true },
      ]);
    });
  });
});
