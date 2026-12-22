/**
 * The OpenAI address a Realtime secret involves, read from the API reference
 * (`POST /v1/realtime/client_secrets`) — NOT yet measured against the live API.
 */
export const OpenAIEndpoints = {
  clientSecrets: 'https://api.openai.com/v1/realtime/client_secrets',
} as const;
