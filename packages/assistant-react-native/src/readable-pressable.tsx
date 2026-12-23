import { forwardRef } from 'react';
import { Pressable } from 'react-native';
import type { GestureResponderEvent, PressableProps, View } from 'react-native';
import { ScreenElementKind } from '@live-assistant/core';
import { useScreenElement } from '@live-assistant/react';
import { isHiddenFromAccessibility } from './is-hidden-from-accessibility';
import { textOfChildren } from './text-of-children';

/** What `onPress` receives when the assistant presses: an event with nothing in it, as an accessibility action gives. */
const ASSISTANT_PRESS = { nativeEvent: {} } as unknown as GestureResponderEvent;

/**
 * React Native's `Pressable`, which the assistant can press. A drop-in replacement.
 *
 * @remarks
 * - **Named as a screen reader names it**: `accessibilityLabel`, else the text
 *   inside it. An icon-only button needs a label for both readers.
 * - **A link when its role says so** (`accessibilityRole="link"`), a button otherwise.
 * - **Disabled is not offered**, so "press Save" on a disabled Save is answered
 *   with what can be pressed instead of doing nothing.
 */
export const ReadablePressable = forwardRef<View, PressableProps>(function ReadablePressable(props, ref) {
  useScreenElement(props.accessibilityRole === 'link' ? ScreenElementKind.Link : ScreenElementKind.Button, {
    label: props.accessibilityLabel ?? (typeof props.children === 'function' ? '' : textOfChildren(props.children)),
    isEnabled: props.disabled !== true,
    isHidden: isHiddenFromAccessibility(props),
    press: () => props.onPress?.(ASSISTANT_PRESS),
  });
  return <Pressable {...props} ref={ref} />;
});
