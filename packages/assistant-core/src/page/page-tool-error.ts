/**
 * Why a page or screen action could not be done, as the model reads it.
 *
 * @remarks
 * - **One vocabulary, two runners.** The web page tool and the phone screen
 *   runner answer with the same words, so the model learns one set of failures
 *   and an app can match on them without caring which one ran.
 * - **Plain words.** The model reads these to decide what to say or try next.
 */
export const PageToolError = {
  /** The action is not one this tool was given. */
  UnknownAction: 'unknown_action',
  /** Back was asked for with no history to go back through. */
  NoHistory: 'no_history',
  /** There is no page to act on (no document, or an empty screen). */
  NoPage: 'no_page',
  /** The action needs a target name and none was given. */
  MissingTarget: 'missing_target',
  /** Typing needs a value and none was given. */
  MissingValue: 'missing_value',
  /** Nothing matched the target; the answer lists what is there instead. */
  NoMatch: 'no_match',
  /** Nothing on the screen scrolls. */
  NothingToScroll: 'nothing_to_scroll',
} as const;
