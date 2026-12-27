# CapriCore skill guide

Open **Settings → Skills** and select a name to follow along. Screenshots were taken during development of 1.5.0 on Windows. Some labels may differ. Available controls depend on your platform, hardware and permissions.

[← Back to the README](../../README.md#skill-directory)

**Talk and share**  
[Mobile connection](#mobile-connection) · [Telegram](#telegram) · [Voice input](#voice-input) · [Spoken replies](#spoken-replies) · [Attachments](#attachments) · [Voice calls](#voice-calls) · [Discord presence](#discord-presence)

**Think, search and remember**  
[Deep thinking](#deep-thinking) · [Web search](#web-search) · [Calculator](#calculator) · [Conversation memory](#conversation-memory) · [Local Brain](#local-brain) · [Private memory](#private-memory)

**Play, listen and react**  
[Chess](#chess) · [Spotify](#spotify) · [YouTube Music](#youtube-music) · [Music listening](#music-listening) · [Avatar interaction](#avatar-interaction) · [Initiative](#initiative)

**Use the desktop**  
[Clipping](#clipping) · [Timers and reminders](#timers-and-reminders) · [Screen observation](#screen-observation) · [Application access](#application-access) · [File access](#file-access) · [Computer control](#computer-control)

**Build and automate**  
[Coding mode](#coding-mode) · [Task training](#task-training) · [User tools](#user-tools)

In **Settings → Skills**, the switch beside a skill enables it. Where available, the toolbar setting controls the shortcut separately. In 1.5, click **Apply changes** to keep your edits or **Discard changes** to undo them. Deep thinking, Web search and Attachments also have message-bar shortcuts. Voice input has its own microphone controls.

[Skill registry](../../packages/skills/src/settings-catalog.mjs) · [Settings guide implementation](../../apps/desktop/renderer/settings-guide.mjs) · [Code license](../../LICENSE)

## Mobile connection

**Phone mode works independently of your PC.** Timers, notes and the calculator work offline. To chat, connect your own API provider. Cloud chat requires internet access.

[Download the public Android app](https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk) for Android 10 or later. Starting with 1.0.0, the public package (`com.capricore.mobile`) installs alongside the test app (`com.capricore.mobile.prototype`). Data and pairings stay in the test app. Keep it installed if you still need them and pair the public app separately.

The QR code in the README opens this guide. A pairing code is created on your computer for your devices only.

**Pairing is optional.** Pair to use the PC model from your phone. You can continue your desktop conversation or keep the phone chat separate.

![Mobile connection in 1.5 showing session permissions before a QR code is created](ui/mobile.png)

1. **Start on the PC.** Enable **Mobile connection** and apply the change. Choose which permissions to grant. To receive PC timer alerts on your phone, allow timer notifications and pair again after changing permissions. For a separate chat, keep **PC model for an isolated phone chat** and turn off **Shared conversation**.
2. **Create a fresh invitation.** Choose **Show QR code** and keep Settings open. In CapriCore Mobile on Android 10 or later, open **Devices → Scan QR** and request pairing within two minutes. Keep the QR code private.
3. **Compare the six digits.** Approve the request on the computer only if both devices show the same number. Reject unexpected requests. Timers, apps, file actions and snapshots still need confirmation on the PC.
4. **Try the connection.** Ask a question in PC mode. If the connection drops, use **Retrieve result** to check the original request before sending it again. A session lasts up to eight hours. Create another QR code when it expires.

Both devices need internet access. They can use different networks. The relay at capri-core.com forwards encrypted messages and can see network addresses, timing and traffic volume. No port forwarding is required.

[Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## Telegram

Connect a dedicated bot to the desktop app for private messages, reminders and commands. Keep CapriCore running on the PC.

![Telegram settings in an offline 1.5 test profile with empty bot token and account fields](ui/telegram.png)

The yellow banner in this screenshot belongs to the offline test profile. Use the normal desktop app for a live bot.

1. **Create a bot.** Use the /newbot command in @BotFather. Copy the token into **Bot token**. Keep it private and stop any other service polling this bot.
2. **Set the owner.** Enter your numeric Telegram user ID. Your username and the bot’s ID will not work. Review whether to share the owner’s desktop conversation with Telegram.
3. **Add guests only if needed.** You can allow up to 16 guest IDs. Each guest has a separate conversation and permissions. Review memory, reminders and notification access before saving.
4. **Verify access.** Save the connection and start a private chat with the bot from an allowed account. Try the menu and a short message. Remove guest access when it is no longer needed.

[Telegram setup and access rules](../telegram-development.md) · [Telegram settings source](../../apps/desktop/renderer/telegram-panel.mjs) · [Back to skill index](#capricore-skill-guide)

## Voice input

Choose a recording input, listen to the mic test, then call the active character by name. Adjust the pause after speech if Capri answers before you finish.

![Voice input settings in CapriCore 1.5](ui/microphone.webp)

1. **Call the active character by name.** Turn on the toolbar microphone and say the active character’s name. Switching characters also changes the name used to start listening.
2. **Show the voice input shortcut.** Enable the skill in the sidebar. Its toolbar shortcut controls wake-phrase listening. The mic in the message bar captures speech on demand.
3. **Select the recording input.** Choose a physical mic or a virtual input carrying your voice. Refresh devices after connecting a new one.
4. **Listen to your microphone.** Listen to the selected input and watch the meter. Use headphones to avoid feedback.

<details>
<summary><strong>Continue the in-app walkthrough</strong></summary>

5. **Amplify a quiet microphone.** 100% keeps the original level. Raise it gradually and reduce it if speech clips or background noise becomes distracting.
6. **Choose the recognition language.** Automatic follows the conversation language when a recognition pack is available. Apply the change, then turn the microphone back on.
7. **Install missing recognition components.** Install and enable downloads the components needed for the selected recognition language. Keep Capri open while it runs.
8. **Speech recognition model.** Pick Parakeet v2, Cohere Transcribe 2 or Nano, then apply the choice. CapriCore uses the default model for any language outside the chosen model’s supported languages.
9. **Set the pause after speaking.** A short pause lets Capri answer sooner. Increase it if she interrupts your thought. Reset to 1 s restores the usual pause.
10. **Restore Capri at the wake phrase.** Enable this to show the window when voice activation hears her name while Capri is in the tray.
11. **Choose a wake sound.** Pick a tone, a short custom file, Capri’s voice, or silence. Custom audio can be up to ten seconds.
12. **Pick the spoken acknowledgement.** Choose a phrase and prepare it once with the current voice. Capri uses a signal tone while a prepared sample is unavailable.
13. **Set the wake acknowledgement volume.** Set how loud the acknowledgement is and select Play to test it.

</details>

[Guide source](../../apps/desktop/renderer/settings-guide-core.mjs) · [Back to skill index](#capricore-skill-guide)

## Spoken replies

Install a local voice for the active character or configure a voice API. Play the preview to hear the selected voice and effects before using them in chat.

![Spoken replies settings in CapriCore 1.5](ui/voice.webp)

1. **Reply audio cache.** Use Listen again on a reply bubble in the main window or on the desktop. Keep recent audio in memory for replay, or set the cache size to zero to synthesize it again each time.
2. **Choose a voice for the active character.** Choose a spoken voice offered for your character. If the voice is missing, use Install in Spoken replies, then apply the selection.
3. **Breeze TTS playback.** Preparing the whole reply adds a longer wait before speech, then plays it without waiting for each sentence.
4. **Set up a local voice.** Local opens speech settings for this PC. The source status shows which voice Capri actually uses.

<details>
<summary><strong>Continue the in-app walkthrough</strong></summary>

5. **Switch back to local voice.** Use local voice turns off the external voice connection and returns to the selected local voice.
6. **Choose the speech language.** Automatic follows the conversation language. Text replies only silences speech. Choose a specific language if your voice supports it, then apply.
7. **Install the missing voice.** Install downloads the voice for the selected speech language. In the Voice unavailable warning, Characters opens voice pack management and Spoken replies opens voice setup.
8. **Choose where the voice model runs.** Choose an available device for local speech, then save and restart CapriCore. If the saved GPU is incompatible with the active voice engine, speech uses Automatic and keeps the saved selection. Local · CPU or Local · GPU shows the device in use after the voice starts.
9. **Filter voices by language.** Choose the intended speech language to see the compatible Hugging Face voices.
10. **Choose a local voice model.** Choose a voice from the list for the selected language. Its source, disk size and installation status appear below.
11. **Check voice hardware requirements.** Check which devices the selected voice supports. Breeze can use Vulkan on compatible GPUs. Russian Qwen can use the CPU or a GPU with the appropriate NVIDIA CUDA or AMD ROCm runtime installed.
12. **Enable NVIDIA acceleration for Russian Qwen.** Select the installed Russian Qwen voice in Voice models. For Johnny, choose Johnny Silverhand · Qwen3-TTS 1.7B. Select Install NVIDIA acceleration, then refresh devices and choose an available NVIDIA CUDA GPU or Automatic. Automatic can use a supported GPU with at least 6 GiB of available VRAM.
13. **Download a voice.** Download the chosen model first. Cancel download interrupts preparation of that model.
14. **Use a downloaded voice.** Use this voice model activates the downloaded voice. Try a short reply after selecting it.
15. **Set up a Breeze voice.** Select Breeze for English or Mandarin. Read and accept the model license before downloading. Import a .breeze profile you have permission to use, then activate the downloaded model. Breeze uses Vulkan on compatible GPUs and can run on the CPU.
16. **Choose recordings for voice training.** Choose recordings you have permission to use. Use separate takes and keep clips from the same scene together. Review transcripts before importing.
17. **Review recordings and choose a reference.** Check each clip’s words and select a clear, neutral reference. Import reviewed recordings saves the set for later. Import and train starts training immediately.
18. **Train the local voice.** Start training on the reviewed recordings. It runs on this PC and can be stopped with Cancel training.
19. **Check and apply the trained voice.** Listen to the result. Apply trained voice selects it for future speech.
20. **Open the cloud voice settings.** Voice API opens the external speech settings. Cloud speech uses its own provider and connection.
21. **Choose the voice provider.** Choose your speech service. For another OpenAI-compatible provider, use its API endpoint and credentials.
22. **Enter the provider’s voice API key.** Create a voice API key with the provider and paste it here. A ChatGPT sign-in and a voice API key are separate.
23. **Enter the voice model ID.** Copy the exact model ID from the voice provider. The choice must support the selected voice.
24. **Enter the voice name or ID.** Use the name or ID listed by your provider. Try the connection to hear how this voice sounds.
25. **Enter the server address.** For compatible services, enter the base API URL from the provider’s documentation.
26. **Save and test the connection.** The test plays a short sample and may use provider credit. Check the key, model and voice if there is an error.
27. **Enable cloud speech.** Enable Use cloud voice after a successful test. The voice request contains the text Capri will speak.
28. **Remove the voice connection.** Remove the saved service when you no longer want to use its voice.
29. **Turn on voice effects.** Voice effects change playback of Capri’s spoken replies. Enable them to hear the processing.
30. **Choose an effect preset.** Choose a ready-made sound, then adjust individual sliders if you want to make it your own.
31. **Set the effect strength.** Intensity changes the overall strength of the processing.
32. **Blend the original and processed voice.** Lower Effect mix to make the original voice clearer.
33. **Add a room sound.** Reverb gives the voice a sense of space. Reduce it to keep words crisp.
34. **Add a short echo.** Short delay adds a faint repeat after each sound.
35. **Shape the radio sound.** Radio filtering narrows the tone like a radio transmission.
36. **Control voice glitch frequency.** Raise this setting to hear more electronic interruptions in the voice.
37. **Blend in a synthetic layer.** Raise the blend to make the electronic layer more prominent.
38. **Tune the electronic layer.** The carrier frequency changes the pitch of the synthetic layer.
39. **Reset the voice effects.** Reset to clean restores the clean effect settings.
40. **Listen to the voice.** The preview uses the current voice and effect settings. If it is silent, check the source, language and Audio output.

</details>

[Guide source](../../apps/desktop/renderer/settings-guide-core.mjs) · [Back to skill index](#capricore-skill-guide)

## Attachments

Drop or paste a file into chat, or use the paperclip. Capri can read document text, inspect images with a vision model and sample frames from supported GIFs and videos.

![Attachments settings in CapriCore 1.5](ui/attachments.webp)

1. **Check which formats the current model can read.** Attach a file with the paperclip, drag it into the message box or paste it. The list below reflects the active model’s capabilities.
2. **Choose a readable document.** Capri extracts document text. If the PDF is an image-only scan, attach the relevant page as an image or paste a text excerpt.
3. **Use a model that can see images.** A vision-capable model is required. The parts used in a cloud request go to the active provider.
4. **Share relevant frames.** Capri samples visual frames from supported GIFs and videos. For exact detail, attach the individual frame.

[Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## Voice calls

Preview the avatar, then choose **Capri Camera** in your call app. On Windows, set up a virtual microphone to mix your own mic with Capri’s replies and adjust her call volume separately.

![Voice calls settings in CapriCore 1.5](ui/calls.webp)

1. **Show Capri in your call.** Turn on the camera and check the preview. It shows Capri’s current pose, expression and animation. Then choose Capri Camera in your call app.
2. **Set the camera background.** Choose a color or a PNG or JPEG up to 12 MB. The image is cropped to fill the frame. Remove image returns to the color, and Reset restores the default.
3. **Connect the virtual microphone.** Set up automatically combines your microphone and Capri’s voice. Select the virtual recording device shown here as your call app’s input and keep your regular speakers or headphones.
4. **Review the optional VB-CABLE installation.** If the installer is offered, review the vendor’s license before consenting to the Windows driver installation.
5. **Select an existing virtual audio cable.** Choose the cable’s playback endpoint here. In the call app, use the matching recording endpoint as the microphone.
6. **Mix your microphone into the call.** Enable this to send your microphone together with Capri’s voice. Stop call output before changing a live route.
7. **Send spoken replies to the call.** With call output active, this shares Capri’s spoken replies. Voice previews play locally.
8. **Adjust Capri’s call volume.** This slider changes Capri’s level in the call only. Set it to 0% to mute her there.
9. **Choose where a single reply plays.** This allows the Ask Capri in call action. Capri can choose local speakers or speakers and the call for that request.
10. **Include sound from the call.** Turn on Capri’s microphone first. Check that Audio includes the sound you want to share. Headphones help avoid feedback.
11. **Let callers wake Capri by name.** When system audio is active, callers can call Capri by name. If automatic sending is enabled, recognized wake requests can go to the selected model.

[Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## Discord presence

Enter your Discord Application ID, enable activity sharing in Discord Desktop and refresh the connection. Friends can see that you are using Capri. The activity omits conversation text.

![Discord presence settings in CapriCore 1.5](ui/discord.webp)

1. **Get your Discord Application ID.** Open the Developer Portal, create an application named Capri, then copy its numeric Application ID from General Information.
2. **Show Capri in your Discord activity.** Turn on activity sharing in Discord Desktop and keep it open. This status shows that you are using Capri. It contains no conversation text. Apply settings after changing the switch.
3. **Refresh the connection status.** If Capri is waiting, check that Discord Desktop is running and Activity Sharing is on, then refresh.
4. **Add an optional activity image.** Upload an image under Rich Presence → Art Assets in your Discord application. Paste its asset key and apply settings. An empty field gives a text-only activity.

[Guide source](../../apps/desktop/renderer/settings-guide-advanced.mjs) · [Back to skill index](#capricore-skill-guide)

## Deep thinking

Use the message-bar shortcut for a question that needs more reasoning. Low, Medium and High change the effort a supported model can spend, which can increase latency and API token use.

![Deep thinking settings in CapriCore 1.5](ui/reasoning.webp)

1. **Use Deep thinking when you need it.** Enable the skill in the sidebar. Show its button in the message bar to turn it on for requests that need more reasoning.
2. **Balance depth and response time.** Low, Medium and High set how much effort a supported model spends thinking. Higher effort may take longer and use more API tokens.

[Guide source](../../apps/desktop/renderer/settings-guide-core.mjs) · [Back to skill index](#capricore-skill-guide)

## Web search

Select DuckDuckGo, Wikipedia or Keenable, then save and test the search. Limit results to selected domains or exclude them. In chat, **Prioritize web search** asks the model to favor looking things up.

![Web search settings in CapriCore 1.5](ui/web-search.webp)

1. **Choose the search engine.** DuckDuckGo searches the broader web. Wikipedia searches encyclopedia articles. Keenable searches the web through its own service. The search service receives the query. Keenable logs queries under its default policy with or without an API key. Zero-data retention requires an Enterprise agreement.
2. **Choose the result order.** Relevance puts likely matches first. Title (A–Z) sorts result titles alphabetically.
3. **Filter the sites in search results.** Enter hostnames separated by commas. An empty list searches all sites. A narrow filter can produce no results.
4. **Exclude domains instead of keeping them.** Enable this to omit listed sites. With it off, only the listed sites are kept.
5. **Save and test the search settings.** Save the settings, then try a concrete query. If the result is empty, widen the filter or switch engines.

[Guide source](../../apps/desktop/renderer/settings-guide-core.mjs) · [Back to skill index](#capricore-skill-guide)

## Calculator

Ask Capri to work out an expression such as `(3 + 5) × 2`. For supported operations, she can also open Windows Calculator and enter the calculation where you can follow it.

![Calculator settings in CapriCore 1.5](ui/calculator.webp)

1. **Calculate an expression in chat.** Enable the skill and ask “Calculate (3 + 5) × 2”. Parentheses help make the order explicit.
2. **Show calculations in Windows Calculator.** For supported operations, Capri opens the Windows app and enters the calculation. The exact support depends on your Calculator app.

[Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## Conversation memory

Save a fact such as “I prefer short answers.” Search for it later to edit or delete it. Clearing the conversation keeps those saved facts available to the active character.

![Conversation memory settings in CapriCore 1.5](ui/dialogue.webp)

1. **Open saved memories.** See the facts saved for the active character, including notes you added here and facts you asked the character to remember. Private memory is a separate vault.
2. **Save a useful fact.** Write one specific fact. For example, “I prefer short answers.” Save it so Capri can recall it in later chats.
3. **Find or update a saved fact.** Search the list, then edit or delete the matching entry. Refresh reloads the list.
4. **Choose what the character remembers automatically.** With automatic saving on, the active model can extract preferences after replying. A direct request to save a fact works even when Conversation memory is off.
5. **Start a fresh conversation.** Confirm to clear the current conversation. Capri can still recall saved facts.
6. **Erase long-term memory.** Confirm to remove all saved facts. The current conversation remains available. To delete one fact, use the saved memories list.

[Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## Local Brain

**New in 1.5.** Add a name, a short description and up to six cropped images of the same subject. Try different poses or angles. When you share a screen, a close match can help the character name the subject. Check the first result against the image.

Put text-based PDFs, Markdown, TXT, DOCX or ODT files in the Brain folder and refresh the index. Test a query to see its source, page and matching excerpt. Sending excerpts to an external model has its own switch.

![Local Brain settings in CapriCore 1.5](ui/knowledge.webp)

1. **Add documents to the Brain folder.** Add TXT, Markdown, DOCX, ODT or text-based PDF files. For scans, recognize the text first. Refresh the index after adding or editing files.
2. **Use local knowledge in replies.** Capri searches the index on this computer and uses relevant excerpts when answering.
3. **Allow excerpts to go to an external provider.** Turn this on if the selected external model may receive relevant Brain excerpts with a request. Keep it off for documents that should stay local.
4. **Test the search.** Enter a term, title or question. Results show the source, page and excerpt. If a document is missing, refresh the index and check whether you can select text in the original.

[Guide source](../../apps/desktop/renderer/settings-guide-advanced.mjs) · [Back to skill index](#capricore-skill-guide)

## Private memory

Unlock the encrypted vault to save a note or hold a private conversation. It bypasses ordinary history and tools, and locks when Settings closes or after five minutes of inactivity.

![Private memory settings in CapriCore 1.5](ui/private-memory.webp)

1. **Create or unlock the encrypted store.** The first password creates an encrypted store on this PC. Use at least eight characters. Enter the same password to unlock it later. A forgotten password cannot be recovered.
2. **Lock private memory.** Lock when you finish. Capri also locks after five minutes of inactivity or when Settings closes. Private replies clear when it locks.
3. **Save or remove a private note.** Saved notes are available in private conversation. Use Remove beside a note when it is no longer needed.
4. **Send a private message.** This conversation bypasses ordinary history and tools. The reply appears only in this window.
5. **Allow the selected external API.** With an external model selected, this permits the provider to receive the message, saved private notes and recent messages from this private session.
6. **Change your password.** Unlock the store, enter the current password and a new password of at least eight characters, then select Change password.

[Guide source](../../apps/desktop/renderer/settings-guide-advanced.mjs) · [Back to skill index](#capricore-skill-guide)

## Chess

Install Stockfish and select the board on screen, or import FEN or PGN. Check the detected pieces and side to move, correct a square if needed, then analyze the position. Automatic moves have a separate switch.

The white queen on **g7** appears in both the on-screen game and the position Capri recognized.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="stills/chess-position-still.webp">
  <img src="chess-position.webp" width="100%" alt="The white queen on g7 is highlighted on the game board and in Capri’s recognized position.">
</picture>

![Chess settings in CapriCore 1.5](ui/chess.webp)

1. **Prepare Stockfish.** Download Stockfish before analyzing a position or enabling automatic moves. Cancel stops a download in progress. Remove uninstalls the engine.
2. **Choose which screen contains the board.** Select a display. Capri can look for a board on that screen or let you mark it manually.
3. **Mark the board manually.** Drag the selection around exactly eight files and eight ranks. Avoid surrounding menus and other pieces on screen.
4. **Find the board automatically.** Scan the selected display. If several boards are found, choose the one you want from the candidates.

<details>
<summary><strong>Continue the in-app walkthrough</strong></summary>

5. **Import an exact position or game.** Paste a full FEN for one position or a PGN for a game. Imported positions can be analyzed independently of screen detection.
6. **Stop following the board.** Stop cancels board tracking and ongoing analysis.
7. **Review a move from the imported game.** Use the move slider to select the position you want to analyze.
8. **Flip the board preview.** Change which side appears at the bottom of Capri’s preview.
9. **Correct a misread square.** Select a square, then pick the correct piece or clear the square.
10. **Check whose turn it is.** For a manually corrected position, choose the side to move before analysis.
11. **Analyze the current position.** Choose the quick analysis to get a suggestion sooner. Analyze deeper gives Stockfish more time. Ask Capri for an explanation once a move is available.
12. **Allow Stockfish to play your move.** On Chess.com, auto move applies to supported games against a bot when it is your turn.
13. **Show lightning during auto moves.** Play the effect when Capri makes an automatic move. You can switch it off independently.
14. **Show move arrow.** Analyze chess positions with Stockfish.
15. **Outline the tracked board.** Turn on the outline to see the borders of the board Capri is tracking.
16. **Let Capri react to positions.** Capri comments on selected events as soon as Stockfish confirms the position.
17. **Hear game reactions.** Share reactions as speech when Spoken replies and a working voice are available.
18. **Select which events get a reaction.** Enable the types of game events you want to hear about.
19. **Try your arrow on the preview board.** Change the preview board and pick two squares to test a short or long move. The preview colors are independent of the real board.
20. **Start with an arrow preset.** Applying a preset replaces the current arrow style. Tune it with the controls below.
21. **Choose a route and bend.** Choose a straight line, curve, elbow, wave, zigzag or custom shaft. Bend changes the direction and amount of displacement for curved routes.
22. **Style the line and its corners.** Thickness changes the width of the shaft. Line caps shape its exposed ends. Corner joins control whether a bend is sharp, rounded or cut off.
23. **Leave space near the start and destination.** Start and end insets move the arrow away from the center of either square so pieces remain visible.
24. **Create a dash pattern.** Dash length and spacing set the pattern. Offset shifts where it starts. A custom sequence alternates dash and gap lengths using whole numbers from 1 to 200.
25. **Draw or enter a custom shaft.** Drag in the sketch or write an absolute SVG path with M, L, Q, C and Z. The shaft runs from (0, 0) to (1000, 0).
26. **Set arrow colors and visibility.** Choose the color and opacity. Turn on the gradient to blend toward the end color along the shaft.
27. **Add a visible outline.** Increase outline width or opacity and select a color that stands out on the board.
28. **Tune arrow glow.** Set the radius and color of the glow. Use zero radius for a crisp edge.
29. **Customize the arrow head.** Choose a shape and length. For pointed shapes, set the tip angle or leave it on Automatic to control the width. Use a separate color to make the head stand out.
30. **Customize the tail separately.** The tail has its own shape, dimensions and optional color. You can also set the angle of a pointed tail. Choose None to leave the starting end plain.
31. **Draw a custom head or tail.** Use the sketch or enter an absolute SVG path. A tip points to (0, 0), with its base at x = −1000 and edges at y = ±500. Enable Fill to draw the inside of a closed shape.
32. **Save or reuse an arrow as JSON.** Show the current JSON to copy your style. Paste a valid profile and apply it to replace the current style.
33. **Set frame weight and opacity.** Use the preview to check thickness and outline opacity together.
34. **Balance frame glow and detail.** Glow sets the radius of the light. Detail increases the effect density. Lower either if the frame distracts or slows the display.
35. **Choose which way the frame sparks travel.** Enable outward particles to send sparks away from the board. Turn it off for sparks that travel inward.

</details>

[Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## Spotify

Sign in to Spotify Desktop, enable the connection and check its status. Capri can find tracks and control the player’s playback, queue and volume.

![Spotify settings in CapriCore 1.5](ui/spotify.webp)

1. **Connect the Spotify desktop app.** Sign in to Spotify itself first. Connect or disconnect locally here. Changing access restarts Capri.
2. **Verify the Spotify connection.** Open Spotify and check the connection. Capri can search music and control Spotify’s playback, queue and app volume.
3. **Repair a missing connection.** If offered, use Repair Spotify, reopen Spotify and check the connection again.

[Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## YouTube Music

Sign in to the YouTube Music tab in your browser, select it for music requests and verify the connection. Leave that tab open for playback and volume control.

![YouTube Music settings in CapriCore 1.5](ui/youtube-music.webp)

1. **Open and sign in to YouTube Music.** Open the service in your browser and sign in there. Capri uses that YouTube Music tab.
2. **Choose YouTube Music for music requests.** Turn this on to send general music requests to YouTube Music. You can still name a specific service when asking Capri.
3. **Check that Capri can reach the music tab.** Leave YouTube Music open and verify the connection. If playback fails, try starting a track manually once and check again.

[Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## Music listening

Select the system audio source and check its signal. Automatic BPM matching times Capri’s movement or Johnny’s guitar strokes to the beat. Movement and floating notes have separate controls.

![Music listening settings in CapriCore 1.5](ui/music.webp)

1. **Check the music signal.** The skill analyzes the selected sound source locally. Choose a system output or virtual cable under Audio if the monitor hears the wrong source.
2. **Match motion to the beat.** Enable automatic BPM matching to follow the detected beat. Johnny plays one down-and-up stroke per beat and nods once per stroke while standing. He can still play at a steady pace when the beat is unclear.
3. **Enable music animations.** The animation switch controls visual reactions while listening is active.
4. **Show floating notes.** Display notes near Capri while music is detected.
5. **Move with the track.** Johnny plays with his wrist on calm tracks and uses broader forearm strokes on energetic tracks. You can control movement and floating notes separately.

[Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## Avatar interaction

Tap the same body part several times to discover the character’s reactions. The maximum pause determines which taps count together. If the character asks for a break, an apology resumes the conversation.

![Avatar interaction settings in CapriCore 1.5](ui/avatar-skill.webp)

1. **Discover reactions to repeated taps.** Repeated taps on the same body part can trigger stronger reactions. Set the maximum pause between taps here. If the character asks for a break, apologize to resume the conversation.

[Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## Initiative

Choose where Capri may roam, how often she may speak and when quiet hours begin. Screen comments use the view you chose to share. Exclude an application or reduce a particular conversation type.

![Initiative settings in CapriCore 1.5](ui/initiative.webp)

1. **Let Capri roam.** Capri can change her position independently. Roaming pauses while you speak, type or interact with her.
2. **Let Capri move the mouse pointer while you are away.** Cursor pranks require Full computer access. Press Esc to stop.
3. **Choose where Capri can roam.** Limit movement to the current or observed monitor, allow any display, or follow the display with the pointer.
4. **Set the time between moves.** A larger interval leaves Capri in one place longer.

<details>
<summary><strong>Continue the in-app walkthrough</strong></summary>

5. **Choose how often Capri can start a conversation.** The presets allow up to 10 or 30 starts per hour. Capri waits for a suitable moment and can speak less often.
6. **Set your own hourly limit.** Enter a whole number from 1 to 120. Leave it empty to keep the preset limit.
7. **React after you return.** Capri can greet you when you come back after a period of inactivity.
8. **React to supported media apps.** Capri can use a change in the active media application as a hint. Simply opening a player does not establish that anything is playing.
9. **Allow occasional spontaneous conversations.** Let Capri occasionally start a conversation while you are available, within the initiative limits.
10. **Allow comments on the screen you shared.** Start a session using Screen observation first. Capri can then comment on what the session shows.
11. **Follow recent videos and gameplay.** Share the window itself and leave it in front. A local model can comment on a recent moment and may take time from the next response.
12. **Set quiet hours.** Enable quiet hours and enter a start and end hour from 0 to 23.
13. **Keep specific applications quiet.** Enable app exclusions and enter process names separated by commas. Add the browser if you want quiet during browser calls.
14. **Test your settings and check the status.** Save changes before testing. The status explains whether Capri is waiting or why comments are paused.
15. **Reduce an unwanted conversation type.** This hides the latest comment type. Restore dismissed comment types makes them available again.

</details>

[Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## Clipping

Save the last few seconds of play or record a whole session. Screen observation and clipping have separate controls. Enabling this skill alone does not start capture.

![Clipping in 1.5 with replay, save and recording buttons, monitor selector and clip length slider](ui/clipping.png)

1. **Choose the monitor.** Enable Clipping, apply the change and let CapriCore on Windows finish checking FFmpeg and ffprobe. Everything on that monitor can appear in the video, including notifications.
2. **Choose what to keep.** Set a replay length from 15 seconds to 10 minutes, output folder, resolution and frame rate. System audio and microphone start off. Adjust their volumes separately and choose a mix or separate tracks. Apply changes.
3. **Save a replay.** Click the Clipping button beside the microphone to start buffering before the moment you want to keep. Click it again to stop and discard the unsaved buffer. The red dot indicates capture. When something happens, hover over the dot and choose **Save clip**, say “clip that” with voice input enabled, or use a shortcut. Only footage already in the buffer is available.
4. **Record continuously.** Stop the buffer, click **Start recording**, then **Stop and save recording**. Save before locking the computer, suspending it or disabling the skill to avoid losing unfinished footage.
5. **Find a saved clip.** Scroll to **Saved clips**. Choose **Date** or **Size** and click again to reverse the order. The folder button reveals a file. The trash button asks for confirmation before moving it to the system trash.
6. **Edit the clip.** Select a thumbnail or title. Press **Space** to play or pause. Trim the video to shorten every track together. Drag the lower handles on an audio track to trim just that track. Drag an upper corner inward for a fade. Drag a track slider right to bring its estimated peak to 0 dBFS before mixing.
7. **Export.** Lossless cut starts at a keyframe. For a precise start, turn it off. A video fade also requires encoding. **Save a copy** keeps the original. **Replace clip** overwrites the selected file after validation, including a file opened manually.

To change the notification without changing the recording, adjust **Clip saved sound** in Clipping. Screenshot notifications have their own volume in Screen observation.

[Recording and hotkeys](../clipping.md) · [Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## Timers and reminders

Name a timer, set a reminder or start a stopwatch. Active shows what is running and lets you pause a countdown or snooze a due alert. Items survive a restart. Keep Capri running for timely notifications.

![Timers and reminders settings in CapriCore 1.5](ui/time.webp)

1. **Pick a timer, reminder or stopwatch.** A timer counts down. A reminder displays your message when it is due. A stopwatch starts at zero and counts up.
2. **Set the duration.** Set days, hours, minutes and seconds. Scroll or drag the wheels, use the arrow keys or type a value. Days stop at 0 and 365, while hours run from 0 to 23.
3. **Name the timer or write the reminder.** The title identifies the timer in the active list. For a reminder, enter the message you want to receive.
4. **Start the selected item.** Start adds the item to Active. You can also ask Capri to remind you, for example in 15 minutes.
5. **Manage active items.** Pause or resume a countdown or stopwatch, pin a stopwatch, or snooze a due alert for five minutes. Items survive restart. Keep Capri running for timely alerts.
6. **Let an alert wake Capri.** Capri can wake and prepare her voice while the app is running. Windows and the microphone stay as they are. A muted voice keeps the reminder text-only.

[Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## Screen observation

Choose a monitor or one window. Capture once to ask about that view, or start observation and set its analysis interval and expiry. Stop observation from the same panel.

![Screen observation settings in CapriCore 1.5](ui/screen.webp)

1. **Choose what to share.** Select a specific window, a monitor or all monitors. A single window limits what Capri can see. Refresh the list if the source is missing.
2. **Take one screenshot.** Capture the chosen view and check the preview. Only the selected area is included.
3. **Ask about the captured view.** Start a normal chat first, then ask about the screenshot. A local vision model processes the image and discards it. The question and text answer remain in history.
4. **Start observing the selected view.** Observation can continue after you close Settings. Hiding Capri, locking Windows or reaching the time limit ends the session.
5. **End observation.** Use this button or the OBS indicator to revoke sharing. Start a new session yourself when you want to share again.
6. **Set the minimum time between analyses.** Use 15–300 seconds. Capri checks changed views while idle. A recent description can join your next message. Increase the interval if analysis slows replies.
7. **Set when sharing expires.** Observation lasts 0.5–120 minutes. Stop the active session before changing either timing setting.

[Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## Application access

Find an app by name and select what Capri may do there. Opening, inspecting controls and entering text are separate permissions. Text entry requires a fresh inspection and your confirmation.

![Application access settings in CapriCore 1.5](ui/applications.webp)

1. **Search for an installed application.** Enter the application’s name and search. A launch permission lets Capri open that application by the name shown in the results.
2. **Use Windows Notepad.** Enabling Application access lets Capri open or focus Notepad and inspect accessible controls. Editing and saving require separate capabilities.
3. **Add a custom application.** If search misses an app, choose its local executable. The app’s card appears below with separate permissions for launch, inspection and text entry.
4. **Review or revoke individual permissions.** Inspection can expose private text in window controls. Confirmed text entry needs a fresh inspection and your approval. Clear a permission or remove an app to revoke access.
5. **Review recent application actions.** Refresh the action journal to see what ran. Stopping a task cancels remaining steps, while completed actions stay in effect.

[Guide source](../../apps/desktop/renderer/settings-guide-skills.mjs) · [Back to skill index](#capricore-skill-guide)

## File access

Share a specific folder to let Capri list and read its files. Turn on changes for that folder when needed. The recovery list can restore a saved copy to an unused name in a folder with write access.

![Expanded File recovery controls in File access settings](ui/files.webp)

1. **Share the folder you need.** Additional folders start read-only. Capri can list files, find them by name and read text. Protected system folders, network shares and linked paths are outside the supported scope.
2. **Enable writing for a specific folder.** Allow file changes to create, copy, move or rename files in that folder. The Capri installation is read-only. Replacing text or sending a file to the Recycle Bin needs separate confirmation.
3. **Revoke folder permissions.** Use the button beside a folder to revoke that grant. Revoke all access clears shared folders and turns off Full computer access.
4. **Find and restore a recovery copy.** Refresh lists available copies. Restoring needs current write access to the original folder and an unused target name. Delete permanently removes the recovery copy.

[Guide source](../../apps/desktop/renderer/settings-guide-advanced.mjs) · [Back to skill index](#capricore-skill-guide)

## Computer control

On Windows, choose a mode in **Settings → Computer control**. Switching modes stops the current task. Actions already completed stay in effect.

- **Classic (Legacy)** runs one task from start to finish. Describe the app and the result you want, then select **Start task**. CapriCore checks window controls and uses screenshots when your model supports images.
- **Realtime voice** listens across apps after you select **Start voice control**. Short commands such as “Next tab” and “Scroll down” run in order. A new command interrupts a slow model request. Say “Cancel task” to keep listening or “Stop” to end the session. You can also press Esc.

On [macOS](../macos.md) and [Linux X11](../LINUX-PREVIEW.md), the preview supports basic app window commands. Try “Maximize Firefox”. The full desktop workflow below requires Windows.

![Computer control settings in CapriCore 1.5](ui/computer.webp)

1. **Grant or revoke full access.** Grant full access for tasks that need broader control and confirm the request. Windows permissions still apply. Revoking full access stops the current task and restores your individual app and folder grants.
2. **Resume access to applications.** If Application access is paused, resume it here before starting a computer task. Full computer access is a separate permission.
3. **Describe the result you want.** Name the app and the result you want. Try “Open YouTube and recommend a video”. CapriCore checks the YouTube feed or search results and can share a verified title and link. Include a topic or channel for a more specific search.
4. **Follow progress.** CapriCore checks the active window before acting and verifies the result. An external model can receive task screenshots when image input is enabled.
5. **Stop an active task.** Esc or Stop ends the remaining steps. Actions already completed stay in effect.
6. **Show effects at the screen edges.** Edge effects show when CapriCore is controlling the computer and leave the center of the screen clear.
7. **Choose the control style.** Select Capri or Blackwall to change the appearance of the overlay. Intensity sets how bright the edge effects are.
8. **Show the pointer and its trail.** Follow the pointer and its trail while CapriCore controls the computer. This switch is independent of the edge effects.
9. **Set pointer movement duration.** Set 0 for instant movement. A higher value gives you more time to follow the pointer.
10. **Preview the effects.** Preview shows your current choices for three seconds. Save Settings to keep them.

[Guide source](../../apps/desktop/renderer/settings-guide-advanced.mjs) · [Back to skill index](#capricore-skill-guide)

## Coding mode

Select a project folder and editor. With change review enabled, Capri prepares a file-by-file diff you can apply or discard. Approve named build or test commands separately. A compatible editor bridge can supply unsaved documents and diagnostics.

![Coding mode settings in CapriCore 1.5](ui/coding.webp)

1. **Choose one project folder.** Choose the smallest folder that contains your whole project. Capri can search, read, create and edit files in the approved folder. An external model can receive parts of files relevant to the request.
2. **Revoke project access.** This clears the saved project permission. Choose and save a project folder to work on it again.
3. **Connect your editor.** Choose the editor type, then find installed editors or select the executable. Save project access to use this editor.
4. **Open the saved project in the editor.** Capri can also open a file at a specific line. Save open documents before asking her to edit. If a file changed on disk after reading, Capri must read the current copy before writing.
5. **Use unsaved editor documents and diagnostics.** For a VS Code-compatible editor, enable live documents and save project access. Install the bridge, reload the editor and open the saved folder as a trusted workspace. Check editor connection to verify it.
6. **Follow project activity.** See whether monitoring is active, which files changed recently, and the last step during a coding task.
7. **Review edits before writing.** Enable this option and save project access. Capri will prepare changes for review before writing them to disk.
8. **Inspect a change set and its files.** Pick a change set, select a file and read the diff. Open file in editor jumps to an affected line when the file exists.
9. **Apply or discard pending changes.** Apply writes the pending set. Discard drops it.
10. **Approve a specific build or test task.** Give the task a name, choose its executable and enter arguments as a JSON array, such as ["--test"]. Add it and save project access. The saved command runs with your Windows permissions. Approve only trusted project code.
11. **Save project access and enable coding.** Save the project, editor, approved tasks and review preference. Enable coding mode to use the saved project in chat.

[Guide source](../../apps/desktop/renderer/settings-guide-advanced.mjs) · [Back to skill index](#capricore-skill-guide)

## Task training

Record up to two minutes of clicks, drags, scrolling and shortcuts. Review the steps, add typed text explicitly and supply reusable values at playback. Replaying a workflow requires full computer access. Esc stops it.

![Task training settings in CapriCore 1.5](ui/workflows.webp)

1. **Record a repeatable task.** Enable Application access, then start recording and perform the task. Capri records clicks, drags, scrolling and shortcuts for up to two minutes. Ordinary typing, password fields and clipboard contents are excluded.
2. **Stop recording or playback.** Select Stop or press Esc to end recording or stop the remaining playback steps. Actions already completed stay in effect.
3. **Review and save the workflow.** Name your workflow before saving. Review the recorded steps, reorder them with the arrows, and remove unneeded steps with ×.
4. **Add a text step.** Record a click on the intended text field first. Add the text step and enter what the workflow should type.
5. **Edit the recorded steps as JSON.** Review the selectors and actions in the advanced editor. Apply the edited steps and save the workflow.
6. **Supply values for reusable text steps.** Put {{query}} in a recorded text step and supply an object such as {"query":"a song name"} at playback.
7. **Run, edit or remove a saved workflow.** Playback requires full computer access. Review the workflow before running it. Capri stops if a control no longer matches, so check the result in the application.

[Guide source](../../apps/desktop/renderer/settings-guide-advanced.mjs) · [Back to skill index](#capricore-skill-guide)

## User tools

Refresh to discover tool manifests, then inspect each tool’s code, requested access and timeout before enabling it. Test it with JSON parameters and inspect its returned JSON. Changed code requires fresh approval.

![User tools settings in CapriCore 1.5](ui/user-tools.webp)

1. **Add or discover a tool.** Put each tool in its own subfolder with manifest.json and its code. Refresh tools to discover it. Discovery reads definitions without running code.
2. **Create a sample tool.** This adds a disabled Node example to the tools folder. Inspect it there before enabling or testing it.
3. **Review and enable a tool.** Review its code, network and file permissions, and timeout. On Windows, enabled tools run in an AppContainer with restricted access. Changed code requires approval again. Use the same button to disable a tool.
4. **Open or remove an individual tool.** Open tool folder to inspect its files. Delete removes the tool from the list and its managed files.
5. **Change the tool name or description.** Open Edit tool details, enter a name and description, then save.
6. **Store private tool settings.** Enter a JSON object with string values and encrypt it. These values stay out of model context but are available to the approved tool.
7. **Test an enabled tool.** Set parameters that match the manifest. Choose input files when the option is available. It grants temporary copies of the selected files. The test shows the returned JSON.
8. **Stop running tools.** This cancels active tool runs. Enabled tools can be called by a model with tool support. Context scripts can also run on their configured keywords. Disable a tool to prevent future runs.

[Guide source](../../apps/desktop/renderer/settings-guide-advanced.mjs) · [Back to skill index](#capricore-skill-guide)
