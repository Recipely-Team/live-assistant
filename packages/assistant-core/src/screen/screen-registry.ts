import type { ScreenElement } from './screen-element';
import type { ScreenElementKindType } from './screen-element-kind';
import type { ScreenTarget } from './screen-target';

/**
 * Everything currently on screen that the assistant may read or act on — the
 * native counterpart of the browser's document.
 *
 * @remarks
 * - **Elements register themselves**, normally through `useScreenElement` or a
 *   `Readable*` component, and unregister when they unmount. There is no route
 *   table to keep in step with the app.
 * - **Reading order is `order`, then registration.** React runs effects
 *   child-first, so registration alone would read a label's nested words
 *   before the label; `useScreenElement` passes its render order instead.
 * - **A throwing element is skipped, not fatal.** One broken getter must not
 *   take the whole reading with it.
 * - **Framework-free**: React, React Native or anything else can feed it.
 */
export class ScreenRegistry {
  private readonly elements = new Set<ScreenElement>();

  /** Adds an element; the returned function removes it again. */
  register(element: ScreenElement): () => void {
    this.elements.add(element);
    return () => {
      this.elements.delete(element);
    };
  }

  /** Whether anything at all has registered — an app that never uses it is not a phone screen. */
  get isEmpty(): boolean {
    return this.elements.size === 0;
  }

  /** The visible, enabled elements of the given kinds, named, without repeats. */
  targets(kinds: readonly ScreenElementKindType[], limit = Number.POSITIVE_INFINITY): ScreenTarget[] {
    const found: ScreenTarget[] = [];
    const names = new Set<string>();
    for (const element of this.ordered()) {
      if (found.length >= limit) break;
      if (!kinds.includes(element.kind) || !this.isShown(element) || !safely(() => element.isEnabled?.() ?? true, false)) continue;
      const name = safely(() => element.label().replace(/\s+/g, ' ').trim(), '');
      if (name.length === 0 || names.has(name)) continue;
      names.add(name);
      found.push({ name, element });
    }
    return found;
  }

  /** What the screen says, in order: texts and field contents, secrets left out. */
  read(maxCharacters: number): string {
    const parts: string[] = [];
    let used = 0;
    for (const element of this.ordered()) {
      if (!this.isShown(element)) continue;
      const part = this.spoken(element);
      if (part.length === 0 || parts[parts.length - 1] === part) continue;
      if (used + part.length > maxCharacters) {
        parts.push('…');
        break;
      }
      parts.push(part);
      used += part.length;
    }
    return parts.join('\n');
  }

  private ordered(): ScreenElement[] {
    return [...this.elements].sort((a, b) => (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY));
  }

  private spoken(element: ScreenElement): string {
    if (element.kind === 'text') return safely(() => element.label().trim(), '');
    if (element.kind !== 'field') return '';
    const name = safely(() => element.label().trim(), '');
    if (safely(() => element.isSecret?.() ?? false, true)) return name;
    const value = safely(() => element.value?.().trim() ?? '', '');
    return value.length === 0 ? name : `${name}: ${value}`;
  }

  private isShown(element: ScreenElement): boolean {
    return safely(() => element.isVisible?.() ?? true, false);
  }
}

function safely<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}
