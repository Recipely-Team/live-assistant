import type { PageToolError } from './page-tool-error';

/** One of the {@link PageToolError} words. */
export type PageToolErrorType = (typeof PageToolError)[keyof typeof PageToolError];
