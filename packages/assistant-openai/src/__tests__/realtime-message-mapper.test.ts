import { SessionEventKind, Speaker } from '@live-assistant/core';
import { mapRealtimeServerMessage } from '../realtime-message-mapper';

// 4 bytes of PCM16 = 2 samples: 0 and 16384 (≈0.5).
const PCM_B64 = Buffer.from(new Int16Array([0, 16384]).buffer).toString('base64');

describe('mapRealtimeServerMessage', () => {
  it('maps session.created to ready', () => {
    expect(mapRealtimeServerMessage({ type: 'session.created' })).toEqual([{ kind: SessionEventKind.Ready }]);
  });

  it('maps audio deltas to samples', () => {
    const [event] = mapRealtimeServerMessage({ type: 'response.output_audio.delta', delta: PCM_B64 });
    expect(event).toMatchObject({ kind: SessionEventKind.Audio });
    const samples = (event as { samples: Float32Array }).samples;
    expect(samples[0]).toBe(0);
    expect(samples[1]).toBeCloseTo(16384 / 32767, 5);
  });

  it('maps both speakers to transcripts', () => {
    expect(mapRealtimeServerMessage({ type: 'response.output_audio_transcript.delta', delta: 'Hi' })).toEqual([
      { kind: SessionEventKind.Transcript, speaker: Speaker.Assistant, text: 'Hi' },
    ]);
    expect(
      mapRealtimeServerMessage({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Hello' }),
    ).toEqual([{ kind: SessionEventKind.Transcript, speaker: Speaker.User, text: 'Hello' }]);
  });

  it('maps speech_started to interrupted', () => {
    expect(mapRealtimeServerMessage({ type: 'input_audio_buffer.speech_started' })).toEqual([
      { kind: SessionEventKind.Interrupted },
    ]);
  });

  it('maps a finished function call and parses its arguments', () => {
    expect(
      mapRealtimeServerMessage({
        type: 'response.function_call_arguments.done',
        call_id: 'c1',
        name: 'go',
        arguments: '{"to":"home"}',
      }),
    ).toEqual([{ kind: SessionEventKind.ToolCall, call: { id: 'c1', name: 'go', args: { to: 'home' } } }]);
  });

  it('treats empty arguments as no arguments', () => {
    const [event] = mapRealtimeServerMessage({
      type: 'response.function_call_arguments.done',
      call_id: 'c1',
      name: 'go',
      arguments: '',
    });
    expect(event).toMatchObject({ call: { args: {} } });
  });

  it('drops a call with unreadable arguments or no id', () => {
    const base = { type: 'response.function_call_arguments.done', name: 'go' };
    expect(mapRealtimeServerMessage({ ...base, call_id: 'c', arguments: '{nope' })).toEqual([]);
    expect(mapRealtimeServerMessage({ ...base, call_id: 'c', arguments: '[1]' })).toEqual([]);
    expect(mapRealtimeServerMessage({ ...base, arguments: '{}' })).toEqual([]);
  });

  it('maps response.done to turnComplete then usage', () => {
    expect(
      mapRealtimeServerMessage({ type: 'response.done', response: { status: 'completed', usage: { total_tokens: 253 } } }),
    ).toEqual([{ kind: SessionEventKind.TurnComplete }, { kind: SessionEventKind.Usage, totalTokens: 253 }]);
  });

  it('does not complete a turn the user cancelled', () => {
    expect(mapRealtimeServerMessage({ type: 'response.done', response: { status: 'cancelled' } })).toEqual([]);
  });

  it('ignores unknown and malformed events', () => {
    expect(mapRealtimeServerMessage({ type: 'rate_limits.updated' })).toEqual([]);
    expect(mapRealtimeServerMessage({})).toEqual([]);
    expect(mapRealtimeServerMessage({ type: 'response.output_audio.delta' })).toEqual([]);
  });
});
