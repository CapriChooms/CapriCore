<div align="center">

[English](../../README.md) · [Русский](./README.ru.md) · [Português](./README.pt-BR.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [简体中文](./README.zh-CN.md) · [हिन्दी](./README.hi.md) · **العربية** · [日本語](./README.ja.md)

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>رفيق ذكاء اصطناعي مفتوح المصدر يعيش على سطح مكتبك</strong><br>
تحدّث مع Capri أو Johnny بالصوت أو الكتابة. شغّل النموذج على جهازك أو اربط الخدمة التي تستخدمها.</p>

<div align="center">

**[Desktop 1.5.0](https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0)** · [Android 1.0.0](https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk)

</div>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriSetup.exe"><img src="./windows.svg" alt="تنزيل · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-linux-x86_64.tar.gz"><img src="./linux.svg" alt="تنزيل · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-arm64.zip"><img src="./macos.svg" alt="تنزيل · macOS · Apple Silicon"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-x64.zip"><img src="./macos-intel.svg" alt="تنزيل · macOS Intel · x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk"><img src="./android.svg" alt="Android 10+"></a></p>

<p align="center"><sub>إصدارا Linux وmacOS تجريبيان. &nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0">الإصدار العام 1.5.0</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/SHA256SUMS.txt">SHA-256</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-source.zip">ZIP</a></sub></p>

<p align="center"><a href="#البداية">التثبيت</a> &nbsp;·&nbsp; <a href="#شاهد-الواجهة">أمثلة</a> &nbsp;·&nbsp; <a href="#جرّب-المهارات">المهارات</a> &nbsp;·&nbsp; <a href="#الخصوصية-والأذونات">الخصوصية</a> &nbsp;·&nbsp; <a href="#للمطوّرين">للمطوّرين</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="مثال لمحادثة في CapriCore 1.5.0. يبدأ اختبار الصوت في الاستوديو B الساعة 6:30 مساءً.">
</picture>

<p align="center"><sub>مثال لمحادثة في CapriCore 1.5.0. يبدأ اختبار الصوت في الاستوديو B الساعة 6:30 مساءً.</sub></p>

## البداية

1. **ثبّت CapriCore.** اختر نظامك أعلاه ثم الشخصية واللغة. [تثبيت Windows](../installation-wizard.md) · [دليل Linux](../LINUX-PREVIEW.md) · [دليل Mac](../macos.md)
2. **اختر النموذج.** مع ذاكرة 16 جيجابايت ابدأ بنموذج محلي صغير (2B) دون صوت. اختر **Online API** لتجنب تنزيل نموذج كبير. [قارن الخيارات](./reference.md#hardware-profiles)
3. **ابدأ محادثة.** اسأل «ما الأغاني التي تقترحها لقائمة سينث ويف؟» واضغط **Enter**. يمكنك تشغيل الميكروفون والردود الصوتية بشكل مستقل.

<p align="center"><a href="https://capri-core.com/#install/configurator">اختر نموذجًا</a> · <a href="../README.md">الأدلة</a> · <a href="https://discord.gg/capricore">Discord</a></p>

<details>
<summary><strong>مقارنة المنصات</strong></summary>

| النظام                                                     | الصوت                                              | مشاركة الشاشة                        | المقاطع              |
| ---------------------------------------------------------- | -------------------------------------------------- | ------------------------------------ | -------------------- |
| [Windows 10 22H2 أو أحدث · x64](../installation-wizard.md) | [Classic · Realtime](./skills.md#computer-control) | اختر شاشة أو نافذة                   | تثبيت FFmpeg تلقائيًا |
| [Linux · x86-64](../LINUX-PREVIEW.md)                      | أوامر النوافذ الأساسية على X11 (تجريبي)            | اختيار عبر النظام في Wayland         | تجريبي، X11 فقط      |
| [macOS 13.5 أو أحدث](../macos.md)                          | أوامر النوافذ الأساسية (تجريبي)                    | اسمح بتسجيل الشاشة في إعدادات النظام | تجريبي، يتطلب FFmpeg |
| [Android 10 أو أحدث](./skills.md#mobile-connection)        | الإملاء والنطق على الهاتف                          | لقطة بموافقة الكمبيوتر               | غير متاح             |

اختر arm64 لأجهزة Apple Silicon أو x64 لأجهزة Mac بمعالج Intel. [إعداد التسجيل](../clipping.md) · [متطلبات النظام](./reference.md#system-requirements)

</details>

<details>
<summary><strong>ربط هاتف Android بتطبيق CapriCore</strong></summary>

**هل تستخدم إصدار Android التجريبي؟** يُثبَّت التطبيق العام إلى جانب الإصدار التجريبي. تبقى بياناتك في التطبيق القديم. أعد إقران هاتفك في التطبيق الجديد.

لربط الهاتف، استخدم الرمز الذي يظهر على الكمبيوتر. يفتح رمز QR أدناه دليل Android.

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/blob/v1.5.0/docs/readme/skills.md#mobile-connection"><img src="./android-qr.svg" width="132" alt="Android · QR"></a></p>

افتح **Settings → Skills → Mobile connection** على الكمبيوتر. راجع الأذونات وأنشئ رمزًا جديدًا. افتح **Devices → Scan QR** على الهاتف. طابق الأرقام الستة قبل الموافقة. فعّل **Shared conversation** لمتابعة المحادثة. يحتاج الجهازان إلى الإنترنت. [دليل الربط](./skills.md#mobile-connection)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/pairing-small.webp">
  <img src="./showcase/pairing.webp" width="100%" alt="أذونات الجلسة على الكمبيوتر وزر مسح رمز QR على Android.">
</picture>

</details>

## شاهد الواجهة

### من ملاحظة على الكمبيوتر إلى تذكير على الهاتف

ابحث عن **soundcheck** في [Local Brain](./skills.md#local-brain) للتحقق من الوقت في الملاحظة. في **وضع الهاتف** اطلب تذكيرًا الساعة 6:30 مساءً دون الحاجة إلى إقران الجهازين. [Session notes.md](./showcase/Session%20notes.md)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="نتيجة البحث في Local Brain والتذكير المحفوظ على هاتف Android.">
</picture>

### Capri & Johnny Silverhand

اسحب Capri إلى حافة النافذة أو شغّل الموسيقى لتراها ترقص. يعزف Johnny على الغيتار مع الإيقاع. لكل شخصية ذكرياتها وسجل محادثاتها.

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150"><img src="./trailer-afterglow.jpg" width="32%" alt="Afterglow · 1.5.0"></a> <a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="32%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="32%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150">Afterglow · 1.5.0</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

[المعرض](./gallery.md) · [صور ثابتة](./stills.md) · [استوديو الشخصيات ثلاثية الأبعاد](./reference.md#3d-character-studio)

<details>
<summary><strong>تعرّف على الشخصيات</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## جرّب المهارات

فعّل المهارة في **Settings → Skills** ثم اضغط **Apply changes**.

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">الإدخال الصوتي</a></strong> &nbsp; نادِ Capri واطلب مؤقتًا لخمس دقائق.

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">مشاهدة الشاشة</a></strong> &nbsp; شارك النافذة المطلوبة فقط واسأل عن معنى رسالة الخطأ.

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">Local Brain</a></strong> &nbsp; أضف دليلًا واطرح سؤالًا. راجع الإجابة في المقطع المطابق.

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">الموسيقى</a></strong> &nbsp; شغّل أغنية وشاهد حركة الشخصية مع الإيقاع.

<img src="./icons/clipping.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#clipping">المقاطع</a></strong> &nbsp; اضغط الدائرة بجانب الميكروفون قبل اللعب. اختر **Save clip** لحفظ اللحظات السابقة.

<img src="./icons/telegram.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#telegram">Telegram</a></strong> &nbsp; اربط البوت الخاص بك. يستطيع الضيوف الدردشة دون رؤية محادثتك.

[كل المهارات الـ 28](./catalog.md) · [أدلة مصورة](./skills.md) · [التحكم بالكمبيوتر](../companion-controls.md)

## الخصوصية والأذونات

يعالج النموذج المحلي الرسائل على جهازك. قد تتلقى الخدمة الخارجية الرسائل والذكريات المرتبطة بها ونتائج الإجراءات والصور المشتركة. يُحفظ سجل الدردشة العادي محليًا دون تشفير كامل. يوقف **Esc** التحكم بالكمبيوتر. أوقف التسجيل بشكل منفصل. [الأمان](../SECURITY.md)

يحتفظ سجل التحكم الصوتي الاختياري بالأوامر وقرارات النموذج في الذاكرة إلى أن توقف التسجيل أو تغلق التطبيق. تظهر هذه البيانات في التقرير إذا أرفقت سجلات التشخيص الحديثة. [الخصوصية](../privacy.md)

<details>
<summary><strong>أسئلة شائعة</strong></summary>

[الأسئلة الشائعة على الموقع](https://capri-core.com/#faq)

**هل يلزم حساب أو اتصال؟**<br>
تعمل الدردشة المحلية دون اتصال بعد الإعداد. يلزم الإنترنت للتنزيل والبحث وربط الهاتف. قد تتطلب الخدمات السحابية حسابًا ورسومًا. [دليل API](../external-api.md)

**لماذا لا أسمع الردود؟**<br>
فعّل **Spoken replies** واختر صوتًا للغة المحادثة وافحص مخرج الصوت. يتحكم **Voice input** بالميكروفون. [إعداد الصوت](./skills.md#spoken-replies)

**كيف أحتفظ بالإعدادات؟**<br>
افتح **Settings → Updates**. على Windows يمكنك إعادة التثبيت في المجلد نفسه للاحتفاظ بالبيانات والنماذج المتوافقة. [التحديث والاستعادة](../updates.md)

</details>

## للمطوّرين

يرسل تطبيق Electron رسائل كل شخصية إلى جلسة OpenClaw خاصة بها. يوضح المخطط مسار الطلب إلى خادم llama.cpp المحلي أو محوّل مزوّد API.

<a href="./reference.md#inside-capricore"><img src="./showcase/runtime.svg" width="100%" alt="Electron → OpenClaw → llama.cpp / API"></a>

[البنية](./reference.md#inside-capricore) · [البناء من المصدر](./reference.md#start-from-source) · الشيفرة المصدرية → [`main.mjs`](../../apps/desktop/main.mjs) · [`settings-catalog.mjs`](../../packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](../../packages/runtime/src/providers/llama-bridge.mjs)

## المجتمع

شارك سطح مكتبك أو مقطعًا على [Discord](https://discord.gg/capricore). تعرّف على المساهمين في [Hall of Fame](../hall-of-fame.md).

[الإبلاغ عن خطأ](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [الإبلاغ عن ثغرة بسرية](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [المساهمة](../CONTRIBUTING.md)

[الموقع](https://capri-core.com/) · [الإصدارات](https://github.com/CapriChooms/CapriCore/releases)

### نجوم GitHub عبر الزمن

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="نجوم GitHub عبر الزمن">
  </picture>
</a>

---

الكود بترخيص [GPL-3.0-only](../../LICENSE). تخضع الرسوم والأصوات والنماذج والحزم الخارجية لشروط منفصلة. [التراخيص](../licensing.md) · [الإشعارات](../../THIRD_PARTY_NOTICES.md)

CapriCore مشروع غير رسمي من المعجبين. Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED. [أصحاب الرسوم](../character-assets.md)
