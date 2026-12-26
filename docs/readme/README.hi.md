<div align="center">

[English](../../README.md) · [Русский](./README.ru.md) · [Português](./README.pt-BR.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [简体中文](./README.zh-CN.md) · **हिन्दी** · [العربية](./README.ar.md) · [日本語](./README.ja.md)

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>आपके डेस्कटॉप पर रहने वाला ओपन सोर्स AI साथी</strong><br>
Capri या Johnny से लिखकर या बोलकर बात करें। अपने कंप्यूटर पर मॉडल चलाएँ या अपनी पसंद की सेवा जोड़ें।</p>

<div align="center">

**[Desktop 1.5.0](https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0)** · [Android 1.0.0](https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk)

</div>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriSetup.exe"><img src="./windows.svg" alt="डाउनलोड · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-linux-x86_64.tar.gz"><img src="./linux.svg" alt="डाउनलोड · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-arm64.zip"><img src="./macos.svg" alt="डाउनलोड · macOS · Apple Silicon"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-x64.zip"><img src="./macos-intel.svg" alt="डाउनलोड · macOS Intel · x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk"><img src="./android.svg" alt="Android 10+"></a></p>

<p align="center"><sub>Linux और macOS संस्करण अभी प्रयोग के चरण में हैं। &nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0">सार्वजनिक संस्करण 1.5.0</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/SHA256SUMS.txt">SHA-256</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-source.zip">ZIP</a></sub></p>

<p align="center"><a href="#शुरुआत-करें">सेटअप</a> &nbsp;·&nbsp; <a href="#एक-झलक">डेमो</a> &nbsp;·&nbsp; <a href="#सुविधाएँ-आज़माएँ">कौशल</a> &nbsp;·&nbsp; <a href="#गोपनीयता-और-अनुमतियाँ">गोपनीयता</a> &nbsp;·&nbsp; <a href="#डेवलपर-के-लिए">डेवलपर के लिए</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="CapriCore 1.5.0 में बातचीत का उदाहरण। स्टूडियो B में साउंडचेक शाम 6:30 बजे शुरू होगा।">
</picture>

<p align="center"><sub>CapriCore 1.5.0 में बातचीत का उदाहरण। स्टूडियो B में साउंडचेक शाम 6:30 बजे शुरू होगा।</sub></p>

## शुरुआत करें

1. **CapriCore इंस्टॉल करें।** ऊपर अपना सिस्टम चुनें, फिर किरदार और भाषा चुनें। [Windows सेटअप](../installation-wizard.md) · [Linux गाइड](../LINUX-PREVIEW.md) · [Mac गाइड](../macos.md)
2. **मॉडल चुनें।** 16 GB रैम के साथ पहले आवाज़ बंद रखकर छोटा स्थानीय मॉडल (2B) आज़माएँ। **Online API** चुनने पर बड़ा मॉडल डाउनलोड नहीं करना पड़ेगा। [विकल्प देखें](./reference.md#hardware-profiles)
3. **चैट करें।** पूछें “सिंथवेव की प्लेलिस्ट में कौन से गाने रखें?” और **Enter** दबाएँ। माइक्रोफ़ोन और बोलकर जवाब देने की सुविधा अलग-अलग चालू कर सकते हैं।

<p align="center"><a href="https://capri-core.com/#install/configurator">मॉडल चुनें</a> · <a href="../README.md">गाइड</a> · <a href="https://discord.gg/capricore">Discord</a></p>

<details>
<summary><strong>प्लैटफ़ॉर्म की तुलना</strong></summary>

| सिस्टम                                                     | आवाज़                                               | स्क्रीन साझा करना                  | क्लिप                       |
| --------------------------------------------------------- | -------------------------------------------------- | -------------------------------- | -------------------------- |
| [Windows 10 22H2 या नया · x64](../installation-wizard.md) | [Classic · Realtime](./skills.md#computer-control) | स्क्रीन या विंडो चुनें                 | FFmpeg अपने आप इंस्टॉल होता है |
| [Linux · x86-64](../LINUX-PREVIEW.md)                     | X11 पर विंडो के बुनियादी कमांड (परीक्षण)                | Wayland में सिस्टम से चुनें             | परीक्षण, सिर्फ़ X11           |
| [macOS 13.5 या नया](../macos.md)                          | विंडो के बुनियादी कमांड (परीक्षण)                       | सिस्टम सेटिंग में रिकॉर्डिंग की अनुमति दें | परीक्षण, FFmpeg ज़रूरी        |
| [Android 10 या नया](./skills.md#mobile-connection)        | फ़ोन पर बोलकर लिखें और सुनें                             | पीसी की मंज़ूरी से स्क्रीनशॉट          | उपलब्ध नहीं                  |

Apple Silicon के लिए arm64 और Intel Mac के लिए x64 चुनें। [रिकॉर्डिंग गाइड](../clipping.md) · [सिस्टम की ज़रूरतें](./reference.md#system-requirements)

</details>

<details>
<summary><strong>Android फ़ोन को CapriCore से जोड़ें</strong></summary>

**क्या आप Android का परीक्षण संस्करण इस्तेमाल कर रहे हैं?** सार्वजनिक ऐप अलग से इंस्टॉल होता है। आपका डेटा पुराने ऐप में ही रहता है। नए ऐप में फ़ोन को फिर से पेयर करें।

फ़ोन जोड़ने के लिए कंप्यूटर पर दिखने वाला कोड इस्तेमाल करें। नीचे दिया गया QR कोड Android गाइड खोलता है।

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/blob/v1.5.0/docs/readme/skills.md#mobile-connection"><img src="./android-qr.svg" width="132" alt="Android · QR"></a></p>

पीसी पर **Settings → Skills → Mobile connection** खोलें। अनुमतियाँ जाँचकर नया कोड बनाएँ। फ़ोन पर **Devices → Scan QR** खोलें। पुष्टि से पहले छह अंक मिलाएँ। चैट जारी रखने के लिए **Shared conversation** चालू करें। दोनों डिवाइस पर इंटरनेट चाहिए। [कनेक्शन गाइड](./skills.md#mobile-connection)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/pairing-small.webp">
  <img src="./showcase/pairing.webp" width="100%" alt="पीसी पर सत्र की अनुमतियाँ और Android पर QR स्कैन करने का बटन।">
</picture>

</details>

## एक झलक

### कंप्यूटर पर नोट देखें और फ़ोन पर रिमाइंडर लगाएँ

[Local Brain](./skills.md#local-brain) में **soundcheck** खोजकर नोट में समय जाँचें। **फ़ोन मोड** में शाम 6:30 बजे का रिमाइंडर लगाने को कहें। इसके लिए पीसी से जोड़ना ज़रूरी नहीं है। [Session notes.md](./showcase/Session%20notes.md)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="Local Brain में खोज का नतीजा और Android पर सेव किया गया रिमाइंडर।">
</picture>

### Capri & Johnny Silverhand

Capri को विंडो के किनारे खींचें या संगीत चलाकर उसे नाचते देखें। Johnny ताल पर गिटार बजाता है। दोनों की यादें और चैट अलग रहती हैं।

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150"><img src="./trailer-afterglow.jpg" width="32%" alt="Afterglow · 1.5.0"></a> <a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="32%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="32%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150">Afterglow · 1.5.0</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

[गैलरी](./gallery.md) · [स्थिर चित्र](./stills.md) · [3D स्टूडियो](./reference.md#3d-character-studio)

<details>
<summary><strong>किरदार और डेमो देखें</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## सुविधाएँ आज़माएँ

**Settings → Skills** में सुविधा चालू करके **Apply changes** दबाएँ।

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">वॉइस इनपुट</a></strong> &nbsp; Capri को नाम से बुलाकर पाँच मिनट का टाइमर लगाने को कहें।

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">स्क्रीन देखना</a></strong> &nbsp; सिर्फ़ ज़रूरी विंडो दिखाएँ और त्रुटि का अर्थ पूछें।

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">Local Brain</a></strong> &nbsp; मैनुअल जोड़कर सवाल पूछें और संबंधित अंश में जवाब जाँचें।

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">संगीत</a></strong> &nbsp; गाना चलाकर किरदार को ताल पर चलते देखें।

<img src="./icons/clipping.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#clipping">क्लिप</a></strong> &nbsp; खेलने से पहले माइक के पास गोला दबाएँ। **Save clip** से पिछला हिस्सा सहेजें।

<img src="./icons/telegram.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#telegram">Telegram</a></strong> &nbsp; अपना बॉट जोड़ें। मेहमान आपकी बातचीत देखे बिना चैट कर सकते हैं।

[सभी 28 कौशल](./catalog.md) · [चित्रों सहित गाइड](./skills.md) · [पीसी नियंत्रण](../companion-controls.md)

## गोपनीयता और अनुमतियाँ

स्थानीय मॉडल पीसी पर संदेश पढ़ता है। बाहरी सेवा को संदेश, संबंधित यादें, काम के नतीजे और साझा चित्र मिल सकते हैं। सामान्य चैट डिवाइस पर पूरी तरह एन्क्रिप्ट नहीं होती। **Esc** पीसी का नियंत्रण रोकता है। रिकॉर्डिंग अलग से रोकें। [सुरक्षा](../SECURITY.md)

वैकल्पिक वॉइस कंट्रोल लॉग चालू होने पर कमांड और मॉडल के फ़ैसले मेमोरी में रहते हैं। लॉग बंद करने या ऐप से बाहर निकलने पर ये मिट जाते हैं। हाल के डायग्नोस्टिक लॉग जोड़ने पर ये जानकारी रिपोर्ट में शामिल होगी। [गोपनीयता](../privacy.md)

<details>
<summary><strong>आम सवाल</strong></summary>

[वेबसाइट पर सवाल-जवाब](https://capri-core.com/#faq)

**खाता या इंटरनेट चाहिए?**<br>
सेटअप के बाद स्थानीय चैट ऑफ़लाइन चलती है। डाउनलोड, खोज और फ़ोन कनेक्शन के लिए इंटरनेट चाहिए। क्लाउड सेवा खाते और शुल्क की माँग कर सकती है। [API गाइड](../external-api.md)

**जवाब सुनाई क्यों नहीं देते?**<br>
**Spoken replies** चालू करें। सही भाषा की आवाज़ और ऑडियो आउटपुट जाँचें। **Voice input** माइक के लिए है। [आवाज़ सेटअप](./skills.md#spoken-replies)

**सेटिंग कैसे बचाएँ?**<br>
**Settings → Updates** खोलें। Windows पर पुराना फ़ोल्डर चुनकर दोबारा इंस्टॉल करने से डेटा और संगत मॉडल बचते हैं। [अपडेट और रिकवरी](../updates.md)

</details>

## डेवलपर के लिए

Electron ऐप हर किरदार के संदेश अलग OpenClaw सत्र में भेजता है। आरेख में देखें कि अनुरोध स्थानीय llama.cpp सर्वर या आपके API प्रदाता के अडैप्टर तक कैसे पहुँचता है।

<a href="./reference.md#inside-capricore"><img src="./showcase/runtime.svg" width="100%" alt="Electron → OpenClaw → llama.cpp / API"></a>

[संरचना](./reference.md#inside-capricore) · [सोर्स से बनाएँ](./reference.md#start-from-source) · सोर्स कोड → [`main.mjs`](../../apps/desktop/main.mjs) · [`settings-catalog.mjs`](../../packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](../../packages/runtime/src/providers/llama-bridge.mjs)

## समुदाय

[Discord](https://discord.gg/capricore) पर डेस्कटॉप या क्लिप साझा करें। [Hall of Fame](../hall-of-fame.md) में सहयोगियों से मिलें।

[बग बताएँ](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [निजी सुरक्षा रिपोर्ट](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [योगदान](../CONTRIBUTING.md)

[वेबसाइट](https://capri-core.com/) · [संस्करण](https://github.com/CapriChooms/CapriCore/releases)

### GitHub सितारों की संख्या

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="GitHub सितारों की संख्या">
  </picture>
</a>

---

कोड [GPL-3.0-only](../../LICENSE) के तहत है। चित्र, आवाज़, मॉडल और बाहरी पैकेज की शर्तें अलग हैं। [लाइसेंस](../licensing.md) · [सूचनाएँ](../../THIRD_PARTY_NOTICES.md)

CapriCore प्रशंसकों का अनौपचारिक प्रोजेक्ट है। Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED. [चित्र श्रेय](../character-assets.md)
