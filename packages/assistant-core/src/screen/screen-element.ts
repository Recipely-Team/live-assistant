import type { ScreenElementKindType } from './screen-element-kind';

/**
 * One thing on the screen, as the assistant sees it.
 *
 * @remarks
 * - **Every member is a function, read at the moment of the call.** A label,
 *   a value or a disabled state that changed since registration is still
 *   right, and nothing re-registers on a render.
 * - **`isVisible`** is how a screen behind another one (a stack navigator keeps
 *   it mounted) stays out of the reading. Omitted, the element is visible.
 * - **`isSecret`** keeps a field's value out of every answer — a password, a
 *   one-time code, a card number. Its name is still listed so it can be filled.
 */
export interface ScreenElement {
  readonly kind: ScreenElementKindType;
  /**
   * Where it sits in reading order; lower is read first. Without one, the
   * order of registration. `useScreenElement` sets it from render order.
   */
  readonly order?: number;
  /** What a person would call it: the text shown, or its accessibility label. */
  label(): string;
  isVisible?(): boolean;
  isEnabled?(): boolean;
  /** For a field: its current text. */
  value?(): string;
  isSecret?(): boolean;
  /** For a button or a link. */
  press?(): void;
  /** For a field. */
  setValue?(value: string): void;
  /** For a scroller: `up`, `down`, `top` or `bottom`. */
  scroll?(way: string): void;
}
