/**
 * What a registered element is, which decides what the assistant may do with it.
 *
 * @remarks
 * - **`text`** is read aloud; **`button`** and **`link`** are pressed;
 *   **`field`** is read and typed into; **`scroller`** is scrolled.
 * - **Links and buttons are kept apart** because the model is told which is
 *   which: "open Settings" and "press Save" are different requests.
 */
export const ScreenElementKind = {
  Text: 'text',
  Button: 'button',
  Link: 'link',
  Field: 'field',
  Scroller: 'scroller',
} as const;

export type ScreenElementKindType = (typeof ScreenElementKind)[keyof typeof ScreenElementKind];
