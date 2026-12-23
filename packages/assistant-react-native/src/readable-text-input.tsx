import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { TextInput } from 'react-native';
import type { TextInputProps } from 'react-native';
import { ScreenElementKind } from '@live-assistant/core';
import { useScreenElement } from '@live-assistant/react';
import { isHiddenFromAccessibility } from './is-hidden-from-accessibility';

export interface ReadableTextInputProps extends TextInputProps {
  /**
   * Never read this field's value — for a password, a one-time code or a card
   * number whose `secureTextEntry` can be toggled off to show it. A field with
   * `secureTextEntry` on is already secret.
   */
  readonly isSecret?: boolean;
}

/**
 * React Native's `TextInput`, which the assistant can read and fill. A drop-in replacement.
 *
 * @remarks
 * - **Named as a screen reader names it**: `accessibilityLabel`, else the placeholder.
 * - **Filling it calls `onChangeText`**, the same path a keyboard takes, so a
 *   controlled field's state and validation run as if the user typed.
 * - **Secret fields are listed by name but never read or echoed.**
 * - **Uncontrolled fields work too**: their text is tracked from `defaultValue`
 *   and every change, and a fill is written to the native view as well.
 */
export const ReadableTextInput = forwardRef<TextInput, ReadableTextInputProps>(function ReadableTextInput(
  { isSecret = false, ...props },
  ref,
) {
  const field = useRef<TextInput>(null);
  useImperativeHandle(ref, () => field.current as TextInput);
  const [typed, setTyped] = useState(props.defaultValue ?? '');
  const onChangeText = (text: string): void => {
    setTyped(text);
    props.onChangeText?.(text);
  };
  useScreenElement(ScreenElementKind.Field, {
    label: props.accessibilityLabel ?? props.placeholder ?? '',
    value: props.value ?? typed,
    isSecret: isSecret || props.secureTextEntry === true,
    isEnabled: props.editable !== false,
    isHidden: isHiddenFromAccessibility(props),
    setValue: (text) => {
      // An uncontrolled field shows only what the native view holds.
      if (props.value === undefined) field.current?.setNativeProps({ text });
      onChangeText(text);
    },
  });
  return <TextInput {...props} ref={field} onChangeText={onChangeText} />;
});
