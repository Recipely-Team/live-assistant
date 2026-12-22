import type { ToolDefinition } from '@live-assistant/core';

const EMPTY_OBJECT_SCHEMA = { type: 'object', properties: {} } as const;

/**
 * Your `ToolDefinition`s in the shape the Realtime API takes as `session.tools`.
 *
 * @remarks
 * - **Flat function tools**, one per definition: `{ type: 'function', name,
 *   description, parameters }`. The Realtime API takes ordinary JSON Schema, so
 *   `parameters` passes through untouched — unlike Gemini there is no type
 *   respelling.
 * - **A tool without parameters gets an empty object schema**, which is how a
 *   function with no arguments is declared.
 */
export function toOpenAITools(tools: readonly ToolDefinition[]): Record<string, unknown>[] {
  return tools.map((tool) => ({
    type: 'function',
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters ?? EMPTY_OBJECT_SCHEMA,
  }));
}
