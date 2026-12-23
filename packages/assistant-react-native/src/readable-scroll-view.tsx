import { forwardRef, useImperativeHandle, useRef } from 'react';
import { ScrollView } from 'react-native';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollViewProps } from 'react-native';
import { ScreenElementKind } from '@live-assistant/core';
import { useScreenElement } from '@live-assistant/react';

/** The share of a screen one "scroll down" moves: a little overlap keeps the reader's place. */
const PAGE_SHARE = 0.9;

/**
 * React Native's `ScrollView`, which the assistant can scroll. A drop-in replacement.
 *
 * @remarks
 * - **`up`, `down`, `top`, `bottom`**: a page at a time, or to an end.
 * - **Named by `accessibilityLabel`**, so a screen with two scrollers can be
 *   told apart; unnamed, it is still the one "scroll down" moves.
 */
export const ReadableScrollView = forwardRef<ScrollView, ScrollViewProps>(function ReadableScrollView(props, ref) {
  const view = useRef<ScrollView>(null);
  const offset = useRef(0);
  const height = useRef(0);
  useImperativeHandle(ref, () => view.current as ScrollView);

  useScreenElement(ScreenElementKind.Scroller, {
    label: props.accessibilityLabel ?? 'page',
    scroll: (way) => {
      if (way === 'top') view.current?.scrollTo({ y: 0 });
      else if (way === 'bottom') view.current?.scrollToEnd();
      else view.current?.scrollTo({ y: Math.max(0, offset.current + (way === 'up' ? -1 : 1) * height.current * PAGE_SHARE) });
    },
  });

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>): void => {
    offset.current = event.nativeEvent.contentOffset.y;
    props.onScroll?.(event);
  };
  const onLayout = (event: LayoutChangeEvent): void => {
    height.current = event.nativeEvent.layout.height;
    props.onLayout?.(event);
  };
  return <ScrollView scrollEventThrottle={16} {...props} ref={view} onScroll={onScroll} onLayout={onLayout} />;
});
