/** The `type` of every server event this package reads; anything else is ignored. */
export const RealtimeServerEvent = {
  SessionCreated: 'session.created',
  Error: 'error',
  AudioDelta: 'response.output_audio.delta',
  AudioTranscriptDelta: 'response.output_audio_transcript.delta',
  InputTranscriptionCompleted: 'conversation.item.input_audio_transcription.completed',
  SpeechStarted: 'input_audio_buffer.speech_started',
  FunctionCallDone: 'response.function_call_arguments.done',
  ResponseCreated: 'response.created',
  ResponseDone: 'response.done',
} as const;
