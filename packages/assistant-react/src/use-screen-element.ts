import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ScreenElementKindType } from '@live-assistant/core';
import { ScreenRegistryContext } from './screen-registry-context';
import { ScreenScopeContext } from './screen-scope-context';

/** What a component reports about itself; read fresh whenever the assistant asks. */
export interface ScreenElementView {
  readonly label: string;
  readonly isEnabled?: boolean;
  readonly isHidden?: boolean;
  readonly value?: string;
  readonly isSecret?: boolean;
  readonly press?: () => void;
  readonly setValue?: (value: string) => void;
  readonly scroll?: (way: string) => void;
}

/** Render order across the app: React renders parents first, top to bottom, which is reading order. */
let rendered = 0;
const nextOrder = (): number => (rendered += 1);

/**
 * Puts the calling component on the assistant's view of the screen while it is mounted.
 *
 * @remarks
 * - **Registers once per mount.** The latest `view` is read when the assistant
 *   asks, so labels and values are never stale and a render costs nothing.
 * - **Hidden from accessibility is hidden from the assistant**: pass
 *   `isHidden` from `accessibilityElementsHidden` / `importantForAccessibility`.
 *   The assistant reads what a screen reader would.
 * - **Read in the order it first rendered**, not the order its effect ran:
 *   effects run child-first, which read a label's nested words before it.
 * - **Only while its screen is in front**, when the screen is wrapped in an
 *   `AssistantScreenScope`.
 */
export function useScreenElement(kind: ScreenElementKindType, view: ScreenElementView): void {
  const registry = useContext(ScreenRegistryContext);
  const isInFront = useContext(ScreenScopeContext);
  const [order] = useState(nextOrder);
  const latest = useRef(view);
  useLayoutEffect(() => {
    latest.current = view;
  });

  useEffect(
    () =>
      registry.register({
        kind,
        order,
        label: () => latest.current.label,
        isVisible: () => latest.current.isHidden !== true && isInFront(),
        isEnabled: () => latest.current.isEnabled ?? true,
        value: () => latest.current.value ?? '',
        isSecret: () => latest.current.isSecret === true,
        press: () => latest.current.press?.(),
        setValue: (value) => latest.current.setValue?.(value),
        scroll: (way) => latest.current.scroll?.(way),
      }),
    [registry, isInFront, kind, order],
  );
}
