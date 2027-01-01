# Optional external language models (BETA)

Open **Settings → API connections → Add an API connection**. Select a
preset or enter a Chat Completions base URL under **Custom**. Save the profile,
test the connection, then choose **Use connection** to restart Capri with it.

For ProxyAPI, use a ProxyAPI key and a full model ID such as
`openai/gpt-5-mini`. The preset uses `https://api.proxyapi.ru/v1`.
See the [ProxyAPI model catalog](https://proxyapi.ru/docs/models).
Capri uses the Windows proxy route when one is configured for ProxyAPI. If
the connection times out before HTTPS starts, check how the VPN or proxy routes
`api.proxyapi.ru`.

For [OpenCode Go](https://opencode.ai/docs/console/harnesses/), select **Custom**
and enter `https://opencode.ai/inference/go/openai/v1` as the base URL. Enter
your API key and a model ID available on your plan. CapriCore supplies the
session header automatically. Connection tests use a separate session.

Enable tool calls and images only if the selected model supports them.
You can still save screenshots with a text-only model. To ask about the screen
or start continuous observation, switch to a model that supports images, such
as a bundled Qwen3.5 model with its vision projector.

Set **Maximum output tokens** in an API connection to control the length of
ordinary replies. Existing connections default to 2,048 tokens. Choose 4,096,
8,192, or enter a custom value up to 32,768. CapriCore reserves at least half the
configured context window for the prompt, so the effective limit is at most
half that window. The provider can enforce a lower limit. Deep Thinking has its
own budgets.

### KoboldCpp on the same PC

In **Custom**, use KoboldCpp's loopback address with the `/v1` suffix, such as
`http://127.0.0.1:5001/v1`. Set Capri's context size to match **Context Size**
in KoboldCpp. KoboldCpp can reuse the part of the prompt that matches its
cached prefix. A context summary, a tool call or another conversation can change
that prefix. [KoboldCpp context settings](https://github.com/LostRuins/koboldcpp.net/blob/main/src/content/docs/docs/settings/context-size.mdoc)

If each reply is slow, export a Capri diagnostic ZIP immediately after a slow
reply. Include the KoboldCpp version, model, configured context size, and the
console lines with the prompt token count, cache reuse and socket error. The
Capri ZIP records the Gateway's context estimate and reserve when available.

### airub

Choose **airub** to fill in `https://api.airub.ru/v1`. Enter an airub API key
and the exact model ID from the [airub model list](https://airub.ru/models).
Check which features that model supports before enabling tools or images.
Use **Test connection** before switching to the new profile.

### Atlas Cloud

Choose **Atlas Cloud** to fill in `https://api.atlascloud.ai/v1`. Enter your
Atlas Cloud API key and copy the full model ID from the
[Atlas Cloud catalog](https://www.atlascloud.ai/models), including the provider
prefix (for example, `deepseek-ai/deepseek-v4-flash`). Leave the base URL as
shown. CapriCore adds `/chat/completions` automatically. Check the model’s
supported features in the [Atlas Cloud documentation](https://www.atlascloud.ai/docs)
before enabling tools or images, then select **Test connection**.

### AI API (aiapi.network)

Choose **AI API (aiapi.network)** to fill in `https://api.aiapi.network/v1`.
Create a key on the [keys page](https://aiapi.network/keys) and copy the exact
model ID from the [model list](https://aiapi.network/pricing.md) (for example,
`gpt-6.1-terra`). Model IDs have no provider prefix. Check which features that
model supports before enabling tools or images, then select **Test connection**.

### Google Gemini

Choose **Google Gemini**, or **Custom** on an older build, with this base URL:
`https://generativelanguage.googleapis.com/v1beta/openai/`.
Use a Gemini API key copied from Google AI Studio and a current model ID available
to that same Google project. Model names and availability change independently of
Capri; copy the exact ID from the provider's current catalog. Save the connection,
test it, then choose **Use connection**.
See Google's [OpenAI compatibility guide](https://ai.google.dev/gemini-api/docs/openai).

The `gemini-1.5-pro` model in older examples has been retired. An unavailable
model produces a provider error such as HTTP 404, independently of key validation;
see the [Google model retirement table](https://firebase.google.com/docs/ai-logic/faq-and-troubleshooting).

The updated key field accepts up to 4,096 characters without requiring a vendor
prefix. It removes copied whitespace and invisible formatting at the outer edges,
plus one surrounding pair of double quotes. Spaces, line breaks or other formatting
inside the key are rejected with an actionable message. Paste the key itself,
without an authorization header or a JSON credentials file. A local **Enter a valid
API key** message happens before any request to Google and does not establish
whether the provider accepts the credential. No real account key is needed for
Capri's development tests.

### Lemonade on the same PC

Start Lemonade and load the model. Choose **Lemonade (local)** for the default
`http://127.0.0.1:13305/api/v1` address and `Phi-4-mini-instruct-NPU` preset.
If your server lists a different ID in `/api/v1/models`, copy that exact ID.
Leave the key blank unless Lemonade was configured to require one. Capri treats
this Phi model as text-only and tests a streamed reply using sample dialogue.
Set Lemonade's model context to 8,192 tokens or higher and match the configured
size in Capri.

For a model on another device on a trusted LAN or hotspot, choose **Custom**
and enter its private IPv4 address and port, for example `http://10.127.0.2:8080`.
An address with no path uses `/v1/chat/completions`. Enter the exact model ID,
confirm that you trust the server, save the connection and test it. If the
server accepts requests without a key, leave the key field empty.

HTTP sends chat content, any attached data and keys without encryption. Use
HTTPS whenever possible. HTTP is available on loopback and, after confirmation,
on numeric addresses in 10.0.0.0/8, 172.16.0.0/12 and 192.168.0.0/16.
The server must listen on its LAN address. Keep access limited to your trusted
network. Public API connections require HTTPS and a key. See the
[Lemonade API reference](https://github.com/lemonade-sdk/lemonade/blob/main/docs/api/openai.md).

This replaces local **language-model inference**, including enabled vision and
initiative. It does not replace speech recognition, voice synthesis or the local
CPU embedding index. Downloaded language models stay on disk; they are not loaded
for API chat by default. Open **Settings → Language model → Use local model**, or
use the **Local/API** selector in the main header, to switch back. Keep enough RAM/VRAM
for any local voice you enable.

Voice can be offloaded independently through **Settings → Voice API**. It is
local by default; see [external TTS](external-tts.md) for its separate opt-in,
credential and speech-only data boundary.

The provider receives conversation context, personality, relevant memories and
tool results. A computer-control task may therefore share inspected application
labels or requested file content. Selected screen images leave the PC when vision
is enabled and used. Full-computer permission does not enable API sharing or
screen observation by itself. Provider pricing, quotas, retention and privacy
terms apply; Capri does not include an account, credit or a universal free model.

The real API key is encrypted with Electron safeStorage/Windows DPAPI for the
current Windows account under `data/secrets/inference-api-profiles.json`. It is never
returned by status IPC, embedded in OpenClaw configuration, placed in child
arguments/environment variables, or included in diagnostic exports. Do not share
your entire private data directory. DPAPI protects stored data, not a compromised
Windows account or a program with access to your process memory.
Changing the provider to a different HTTPS origin requires a new key. The saved
key cannot be reused by a different origin while Capri is restarting.

A loopback-only authenticated proxy adds the real authorization header in the
desktop main process. OpenClaw uses its separate random, per-process proxy token.
Remote requests reject redirects, use bounded sizes/timeouts and return generic
errors without provider error bodies. Screens are interpreted without action
tools; transient PNGs are not persisted in conversation history. Cancellation
aborts the upstream request. An offline provider, missing credits, incompatible
tool/JSON support or an invalid model can still prevent a reply.

Protocol, SSE/tool round-trip, cancellation and secret-redaction tests use isolated
fixtures. A paid live-provider account is not part of release testing. No real
owner API key is required for development tests.
