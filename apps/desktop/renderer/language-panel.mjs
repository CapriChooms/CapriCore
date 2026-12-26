import {
  LANGUAGE_DEFAULTS,
  LANGUAGE_PACKS,
  INTERFACE_LOCALES,
  LINUX_VOICE_SETUP,
  NATIVE_RECOGNITION_SETUP,
  NON_WINDOWS_SPEECH_SETUP,
  canRecoverVoiceOnCpu,
  languageBehaviorChanged,
  recognitionInstallStatus,
  resolveLanguages,
  speechInstallProgress,
  validateLanguages,
} from './language-settings.mjs';
import { prepareInterfaceLocale } from './interface-translations.mjs';

export class LanguagePanel {
  constructor({
    api,
    ui,
    onChange,
    onOpen,
    onError,
    confirm,
    cpuVoice,
    openCpuVoice,
    openVoiceModels,
  }) {
    Object.assign(this, {
      api,
      ui,
      onChange,
      onOpen,
      onError,
      confirm,
      cpuVoice,
      openCpuVoice,
      openVoiceModels,
    });
    this.characterId = 'capri';
    this.value = { ...LANGUAGE_DEFAULTS };
    this.panel = document.getElementById('language-panel');
    this.platform = 'win32';
    this.populate = (id, choices) =>
      document.getElementById(`language-${id}`).replaceChildren(
        ...choices.map(([value, label]) => {
          const option = new Option(label, value);
          option.dir = 'auto';
          option.dataset.untranslated = '';
          return option;
        }),
      );
    this.populate(
      'interface',
      INTERFACE_LOCALES.map((locale) => [locale.id, locale.nativeName]),
    );
    this.populate('speech', [
      ['follow', 'Automatic'],
      ['off', 'Text replies only'],
    ]);
    document.getElementById('language-close').addEventListener('click', () => this.open(false));
    document.getElementById('language-custom').addEventListener('input', () => this.details());
    document.getElementById('language-install-speech').onclick = () =>
      this.installSelected().catch((error) => this.onError(error.message));
    document.getElementById('language-install-cancel').onclick = () =>
      this.api.cancelSpeechInstall().catch((error) => this.onError(error.message));
    document.getElementById('language-install-report').onclick = () =>
      this.api
        .bugReport({
          sectionId: 'system',
          itemId: 'speech-installation',
          description: 'Voice or speech recognition installation failed.',
        })
        .catch((error) => this.onError(error.message));
    document.getElementById('language-voice-cpu-alternative').onclick = () => {
      const language = this.cpuVoiceLanguage();
      if (language) void this.openCpuVoice(language).catch((error) => this.onError(error.message));
    };
    for (const id of ['language-open-voice-models', 'language-open-voice-models-from-speech'])
      document.getElementById(id).onclick = () => {
        const language = this.voiceModelOffer;
        if (language)
          void this.openVoiceModels(language).catch((error) => this.onError(error.message));
      };
    for (const key of ['conversation', 'recognition', 'speech'])
      document.getElementById(`language-${key}`).addEventListener('change', () => {
        if (key === 'conversation') {
          const conversation = document.getElementById('language-conversation').value;
          this.voiceModelOffer = LANGUAGE_PACKS.some(
            ({ id, speechReady }) => id === conversation && speechReady,
          )
            ? conversation
            : null;
        }
        this.details();
      });
    document.getElementById('language-apply').addEventListener('click', async (event) => {
      const button = event.currentTarget;
      try {
        button.disabled = true;
        await this.apply();
      } catch (error) {
        this.onError(error.message || 'Language settings could not be saved.');
      } finally {
        button.disabled = false;
      }
    });
  }
  draft() {
    const value = {
      ...this.value,
      autoDetect: false,
      customConversation: document.getElementById('language-custom').value,
    };
    for (const key of ['interface', 'conversation', 'recognition', 'speech'])
      value[key] = document.getElementById(`language-${key}`).value;
    if (
      value.speech === 'follow' &&
      value.conversation === this.value.conversation &&
      !['follow', 'off'].includes(this.value.speech)
    )
      value.speech = this.value.speech;
    return value;
  }
  async apply() {
    const draft = validateLanguages(this.draft());
    const behaviorChanged = languageBehaviorChanged(this.value, draft);
    const interfaceChanged = draft.interface !== this.value.interface;
    if (this.voiceAccelerationInstalling && !behaviorChanged && !interfaceChanged) return true;
    await prepareInterfaceLocale(draft.interface);
    if ((!behaviorChanged && interfaceChanged) || this.voiceAccelerationInstalling) {
      this.show(await this.api.setLanguages(draft));
      return true;
    }
    if (this.installation?.phase === 'installing') return false;
    if (this.api.speechAvailability) this.speechAvailability = await this.api.speechAvailability();
    const speech = resolveLanguages(draft).speech;
    if (
      this.installScope === 'voice' &&
      this.canInstallCharacterVoice(speech) &&
      this.speechAvailability?.[speech] === false
    ) {
      await this.installSelected(draft);
      return false;
    }
    if (
      this.platform === 'win32' &&
      (this.characterId === undefined || this.characterId === 'capri') &&
      !this.externalVoice &&
      !this.windowsVoiceBlock &&
      this.installScope !== 'microphone' &&
      speech !== 'off' &&
      this.speechAvailability?.[speech] === false
    ) {
      const choice = await this.confirm.ask({
        title: 'Selected voice is not installed',
        detail:
          'Capri can install the selected voice automatically in its own folder. No ZIP files, destination folders or terminal commands are needed. Keep Capri open until installation finishes.',
        choices: [
          { id: 'cancel', label: 'Stay here' },
          { id: 'text', label: 'Use text replies' },
          { id: 'install', label: 'Install and enable' },
        ],
      });
      if (choice === 'install') {
        await this.installSelected(draft);
        return false;
      }
      if (choice !== 'text') return false;
      draft.speech = 'off';
    }
    this.show(await this.api.setLanguages(draft));
    return true;
  }
  async beforeClose() {
    if (this.installation?.phase === 'installing') return true;
    if (JSON.stringify(this.draft()) === this.savedDraft) return true;
    const choice = await this.confirm.ask({
      title: 'Unsaved language changes',
      detail: 'Apply your language choices before leaving?',
      choices: [
        { id: 'cancel', label: 'Stay here' },
        { id: 'discard', label: 'Discard changes', danger: true },
        { id: 'save', label: 'Apply and leave' },
      ],
    });
    if (choice === 'cancel') return false;
    if (choice === 'discard') {
      this.show(this.value);
      return true;
    }
    try {
      return (await this.apply()) !== false;
    } catch (error) {
      this.onError(error.message);
      return false;
    }
  }
  details() {
    const conversation = document.getElementById('language-conversation').value;
    const canInstall = this.platform === 'win32';
    const linux = this.platform === 'linux';
    const capriVoice = this.characterId === 'capri';
    const platformVoice = linux ? LINUX_VOICE_SETUP : NON_WINDOWS_SPEECH_SETUP;
    document.getElementById('language-voice-help').textContent = this.ui.text(
      !capriVoice
        ? 'Choose a voice for the active character'
        : canInstall
          ? 'Choose the conversation language above. Automatic uses the matching Capri voice. Missing voices can be installed here with one button. No separate voice ZIP is needed.'
          : platformVoice,
    );
    const packForVoice = LANGUAGE_PACKS.find((p) => p.id === conversation);
    const showVoiceModels = conversation === this.voiceModelOffer;
    document.getElementById('language-open-voice-models').hidden = !showVoiceModels;
    document.getElementById('language-open-voice-models-from-speech').hidden =
      !showVoiceModels || this.installScope !== 'voice';
    const voiceLabel = packForVoice
      ? this.ui.languageName(packForVoice.id)
      : document.getElementById('language-custom').value.trim() || this.ui.text('Other language');
    let engine = 'text only';
    if (packForVoice?.speechReady) {
      if (this.externalVoice) engine = 'Voice API';
      else if (linux) engine = 'System voice · eSpeak NG';
      else if (canInstall)
        engine = capriVoice
          ? conversation === 'en'
            ? 'Capri English'
            : 'multilingual Capri'
          : this.localVoiceLabel?.(conversation) ||
            this.characterVoice?.(conversation)?.name ||
            'text only';
    }
    const speech = document.getElementById('language-speech');
    const installed =
      this.externalVoice ||
      (!canInstall && !linux) ||
      !packForVoice?.speechReady ||
      engine === 'text only' ||
      (capriVoice
        ? this.speechAvailability?.[conversation] !== false
        : Boolean(this.localVoiceLabel?.(conversation)));
    speech.options[0].text = `${this.ui.text('Automatic')} — ${voiceLabel} / ${this.ui.text(engine)}${installed ? '' : ' / ' + this.ui.text('Not installed')}`;
    speech.options[1].text = this.ui.text('Text replies only');
    speech.title = speech.selectedOptions[0]?.text ?? '';
    document.getElementById('language-custom-label').hidden = conversation !== 'custom';
    document.getElementById('language-custom').hidden = conversation !== 'custom';
    const resolved = resolveLanguages({
      conversation,
      recognition: document.getElementById('language-recognition').value,
      speech: document.getElementById('language-speech').value,
    });
    const automaticPack = LANGUAGE_PACKS.find((p) => p.id === conversation);
    document.getElementById('language-recognition').options[0].textContent =
      this.ui.text('Automatic') + (automaticPack ? ' · ' + this.ui.languageName(conversation) : '');
    const unavailable =
      this.availability &&
      resolved.recognition !== 'off' &&
      !this.availability[resolved.recognition];
    const missingVoice =
      resolved.speech !== 'off' &&
      this.speechAvailability &&
      !this.speechAvailability[resolved.speech];
    const installButton = document.getElementById('language-install-speech');
    const busy = this.installation?.phase === 'installing';
    const blockedVoice = capriVoice && missingVoice && this.windowsVoiceBlock;
    const offerCharacterVoice = missingVoice && this.canInstallCharacterVoice(resolved.speech);
    const offerVoice =
      offerCharacterVoice ||
      (canInstall &&
        capriVoice &&
        this.installScope !== 'microphone' &&
        missingVoice &&
        !blockedVoice);
    const offerRecognition = canInstall && this.installScope !== 'voice' && unavailable;
    installButton.hidden = (!offerVoice && !offerRecognition) || busy;
    installButton.textContent = this.ui.text(this.installScope ? 'Install' : 'Install and enable');
    document.getElementById('language-status').textContent = this.ui.text(
      this.externalVoice && resolved.speech !== 'off'
        ? 'External voice API is selected. Language support and voice identity depend on your provider.'
        : !capriVoice && resolved.speech !== 'off'
          ? this.localVoiceLabel?.(resolved.speech) ||
            (offerCharacterVoice
              ? 'Voice is not installed. Use Install below.'
              : 'This language uses text replies. No matching spoken voice is available or voice is disabled.')
          : !canInstall && resolved.speech !== 'off'
            ? missingVoice
              ? platformVoice
              : 'Local spoken replies use the selected system voice.'
            : blockedVoice
              ? blockedVoice.message
              : missingVoice
                ? this.installScope === 'voice'
                  ? 'Voice is not installed. Use Install below.'
                  : 'Voice is not installed. Use Install and enable below; Capri handles all files and applies your selected language automatically.'
                : resolved.speech === 'off'
                  ? 'This language uses text replies. No matching spoken voice is available or voice is disabled.'
                  : resolved.speech === 'en'
                    ? 'English uses the trained Capri voice.'
                    : 'Multilingual voice uses Capri’s reference recording. Accent and similarity vary by language.',
    );
    document.getElementById('language-recognition-status').textContent = this.ui.text(
      resolved.recognition === 'off'
        ? 'Microphone is unavailable for this selection.'
        : unavailable
          ? !canInstall
            ? NATIVE_RECOGNITION_SETUP
            : this.installScope === 'microphone'
              ? 'Recognition is not installed. Use Install below.'
              : 'Recognition is not installed. Use Install and enable below.'
          : resolved.recognition === 'auto-europe'
            ? 'Fast automatic recognition of 25 European languages. Language is detected per utterance; switching languages inside one phrase may lose words. Other languages need Auto-detect / Whisper. No draft transcription is used.'
            : resolved.recognition === 'auto'
              ? 'Whisper runs locally on CPU. Auto-detection and some languages take longer. Changing language stops the microphone.'
              : 'Speech recognition runs locally. Changing language stops the microphone.',
    );
    document.getElementById('language-install-help').hidden = !offerVoice && !offerRecognition;
    document.getElementById('language-install-details').hidden = !offerVoice && !offerRecognition;
    document.getElementById('language-install-help').textContent = this.ui.text(
      offerCharacterVoice
        ? 'Existing downloads are reused.'
        : offerVoice
          ? 'The bundled Capri voice uses NVIDIA CUDA or experimental AMD ROCm on compatible Windows 11 hardware. CPU voice models for some languages and Voice API are available below.'
          : 'Downloads only the missing recognition components. Existing downloads are reused.',
    );
    this.renderInstallation();
  }
  canInstallCharacterVoice(language) {
    return (
      this.platform === 'win32' &&
      this.characterId !== 'capri' &&
      this.installScope !== 'microphone' &&
      !this.externalVoice &&
      Boolean(this.characterVoice?.(language))
    );
  }
  async installSelected(value = this.draft()) {
    if (this.platform !== 'win32')
      throw new Error(
        this.installScope === 'microphone'
          ? NATIVE_RECOGNITION_SETUP
          : this.platform === 'linux'
            ? LINUX_VOICE_SETUP
            : NON_WINDOWS_SPEECH_SETUP,
      );
    const draft = validateLanguages(value);
    const resolved = resolveLanguages(draft);
    const characterVoice =
      this.canInstallCharacterVoice(resolved.speech) &&
      this.speechAvailability?.[resolved.speech] === false;
    const selection = {
      speech:
        characterVoice ||
        (this.installScope !== 'microphone' &&
          this.characterId === 'capri' &&
          !this.windowsVoiceBlock &&
          !this.externalVoice)
          ? resolved.speech
          : 'off',
      recognition: this.installScope === 'voice' ? 'off' : resolved.recognition,
    };
    if (selection.speech === 'off' && selection.recognition === 'off' && this.windowsVoiceBlock)
      throw new Error(this.windowsVoiceBlock.message);
    this.pendingLanguages = draft;
    this.pendingInstallScope = this.installScope;
    this.enableInstalledCharacterVoice = characterVoice;
    try {
      this.installStatus(await this.api.installSpeech(selection));
    } catch (error) {
      this.pendingLanguages = null;
      throw error;
    }
  }
  installStatus(value) {
    this.installation = value;
    if (document.getElementById('language-conversation').value) this.details();
    else this.renderInstallation();
    if (value.phase === 'ready' && this.pendingLanguages) {
      const draft = this.pendingLanguages;
      const scope = this.pendingInstallScope;
      const enableInstalledCharacterVoice = this.enableInstalledCharacterVoice;
      this.pendingLanguages = null;
      void this.api
        .setLanguages(draft)
        .then(async (saved) => {
          await prepareInterfaceLocale(saved.interface);
          this.show(saved);
          if (
            (!scope || enableInstalledCharacterVoice) &&
            value.selection?.speech !== 'off' &&
            resolveLanguages(draft).speech !== 'off'
          )
            await this.api.setVoiceEnabled(true);
        })
        .catch((error) => this.onError(error.message));
    }
    if (['error', 'cancelled', 'interrupted'].includes(value.phase)) this.pendingLanguages = null;
  }
  cpuVoiceLanguage() {
    if (this.platform !== 'win32' || this.installScope === 'microphone' || !this.openCpuVoice)
      return null;
    const selected = resolveLanguages(this.draft()).speech;
    if (this.windowsVoiceBlock && this.speechAvailability?.[selected] === false)
      return this.cpuVoice?.(selected) ? selected : null;
    const status = this.installation;
    const failed = status?.selection?.speech;
    return status?.phase === 'error' &&
      canRecoverVoiceOnCpu(status.errorCode) &&
      this.cpuVoice?.(failed)
      ? failed
      : null;
  }
  renderInstallation() {
    const value = this.installation ?? { phase: 'idle' };
    const busy = value.phase === 'installing';
    const recognitionOnly =
      value.selection?.speech === 'off' && value.selection.recognition !== 'off';
    const recognitionBusy = busy && recognitionOnly;
    for (const key of ['interface', 'conversation', 'recognition', 'speech', 'custom', 'apply'])
      document.getElementById('language-' + key).disabled = busy;
    const box = document.getElementById('language-install-progress');
    box.hidden = value.phase === 'idle' || (this.platform !== 'win32' && !busy);
    document.getElementById('language-install-cancel').hidden = !busy;
    document.getElementById('language-install-report').hidden = value.phase !== 'error';
    document.getElementById('language-voice-cpu-alternative').hidden =
      busy || !this.cpuVoiceLanguage();
    const labels = {
      checking: 'Checking speech components…',
      python: 'Preparing speech installer…',
      recognition: 'Installing recognition and its models…',
      'voice-pack': 'Preparing Capri’s included voice…',
      'voice-runtime': 'Installing voice dependencies…',
      'voice-models': 'Downloading multilingual voice…',
      verify: 'Checking voice files…',
    };
    const message = busy
      ? value.currentFile
        ? ({ connecting: 'Connecting', retrying: 'Reconnecting' }[value.transferState] ??
          'Downloading voice model…')
        : value.stage === 'voice-pack' && this.characterId !== 'capri'
          ? 'Installing voice…'
          : (labels[value.stage] ?? 'Installing voice…')
      : {
          ready: recognitionOnly ? 'Installed' : 'Voice components are installed and ready to use.',
          cancelled:
            'Installation cancelled. Downloaded files are retained; use Install and enable to continue.',
          interrupted:
            'The previous installation was interrupted. Use Install and enable to continue.',
          error: value.error,
        }[value.phase];
    const progress = busy ? speechInstallProgress(value.progress, this.ui.language) : null;
    const state = document.getElementById('language-install-state');
    const status = [
      recognitionBusy ? recognitionInstallStatus(value, this.ui) : this.ui.text(message ?? ''),
      (busy || value.phase === 'error') && !recognitionBusy ? value.currentFile : null,
      progress?.text,
    ]
      .filter(Boolean)
      .join(' · ');
    if (state.textContent !== status) state.textContent = status;
    const bar = document.getElementById('language-install-bar');
    if (progress) bar.value = progress.value;
    else if (busy) bar.removeAttribute('value');
    else bar.value = value.phase === 'ready' ? 1 : 0;
    document.getElementById('language-install-keep-open').hidden = !busy;
    document.getElementById('language-install-keep-open').textContent = this.ui.text(
      'Keep Capri open during installation. You can close this panel and return to view progress.',
    );
    document.getElementById('language-install-speech').disabled = busy;
    if (busy) {
      document.getElementById('language-install-speech').hidden = false;
      document.getElementById('language-install-speech').textContent = this.ui.text(
        recognitionOnly ? 'Installing the speech recognition model…' : 'Installing voice…',
      );
    }
    this.onChange();
  }
  localizeChoices(conversation, recognition) {
    this.populate('conversation', [
      ...LANGUAGE_PACKS.map((p) => [
        p.id,
        `${this.ui.languageName(p.id)}${p.speechReady ? '' : ' / ' + this.ui.text('text only')}`,
      ]),
      ['custom', this.ui.text('Other language') + ' / ' + this.ui.text('text only')],
    ]);
    this.populate('recognition', [
      ['follow', this.ui.text('Automatic')],
      ['auto', this.ui.text('Auto-detect / Whisper')],
      ['auto-europe', this.ui.text('Fast auto / English, Russian and European languages')],
      ['off', this.ui.text('Microphone unavailable')],
      ...LANGUAGE_PACKS.map((p) => [p.id, this.ui.languageName(p.id)]),
    ]);
    document.getElementById('language-conversation').value = conversation;
    document.getElementById('language-recognition').value = recognition;
  }
  get platform() {
    return this.panel.dataset.platform;
  }
  set platform(value) {
    this.panel.dataset.platform = value;
  }
  refreshLocale() {
    const conversation = document.getElementById('language-conversation').value;
    if (!conversation) return;
    this.localizeChoices(conversation, document.getElementById('language-recognition').value);
    this.details();
  }
  show(value) {
    this.value = validateLanguages(value);
    this.ui.apply(value.interface);
    this.localizeChoices(this.value.conversation, this.value.recognition);
    document.getElementById('language-interface').value = this.value.interface;
    // Older matching explicit choices mean the same thing as automatic here.
    document.getElementById('language-speech').value =
      this.value.speech === 'off' ? 'off' : 'follow';
    document.getElementById('language-custom').value = this.value.customConversation;
    this.details();
    this.savedDraft = JSON.stringify(this.draft());
    this.onChange();
  }
  installed(value, speech) {
    this.availability = typeof value === 'object' ? value : null;
    this.speechAvailability = speech ?? null;
  }
  async open(open) {
    if ((await this.onOpen(open)) === false) return false;
    this.panel.hidden = !open;
    if (open) document.getElementById('language-interface').focus();
    else document.getElementById('settings-open')?.focus();
    if (open) await this.refreshAvailability();
  }
  async refreshAvailability() {
    if (this.api.speechAvailability) {
      this.speechAvailability = await this.api.speechAvailability();
      this.details();
    }
    if (this.api.speechInstallStatus) this.installStatus(await this.api.speechInstallStatus());
  }
}
