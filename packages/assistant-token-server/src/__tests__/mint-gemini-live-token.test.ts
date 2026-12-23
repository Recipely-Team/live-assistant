import { GeminiEndpoints } from '../gemini-endpoints';
import { mintGeminiLiveToken } from '../mint-gemini-live-token';
import { TokenFailureCode } from '../token-failure-code';

const NOW = Date.parse('2026-09-11T12:00:00.000Z');

function fakeFetch(respond: () => Promise<Response> | Response) {
  const requests: { url: string; body: Record<string, any> }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    requests.push({ url, body: JSON.parse(String(init.body)) });
    return respond();
  }) as unknown as typeof fetch;
  return { fetchImpl, requests };
}

const base = { apiKey: 'k', model: 'models/live', now: () => NOW };

describe('mintGeminiLiveToken', () => {
  it('returns what a client connects with', async () => {
    const { fetchImpl, requests } = fakeFetch(() => new Response(JSON.stringify({ name: 'auth_tokens/abc' })));

    const minted = await mintGeminiLiveToken({ ...base, fetch: fetchImpl });

    expect(minted).toEqual({
      ok: true,
      value: {
        token: 'auth_tokens/abc',
        model: 'models/live',
        wsUrl: GeminiEndpoints.liveSocket,
        expiresAt: '2026-09-11T12:30:00.000Z',
      },
    });
    expect(requests[0]!.url).toBe(`${GeminiEndpoints.mint}?key=k`);
  });

  // The start window is what makes a leaked token worthless a minute later;
  // the session window has to cover a real conversation.
  it('mints a single-use token with a short start window and a long session', async () => {
    const { fetchImpl, requests } = fakeFetch(() => new Response(JSON.stringify({ name: 'auth_tokens/abc' })));

    await mintGeminiLiveToken({ ...base, fetch: fetchImpl, startWindowMs: 30_000 });

    expect(requests[0]!.body).toMatchObject({
      uses: 1,
      expireTime: '2026-09-11T12:30:00.000Z',
      newSessionExpireTime: '2026-09-11T12:00:30.000Z',
    });
  });

  it('bakes the app’s instruction, tools, voice, language and handle into the setup', async () => {
    const { fetchImpl, requests } = fakeFetch(() => new Response(JSON.stringify({ name: 'auth_tokens/abc' })));
    const parameters = { type: 'object', properties: { minutes: { type: 'number' } }, required: ['minutes'] };

    await mintGeminiLiveToken({
      ...base,
      fetch: fetchImpl,
      systemInstruction: 'You set kitchen timers.',
      tools: [{ name: 'startTimer', description: 'Starts a timer', parameters }],
      voiceName: 'Aoede',
      languageCode: 'tr-TR',
      resumptionHandle: 'h-1',
    });

    expect(requests[0]!.body.bidiGenerateContentSetup).toEqual({
      model: 'models/live',
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { languageCode: 'tr-TR', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Aoede' } } },
      },
      systemInstruction: { parts: [{ text: 'You set kitchen timers.' }] },
      tools: [
        {
          functionDeclarations: [
            {
              name: 'startTimer',
              description: 'Starts a timer',
              parameters: { type: 'OBJECT', properties: { minutes: { type: 'NUMBER' } }, required: ['minutes'] },
            },
          ],
        },
      ],
      realtimeInputConfig: {
        automaticActivityDetection: { endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH', silenceDurationMs: 500 },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      contextWindowCompression: { slidingWindow: {} },
      sessionResumption: { handle: 'h-1' },
    });
  });

  // Left to the server, the end of a turn waits ~800 ms of silence: every answer felt late.
  it('ends the user\'s turn after a short pause, or the one the app sets', async () => {
    const { fetchImpl, requests } = fakeFetch(() => new Response(JSON.stringify({ name: 'auth_tokens/abc' })));

    await mintGeminiLiveToken({ ...base, fetch: fetchImpl });
    await mintGeminiLiveToken({ ...base, fetch: fetchImpl, endOfTurnSilenceMs: 700 });

    expect(requests[0]!.body.bidiGenerateContentSetup.realtimeInputConfig.automaticActivityDetection).toEqual({
      endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
      silenceDurationMs: 500,
    });
    expect(requests[1]!.body.bidiGenerateContentSetup.realtimeInputConfig.automaticActivityDetection.silenceDurationMs).toBe(700);
  });

  it('leaves out what the app did not configure, and still enables resumption', async () => {
    const { fetchImpl, requests } = fakeFetch(() => new Response(JSON.stringify({ name: 'auth_tokens/abc' })));

    await mintGeminiLiveToken({ ...base, fetch: fetchImpl });

    const setup = requests[0]!.body.bidiGenerateContentSetup;
    expect(setup).not.toHaveProperty('tools');
    expect(setup).not.toHaveProperty('systemInstruction');
    expect(setup.generationConfig).toEqual({ responseModalities: ['AUDIO'] });
    expect(setup.sessionResumption).toEqual({});
  });

  it('reports Google refusing, with its message for the logs', async () => {
    const { fetchImpl } = fakeFetch(() => new Response('{"error":{"message":"API key not valid"}}', { status: 400 }));

    await expect(mintGeminiLiveToken({ ...base, fetch: fetchImpl })).resolves.toEqual({
      ok: false,
      failure: { code: TokenFailureCode.Rejected, status: 400, detail: '{"error":{"message":"API key not valid"}}' },
    });
  });

  it('reports an unreachable Google instead of throwing', async () => {
    const thrown = new Error('ETIMEDOUT');
    const { fetchImpl } = fakeFetch(() => Promise.reject(thrown));

    await expect(mintGeminiLiveToken({ ...base, fetch: fetchImpl })).resolves.toEqual({
      ok: false,
      failure: { code: TokenFailureCode.Unreachable, cause: thrown, detail: 'ETIMEDOUT' },
    });
  });

  // The message is not the error. A logger's error serializer wants the object —
  // the type and the stack are what separate our own timeout from a DNS failure
  // from a TLS one — and the first integrator had to wrap `fetch` to keep it.
  it('hands back the error the transport threw, not just its message', async () => {
    const thrown = new TypeError('fetch failed');
    const { fetchImpl } = fakeFetch(() => Promise.reject(thrown));

    const minted = await mintGeminiLiveToken({ ...base, fetch: fetchImpl });

    expect(!minted.ok && minted.failure.cause).toBe(thrown);
  });

  // A throw that is not an `Error` has no `message`, so there is no `detail` to
  // report: without the cause the failure would say nothing at all about why.
  it('hands back a thrown value that is not an Error at all', async () => {
    const { fetchImpl } = fakeFetch(() => Promise.reject('socket hang up'));

    const minted = await mintGeminiLiveToken({ ...base, fetch: fetchImpl });

    expect(!minted.ok && minted.failure).toEqual({
      code: TokenFailureCode.Unreachable,
      cause: 'socket hang up',
    });
  });

  it('reports an answer that carries no token', async () => {
    const { fetchImpl } = fakeFetch(() => new Response('{"name":""}'));

    const minted = await mintGeminiLiveToken({ ...base, fetch: fetchImpl });

    expect(!minted.ok && minted.failure.code).toBe(TokenFailureCode.Malformed);
  });
});

describe('mintGeminiLiveToken with unusual answers', () => {
  const respond = (body: string) => fakeFetch(() => new Response(body)).fetchImpl;

  it.each([
    ['not JSON at all', 'upstream gateway error'],
    ['JSON that is not an object', '"just a string"'],
    ['JSON null', 'null'],
    ['a name that is not a string', '{"name":42}'],
    ['an empty object', '{}'],
  ])('reports %s as malformed and carries the text for the logs', async (_label, body) => {
    const minted = await mintGeminiLiveToken({ ...base, fetch: respond(body) });

    expect(minted).toEqual({ ok: false, failure: { code: TokenFailureCode.Malformed, detail: body } });
  });

  it('cuts a very long refusal to 500 characters for the logs', async () => {
    const { fetchImpl } = fakeFetch(() => new Response('x'.repeat(2_000), { status: 503 }));

    const minted = await mintGeminiLiveToken({ ...base, fetch: fetchImpl });

    expect(!minted.ok && minted.failure).toMatchObject({ code: TokenFailureCode.Rejected, status: 503 });
    expect(!minted.ok && minted.failure.detail).toHaveLength(500);
  });

  it('reports a body that cannot be read as unreachable', async () => {
    const broken = { ok: true, status: 200, text: () => Promise.reject(new Error('aborted')) } as unknown as Response;
    const { fetchImpl } = fakeFetch(() => broken);

    const minted = await mintGeminiLiveToken({ ...base, fetch: fetchImpl });

    expect(!minted.ok && minted.failure).toMatchObject({ code: TokenFailureCode.Unreachable, detail: 'aborted' });
  });

  it('honours the session and start windows the app set', async () => {
    const { fetchImpl, requests } = fakeFetch(() => new Response(JSON.stringify({ name: 'auth_tokens/abc' })));

    const minted = await mintGeminiLiveToken({ ...base, fetch: fetchImpl, sessionLifetimeMs: 60_000, startWindowMs: 5_000 });

    expect(requests[0]!.body).toMatchObject({
      expireTime: '2026-09-11T12:01:00.000Z',
      newSessionExpireTime: '2026-09-11T12:00:05.000Z',
    });
    expect(minted.ok && minted.value.expiresAt).toBe('2026-09-11T12:01:00.000Z');
  });

  it('uses the global fetch and the real clock when the app passes neither', async () => {
    const runtime = globalThis as unknown as { fetch: unknown };
    const saved = runtime.fetch;
    const urls: string[] = [];
    runtime.fetch = async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify({ name: 'auth_tokens/live' }));
    };
    try {
      const before = Date.now();
      const minted = await mintGeminiLiveToken({ apiKey: 'k', model: 'models/live' });

      expect(urls).toEqual([`${GeminiEndpoints.mint}?key=k`]);
      expect(minted.ok && Date.parse(minted.value.expiresAt)).toBeGreaterThanOrEqual(before);
    } finally {
      runtime.fetch = saved;
    }
  });
});

describe('mintGeminiLiveToken setup with partial configuration', () => {
  const setupOf = async (extra: Record<string, unknown>) => {
    const { fetchImpl, requests } = fakeFetch(() => new Response(JSON.stringify({ name: 'auth_tokens/abc' })));
    await mintGeminiLiveToken({ ...base, fetch: fetchImpl, ...extra });
    return requests[0]!.body.bidiGenerateContentSetup;
  };

  it('sends only the language when no voice was chosen', async () => {
    expect((await setupOf({ languageCode: 'tr-TR' })).generationConfig.speechConfig).toEqual({ languageCode: 'tr-TR' });
  });

  it('sends only the voice when no language was chosen', async () => {
    expect((await setupOf({ voiceName: 'Puck' })).generationConfig.speechConfig).toEqual({
      voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } },
    });
  });

  it('leaves tools out for an empty list', async () => {
    expect(await setupOf({ tools: [] })).not.toHaveProperty('tools');
  });
});
