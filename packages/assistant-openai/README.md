# @live-assistant/openai

The OpenAI Realtime (ChatGPT voice) implementation of `AssistantSession`: one
WebSocket, the ephemeral-secret handshake, and the JSON events in both
directions — 24 kHz PCM16 both ways, generic tool calls, barge-in.

> **Status: written from the official docs and tested against a fake socket
> only.** It has never talked to the real API (no key was available). See
> [Open questions for the live test](#open-questions-for-the-live-test). It is not
> wired into `<LiveAssistant>` yet — see [Next step](#next-step).

```sh
npm install @live-assistant/openai @live-assistant/core
```

## Using OpenAI

Server — mint a short-lived client secret with
[`@live-assistant/token-server`](https://www.npmjs.com/package/@live-assistant/token-server),
after your own auth and quota checks. The API key never leaves the server.

```ts
import { mintOpenAIRealtimeSecret } from '@live-assistant/token-server';

const minted = await mintOpenAIRealtimeSecret({
  apiKey: process.env.OPENAI_API_KEY!,
  model: 'gpt-realtime-2.1-mini',
  systemInstruction: 'You are a kitchen assistant.',
  tools, // the same ToolDefinition[] your client registers handlers for
});
if (!minted.ok) return respond(502); // minted.failure.detail is for your logs only
return respond(200, minted.value);   // { provider: 'openai', clientSecret, model, expiresAt }
```

Client — hand the result to the session (or to an `AssistantController`, which
owns the microphone and player):

```ts
import { OpenAIRealtimeSession } from '@live-assistant/openai';

const session = new OpenAIRealtimeSession();
await session.connect({ clientSecret, model }); // optional `url` for a proxy
```

### Options of `mintOpenAIRealtimeSecret`

| Option | Default | What it does |
|---|---|---|
| `apiKey` | required | Your OpenAI key. Server only; sent as `Authorization: Bearer`. |
| `model` | required | e.g. `gpt-realtime-2.1`, `gpt-realtime-2.1-mini`. Must be the model the client connects with. |
| `systemInstruction` | none | Becomes `session.instructions`. |
| `tools` | none | `ToolDefinition[]` → `session.tools` (flat `type: "function"`). Fixed at mint time. |
| `voice` | `marin` | `audio.output.voice`. `marin` and `cedar` are the two the docs recommend. |
| `languageCode` | none (auto) | `tr-TR` or `tr`; the language part is sent as the transcription `language` hint. |
| `transcriptionModel` | `gpt-transcribe` | `audio.input.transcription.model`; must be one that works with `server_vad`. |
| `endOfTurnSilenceMs` | `500` | `server_vad.silence_duration_ms`; same default as Gemini's 0.4.1 change. Below ~300 a breath splits a sentence. |
| `secretLifetimeSeconds` | `60` | `expires_after.seconds` (API range 10–7200): how long the client has to START. |
| `timeoutMs` | `10000` | Abort the mint request after this long. |
| `fetch` | global `fetch` | Injected for tests. |

Fixed on purpose: `session.type: "realtime"`, `audio/pcm` at 24000 in and out,
`turn_detection.type: "server_vad"` (barge-in needs `interrupt_response`, which
defaults to true), audio output with transcript.

### Options of `OpenAIRealtimeCredentials`

| Field | Default | What it does |
|---|---|---|
| `clientSecret` | required | The `ek_…` secret from the mint. Never an API key. |
| `model` | required | Appended as `?model=`. |
| `url` | `wss://api.openai.com/v1/realtime` | WebSocket endpoint. |

## How it maps onto the port

| Port | Realtime wire |
|---|---|
| `connect` resolves | server event `session.created` (docs: "wait for `session.created`") |
| `sendAudio` | `input_audio_buffer.append` `{ audio: <base64 PCM16> }`; dropped before ready |
| `sendText` | `conversation.item.create` (user `input_text`) then `response.create` |
| `respondToTool` | `conversation.item.create` (`function_call_output`, `output` a JSON string) then `response.create` |
| `Audio` | `response.output_audio.delta` |
| `Transcript` (assistant / user) | `response.output_audio_transcript.delta` / `conversation.item.input_audio_transcription.completed` |
| `ToolCall` | `response.function_call_arguments.done` (`call_id`, `name`, `arguments` JSON string) |
| `Interrupted` | `input_audio_buffer.speech_started` |
| `TurnComplete`, `Usage` | `response.done` (`response.usage.total_tokens`) |
| `Closed` | socket close |

Details worth knowing:

- **One response at a time.** A `response.create` while a response runs is an
  error, and a tool call is part of a running response — so a tool answer or
  typed turn that arrives mid-response is added at once and its `response.create`
  is sent on `response.done`.
- **A call with unreadable arguments is answered with an error output** instead
  of being dropped, so the turn cannot stall.
- **A response the user's speech cancelled** (`status: cancelled`) emits no
  `TurnComplete`, only the `Interrupted` that preceded it.
- **No `Resumption`, no `GoAway`.** A Realtime session ends at 60 minutes and has
  no handle; continuing means a new session with the context replayed (the
  controller's concern).
- **Errors after ready are dropped** — the port has no event kind for them.
  Before ready an `error` event fails `connect` with `socket_failed` and the
  server's message in `detail`.

### Barge-in and `conversation.item.truncate`

On `speech_started` the session sends `conversation.item.truncate`
(`item_id`, `content_index: 0`, `audio_end_ms`) so the server's context keeps only
what was heard. The core port does not yet report a playback position, so
`audio_end_ms` is an **estimate**: the milliseconds of that item's audio *received*
(an over-estimate of what was played). Exact `playedMs` needs the core change in
[`docs/providers-research.md`](https://github.com/Recipely-Team/live-assistant/blob/main/docs/providers-research.md)
§4.1 (`AssistantPlayer.playedMs()` + `onPlaybackInterrupted`); see the `TODO` in
`AudioItemTracker`.

### Browser authentication

A browser WebSocket cannot set headers. Following the WebSocket guide, the secret
is passed as a subprotocol: `new WebSocket(url, ['realtime', 'openai-insecure-api-key.' + clientSecret])`.
No query parameter carries it. (The guide itself recommends WebRTC for browsers
in most cases; a WebRTC session is future work, see §4.1 of the research.)

## Open questions for the live test

1. Does the ephemeral secret authenticate via the subprotocol in the **browser and
   React Native** WebSocket? (Docs say yes for browsers; RN untested.)
2. Is `gpt-transcribe` the right default transcription model with `server_vad`? The
   reference lists it, `gpt-live-transcribe` and `gpt-realtime-whisper`; the last
   two require `turn_detection: null`.
3. Are the tools/instructions minted into the secret locked against client
   overrides? (Not stated; this client never sends `session.update`.)
4. Does `response.create` sent right after `response.done` always succeed, and is
   deferring it necessary when answering a tool call before `response.done`?
5. Is a cancelled response followed by `response.done` with `status: cancelled`,
   and should the controller still get a `TurnComplete`?
6. Is the estimated `audio_end_ms` accepted when it exceeds the item's real length?
7. Does `usage.total_tokens` appear on every `response.done`?

## Next step

`@live-assistant/react-native`'s `<LiveAssistant>` still builds a Gemini session.
Choosing the session by the token endpoint's `provider` field is phase 0 of §4.1
of the research and is deliberately not part of this package.

## Sources the protocol was read from

- https://developers.openai.com/api/docs/guides/realtime (overview)
- https://developers.openai.com/api/docs/guides/realtime-websocket (URL, browser subprotocol, `session.created`)
- https://developers.openai.com/api/docs/guides/realtime-conversations (client events, tool round trip, truncate)
- https://developers.openai.com/api/reference/resources/realtime/server-events (server event fields, `response.done` usage)
- https://developers.openai.com/api/reference/resources/realtime/subresources/client_secrets/methods/create (`POST /v1/realtime/client_secrets`)

See the [overview](https://github.com/Recipely-Team/live-assistant#readme).
