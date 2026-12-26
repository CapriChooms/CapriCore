# CapriCore in action

[← CapriCore](../../README.md) · [Installation](../installation.md) · [All guides](../README.md)

[Static frames](stills.md) · [Skills](skills.md) · [Johnny’s lighting](#light-johnnys-scene)

## Meet Capri

Drag Capri to a window edge and she can pull herself up. Leave her to rest or turn on **Music listening** to see her move to the beat.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="stills/capri-poses-still.webp">
  <img src="capri-poses.webp" width="100%" alt="Capri pulls herself up to the rim, sleeps with drifting Zs and moves to the beat in headphones.">
</picture>

### One Capri, nine moods

Watch the wink in the top left, then compare the eyes and mouth when she laughs, grows sleepy or looks surprised. These close-ups come from the v1.3.0 facial animation showcase.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="stills/capri-expressions-still.webp">
  <img src="capri-expressions.webp" width="100%" alt="Nine animated close-ups from v1.3.0. Wink, Surprised, Laughing, Skeptical, Happy, Sleepy, Excited, Sad and Shy.">
</picture>

## See the interface

### Choose a character and a pose

Open **Settings → Characters** to switch between Capri and Johnny. Each keeps a separate chat history.

![Capri selected in the character carousel, with Johnny Silverhand on the right.](showcase/characters.webp)

In **Avatar gallery → Poses**, select a tile to preview the pose. Try **Sitting on an edge** or **Upside-down hang**.

![Capri and six selectable poses in the Windows avatar gallery.](showcase/avatar-gallery.webp)

### Ask about an image

Drop an image into the message box and ask what it shows. In the v0.6 capture below, Capri recognizes the attached artwork as a Discord invitation. Image questions need a vision-capable model.

<img src="read-the-invite.webp" width="100%" alt="The actual attached CapriCore Discord poster beside the question and Capri’s answer from the v0.6 conversation.">

### Find the passage behind an answer

Put a document in the Brain folder and refresh the index. Here a search for **amber** finds the sentence about the listening room in **studio-notes.md**. You can inspect the excerpt before deciding whether to share relevant passages with an external model.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="stills/local-search-still.webp">
  <img src="local-search.webp" width="100%" alt="The Local Brain panel goes from a search for amber to a result showing studio-notes.md, its page and the matching sentence.">
</picture>

<details>
<summary><strong>Save a fact and find it in another conversation</strong></summary>

Open **Conversation memory → View saved memories**. Save “I prefer short answers,” then search for **short**. The matching fact has its own Edit and Delete controls.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="stills/saved-fact-still.webp">
  <img src="saved-fact.webp" width="100%" alt="Two native settings captures show a preference being entered and the same fact found by searching for short.">
</picture>

</details>

<details>
<summary><strong>Start a timer and see where it went</strong></summary>

Set five minutes, name the timer **Tea break** and press **Start**. It appears under **Active**, where you can pause or dismiss it.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="stills/tea-timer-still.webp">
  <img src="tea-timer.webp" width="100%" alt="The timer settings change from a named five-minute countdown to an Active row with four minutes and fifty-nine seconds remaining.">
</picture>

</details>

<details>
<summary><strong>Choose a window layout and follow the built-in guide</strong></summary>

Drag the window edge to resize it, even when your character is on the desktop. The vertical layout stacks the reply, portrait and message field. The horizontal layout puts the portrait beside the conversation. These v1.2 captures show how each fits a different part of the desktop.

<img src="two-layouts.webp" width="100%" alt="Two real CapriCore windows showing the vertical and horizontal arrangements.">

Open **?** in Settings for a tour of the selected section. This step highlights the Window layout control and explains both choices.

<img src="window-guide.webp" width="490" alt="The native settings guide highlights Window layout and displays step one of seven.">

</details>

<details>
<summary><strong>Connect the music player and see Capri respond</strong></summary>

In **YouTube Music**, choose the browser tab as the player for music requests and verify the connection. The v1.2 capture shows the connected tab. **Music listening** is a separate skill that uses the selected audio signal to animate the character to the beat.

<img src="music-controls.webp" width="100%" alt="Capri sits on a player window beside its YouTube Music connection and playback controls.">

</details>

[Explore the original release cards](https://capri-core.com/#media) · [Open the static demo gallery](stills.md)

## Meet Johnny

In **Settings → Characters**, select **Johnny Silverhand · 3D** and choose **Install and enable**. He has his own voice settings and memory. See his model turn through 360°, stretch out on his back and play guitar standing up.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="stills/johnny-poses-still.webp">
  <img src="johnny-poses.webp" width="100%" alt="Three animations of Johnny. His standing model rotates through a full turn, he reclines with his hands behind his head, and he plays guitar standing up.">
</picture>

### Light Johnny’s scene

Open **Characters → Johnny → Scene lighting**. **Studio** uses ambient light. **Neon** adds pink and blue sources, while **Sunset** casts a warm side light. Drag a source in the top view to move it, then use the controls below to change its height, color and brightness. You can save the result as a named preset.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="stills/scene-lights-still.webp">
  <img src="scene-lights.webp" width="100%" alt="The actual scene editor cycles through Studio, Neon and Sunset. Johnny and the overhead map appear above the ambient or individual light controls, including color, brightness and position.">
</picture>

[Set up the 3D character](../johnny-desktop-3d.md) · [See the character gallery](https://capri-core.com/#media/gallery)

## Check a position with Chess

**[Chess](skills.md#chess)** — Install Stockfish and select the board on screen, or import FEN or PGN. Check the detected pieces and side to move, correct a square if needed, then analyze the position. Automatic moves have a separate switch.

The white queen on **g7** appears in both the on-screen game and the position Capri recognized.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="stills/chess-position-still.webp">
  <img src="chess-position.webp" width="100%" alt="The white queen on g7 is highlighted on the game board and in Capri’s recognized position.">
</picture>

## Inspect memory use

<details>
<summary><strong>See where GPU memory goes</strong></summary>

The resource monitor breaks RAM and VRAM into categories. In this example recording, inspecting a VRAM segment reveals the local model or voice process behind it. The numbers describe this session.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="stills/memory-inspector-still.webp">
  <img src="memory-inspector.webp" width="100%" alt="A cropped recording of the resource monitor. The matching detail panel changes as different segments of the VRAM ring are inspected.">
</picture>

[Local model load controls](../local-model-load.md)
</details>
