// SPDX-License-Identifier: GPL-3.0-only
import { INTERFACE_LOCALES } from './interface-translations.mjs';

const labels = {
  menuTitle: 'Guides and FAQ',
  title: 'FAQ',
  description: 'Answers about setup, models, voice, privacy and more.',
  searchLabel: 'Search FAQ',
  empty: 'No matching questions.',
  back: 'Back to help',
  close: 'Close help',
  unavailable: 'Could not open this destination.',
};

const settings = (section, label) => ({ section, label });
const external = (link, label) => ({ link, label });
const models = settings('models', 'Language model');
const api = settings('api', 'API connections');
const updates = settings('updates', 'Updates');
const microphone = settings('microphone', 'Voice input');
const replies = settings('voice', 'Spoken replies');
const characters = settings('characters', 'Characters');
const music = settings('music', 'Music listening');
const report = settings('bug', 'Report a bug');
const support = settings('support', 'Support the author');
const releases = external('releases', 'Official releases');
const website = external('website', 'Official website');
const github = external('github', 'Source code on GitHub');
const discord = external('discord', 'Discord');

// Adapted from the Discord community FAQ collected in CapriPosts. Keep routes
// and link identifiers separate from translated prose.
const topics = [
  [
    'Download and access',
    [
      [
        'download',
        'Where can I download Capri?',
        'Open the latest public release. Download CapriSetup for Windows or use the Linux or macOS instructions in the release notes.',
        releases,
        website,
      ],
      [
        'free',
        'Is Capri free?',
        'The public version of Capri is free and open source. Supporting the project is optional. Cloud providers may charge for their services.',
        github,
      ],
      [
        'install',
        'How do I install Capri?',
        'On Windows, run CapriSetup and follow the wizard. Pick a character, where your chat model should run and whether you want voice. For Linux and macOS, follow the instructions in the release notes.',
        releases,
      ],
      [
        'installer-zip',
        'What is the difference between the installer and the ZIP?',
        'On Windows, open CapriSetup to start the wizard. If you downloaded the source ZIP instead, extract it first, then run Install Capri.cmd from the extracted folder.',
        releases,
      ],
      [
        'character-install',
        'How do I install Johnny Silverhand?',
        'Open Characters, select Johnny Silverhand and choose Install and enable. CapriCore downloads the model if needed. To hear him speak, set up a compatible voice separately in Spoken replies.',
        characters,
        replies,
      ],
      [
        'github-404',
        'Why does a GitHub link show a 404 error?',
        'Older links may lead to a private early-access repository. Use the public source page below. If you need access to a private release, check whether you accepted the GitHub invitation.',
        github,
        discord,
      ],
      [
        'preview',
        'How do I get experimental builds?',
        'Experimental builds for supporters appear in Updates after you connect a GitHub account with access to the private repository. Request access through the community and accept the invitation.',
        updates,
        support,
        discord,
      ],
    ],
  ],
  [
    'Models and performance',
    [
      [
        'key',
        'Do I need an API key?',
        'Local models run on your computer without an API key. A key is needed only if your chosen API provider requires one.',
        models,
        api,
      ],
      [
        'local-api',
        'What is the difference between a local model and an API?',
        'A local model runs on your computer and uses its memory. An API connection sends your requests to a model server. That server can run on your own computer or belong to an online service that may charge for use.',
        models,
        api,
      ],
      [
        'which-model',
        'Which model should I choose?',
        'Start with the installer recommendation. Smaller models generally respond faster and use less memory. Check model support for images and tools if you need those features.',
        models,
      ],
      [
        'own-model',
        'Can I use my own model or API?',
        'Capri supports compatible local GGUF models and API connections. Enter the provider URL, the exact model ID and the key if required. Image and tool support depends on the model and provider.',
        models,
        api,
      ],
      [
        'slow',
        'Why is Capri slow or using so much RAM or VRAM?',
        'RAM is your computer’s working memory. VRAM is memory on the graphics card. If either is nearly full, try a smaller model or lower the context limit in Language model. A lower limit saves memory but gives the model less room for past messages.',
        models,
        api,
      ],
      [
        'gaming',
        'Can I use Capri while gaming?',
        'Yes. Local generation and speech may compete with the game for CPU, GPU and memory. If performance drops, try a smaller model or a cloud API for chat.',
        models,
        api,
      ],
      [
        'requirements',
        'What are the minimum requirements?',
        'Hardware needs depend on the chat model and voice you choose. On Windows, check the memory and disk estimates in Setup before installing. The model files need disk space, and the running model needs RAM or graphics memory.',
        models,
      ],
      [
        'amd-intel',
        'Does Capri work with AMD or Intel graphics?',
        'It depends on the graphics device, driver and model. Check the model device options in the app. Some voice and model configurations run on the CPU.',
        models,
      ],
    ],
  ],
  [
    'Updates and installation issues',
    [
      [
        'update',
        'How do I update Capri?',
        'Check Settings → Updates first. On Windows, you can also run the new installer and choose the existing installation. For Linux and macOS, see the update instructions for your installation method in the release notes.',
        updates,
        releases,
      ],
      [
        'data-update',
        'Will updating delete my conversations and models?',
        'Updating the existing installation preserves settings, conversations and compatible downloaded models. Back up anything you want to keep before installing an experimental build.',
        updates,
      ],
      [
        'setup-time',
        'Why is installation taking so long?',
        'Setup may need to download large model files and dependencies. Check the current stage, transfer progress and available disk space.',
      ],
      [
        'setup-failed',
        'What if installation or voice dependencies fail?',
        'Read the installer error, check free disk space and your connection, then retry. If it keeps failing, save the installer diagnostic report and review it before attaching it to a bug report.',
        report,
      ],
    ],
  ],
  [
    'Voice',
    [
      [
        'talk',
        'How do I talk to Capri?',
        'Open Voice input, install a speech recognition model if offered, and choose a microphone. Use the mic beside the message field to speak now. Turn on the toolbar mic to have the character listen for its name.',
        microphone,
      ],
      [
        'silent',
        'Why is Capri not speaking?',
        'Enable Spoken replies, check that the speaker is unmuted, and select a compatible installed voice or configure a voice API. Microphone input and spoken replies have separate controls.',
        replies,
      ],
      [
        'text-only',
        'Can I use Capri without a microphone or spoken replies?',
        'Yes. Type in the message field and press Enter. The message field and conversation history work with voice input and spoken replies turned off.',
        microphone,
        replies,
      ],
    ],
  ],
  [
    'Safety and supported platforms',
    [
      [
        'windows-warning',
        'Why does Windows warn about the installer?',
        'Windows can show an unknown publisher because CapriSetup is unsigned. Use the official release, compare its SHA-256 checksum and scan the file. Report any detection by its exact name.',
        releases,
        github,
        report,
      ],
      [
        'platforms',
        'Which operating systems can I use?',
        'Public releases include Windows, Linux x86-64 and macOS for Apple Silicon. Some desktop and voice features vary by platform. See the release notes for installation steps and supported features. There is currently no mobile build.',
        releases,
      ],
      [
        'windows-ten',
        'Does Capri work on Windows 10?',
        'Use 64-bit Windows 10 22H2 or Windows 11 for full compatibility. The installer can run on Windows 10 1809 or later, but some local AI and graphics features may require a newer version.',
        releases,
      ],
      [
        'computer-access',
        'Do I need to give Capri full computer access?',
        'Full computer access is optional. Turn it on only for tasks that need it. Press Esc during an active session to stop computer control, or revoke the permission in Settings.',
        settings('computer', 'Computer control'),
      ],
      [
        'anti-cheat',
        'Can I use Capri with games that use anti-cheat?',
        'Compatibility depends on the game and its anti-cheat system. Check the game rules before enabling computer control or overlays during play.',
        settings('computer', 'Computer control'),
      ],
    ],
  ],
  [
    'Music and languages',
    [
      [
        'listen',
        'How do I make Capri listen to music?',
        'Turn on Music listening. Capri can detect rhythm from system audio and animate to the beat. Choose a different audio input or playback device under Audio if needed.',
        music,
        settings('audio', 'Audio'),
      ],
      [
        'music-sources',
        'Does Music listening only work with Spotify?',
        'Music listening uses the selected audio device, so it works with any app playing through it. The separate Spotify and YouTube Music skills control playback in those services.',
        music,
        settings('spotify', 'Spotify'),
        settings('youtube-music', 'YouTube Music'),
      ],
      [
        'languages',
        'Can I use Capri in other languages?',
        'Choose the interface and conversation languages separately. Speech recognition and spoken voice options depend on the language and the installed speech components.',
        settings('languages', 'Languages'),
        microphone,
        replies,
      ],
    ],
  ],
  [
    'Uninstallation, reports and support',
    [
      [
        'uninstall',
        'How do I uninstall Capri?',
        'On Windows, run uninstall.exe from the installation folder or open Installed apps. Choose which components and data to remove. On Linux and macOS, follow the uninstall instructions linked from the release notes.',
        releases,
      ],
      [
        'bug',
        'Where can I report a bug?',
        'Open Report a bug from the toolbar or Settings. Include your Capri version, steps to reproduce and the exact error. Review diagnostic attachments before sharing them. You can also check existing GitHub issues.',
        report,
        external('issue-list', 'GitHub issues'),
      ],
      [
        'support',
        'How can I support Capri?',
        'The Support the author page links to Boosty and Lava.top. Support is optional and helps fund development.',
        support,
        external('boosty', 'Boosty'),
        external('lava', 'Lava.top'),
      ],
    ],
  ],
];

export const FAQ_KEYS = [
  ...new Set([
    ...Object.values(labels),
    ...topics.flatMap(([title, items]) => [
      title,
      ...items.flatMap(([, question, answer, ...actions]) => [
        question,
        answer,
        ...actions.map(({ label }) => label),
      ]),
    ]),
  ]),
];

export function faqContent(ui) {
  return {
    ...Object.fromEntries(Object.entries(labels).map(([key, label]) => [key, ui.text(label)])),
    lang: ui.language,
    direction: INTERFACE_LOCALES.find(({ id }) => id === ui.language)?.direction ?? 'ltr',
    groups: topics.map(([title, items]) => ({
      title: ui.text(title),
      items: items.map(([id, question, answer, ...actions]) => ({
        id,
        question: ui.text(question),
        answer: ui.text(answer),
        actions: actions.map((action) => ({ ...action, label: ui.text(action.label) })),
      })),
    })),
  };
}
