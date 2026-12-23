/**
 * The fractions of `theme.spacing` the widget uses for tighter gaps.
 *
 * @remarks
 * - **One scale**: every padding and margin is the theme's spacing or one of
 *   these parts of it, so a host that changes `spacing` rescales the whole widget.
 */
export const SpacingFraction = {
  half: 0.5,
  quarter: 0.25,
} as const;
