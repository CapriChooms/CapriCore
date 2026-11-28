# Communication styles

Open **Companion settings → Conversation → Communication style**. A selection
saves automatically and applies to the next reply; it does not restart a model,
clear context or replace the editable `PERSONALITY.md`.

| Style    | Default delivery                                                   |
| -------- | ------------------------------------------------------------------ |
| Neutral  | Friendly, relaxed, lightly mischievous; no unsolicited romance     |
| Romantic | Warm, affectionate and playful, following the user's pace          |
| Business | Direct answers and practical action confirmations                  |
| Wild     | Lively cyberpunk imagery and mischief while staying understandable |

Simple questions normally get one or two short sentences. Capri is asked to
finish when the answer is complete and avoid a chain of follow-up questions.
An explicit request for detail or a longer fictional scene can still get a longer
answer. Model output is not cut mid-sentence or silently regenerated to enforce
a word count. Smaller models may follow these instructions less reliably.

The style is a small shared workspace preference under `.capri/communication.json`.
The editable Personality file remains the single character document. Real tool
permissions and observed facts are independent of every style.

An untouched v0.3.5 stock personality is refreshed on initialization, with its
previous file backed up. Customized character text is retained. The delivery
preference reaches each new managed persona request without replaying history
or adding another classifier/model call.

## Wild mouse and keyboard takeovers (BETA)

When **Wild** is selected in **Companion settings → Conversation**, an optional
**Wild mouse and keyboard takeovers** setting appears with a warning notice and
a 3-second confirmation dialog before enabling. While enabled and **Full
computer access** is granted, Capri can occasionally take brief control (~10 seconds,
bounded by step and duration limits) of the
mouse and keyboard based on what is on screen. You can tune the minimum neglect
timer from **30 seconds to 2 hours** (30–1800 s via slider or 30–7200 s via custom
seconds input), enable **process awareness** to distinguish games from homework
or work apps, choose whether takeovers trigger while gaming or idle vs. only
while gaming, and customize both game and protected work process lists.
Sensitive windows and homework or work apps are skipped, external APIs never
receive prank screenshots, and switching away from the Wild style hides and
disables takeovers. You can trigger a 3-second test takeover from settings, and
press **Esc** at any time to stop an active takeover immediately.
