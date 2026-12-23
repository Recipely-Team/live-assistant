import { createContext } from 'react';
import { sharedScreen } from '@live-assistant/core';
import type { ScreenRegistry } from '@live-assistant/core';

/**
 * The registry `useScreenElement` joins. Defaults to the shared one the page
 * pack reads, so an app provides it only to use a registry of its own.
 */
export const ScreenRegistryContext = createContext<ScreenRegistry>(sharedScreen);
