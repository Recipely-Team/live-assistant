import { useContext, useLayoutEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import { ScreenScopeContext } from './screen-scope-context';

export interface AssistantScreenScopeProps {
  /** Asked at the moment the assistant reads, so pass the function, not its result. */
  readonly isFocused: () => boolean;
  readonly children?: ReactNode;
}

/**
 * Marks a screen, so that what it registers is only read while it is in front.
 *
 * ```tsx
 * const navigation = useNavigation();
 * <AssistantScreenScope isFocused={navigation.isFocused}>…</AssistantScreenScope>
 * ```
 *
 * @remarks
 * - **Why it exists.** A stack navigator keeps the screens underneath mounted.
 *   Without a scope their text is read and their buttons are pressed as if
 *   they were on top — the assistant answering about a page the user left.
 * - **Router-neutral.** Any function works: React Navigation's `isFocused`, a
 *   tab index compared with this tab's, a modal's `visible`.
 * - **Scopes nest**: a tab inside a stack is in front only when both are.
 */
export function AssistantScreenScope({ isFocused, children }: AssistantScreenScopeProps) {
  const parent = useContext(ScreenScopeContext);
  const latest = useRef(isFocused);
  useLayoutEffect(() => {
    latest.current = isFocused;
  });
  const scope = useMemo(() => () => parent() && latest.current(), [parent]);
  return <ScreenScopeContext.Provider value={scope}>{children}</ScreenScopeContext.Provider>;
}

