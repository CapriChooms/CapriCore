# The 25 desktop skills in CapriCore 1.4.3

[Overview](../../README.md#skill-directory) · [Setup](guide.md) · [Skill registry](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/skills/src/settings-catalog.mjs)

Open **Settings → Skills** and select the skill you want. Availability depends on your platform, installed components and model. Showing a toolbar button and enabling a skill are separate choices.

[Talk](#voice-input) · [Remember](#conversation-memory) · [Think](#deep-thinking) · [Play](#music-listening) · [Work on the desktop](#screen-observation)

## Voice input

Choose your microphone and recognition language. Enable the wake phrase if you want to call Capri by name. Watch for the microphone indicator before speaking.

## Spoken replies

Pick a voice for your conversation language and check the output device. You can listen to replies while continuing to type. [Voice setup](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/voice-installation.md)

## Voice calls

Configure microphone and system audio separately. Check which participants can hear the assistant and obtain permission before sharing a call.

## Discord presence

Choose whether Discord shows Capri as an activity on your profile. This setting controls your visible presence.

## Conversation memory

Ask the active character to remember a preference. Search for the saved fact, correct it or remove it when your preference changes.

## Local Brain

1. Save [Session notes.md](showcase/Session%20notes.md) as a Markdown file. Use **Open Brain folder** to put it in the right place.
2. Select **Refresh index**. Search for `soundcheck` under **Test knowledge search**.
3. Check that the passage says **6:30 PM in Studio B**. Review the external sharing option before allowing an API provider to receive excerpts.

![Local Brain search result for soundcheck](showcase/session.webp)

## Private memory

Store a sensitive note in the password-protected vault. Regular chat history has different protections. Keep passwords and API keys out of messages.

## Timers and reminders

Ask for a five-minute timer. Ask how much time is left or open the active timer to manage it.

## Deep thinking

Enable this for a multi-step problem. Allow more time for the response and compare it with a standard reply.

## Web search

Ask for current information and open the sources to check the answer. Searches require an internet connection even with a local model.

## Attachments

Attach a file and ask a specific question. Choose a vision-capable model for questions about images.

## Calculator

Try “What is 18% of 240?” and check that the calculator returns 43.2.

## Music listening

Play a song and choose the system audio source. Watch Capri move in her current pose or Johnny change his fingering as he plays guitar.

## Spotify

Connect Spotify, start playback on your device and ask Capri to pause or skip a track.

## YouTube Music

Sign in to YouTube Music in your browser and verify the connection. Ask for a track or a volume change.

## Avatar interaction

Drag Capri to a window edge or pet her head. Open the [avatar gallery](guide.md#characters) to preview poses.

## Chess

Use a practice position to explore Stockfish analysis. Check the detected pieces and side to move before evaluating the position.

## Initiative

Choose when your companion may start an interaction. Disable the skill if you prefer to initiate every exchange.

## Screen observation

Choose the window you want to discuss. Ask what an error message means. Review the capture area before sharing it with a hosted model.

## Application access

Choose an application to allow, then ask the character to open it. Remove access when you no longer need it.

## File access

Start with read access to a folder containing sample documents. Review write permissions separately. Access to the installation folder is read-only and can be revoked in this release.

## Computer control

Describe one small task and watch the activity indicator. Press **Esc** to stop control. Completed actions are not automatically undone.

## Coding mode

Connect your editor to the intended project. Ask for a focused change and review the diff before keeping it.

## Task training

Record a short routine in a test window. Check the steps and replay it in the same starting state.

## User tools

Review each tool’s declared permissions before enabling it. Test it with non-sensitive sample data first.
