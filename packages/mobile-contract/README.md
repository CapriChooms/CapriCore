# CapriCore Mobile protocol v1

A single paired phone can send text turns. The integrated desktop host uses the active PC model. The standalone preview host supports isolated chat only. A selected execution target stays fixed for one turn. The phone never resubmits a PC request locally. See [the cross-platform vector](v1.example.json) for deterministic test values.

## Wire format

- The QR payload has six pipe-separated fields. The literal `capri5` is followed by `capri-core.com`, a 32-byte random channel identifier encoded as lowercase hex, lowercase SHA-256 hex of the host's SubjectPublicKeyInfo, 16 random bytes as lowercase hex and the expiration time in Unix milliseconds. The invitation expires after two minutes. Client clocks allow up to 150 seconds in the future.
- Use TLS 1.3, the pinned host public key and DNS subjectAltName for capri-core.com. The client presents its own certificate and proves possession through the handshake. The key stays in Android Keystore. The host's certificate is ephemeral. There is no global certificate store change. The app rejects redirects.
- Compare the first 32 bits of SHA-256 of UTF-8 `nonce|hostPin|clientPin` as an unsigned big-endian integer modulo one million, formatted as six decimal digits. The host must approve the match. The nonce cannot authorize chat on its own. Server identity, client identity and nonce form a binding for this one invitation.
- All operations are HTTPS POST, application/json, with a top-level `v` of 1. Request bodies are limited to 32 KiB. Extra fields are rejected. Raw IPC calls, user-supplied paths and shell commands are never accepted. Responses are JSON except for audio.

| Path       | Other request fields                               | Other response fields                                                                                  |
| ---------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| /v1/pair   | nonce                                              | status = paired after confirmation, capabilities if available                                          |
| /v1/hello  | none                                               | capabilities, busy boolean                                                                             |
| /v1/turn   | id (36-character UUID), text (1–2000 UTF-16 units) | same id, text (1–32000 UTF-16 units)                                                                   |
| /v1/sync   | cursor (empty or SHA-256 hex)                      | cursor only if unchanged, else character, capabilities, permitted sections and optional spoken turn ID |
| /v1/patch  | id, section, base, change                          | applied and revision, or conflict and revision                                                         |
| /v1/audio  | id of completed turn, optional cached boolean      | negotiated Opus or PCM stream                                                                          |
| /v1/revoke | none                                               | status = revoked, host closes                                                                          |

HTTP 400 means malformed input, 403 means authorization failed, 409 means stale revision, busy, duplicate or traffic quota (1,000 requests per rolling eight hours), 503 means execution could not be confirmed. One active turn per host. A turn ID is consumed before inference. No automatic replay. Disconnect signals cancellation and does not guarantee completion or rollback. The PC omits sessionRemainingMs for a session without a time limit. Closing the host or revoking access ends the session. A pause suspends traffic until resume. Reconnects within that session require the same device key. The launcher and the integrated host never share credentials.

## Scope of v1

The integrated host advertises `sync` and an opt-in subset of `history`, `memory`, `settings`, `actions` and `voice`. Additional access starts off for each new session. Without history, a conversation is isolated. The original preview host only advertises `chat`.

The app polls in the foreground every 3.5 seconds while viewing the PC. A changed cursor returns full permitted sections, each with a revision and value. The PC owns the journal, up to 100 complete text pairs, and the editable facts, up to 250. PC history is an in-memory view on Android. Phone conversations and provider keys stay separate. Selecting an external model or voice service on the PC may send it conversation text.

Changes use a unique operation ID and a base revision. Memory accepts `{op:"add",text}`, `{op:"edit",id,text}` and `{op:"remove",id}`. Settings accept one `{field,value}` per request. The server validates the field against the published display schema (60 controls) and uses desktop preference validation. Refresh after conflicts. A client must never silently replay a write.

Voice requires a granted and enabled PC voice. Fetch only a permitted turn ID. In isolated chat only the last four in-session replies qualify. The format is negotiated per request. With shared chat, a newly cached desktop response updates `spoken`. Automatic mirroring sends `cached:true` to prevent duplicate synthesis. Manual playback may synthesize a reply on a cache miss.

### Voice transfer

Clients with an Opus decoder send `X-Capri-Accept-Format: opus-24000-mono-v1` on POST /v1/audio. The desktop selects Opus when it can initialize its encoder. Without this exact offer or when the encoder is unavailable it returns PCM. Both clients must accept PCM from older hosts and reject unexpected formats. Never retry a failed audio request automatically.

The response header `X-Capri-Format` identifies the stream. Each block has a four-byte unsigned big-endian payload size. A zero size ends the stream, with no trailing data. Reject empty streams and decoded audio longer than 180 seconds.

- `pcm16le-24000-mono-v1` carries mono signed 16-bit little-endian samples at 24 kHz. A block holds up to 45 seconds.
- `opus-24000-mono-v1` carries a two-byte unsigned big-endian count of audible samples at 24 kHz followed by 1–5 raw mono Opus packets. Each packet is 20 ms, exactly 80 bytes at 32 kbit/s CBR. Keep codec state across blocks and sentences. Discard 156 samples at the beginning of the first packet only. Use the block's audible count to trim zero padding from the last packet only. Double both counts for 48 kHz decoders. No Ogg container or file cache is needed.

## Mobile 0.3 extensions

Failed job receipts may include a `reason` field. Clients recognize `busy`, `unavailable` and `timeout`. Treat missing or unknown values as a generic failure. Provider error bodies and credentials must stay on the PC.

The optional jobs capability enables POST /v1/jobs with the same id and text as /v1/turn. Use /v1/job with id to check and /v1/cancel with id to stop. Status is running, done, failed or canceled. A running local model may send a partial text snapshot. Only a done response is final. Poll by ID after a network interruption. Up to 24 results are retained in session memory for 10 minutes. A missing result requires checking on the PC. Never start the action again automatically. Closing the host, locking the PC or changing the character ends the session. A new desktop session needs a new QR.

Settings support a schema and single-field reset with field and reset=true. On a conflict, refresh and ask for a new edit. The Android app keeps up to eight separate session identities. Transfer of layout settings by file excludes accounts, keys, content, paired devices and permissions.

The optional inference grant allows the phone's isolated chat to use the paired PC's active model. POST /v1/jobs adds provider=true and history, an array of up to six chronological [question, answer] pairs. Each text is limited to 2000 characters and history to 7000 characters. Normal job polling and cancellation still apply. The model receives only these selected phone turns and the current request. The desktop keeps no owner-chat entry, guest conversation history or speech-replay record for provider jobs. A client must avoid resubmission or fallback to another provider after a failure.

On hosts advertising `phone-personality`, a provider job may add `profile` with `personality` (up to 24,000 characters), `style` (`neutral`, `romantic`, `business` or `wild`), booleans `unrestricted` and `silentAllowed`, `language` (a language tag or `auto`), and `reference` (up to 6,000 characters of dictionary context for the current turn). An empty history opens a fresh context. When silence is allowed, `[[CAPRI_SILENT]]` suppresses the turn on the phone. The profile belongs to the individual job and grants no desktop skill or settings permission. A client reusing a job ID must use the same text, history and profile.

The sync response can include hostStatus. A settings grant allows bounded labels for the desktop version, configured languages, current inference and speech engines, and audio route status. It also exposes telegramPhase and discordPhase as read-only connection states. An inference grant alone allows only the model name, provider type and readiness. These fields contain neither account credentials nor endpoint or hardware identifiers. Availability can change without altering the editable settings revision.

The actions grant exposes a dynamic list in the sync response. POST /v1/action accepts id, action, and only the arguments for that action. Both timer and remind require seconds (1–86400). Only remind accepts a title. The PC must approve each operation. On Windows, Application access includes Notepad. Calculator requires its own permission. Document opens a PC-side text picker up to 16 KiB. Screen returns a single primary display JPEG. No general file, observation or agent API is exposed. Never replay actions. If the result is uncertain, check the desktop.

## Hosted connection in Android 0.5

The only destination is capri-core.com on HTTPS port 443. The PC listener binds exclusively to loopback. Older QR formats and saved addresses cannot start a session. The standalone phone model API remains separate.

1. Both devices verify the public TLS certificate and request HTTP/1.1 Upgrade to capri-relay-v1 on /api/mobile/relay/v1. They require a 101 response. No routing credentials go in URLs or HTTP headers.
2. The PC generates a 32-byte secret for each session. It maintains two spare connections. Each sends ASCII P followed by the raw secret. Its SHA-256 digest is the channel identifier. The relay sends byte 2 on registration and every 15 seconds while waiting.
3. The phone sends ASCII M followed by the 32-byte channel identifier. The relay selects a waiting socket from that channel only. It sends byte 1 to the PC, waits for byte 3 confirming local connection, then sends byte 1 to the phone.
4. The stream now carries mutually authenticated TLS between phone and PC. The relay does not receive the QR nonce or either device's private key. The PC checks the complete route and its ephemeral certificate before showing the QR. Network loss retries registration with backoff. Sleep, locking, revocation or expiry require a fresh invitation.
