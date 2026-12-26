# Computer control

Individual application/folder grants remain the default. To allow supported
actions across local fixed drives, open **Settings → Computer control → Full
computer access**. Read the scope and wait three seconds before confirming.
Turn it off there to restore individual permissions; revocation also stops an
active control session. Windows permissions still apply. Network shares, path
traversal and linked filesystem paths are not granted by this option.

## Realtime computer control on Windows

With **Full computer access** and **Voice input** enabled, press **Start voice
control** in **Settings → Computer control**. You can also type “Start voice
control” in chat, or say “Capri, start voice control” while the microphone is
already on. In Russian, say “Капри, включи голосовое управление”.

Wait for the listening indicator. You can close Settings and switch apps
normally. You only need to say the companion’s name to start the session.

On Windows, CapriCore keeps its screen reader ready between commands. In
supported WinForms apps it can recheck one button or text box without
reading the whole window again. Other apps use the full accessibility
view. If you switch windows while CapriCore is deciding where to click,
it discards the old target, even if you switch straight back. Repeat the
command with the intended window in front.

These checks adapt [Numillyash’s AD-1 work](https://github.com/Numillyash/CapriCore/tree/6a6fba81f20ec7eebe05b0b29a34dbed30459925)
to the existing voice controls. No extra setup is needed.

When the app's list of controls is incomplete, a model with image support
can also look for a visible button, card or list item. For example, try
“Open the second video”. CapriCore counts the matching visible items from
top to bottom and left to right. If the screen has several similar groups,
name the item instead. To switch browser tabs, try “Open the Projects tab”.
Only a single matching tab title can be selected.

If a button is only visible in a screenshot, CapriCore compares the area
around it with a fresh frame just before clicking. A menu that opens over
the button or a page that moves can invalidate the click. For a drag,
CapriCore checks both ends that depend on the image. This check runs
locally and sends no extra image to the model. If the target changed,
wait for the page to settle and repeat the command.

You can take a short breath in the middle of a request. If your voice
starts again just as the first part is ready to send, CapriCore briefly
waits for the speech detector to confirm that you are still talking. A
longer pause can still start a separate command. These checks draw on
[OpenSky’s visual checks](https://github.com/saadkamal/opensky/blob/a227370674f93ba4a640f2d4b939a3c16898a093/app/controls/guard.js)
and [speech handling](https://github.com/saadkamal/opensky/blob/a227370674f93ba4a640f2d4b939a3c16898a093/app/speech.js).

- Say “Next tab” or “Прокрути вниз” to control the active window. If several
  areas can scroll, point at the one you want. “A little more” can repeat a
  verified scroll for up to 12 seconds.
- Try “Go to the third tab and read the first two lines” or “Перейди на
  следующую вкладку, прочитай итог и вернись на исходную”. To search within
  a page, ask to find a phrase. To compare several pages, ask explicitly,
  for example “Compare prices in all three tabs”. CapriCore visits the tabs
  in this browser window and checks short excerpts of visible text. The
  selected model may receive excerpts from several tabs. A comparison needs
  a clearly labelled value with matching units on each page.
- If you ask for several fields to be filled in, review the proposed values
  together. Cancel if a name or value was misheard. A failed operation can
  leave earlier changes in place, so check the page before trying again.
- Ask a question in your own words. For an ordinary question the selected
  CapriCore model receives the transcribed text without a screenshot. For
  questions about what you see, it can read the active window. If spoken
  replies are on, you can hear the answer as well as read it.
- Describe a whole task, such as “Open Calculator and calculate 35 times 12”.
  CapriCore can work across apps and check the result. If it asks for a
  detail, answer while the same session is active. The model can refer to
  the previous request for up to 45 seconds.
- “Open my mail” looks for an installed mail reader. If there is none, it
  asks the default browser to open Gmail. You can also name Gmail or Outlook.

**Privacy.** The microphone listens without a wake word during a session.
Shortcuts work locally. Other speech may be sent as text to the selected API
provider. For screen questions and computer tasks the provider may also
receive window contents and screenshots. Pause before discussing or showing
private information. Check any request for confirmation in Settings within
20 seconds. If the result is uncertain, check the app before repeating it.

The session uses available local speech recognition packs. For an English
Parakeet v2 profile, CapriCore automatically uses multilingual Parakeet v3
when installed. It can also use an installed recognizer with automatic
language detection. Language coverage depends on the installed recognizer
and the selected model. No extra packs are downloaded during a session.

Say “Pause” or “Пауза” to suspend actions. While paused the microphone waits
for resume or stop commands. Say “Resume” or “Продолжай” to continue. Say
“Stop”, “Стоп” or press **Esc** to end control. A microphone started for the
session switches off. An already active microphone returns to its previous
mode. Revoking access ends the session. A session lasts up to 10 minutes
or 80 actions.

“Take a screenshot” requires Screen observation. “Record this window for
3 seconds” uses Clipping and saves a silent video of the active window
(1–30 seconds) in the Clipping folder.

If a command fails, save a diagnostic report soon afterwards. The recent
voice and control events contain stage names and error codes. They omit
spoken words, audio samples, window titles, screenshots and model replies.
The separate [voice control log](privacy.md) can include command text and model
decisions. Attach it explicitly for each report after reviewing the entries.

The **Computer control** settings panel now contains a task field and **Start**.
Enter the whole task there to run the dedicated executor directly, without relying
on the conversation model to select a tool. Ordinary chat can delegate the same
task with `desktop_control run_task`. The active companion and settings display
observation, action and result-checking status. **Esc** or **Stop computer control**
cancels the task, including a model request in progress.

You can also say **"Enable full computer access"** in chat (or **"Включи режим
полного управления компьютером"**). Capri opens the same timed confirmation; it
does not enable access just because the model says so. **"Disable full computer
access"** revokes the grant again.

For a complete task, say **"Use full computer control to open Chrome, search for
Capri and click Images"**. This explicit mode takes priority over separate music,
calculator and browser skills. If permission is missing, Capri requests it first,
then sends the entire original task to the executor without another prompt.
Already granted access needs no repeat confirmation. Closing the confirmation,
stopping the turn or letting it expire prevents deferred execution. General
capability questions do not automatically enable access.
The deterministic chat checks are in `tests/computer-chat.test.mjs`; the isolated
production confirmation flow can be checked with
`node tools/verify/verify-computer-chat.mjs` without starting models or operating
on personal applications.

The host keeps the original goal throughout the task. With an image-capable model,
it interprets the whole active monitor before choosing the first UI action and
refreshes that view as the task proceeds. Windows accessibility supplies field and
control identities, verifies input targets and provides a fallback for text-only
models. A separate completion review
checks the original goal against actual results; completion evidence must match
the observed window/field/label. Repeated unchanged actions, invalid targets and
uncertain native mutations stop rather than silently replaying inputs. Only the
task and final reply enter conversation history; intermediate field values and
images remain transient. Planning and visual interpretation use the selected local
model or the owner's explicitly configured provider. An external model with image
support enabled receives those task screenshots. Structured Discord operations
use their own Windows controls and do not send screenshots of the chat.

In Voice Control, say “Open the general channel”, “Click the third Discord
server” or “Open user settings”. Use the full channel name when several
channels have similar names. Unread and private channel indicators are
ignored for navigation only. Selecting a channel does not send a message.

To switch to an existing browser tab, include the word “tab” and its title.
If the active window cannot be read, Capri can bring a single browser window
forward after finding a unique matching tab. It checks the tab again before
selecting it. Relative commands like “Next tab” stay in the current window.

The executor is bounded to 100 decisions, 80 input actions and ten minutes per
owner request. Early completed milestones remain available after the detailed
history rolls over. This permits longer workflows without unbounded execution.
These controls improve reliability but do not establish parity with any other
assistant: weak models, inaccessible controls and changing application UIs can
still require user help. Native and real-model qualification tools are
`tools/verify/verify-computer-agent.mjs` and
`tools/verify/verify-browser-input.mjs --agent-test`.
`tools/verify/verify-browser-search.mjs` additionally exercises a submitted Google
search with the selected local planner in a disposable Chrome profile. It checks
both results and the explicit human-verification outcome; it never solves a CAPTCHA.

For an owner-requested task, Capri can discover applications registered in Windows
App Paths, open a local `.exe` without command arguments, inspect accessible
controls, type into an inspected non-password field, press keys or combinations,
hold keys for up to two seconds, move/click the pointer and scroll. Applications
without a registered path can be selected in the existing app catalog. This does
not mean every Store application, game launcher or elevated window is supported.

For Chrome or Edge address/search-bar drafts, `desktop_control` offers
`browser_input` with `query` (for example, `Google Chrome`) and `text`. It opens or
focuses the requested browser, verifies its actual editable address field using
Windows UI Automation, writes the draft and verifies the resulting value. It does
not press Enter. Background screen observation is not required. Individual launch
and text grants still apply outside Full computer access, including confirmation.
Multiple windows can be selected by a unique `windowTitle`; Capri discovers
internal IDs itself rather than asking the owner to provide them.

The task executor also has `browser_search`: it enters a Google search URL,
checks the actual focused omnibox in the same window, and submits it once. It
waits for results before accepting a completion claim. A human-verification page
stops the task with an explanation. `browser_input` remains draft-only. Unused
model arguments (such as an Enter key attached to a draft action) are never
recorded as executed actions.

When you explicitly request a page search field, Capri opens the actual Google
home page if necessary, clicks and fills its search field, then submits it once.
It distinguishes this from Chrome's toolbar and a new-tab search proxy. The
executor handles localized search labels and Chrome's shortened address display.
Opening image results alone does not satisfy a request for fullscreen: the actual
window state must confirm fullscreen before completion can be accepted.

Pointer moves use a short eased path. `drag` takes a source and destination from
the latest observation in the same application, checks the foreground throughout
the motion and releases the held button on completion or cancellation. It can
hold Ctrl, Shift or Alt during the drag. Clicks support left/right/middle buttons
and double-clicks; context menus belonging to the observed application remain
usable without accepting a covering window from another application. Text entry
supports replacement and appending. Trusted
Explorer taskbar buttons can switch to an application named in the task. Capri
rechecks the new foreground application's identity before using its controls.
Visual observation covers the entire monitor containing the active window,
including the taskbar and visible parts of other windows. After a switch Capri
captures the monitor containing the newly active window.

**Settings → Computer control → Control effects** provides Capri and Blackwall
procedural styles, an intensity slider, a separate cursor/trail switch and pointer
movement duration (zero means instant). Preview runs for three seconds without
granting control or starting a task. Effects draw at the edges; the center remains
transparent. Turning decorative effects off keeps the active-control indicator.
Windows reduced-motion preferences reduce animation. The normal Windows cursor
is preserved outside the session. Indicator loss stops active input.

Dense accessibility trees are compacted before planning, with visual targets
reserved first so they cannot disappear behind long UI lists. Legacy Qt text
fields can use their verified ValuePattern when the provider cannot reliably
report focus; browser text uses real input events. Buttons are never admitted as
text fields merely because a provider exposes a writable value.

Window titles supplied by the planner are used only when present in the owner's
goal. An explicit selection-only response can be resolved using its sole real
window or the currently observed matching window. Ambiguous selections require
owner input and are not counted as completed steps. Uncertain mutations are never
retried through this mechanism. Diagnostic reports include bounded action names,
outcomes and failure categories, without typed text, window titles or screenshots.

Application-name lookup also works for launch and inspection. Full-access
discovery returns usable temporary app IDs without changing individual grants;
revoking Full computer access removes those temporary capabilities. A verified
launch binds follow-up inspection to the same owner turn and window for up to
45 seconds. It cannot select an app implicitly in a different turn. A launch
receipt alone never replaces an explanation of an unfinished typing task.

The browser helper first selects a unique verified address field directly. When
needed it uses Chrome's documented [address-bar shortcut](https://support.google.com/chrome/answer/157179)
only to focus browser chrome. It rejects editable page content and uses
[ValuePattern](https://learn.microsoft.com/en-us/dotnet/api/system.windows.automation.valuepattern.setvalue)
to enter and verify the text. If the provider or target cannot be verified, it
stops instead of typing into an arbitrary foreground control.

A general multi-step session must begin explicitly, show its border on every connected
display, and register **Escape** as an emergency stop before input is admitted.
The main window also shows **Stop computer control**. A session is limited to ten
minutes and 80 input steps. It ends on Escape, revocation, hiding Capri, locking or
suspending Windows, shutdown, or completion/cancellation of the owner turn. Escape
also cancels the current reply so the model cannot restart control in the same
turn. A new owner request is required to start again.

Each input requires a recent observation. Windows handle, process ID and process
start time must still match the foreground window; stale targets cannot be reused.
Observe again after input to verify the result. Only inspected UI fields permit
text entry. Vision provides bounded click targets, not executable instructions;
screen/app content is untrusted data. Injected keys/buttons are released during
cancellation and after each completed action. Mutations use the existing operation
journal and are not automatically replayed after an uncertain completion.

In games, scan-code input can work where the game accepts normal Windows input.
Raw-input-only, anti-cheat-protected and elevated games may reject it. Capri does
not bypass those protections or elevate itself. Exclusive fullscreen can prevent
the border being visible; use windowed/borderless mode for control. Do not rely on
the companion for timing-critical actions. Per-application automation remains more
predictable for a simple launch or browser address than general screen clicking.

With an external AI provider enabled, the provider-sharing notice still applies
to inspected content and selected images. Full-computer access does not enable a
remote provider, microphone or background screen observation automatically.

## DaVinci Resolve assembly (BETA)

When Resolve is the foreground application and its installed local scripting
interface is available, computer observation also includes the active project's
media-pool clips and actual timeline segments. Capri can create and save a new
timeline from ordered source-frame ranges using Blackmagic's own `fuscript`
interpreter. No extra Python package is needed for this integration.

Ranges exposed to the model are inclusive: frames 0 through 47 contain 48 frames.
The host checks explicitly requested ranges before editing, then verifies source
IDs, source offsets, durations and adjacency against Resolve's actual timeline.
An existing timeline with the requested name is preserved and the operation
fails. A failed operation may leave a partial new timeline; it is never silently
deleted or retried. Stop cancels subsequent actions, and does not undo an edit
that Resolve has already committed.

This path does not enable external scripting, network access or change Resolve's
preferences. If the installed interface is unavailable, Capri retains the normal
UI path; advanced editing and inaccessible canvases can still need help. Basic
assembly qualification uses matching source/project frame rates; mixed-rate
projects are not yet qualified. Mouse-only instructions retain the UI path.

Open a disposable project containing a synthetic video of at least 120 frames,
set `CAPRI_VERIFY_RESOLVE_PROJECT` to its exact name and `CAPRI_VERIFY_MODEL` to
the local model, then run `node tools/verify/verify-resolve-assembly.mjs`.
It creates a uniquely named new montage and checks two adjacent 48-frame ranges.
The complete native input check is `node tools/verify/verify-input-workflow.mjs`;
it covers copying/pasting, double/right/middle clicks, an owned context menu,
Ctrl-drag and smooth pointer motion, restoring the clipboard afterward.

## Real-application benchmark

`tools/verify/computer-control-scenarios.json` defines 50 development cases and
20 separate holdout cases. Each specifies fixture inputs, real applications and
observable completion evidence. Keep the holdout cases separate while tuning.
Count a pass only when the agent reports completion and the independent checks
agree. Report unavailable apps, policy stops, and partial outcomes separately.

`tools/verify/benchmark-computer-control.mjs` prepares a new scratch directory
per run. Its live runner covers Windows Calculator, scratch Notepad, and the
Explorer rename cases D11 and H06. It uses the production planner and control
indicator with an independently armed Escape stop. Select a dedicated real
window before starting. The runner pins its process and window identity,
observes again after input, and checks actual UI or file state.

`tools/verify/benchmark-browser-catalog.mjs` supports 11 Chrome and Edge cases
in disposable profiles on loopback. `tools/verify/benchmark-office-control.mjs`
supports D39 in a selected blank Word document. The Office and Paint proof
helpers independently check output files. They can be used after running a
task and do not count as real-application runs on their own.

Run `node tools/verify/summarize-computer-control.mjs --since <ISO timestamp>`
to assemble the model-by-case matrix. It separates setup blocks and missing
checks from failures after a model run, and identifies results handled by the
native Calculator path without a planner request.
