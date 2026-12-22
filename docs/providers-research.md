# Providers research — every real-time voice provider behind one config switch

**Status:** research only, nothing built. Written 2026-12-22 from the library at
0.4.1 and from official documentation read on 2026-12-22. **No provider was
called live**: no key was used and nothing was measured. Every number below is
what the cited page said on that date. Rows marked *unverified* come from
third-party pages or from a page that did not say.

Goal (owner): a user of the library switches the voice provider by config.
Constraints: integration stays "import + drop the widget in = works"; every
option is config with every value in a README table; the owner pays nothing
(free tiers first, paid-only stated plainly); fallback chains put Gemini first.

---

## 1. The library today

### 1.1 The provider port (already mostly neutral)

`packages/assistant-core/src/session/session.ts`:

```ts
interface AssistantSession<Connection> {
  readonly audioFormat: AudioFormat;                 // { inputSampleRate, outputSampleRate }
  connect(connection: Connection): Promise<Result<void, AssistantFailure>>;  // resolves on READY
  sendAudio(samples: Float32Array): void;            // mono float at inputSampleRate
  sendText(text: string): void;
  respondToTool(call: Pick<ToolCall,'id'|'name'>, response: Record<string, unknown>): void;
  subscribe(listener: (e: SessionEvent) => void): () => void;
  close(): void;
}
```

Events (`session-event.ts`): `ready`, `transcript{speaker,text}`, `audio{samples}`,
`toolCall{call}`, `toolCallCancelled{callIds}`, `interrupted`, `turnComplete`,
`resumption{handle}`, `goAway{timeLeftMs}`, `usage{totalTokens}`, `closed{expected}`.

The controller (`AssistantController<Connection>`) owns the microphone, player,
echo gate, tool registry, transcript, timers and the `goAway` handover, and is
generic over `Connection`. The app supplies
`getConnection({ resumptionHandle? }) => Promise<Connection>`.
`ToolDefinition` is plain JSON Schema; core has no provider-specific types.
In two lines: **a provider is one `AssistantSession<Connection>` class (connect,
send audio/text/tool answers, emit the event union), plus a server-side function
that mints its `Connection`.**

### 1.2 How Gemini plugs in

- `@live-assistant/gemini` — `GeminiLiveSession implements AssistantSession<GeminiLiveCredentials>`
  (`{ token, model, wsUrl? }`): one browser `WebSocket` to the constrained
  endpoint with `?access_token=`, a setup frame naming the model, binary JSON
  frames mapped by `live-message-mapper.ts`, 16 kHz in / 24 kHz out PCM16 base64.
- `@live-assistant/token-server` — `mintGeminiLiveToken()` bakes the whole session
  (system instruction, tools via `toGeminiTools`, voice, language, VAD, transcription,
  sliding window, resumption) into an ephemeral `auth_tokens/…` token. The client
  setup is discarded for such a token, so **tools are fixed at mint time**.
- `@live-assistant/react-native` — `<LiveAssistant tokenEndpoint>` builds the
  controller with `new GeminiLiveSession()` and casts the endpoint's JSON to
  `GeminiLiveCredentials`.

### 1.3 What is Gemini-specific and leaks above the adapter

| # | Leak | Where | Why it matters for other providers |
|---|---|---|---|
| L1 | `<LiveAssistant>` hard-codes `GeminiLiveSession` and `GeminiLiveCredentials` | `assistant-react-native/src/live-assistant.tsx` | No way to choose a provider in the drop-in. |
| L2 | The only server helper mints Gemini tokens; package name is generic but content is not | `assistant-token-server` | Every provider needs its own mint (OpenAI `client_secrets`, Azure, xAI, Deepgram, ElevenLabs signed URL …). |
| L3 | Session continuation = an opaque resumption handle re-minted into a new token | controller `handover()`, `getConnection({resumptionHandle})` | OpenAI/Azure have no handle (60-min hard cap, context must be replayed); Nova Sonic renews every 8 min by replaying history; Live Interactions reconnects by interaction id. Needs a neutral *continuation* concept. |
| L4 | Barge-in is "server says `interrupted`, client flushes" | controller + `AssistantPlayer` | OpenAI-protocol WebSocket sessions must also send `conversation.item.truncate` with `audio_end_ms` = what the user actually heard. The session needs the player's played-milliseconds; the player has only `remainingSeconds()`. |
| L5 | Media always flows through our mic/player as PCM | controller | WebRTC providers (OpenAI WebRTC, Gemini Live Interactions, ElevenLabs, Ultravox) carry audio on RTP tracks; the session, not our player, owns media. Needs a capability flag. |
| L6 | `usage` is `totalTokens` only | `session-event.ts` | Per-minute providers (Deepgram, Ultravox, ElevenLabs, AssemblyAI, Gemini duplex) bill time; metering in the app (`metered-assistant-io.ts`) needs `{ seconds?, inputTokens?, outputTokens? }`. |
| L7 | Tool list fixed at connect, no update | session port | Fine for Gemini tokens; OpenAI/Deepgram/xAI allow `session.update`. Keep "tools at connect" as the common floor; expose update as an optional capability. |
| L8 | Comments/README in core name Gemini as the example | `assistant-controller-options.ts`, `audio-format.ts`, `pcm.ts`, `tool-registry.ts` | Docs only; harmless but should say "provider". |
| L9 | Root `package.json` description: "built on Gemini Live" | repo root | Docs. |

Not a leak: the event union, `Result`/failure codes, the audio pipeline (it
resamples to whatever `audioFormat` declares), echo gate, transcript, page tools.

### 1.4 A finding outside the brief

The Recipely backend mints for `models/gemini-3.1-flash-live-preview`
(`recipely-backend/src/infrastructure/config/env.ts`). Per Google's capabilities
page it supports **synchronous function calling only** (no async/non-blocking),
and the deprecations page names **`gemini-live-1` (GA, free tier, ~60-min
connection)** as its replacement (no shutdown date yet). Moving to
`gemini-live-1` is the cheapest quality win available and needs no new package.

---

## 2. Providers (official docs, checked 2026-12-22)

Legend — **S2S** native speech-to-speech model; **Agent** hosted cascaded agent
platform (STT+LLM+TTS run by the vendor); **Parts** offers only pieces for a
cascade. "RN" = works from React Native with our existing `react-native-audio-api`
mic/player over a plain WebSocket, without a new native module.

### 2.1 Google Gemini Live — S2S — **free tier**

- Models: `gemini-live-1` (GA; turn-based, barge-in, auto/manual VAD, 70+ languages,
  async tool calls), `gemini-4-live` (GA, `BidiGenerateContent` only),
  `gemini-live-duplex-1` (v1beta, full duplex, English-optimised, Live Interactions only),
  `gemini-3.8-live`, `gemini-3.1-flash-live-preview` (sync tools only),
  `gemini-2.5-flash-native-audio-preview-12-2025` (shutdown 2027-03-31).
  `gemini-live-2.5-flash-preview` (named in our token-server docs) shut down 2025-12-09.
- Transports: `BidiGenerateContent` WebSocket (what we use); **Live Interactions**
  — WebRTC (`/v1beta/interactions/{id}:webrtc`, Opus RTP + `events` DataChannel) or
  WebSocket (`wss://generativelanguage.googleapis.com/v1beta/interactions/live`).
- Audio: in PCM16 16 kHz LE, out PCM16 24 kHz (WebRTC: Opus).
- Client auth: ephemeral tokens (Bidi) or interaction-scoped tokens
  (`POST /v1beta/interactions/{id}/auth_tokens`, default TTL 30 min, max 20 h, revocable).
- Tools: `toolCall`/`toolResponse` (Bidi); Live Interactions `function_call` →
  `function_result{call_id,name,is_error,result}`; Google Search grounding.
- Barge-in: server VAD, `interrupted` flag.
- Limits: audio-only 15 min without compression, unlimited with sliding window;
  connection ~60 min on `gemini-live-1`/`gemini-4-live` (goAway ~57 min), ~10 min on
  older models; resumption handle valid 2 h (`gemini-4-live` and earlier); context
  128k (native audio).
- Price: free tier on all Live models. Paid: audio in $3/1M (~$0.005/min), audio out
  $12/1M (~$0.018/min); duplex $0.09/min session time.
- RN: yes (today). Regions: free tier is not available everywhere (Recipely
  memory notes an unmeasured Zurich block) — *unverified here*.
- Sources: https://aistudio.google.com/docs/live-api ,
  …/live-api/capabilities , …/live-api/session-management ,
  …/live-api/live-interactions , https://aistudio.google.com/docs/pricing ,
  https://aistudio.google.com/docs/deprecations

### 2.2 OpenAI Realtime — S2S — **paid only**

- Models: `gpt-realtime-2.1`, `gpt-realtime-2.1-mini`, `gpt-realtime-2`,
  `gpt-realtime-1.5`, `gpt-realtime`, `gpt-realtime-mini`. (Separate "GPT-Live" API,
  `POST /v1/live/sessions`, full-duplex — not researched further.)
- Transports: WebRTC (browser/mobile; SDP to `/v1/realtime/calls`, DataChannel
  `oai-events`), WebSocket (`wss://api.openai.com/v1/realtime?model=…`), SIP.
- Audio: `audio/pcm` 24 kHz mono (also `audio/pcmu`/G.711).
- Client auth: server calls `POST /v1/realtime/client_secrets` with a `session`
  object (model, voice, …) → `{ value, expires_at }`. TTL default not on the page.
  Whether tools/instructions in the secret are locked against client override is
  not stated — the adapter should send them from the server and treat client
  `session.update` as optional.
- Tools: `session.tools`; `response.function_call_arguments.delta/done`, full call in
  `response.done` (`name`, `arguments` JSON string, `call_id`); answer with
  `conversation.item.create {type:function_call_output, call_id, output}` **then
  `response.create`**.
- Barge-in: `semantic_vad` (default) or `server_vad`; on
  `input_audio_buffer.speech_started` the client stops playback and sends
  `conversation.item.truncate {item_id, content_index, audio_end_ms}` (WebSocket);
  WebRTC/SIP truncate automatically.
- Transcripts: `response.output_audio_transcript.delta`; input transcription via
  `session.audio.input.transcription`.
- Limits: max session 60 min, no resumption handle.
- Price: $32 / $64 per 1M audio tokens in/out (mini $10 / $20). **No free tier.**
- RN: WebSocket yes (our audio stack, 24 kHz both ways); WebRTC would need
  `react-native-webrtc` (native module, dev build).
- Sources: https://developers.openai.com/api/docs/guides/realtime ,
  …/realtime-conversations , …/realtime-webrtc , https://developers.openai.com/api/docs/pricing

### 2.3 Azure OpenAI Realtime — S2S — **paid** (Azure free-account credit only)

- Same GA protocol as OpenAI at `/openai/v1/realtime?model={deployment}` (WebSocket),
  `/openai/v1/realtime/calls` (WebRTC), SIP. Use the GA `/openai/v1` path, not
  date `api-version`s.
- Models (global deployments): `gpt-realtime` … `gpt-realtime-2.1`, `gpt-realtime-2.1-mini`.
- Auth: API key or Entra ID; Microsoft says the API "isn't designed to connect
  directly to end user devices" except through WebRTC → browser path is WebRTC with
  an ephemeral key; for RN WebSocket we would relay or use an ephemeral key if the
  GA `client_secrets` route is exposed (*unverified on Azure*).
- Audio PCM16 24 kHz mono; 60-min session cap (`expires_at`); quotas per deployment.
- **Effort: an option of the OpenAI package** (base URL + auth header), not its own package.
- Source: https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/realtime-audio

### 2.4 xAI Grok Voice Agent API — S2S — **paid** (pricing not on page)

- `wss://api.grok.com/v1/realtime?model=grok-voice-latest`, Bearer key, ephemeral
  tokens for clients, `session.update`, `turn_detection: {type: server_vad}`,
  voices (default `eve`, cloning), built-in `web_search` tool.
- The page shows OpenAI-Realtime-style event names but does **not** state
  compatibility; sample rates and pricing not stated → *unverified*. Plan: a
  `flavor: 'xai'` of the OpenAI package, confirmed against the full reference first.
- Source: https://docs.grok.com/docs/guides/voice

### 2.5 Amazon Nova Sonic / Nova 2 Sonic (Bedrock) — S2S — **paid** (AWS)

- `InvokeModelWithBidirectionalStream` (HTTP/2 event stream, JSON events), SigV4.
- Nova 2 Sonic: async tool handling (keeps talking while tools run), text + audio
  input in one conversation, polyglot voices (EN, FR, IT, DE, ES, PT, HI),
  turn-taking, interruption handling, **8-minute connection limit** with a renewal
  pattern (replay history).
- No browser/RN-safe credential documented (SigV4 / Cognito) → needs a **server relay**.
- Audio: Nova v1 docs list LPCM 16 kHz in, 24 kHz out (*unverified for Nova 2*).
- Sources: https://docs.aws.amazon.com/nova/latest/userguide/speech.html ,
  https://docs.aws.amazon.com/nova/latest/nova2-userguide/using-conversational-speech.html

### 2.6 Deepgram Voice Agent API — Agent — **$200 signup credit, then ~$0.075/min**

- One WebSocket; first message `Settings` → `agent.listen` (Deepgram STT only,
  Flux/Nova), `agent.think` (managed `open_ai`, `anthropic`, `google`, `groq`,
  `nvidia`; `aws_bedrock` or any custom `endpoint`), `agent.speak` (`deepgram` Aura,
  `eleven_labs`, `cartesia`, `open_ai`, `aws_polly`).
- Tools: JSON Schema functions; **client-side** when no `endpoint`
  (`FunctionCallRequest` to the client); `defer_until_eot` for irreversible actions.
- Audio: input `linear16` (default 16 kHz), `linear32`, `alaw`, `mulaw`; output configurable.
- Barge-in: user-started-speaking event (name in API reference, *not read*).
- Browser auth: temporary tokens (*detail unverified*). Browser Agent SDK exists.
- Why it matters: **Claude (or Groq) can drive voice with no relay of ours** —
  Deepgram runs the cascade.
- Sources: https://developers.deepgram.com/docs/voice-agent ,
  https://developers.deepgram.com/docs/configure-voice-agent , https://deepgram.com/pricing

### 2.7 ElevenLabs Agents (ElevenAgents) — Agent (+ realtime S2S models) — paid per minute (free-plan minutes *unverified*)

- Hosted agent: STT + chosen LLM (or custom LLM) + TTS (10k+ voices, 70+ languages)
  + turn-taking model; can run on ElevenLabs Realtime S2S models.
- SDKs: web widget, React, **`@elevenlabs/react-native`** (LiveKit WebRTC, needs dev
  build, RN ≥ 0.79), Swift, Kotlin, low-level WebSocket.
- Tools: client tools (`useConversationClientTool`) and server tools.
- Auth: public `agentId`, or signed URL / conversation token for private agents
  (React SDK docs, *not read*).
- Fit: agent config lives in their dashboard, so our tool list must be synced or
  passed as overrides — a "native media" session.
- Sources: https://elevenlabs.io/docs/agents-platform/overview ,
  https://elevenlabs.io/docs/eleven-agents/libraries/react-native.md

### 2.8 Hume EVI — Agent with expressive voice — ~$0.04–0.07/min + LLM (*third-party figures*)

- WebSocket EVI; tool use only with a supplemental LLM (Claude, GPT, Gemini,
  Moonshot); supplemental LLM billed separately. Hume's EVI pages redirected to an
  unrelated page during this check → endpoint, audio format and auth *unverified*.
- Sources: https://dev.hume.ai/docs/speech-to-speech-evi/configuration/language-model ,
  https://hume.ai/pricing

### 2.9 Ultravox — S2S-ish ("audio-native" model) agent — $0.05/min, 6-s increments

- REST creates a call → `joinUrl`; join via client SDK (WebRTC), telephony, or
  WebSocket (raw PCM s16le). Playground calls free; free-minute allowance not on
  the FAQ (third-party: 30 min). PAYG concurrency cap 5; 5 calls/s, 30/min.
- Tools: console-defined; client tools exist in SDKs (*detail unverified*).
- Source: https://docs.ultravox.ai/gettingstarted/faq , https://docs.ultravox.ai/api-reference

### 2.10 AssemblyAI Voice Agent API — Agent — $4.50/h ($0.075/min)

- One WebSocket: STT, turn detection, LLM (LLM Gateway), TTS, tools.
  `session.tools` (client function tools) or stored-agent HTTP tools;
  `execution_mode` `interactive` | `hold`; send tool results in the `reply.done`
  handler, not on `tool.call`. Schemas are not validated at `session.update`.
- Sources: https://www.assemblyai.com/docs/voice-agents/voice-agent-api.md ,
  https://assemblyai.com/docs/voice-agents/voice-agent-api/tool-calling

### 2.11 Speechmatics Flow — Agent — paid (price not checked)

- `wss://flow.api.speechmatics.com/v1/flow`, `StartConversation` with functions,
  `ToolResult` (with `NO_RESPONSE_REQUIRED`), no automatic tool timeout, temporary
  keys valid 60 s for direct client connection. A newer "Voice Agent API"
  (`wss://preview.rt.speechmatics.com/v2/agent/<profile>`) is in preview.
- Sources: https://docs.speechmatics.com/flow/function-calling ,
  https://docs.speechmatics.com/flow-api-ref

### 2.12 Cartesia — Parts (Sonic TTS) + Line agents — managed agents $0.03/min

- Line is a **Python** SDK for server-side agents (loopback/passthrough/handoff
  tools). No client-side S2S protocol for us; use Cartesia as a cascade **TTS**.
- Sources: https://docs.cartesia.ai/line/sdk/overview.md , https://www.cartesia.ai/agents

### 2.13 Mistral — Parts — no S2S

- `voxtral-mini-transcribe-realtime-2602` (streaming STT, sub-200 ms, open weights
  Apache 2.0), `voxtral-mini-tts-2603` (TTS, voice cloning), chat models with tools.
  Mistral's own docs describe the S2S loop as **Voxtral Realtime → LLM → Voxtral TTS**,
  i.e. a cascade. Pricing for TTS ~$0.016/1k chars (launch post); free tier *unverified*.
- Source: https://docs.mistral.ai/studio-api/audio/overview

### 2.14 Groq — Parts — free plan, low limits

- `whisper-large-v3(-turbo)` STT (request/response, not streaming), Orpheus TTS
  (`canopylabs/orpheus-v1-english`, Arabic), chat with tools (`openai/gpt-oss-120b/20b`,
  `qwen/qwen3.8-27b`). Base limits shown: 10 RPM / 100 RPD per model — **fine for a
  demo, not for production voice** (every utterance is ≥3 requests).
- Sources: https://console.groq.com/docs/rate-limits ,
  https://groq.com/blog/canopy-labs-orpheus-tts-is-live-on-groqcloud

### 2.15 Anthropic Claude — text LLM only — **paid only**

From the Claude Platform docs (docs MCP, 2026-12-22):
- Current models (Fable 5.2, Opus 5.6, Sonnet 5.6, Haiku 5.5) "support text and image
  input, text output, multilingual capabilities, and tool use." **There is no audio
  input, no audio output and no realtime/voice API.** The OpenAI-compatibility layer
  returns 400 for an `input_audio` content part.
- So Claude can drive this assistant only through a **cascade**: streaming STT →
  Claude Messages API with streaming + tool use (fine-grained tool streaming for
  low-latency tool input; async tools exist on supporting models) → streaming TTS.
  Or let Deepgram's Voice Agent use `think.provider: anthropic`.
- Latency/price pick: `claude-haiku-5-5` (fastest; from $0.10 / $0.50 per MTok),
  `claude-sonnet-5-6` ($2 / $10). The API key must stay server-side → the cascade
  runs in a relay, never on the device.
- Sources: https://platform.claude.com/docs/en/models/overview ,
  https://platform.claude.com/docs/en/cli-sdks-libraries/libraries/openai-sdk ,
  https://platform.claude.com/docs/en/agents-and-tools/tool-use/fine-grained-tool-streaming

---

## 3. Capability matrix

| Provider | Kind | Transport we'd use | Rates in/out | Client credential | Tools from client | Barge-in | Session cap / continuation | RN with today's audio | Free |
|---|---|---|---|---|---|---|---|---|---|
| Gemini Live (`gemini-live-1`) | S2S | WS (Bidi) | 16k / 24k | ephemeral token | yes (async on live-1) | server `interrupted` | ~60 min conn; handle 2 h / 1 h idle | **yes** | **yes** |
| Gemini Live Interactions / duplex | S2S | WebRTC / WS | Opus or 16k/24k | interaction token (30 min) | yes | full duplex | reconnect by id, 24 h | WS yes, WebRTC no | yes |
| OpenAI Realtime | S2S | WS (WebRTC later) | 24k / 24k | `client_secrets` | yes | client truncate (WS) | 60 min, replay | **yes** (WS) | no |
| Azure OpenAI Realtime | S2S | WS / WebRTC | 24k / 24k | key / Entra / ephemeral | yes | same | 60 min | via relay or ephemeral | credit only |
| xAI Grok Voice | S2S | WS | *unverified* | ephemeral token | yes | server_vad | *unverified* | likely | no |
| Amazon Nova 2 Sonic | S2S | HTTP/2 bidi (relay) | 16k / 24k* | none for clients | yes (async) | yes | 8 min, replay | via relay | no |
| Deepgram Voice Agent | Agent | WS | 16k default, cfg | temporary token* | yes (client-side) | yes | per-min billing | **yes** | $200 credit |
| ElevenLabs Agents | Agent | WebRTC (LiveKit) / WS | cfg | signed URL / token | yes (client tools) | yes | — | WS yes; SDK needs LiveKit | plan minutes* |
| Hume EVI | Agent | WS | *unverified* | access token* | with supp. LLM | yes | *unverified* | likely | trial* |
| Ultravox | Agent | WS / WebRTC | s16le, rate* | `joinUrl` | yes* | yes | — | WS yes | 30 min* |
| AssemblyAI Voice Agent | Agent | WS | cfg | temp token* | yes | yes | — | likely | credit* |
| Speechmatics Flow | Agent | WS | cfg | 60-s temp key | yes | yes | — | likely | trial* |
| Cascade (ours) | Pipeline | WS to our relay | ours (16k/24k) | our relay token | yes | relay VAD + cancel | unlimited (we hold history) | **yes** | **yes** with Gemini/Groq parts |

\* *unverified* (see §2).

---

## 4. Design

### 4.1 Core changes (provider-neutral, backward compatible)

1. **`SessionCapabilities`** on `AssistantSession`:
   `{ media: 'pcm' | 'native', toolUpdate: boolean, asyncTools: boolean,
   continuation: 'handle' | 'replay' | 'reconnect' | 'none', textInput: boolean }`.
   `media: 'native'` (WebRTC/LiveKit providers) tells the controller not to start
   our mic/player; levels then come from the session (`LevelSource`).
2. **Continuation instead of resumption handle.** `resumption{handle}` becomes
   `continuation{token: unknown}`; `getConnection({ continuation?, languageCode? })`.
   Gemini puts its handle in it; replay providers put recent transcript + tool
   results (the controller already keeps a `Transcript`); the relay keeps its own.
   Keep `resumptionHandle` as a deprecated alias for one minor.
3. **Playback position for barge-in.** Add `AssistantPlayer.playedMs(): number`
   (sum of samples actually played) and optional
   `AssistantSession.onPlaybackInterrupted?(playedMs)` the controller calls when it
   flushes — the OpenAI-family adapter turns it into `conversation.item.truncate`.
   Also let the controller flush on a *client* VAD for providers without server VAD
   (cascade relay sends `interrupted` itself, so optional).
4. **`usage`** → `{ totalTokens?, inputTokens?, outputTokens?, seconds? }`.
5. **Provider registry + one connection shape.**
   ```ts
   type ProviderConnection = { provider: string } & Record<string, unknown>;
   interface ProviderAdapter { id: string; createSession(): AssistantSession<any>; }
   ```
   The token endpoint answers `{ provider: 'gemini', token, model }` or
   `{ provider: 'openai', clientSecret, model, url }` … and
   `<LiveAssistant>` picks the session by `provider`. **This makes switching a
   server-side config change**: the client ships the adapters, the server decides.
   A new session object is created when the provider changes mid-handover
   (fallback).
6. Docs: replace Gemini-as-example wording in core (L8/L9).

### 4.2 Packages

| Package | Contents | Runs on | Effort (rough) |
|---|---|---|---|
| `@live-assistant/core` | §4.1 | both | 2–3 days |
| `@live-assistant/gemini` (exists) | default model → `gemini-live-1`; async tool flag; later a Live Interactions session (WS first, WebRTC behind `media:'native'`) | client | 1 day (+3 days Interactions) |
| `@live-assistant/openai` | one Realtime-protocol session with `flavor: 'openai' \| 'azure' \| 'xai'`; WebSocket, 24 kHz, truncate on barge-in, `function_call_output` + `response.create` | client | 4–5 days (+1–2 per flavor incl. docs) |
| `@live-assistant/server` (rename/extend `token-server`, keep old name re-exporting) | `mintGemini`, `mintOpenAI`, `mintAzure`, `mintXai`, `mintDeepgram`, `mintElevenLabs`, …; one `createTokenHandler({ providers: [...] })` that tries the chain in order (Gemini first) and returns the first success with its `provider` | Node / Workers | 3 days + 0.5 day per provider |
| `@live-assistant/cascade` | **relay server** (Node/Workers WebSocket) + **client session** speaking our own tiny protocol (`audio`, `text`, `toolCall`, `toolResult`, `interrupted`, `turnComplete`, `transcript`). Relay ports: `SpeechToText` (Deepgram, Gemini `gemini-transcribe-live-1`, OpenAI transcribe, AssemblyAI, Speechmatics, Voxtral Realtime, Groq Whisper chunked), `ChatModel` with streaming tools (Anthropic Claude, Gemini, OpenAI, Groq, Mistral — the last three via OpenAI-compatible chat), `TextToSpeech` (Gemini TTS, Deepgram Aura, ElevenLabs, Cartesia, OpenAI, Groq Orpheus, Voxtral). Barge-in: STT speech-start → abort LLM stream + TTS, emit `interrupted`; sentence-chunked TTS for first-audio latency | relay + client | 2–3 weeks (first STT/LLM/TTS trio), +1–2 days per extra part |
| `@live-assistant/deepgram` | Voice Agent session (client-side functions, `Settings` from the minted config) | client | 3 days |
| `@live-assistant/nova-sonic` | adapter **inside the cascade relay** (relay already holds server creds and speaks our client protocol) | relay | 3–4 days after relay exists |
| `@live-assistant/elevenlabs`, `ultravox`, `assemblyai`, `speechmatics`, `hume` | one session each; WS where possible (keeps RN on our audio), `media:'native'` SDK path optional | client | 2–4 days each |

`@live-assistant/react-native` depends on core + gemini + openai (both pure-JS
WebSocket adapters, no native code) so the drop-in still works with zero extra
installs; heavier adapters are opt-in through a `providers` prop.

### 4.3 Config schema (client)

```tsx
<LiveAssistant tokenEndpoint="https://api.example.com/assistant/token" />          // unchanged
<LiveAssistant tokenEndpoint="…" providers={[gemini(), openai(), deepgram()]} />   // opt-in adapters
```

Server:

```ts
createTokenHandler({
  providers: [
    { provider: 'gemini', apiKey, model: 'gemini-live-1', voice: 'Aoede' },
    { provider: 'openai', apiKey, model: 'gpt-realtime-2.1-mini', voice: 'marin' },
    { provider: 'cascade', relayUrl, stt: 'deepgram', llm: 'anthropic:claude-haiku-5-5', tts: 'gemini' },
  ],
  systemInstruction, tools, languageCode,
});
```

README table (to be written with the code; values as researched):

| Option | Values | Default | What it does |
|---|---|---|---|
| `provider` | `gemini` · `openai` · `azure` · `xai` · `deepgram` · `cascade` · `nova-sonic` · `elevenlabs` · `ultravox` · `assemblyai` · `speechmatics` · `hume` | `gemini` | Which voice service the token endpoint mints for. |
| `providers` (server) | ordered list of the above | `[gemini]` | Fallback chain; first that mints wins. Gemini first by policy. |
| `model` | per provider, e.g. `gemini-live-1`, `gemini-4-live`, `gpt-realtime-2.1`, `gpt-realtime-2.1-mini`, `grok-voice-latest`, `amazon.nova-2-sonic-*` | provider's recommended | Model the session runs. |
| `voice` | provider voice id (`Aoede`, `marin`, `eve`, Aura/ElevenLabs/Cartesia id) | provider default, pinned | Assistant voice. |
| `languageCode` | BCP-47 | device language | Recognition + speech language. |
| `turnDetection` | `server` · `semantic` (OpenAI) · `manual` | `server` | Who decides the user finished. |
| `endOfTurnSilenceMs` | number | 500 | Pause that ends a turn (Gemini, OpenAI `silence_duration_ms`, Deepgram `eot_timeout_ms`). |
| `transport` | `websocket` · `webrtc` | `websocket` | WebRTC only where a native module is installed. |
| `stt` / `llm` / `tts` (cascade) | `deepgram`, `gemini`, `openai`, `assemblyai`, `speechmatics`, `voxtral`, `groq` / `anthropic:<model>`, `gemini:<model>`, `openai:<model>`, `groq:<model>`, `mistral:<model>` / `gemini`, `deepgram`, `elevenlabs`, `cartesia`, `openai`, `groq`, `voxtral` | `gemini` / `gemini:<flash>` / `gemini` | The three parts of a cascade. |
| `sessionLifetimeMs` | number | 30 min | Credential lifetime / max session. |

---

## 5. Phased plan (by benefit: free tier → quality → React Native support)

| Phase | Work | Why now | Cost to owner |
|---|---|---|---|
| 0 | Core neutralisation (§4.1), `<LiveAssistant>` registry, Gemini default `gemini-live-1`, server package with chain | Unblocks everything; `gemini-live-1` is GA, free, async tools, 60-min connections | $0 |
| 1 | `@live-assistant/openai` (OpenAI, then Azure + xAI flavors) | Highest-quality second S2S, pure WebSocket so RN works with our audio; three providers for one protocol | paid only (key + billing) |
| 2 | `@live-assistant/cascade` relay with Gemini STT/TTS + Claude Haiku / Gemini / Groq LLM | Brings Claude, Groq, Mistral, OpenAI chat; an all-Gemini-parts or Groq cascade runs on free tiers; unlimited sessions | $0 on free parts; Claude paid |
| 3 | `@live-assistant/deepgram` | Cheapest hosted route to Claude/Groq voice; $200 credit | credit then ~$0.075/min |
| 4 | Nova 2 Sonic in the relay | AWS customers; async tools | paid AWS |
| 5 | ElevenLabs, Ultravox, AssemblyAI, Speechmatics, Hume (demand-driven) | Completeness | paid |

Each phase is one PR + release in this repo; Recipely adopts by bumping and
changing server config only.

## 6. Risks

- **Free-tier fragility**: Google restricted pooled free Gemini projects after a
  heavy test run (2026-12-03). Never batch-test on production keys; contract tests
  run against recorded frames, live checks are single calls with the owner's go.
- **Barge-in parity**: OpenAI WS needs accurate played-ms; a wrong value leaves
  unheard text in the model's context. Needs a player test.
- **Tool semantics differ**: Gemini sync vs async, OpenAI needs `response.create`
  after a result, AssemblyAI wants results after `reply.done`, Deepgram
  `defer_until_eot`. The adapter must hide these; one shared conformance suite
  (fake socket + recorded frames per provider) keeps them honest.
- **Session caps** (Nova 8 min, OpenAI/Azure 60 min) need replay continuation;
  replay costs input tokens each time.
- **Cascade latency**: three hops; needs streaming STT with endpointing,
  sentence-chunked TTS and a relay close to the APIs. Expect worse first-audio
  latency than S2S.
- **Bundle/native weight**: WebRTC paths need native modules (`react-native-webrtc`,
  LiveKit) and dev builds; keep them opt-in so Expo users are not forced.
- **Docs move fast**: model names changed several times in 2026 (our own docs still
  name a model shut down 2025-12-09). README tables must cite a checked date.
- Several facts are *unverified* (xAI rates/pricing, Hume endpoint, Ultravox client
  tools, Deepgram browser token, Azure ephemeral for WS). Read each provider's API
  reference before its phase.

## 7. What only the owner can do

- Create API keys / accounts (never done by an agent): OpenAI (paid billing),
  Azure resource + deployment, xAI, Deepgram ($200 credit), Anthropic (paid),
  AWS Bedrock access for Nova Sonic, ElevenLabs/Ultravox/AssemblyAI/Speechmatics/Hume
  if those phases are wanted. Phases 0 and the free cascade need only the existing
  Gemini key (and optionally a free Groq key).
- Decide where the cascade relay runs for Recipely (backend box vs Workers Free).
- Approve the Recipely backend's move to `gemini-live-1`.
