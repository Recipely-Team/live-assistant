/** The two React Native props that hide something from a screen reader — and so from the assistant. */
export function isHiddenFromAccessibility(props: {
  readonly accessibilityElementsHidden?: boolean | undefined;
  readonly importantForAccessibility?: string | undefined;
}): boolean {
  return props.accessibilityElementsHidden === true || props.importantForAccessibility === 'no-hide-descendants';
}
