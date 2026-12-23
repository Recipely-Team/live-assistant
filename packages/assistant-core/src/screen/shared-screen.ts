import { ScreenRegistry } from './screen-registry';

/**
 * The registry an app gets without wiring one.
 *
 * @remarks
 * - **Why a shared instance.** The components that register (deep in the app's
 *   screens) and the controller that reads (wherever the assistant is mounted)
 *   are rarely under one provider. Both default to this, so dropping in a
 *   `Readable*` component is the whole integration. An app that wants its own —
 *   tests, two assistants — passes one to both sides.
 */
export const sharedScreen = new ScreenRegistry();
