import { createContext } from 'react';

/** Whether the screen around a component is the one in front. Outside any scope it is. */
export const ScreenScopeContext = createContext<() => boolean>(() => true);
