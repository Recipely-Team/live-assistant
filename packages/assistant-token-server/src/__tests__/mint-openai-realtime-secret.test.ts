import { mintOpenAIRealtimeSecret } from '../mint-openai-realtime-secret';
import { OpenAIEndpoints } from '../openai-endpoints';
import { TokenFailureCode } from '../token-failure-code';

function fakeFetch(respond: () => Promise<Response> | Response) {
  const requests: { url: string; headers: Record<string, string>; body: Record<string, any> }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    requests.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    return respond();
  }) as unknown as typeof fetch;
  return { fetchImpl, requests };
}

const GOOD = () => new Response(JSON.stringify({ value: 'ek_abc', expires_at: 1_800_000_000, session: { id: 's' } }));
const base = { apiKey: 'sk-test', model: 'gpt-realtime-2.1' };

describe('mintOpenAIRealtimeSecret', () => {
  it('returns what a client connects with', async () => {
    const { fetchImpl } = fakeFetch(GOOD);

    const minted = await mintOpenAIRealtimeSecret({ ...base, fetch: fetchImpl });

    expect(minted).toEqual({
      ok: true,
      value: {
        provider: 'openai',
        clientSecret: 'ek_abc',
        model: 'gpt-realtime-2.1',
        expiresAt: new Date(1_800_000_000_000).toISOString(),
      },
    });
  });

  it('posts to client_secrets with the key as a bearer token and never in the body', async () => {
    const { fetchImpl, requests } = fakeFetch(GOOD);

    await mintOpenAIRealtimeSecret({ ...base, fetch: fetchImpl });

    expect(requests[0]!.url).toBe(OpenAIEndpoints.clientSecrets);
    expect(requests[0]!.headers).toEqual({ 'content-type': 'application/json', authorization: 'Bearer sk-test' });
    expect(JSON.stringify(requests[0]!.body)).not.toContain('sk-test');
  });

  it('mints a short start window by default and honours an override', async () => {
    const first = fakeFetch(GOOD);
    await mintOpenAIRealtimeSecret({ ...base, fetch: first.fetchImpl });
    expect(first.requests[0]!.body['expires_after']).toEqual({ anchor: 'created_at', seconds: 60 });

    const second = fakeFetch(GOOD);
    await mintOpenAIRealtimeSecret({ ...base, fetch: second.fetchImpl, secretLifetimeSeconds: 300 });
    expect(second.requests[0]!.body['expires_after']).toEqual({ anchor: 'created_at', seconds: 300 });
  });

  it('bakes the model, audio formats, voice, transcription and a 500 ms server_vad into the session', async () => {
    const { fetchImpl, requests } = fakeFetch(GOOD);

    await mintOpenAIRealtimeSecret({ ...base, fetch: fetchImpl });

    expect(requests[0]!.body['session']).toEqual({
      type: 'realtime',
      model: 'gpt-realtime-2.1',
      audio: {
        input: {
          format: { type: 'audio/pcm', rate: 24000 },
          transcription: { model: 'gpt-transcribe' },
          turn_detection: { type: 'server_vad', silence_duration_ms: 500 },
        },
        output: { format: { type: 'audio/pcm', rate: 24000 }, voice: 'marin' },
      },
    });
  });

  it('bakes the app’s instruction, tools, voice, language, pause and transcription model', async () => {
    const { fetchImpl, requests } = fakeFetch(GOOD);
    const parameters = { type: 'object', properties: { minutes: { type: 'number' } } };

    await mintOpenAIRealtimeSecret({
      ...base,
      fetch: fetchImpl,
      systemInstruction: 'You set kitchen timers.',
      tools: [{ name: 'startTimer', description: 'Starts a timer', parameters }],
      voice: 'cedar',
      languageCode: 'tr-TR',
      endOfTurnSilenceMs: 350,
      transcriptionModel: 'gpt-realtime-whisper-x',
    });

    const session = requests[0]!.body['session'];
    expect(session.instructions).toBe('You set kitchen timers.');
    expect(session.tools).toEqual([{ type: 'function', name: 'startTimer', description: 'Starts a timer', parameters }]);
    expect(session.audio.output.voice).toBe('cedar');
    expect(session.audio.input.transcription).toEqual({ model: 'gpt-realtime-whisper-x', language: 'tr' });
    expect(session.audio.input.turn_detection.silence_duration_ms).toBe(350);
  });

  it('leaves tools and instructions out when there are none', async () => {
    const { fetchImpl, requests } = fakeFetch(GOOD);

    await mintOpenAIRealtimeSecret({ ...base, fetch: fetchImpl, tools: [] });

    expect(requests[0]!.body['session']).not.toHaveProperty('tools');
    expect(requests[0]!.body['session']).not.toHaveProperty('instructions');
  });

  it('maps a refusal to rejected with the status and OpenAI’s message', async () => {
    const { fetchImpl } = fakeFetch(() => new Response('{"error":{"message":"Incorrect API key"}}', { status: 401 }));

    const minted = await mintOpenAIRealtimeSecret({ ...base, fetch: fetchImpl });

    expect(minted).toEqual({
      ok: false,
      failure: { code: TokenFailureCode.Rejected, status: 401, detail: '{"error":{"message":"Incorrect API key"}}' },
    });
  });

  it('truncates a long refusal body', async () => {
    const { fetchImpl } = fakeFetch(() => new Response('x'.repeat(2000), { status: 500 }));
    const minted = await mintOpenAIRealtimeSecret({ ...base, fetch: fetchImpl });
    expect(minted).toMatchObject({ ok: false, failure: { detail: 'x'.repeat(500) } });
  });

  it('maps a transport error to unreachable, keeping what was thrown', async () => {
    const boom = new Error('getaddrinfo ENOTFOUND');
    const fetchImpl = (async () => {
      throw boom;
    }) as unknown as typeof fetch;

    const minted = await mintOpenAIRealtimeSecret({ ...base, fetch: fetchImpl });

    expect(minted).toEqual({
      ok: false,
      failure: { code: TokenFailureCode.Unreachable, cause: boom, detail: 'getaddrinfo ENOTFOUND' },
    });
  });

  it.each([
    ['not json', 'nope'],
    ['no value', JSON.stringify({ expires_at: 1 })],
    ['no expiry', JSON.stringify({ value: 'ek' })],
    ['an array', '[]'],
  ])('maps %s to malformed', async (_name, body) => {
    const { fetchImpl } = fakeFetch(() => new Response(body));
    const minted = await mintOpenAIRealtimeSecret({ ...base, fetch: fetchImpl });
    expect(minted).toMatchObject({ ok: false, failure: { code: TokenFailureCode.Malformed } });
  });
});
