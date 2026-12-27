# Clipping

Clipping records **one monitor**. Start the replay buffer to save something that just happened, or start a regular recording to keep everything until you stop. Both modes start off.

## Save a video

1. Open **Settings → Skills → Clipping** and enable the skill. On Windows x64, wait for the FFmpeg check and any required download. Choose the screen by its name, size and refresh rate. Everything visible on that screen, including notifications, can appear in the clip.
2. Choose the duration and, optionally, the audio devices. Both audio sources start off. The microphone used for voice commands has its own setting. Click **Apply changes** at the top before starting capture.
3. Click **Start buffering** or the Clipping button next to the microphone. The dot glows red during capture. Click the button again to stop buffering and discard unsaved footage. You can close Settings while the buffer runs.
4. Hover over the Clipping button and click **Save clip**. The same menu lets you change the default clip length in 15-second steps and jump to Clipping settings. You can also say **Capri, clip that**, use **Ctrl + Alt + F10** (**⌘ + Option + F10** on macOS) or save from the tray. After saving, the character confirms with **Clipped it.** The buffer keeps running.
5. Use **Choose folder** to set the output location. **Open folder** shows your saved MP4s. The default is the **CapriCore** subfolder of your system's Videos directory.
6. Use **Stop and clear** before changing the screen, audio devices or encoding settings. Stopping the replay buffer discards the unsaved footage. A new session starts only after a local button or shortcut press.

Under **Clip saved sound**, preview the notification, change its volume or turn it off. This setting does not affect the sound in the MP4. Screenshot notifications have a separate control under **Screen observation**.

Saving uses the footage already buffered, up to your selected length. After increasing the length, the buffer needs time to collect the extra footage. It starts at the first independently decodable frame inside that interval, so a full clip may be roughly half a second shorter. To capture a single image, use [take a screenshot](screen-clips.md). Screen observation and Clipping have separate sources and permissions.

## Record a full video

Choose the same monitor, quality and audio settings, then click **Start recording**. **Stop and save recording** finalizes the full video in the selected folder. The replay length does not limit this mode. You can stop and save from the tray or assign a recording shortcut. Stop the active mode before switching. Locking the session, suspending the computer or turning off Clipping ends capture and discards unfinished footage.

## Edit a saved video

Open **Settings → Skills → Clipping** and scroll down to **Saved clips**. The list shows CapriCore clips, recordings and exported copies in the configured video folder, newest first. Choose **Date** or **Size** to sort, then press the same button again to reverse the order. The date is the file's last modification time. Click a thumbnail or title to edit. The folder button reveals the file and the trash button asks before moving it to the system trash. If the trash is unavailable, CapriCore leaves the file in place.

For a renamed or moved MP4, use **Open file in editor**. The **Clip editor** button in a save notification takes you straight to the saved video.

1. Click the video, press **Space** or use **Play** to play or pause. Click a timeline to seek. Left and right arrows move by 0.1 seconds, or by one second with **Shift**. **Preview selection** plays just the selected range.
2. Drag the handles on the filmstrip or enter start and end times. **I** and **O** set the start and end at the playhead. **Lossless cut** is on by default. It snaps the start back to a keyframe and copies the original video and unedited audio packets. The actual end may vary slightly. Turn it off to start between keyframes. This requires a background H.264 encode.
3. Drag the upper left or right corner of the video or an audio region inward to fade in or out. Drag back to remove the fade. Video fades use a background H.264 render. Audio fades alone leave keyframe-aligned video untouched.
4. Trimming the video also trims all audio. Drag the lower edge handles of a waveform to silence just that track outside its own range without shifting it. Use the controls on the left to mute a track or set its peak. Drag fully right for 0 dBFS before mixing. A quiet track needs more gain than a loud one. The displayed peak is an estimate based on waveform blocks. Trims, fades, mixing and AAC encoding can change the final peak. The waveforms reflect gain and fades on a shared scale. The speaker beside **Play** only mutes monitoring.
5. **Replace clip** overwrites the selected MP4 after the export passes validation. This applies to manually opened files too. Choose **Save a copy** to keep the original and create another MP4 beside it. Edited audio is mixed to one AAC track. You can select another clip or close Settings while exports run. Return to Clipping to check progress, cancel a job or open the output folder. Keep CapriCore running and Clipping enabled until the queue finishes. Locking the session cancels pending exports.

Preview uses separate audio streams and, if the native decoder cannot play the video, a smaller WebM video. Short previews can stay in memory. Allow free space in the system temporary folder for longer clips. Preview files are removed when the editor closes or switches clips. For manual FFmpeg installations, use a build with libopus and libvpx for previews and libx264 for exact video cuts.

## Set keyboard shortcuts

Assign your own shortcuts to start or stop the replay buffer, save the default clip, and start or stop a regular recording. Save the capture settings before using a shortcut to start with a new monitor or audio device. Leave a shortcut blank to remove it. If the system reports that a shortcut is unavailable, choose another combination.

Add separate shortcuts for any whole number of seconds from 1 to 600. For example, assign 30, 60 and 300 seconds to **Ctrl + Alt + F9**, **Ctrl + Alt + F10** and **Ctrl + Alt + F11**. Move the default save shortcut to another combination or clear it before assigning its key to a specific duration. The longest shortcut or default clip length determines how much the buffer retains. Immediately after you start the buffer, a shortcut can save only the footage already available.

## Settings and tradeoffs

| Control                            | How to choose                                                                                                                                                                                                                                                         |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Length                             | 15 seconds to 10 minutes in 15-second steps. The default is one minute.                                                                                                                                                                                               |
| Frame rate                         | Starts at 30 FPS and increases by 30 up to the monitor's current rate. A 144 Hz display offers 30, 60, 90, 120 and 144. A slower display can use its own rate. Lower this if encoding falls behind.                                                                   |
| Resolution                         | Choose 360p, 720p, 1080p, 1440p, 2160p, 2880p, 4320p or the screen's native size, up to the source resolution. The shorter side determines the preset. The image retains its proportions with even pixel dimensions.                                                  |
| Codec                              | Try H.264 first for player compatibility. HEVC and AV1 have lower recommended bitrates. The list includes hardware encoders that passed a short test on this computer. High resolutions and frame rates can still exceed the GPU's limits.                            |
| Bitrate                            | The data used per second. The suggested rates for 1080p at 60 FPS are 12 Mbps for H.264, 9 for HEVC and 8 for AV1. Turn off **Recommended bitrate** to adjust it. The range changes with codec, size and FPS. The size estimate includes audio.                       |
| System audio                       | Records all sound going to the selected output, including other applications and calls.                                                                                                                                                                               |
| Microphone                         | Choose the input you want in the recording. With both sources on, mix them for ordinary playback or keep two separate AAC stereo tracks for editing. Many players play just one track at a time.                                                                      |
| System audio and microphone volume | Set each source before recording. Move the slider fully left for silence, use 0 dB for the original level or boost up to +5 dB. The setting applies to mixed and separate tracks.                                                                                     |
| Temporary storage                  | The encoded replay uses RAM by default. When its estimated budget including headroom exceeds 768 MiB, reduce the settings or allow an encrypted temporary disk cache. Regular recording writes continuously to the output disk and requires space for the full video. |

## Requirements and troubleshooting

On **Windows x64**, enabling Clipping checks for a compatible **FFmpeg and ffprobe** pair. If necessary, CapriCore downloads the [Gyan 8.0.1 Essentials build](https://github.com/GyanD/codexffmpeg/releases/tag/8.0.1) in the background. The download is about 101 MiB. Keep about 365 MiB free on the application drive during setup. You can close Settings while it runs. Disabling the skill cancels the download. After a network failure, use **Retry installation** in Clipping.

The app verifies the archive and both programs with SHA-256, installs just those programs under `.runtime/ffmpeg/gyan-8.0.1-win32-x64`, and removes temporary extraction files. The check uses a generated frame and does not start recording. No administrator access, PATH change or restart is required. Existing manual installations stay in place.

For offline Windows setup or for macOS and Linux, put both programs together in `.runtime/ffmpeg/bin` under the application or in the same folder on the system PATH. Restart CapriCore if you changed PATH. The skill does not silently switch to software video encoding.

- **Windows** requires working [ddagrab](https://ffmpeg.org/ffmpeg-filters.html#ddagrab) and `scale_d3d11` filters. The app uses DXGI output selection and WASAPI audio. It probes NVIDIA NVENC, AMD AMF and Intel Quick Sync. Start with 720p at 30 FPS if higher settings fail.
- **macOS, experimental** uses [AVFoundation](https://ffmpeg.org/ffmpeg-devices.html#avfoundation) and VideoToolbox. Allow screen recording and, if selected, microphone capture. To include system audio, route it through a loopback input such as BlackHole.
- **Linux, experimental** requires a local X11 display with FFmpeg x11grab. Audio selection uses PulseAudio-compatible sources listed by `/usr/bin/pactl`. A monitor source carries system playback. Wayland capture is unavailable.
- After reconnecting a device, use **Refresh devices** and check the selection again. If another program owns the shortcut, the tray and voice commands still work. Choose a writable folder with enough space for the video.

## Implementation and verification

The independent `capri.clipping` module in `packages/skills/src/clipping` owns the session and permissions. Its ports are `inspect`, `open` and `remember`. The desktop host supplies device detection, output settings and the recorder in `integrations/clipping`. The model and remote clients have no capture commands. Local save commands work without a language model or network connection.

The FFmpeg adapter stores [fragmented MP4](https://ffmpeg.org/ffmpeg-formats.html#Fragmentation) with short keyframe intervals. A save pins complete fragments while capture continues, copies the encoded streams without re-encoding, checks the output with ffprobe and publishes it without replacing existing files. Optional disk segments under `.runtime/clipping` use a per-session AES-GCM key held in memory. Normal shutdown removes them. The next disk session reclaims recognized encrypted segments left by a dead process. Saved MP4 files are ordinary, unencrypted videos.

If motion looks choppy, check a scene with continuous movement. A player can report 60 FPS even when many frames repeat. Raising the bitrate improves image detail, but cannot restore missed frames. On Windows, Clipping now captures video independently of incoming sound. Above 60 FPS it polls the screen more frequently and selects frames by timestamp before scaling and encoding.

Run the following checks from the project root using the project's Node version. The hardware matrix uses generated images and tones on Windows and removes its temporary files. It also checks the timing of video frames while audio arrives in 100 ms blocks. The long test adds an accelerated ten-minute replay.

```sh
node --test "tests/clip-*.test.mjs" "tests/clipping*.test.mjs" tests/screen-clips.test.mjs
node tools/verify/verify-clipping.mjs --long
```
