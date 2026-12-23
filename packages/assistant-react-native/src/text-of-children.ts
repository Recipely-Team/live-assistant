import { Children, isValidElement } from 'react';
import type { ElementType, ReactNode } from 'react';

const MAX_DEPTH = 6;

/**
 * The words in a React tree, as a person would read them.
 *
 * @remarks
 * - **Elements of the `skip` types are left out**: they register themselves,
 *   and reading them here too would say their words twice.
 * - **Depth is bounded** — a label is a few nested spans, never a screen.
 */
export function textOfChildren(children: ReactNode, skip: readonly ElementType[] = [], depth = 0): string {
  const parts: string[] = [];
  Children.forEach(children, (child) => {
    if (typeof child === 'string' || typeof child === 'number') parts.push(String(child));
    else if (depth < MAX_DEPTH && isValidElement<{ children?: ReactNode }>(child) && !skip.includes(child.type as ElementType)) {
      parts.push(textOfChildren(child.props.children, skip, depth + 1));
    }
  });
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}
