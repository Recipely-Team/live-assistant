/** The `type` of every client event this package sends. */
export const RealtimeClientEvent = {
  AudioAppend: 'input_audio_buffer.append',
  ItemCreate: 'conversation.item.create',
  ItemTruncate: 'conversation.item.truncate',
  ResponseCreate: 'response.create',
} as const;
