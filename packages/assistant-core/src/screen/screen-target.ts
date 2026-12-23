import type { ScreenElement } from './screen-element';

/** A visible element with its label already read. */
export interface ScreenTarget {
  readonly name: string;
  readonly element: ScreenElement;
}
