import { Text } from 'react-native';
import type { TextProps } from 'react-native';
import { ScreenElementKind } from '@live-assistant/core';
import { useScreenElement } from '@live-assistant/react';
import { isHiddenFromAccessibility } from './is-hidden-from-accessibility';
import { textOfChildren } from './text-of-children';

/**
 * React Native's `Text`, readable by the assistant. A drop-in replacement.
 *
 * @remarks
 * - **No styling of its own**: swapping `Text` for it changes nothing on screen.
 * - **Its own words, and those of plain nested `Text`**; a nested
 *   `ReadableText` registers itself and is not read twice.
 */
export function ReadableText(props: TextProps) {
  useScreenElement(ScreenElementKind.Text, {
    label: textOfChildren(props.children, [ReadableText]),
    isHidden: isHiddenFromAccessibility(props),
  });
  return <Text {...props} />;
}
