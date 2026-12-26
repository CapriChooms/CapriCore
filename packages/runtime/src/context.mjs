import { randomBytes, randomUUID } from 'node:crypto';
import { initializeOwnerMemory } from './owner-memory.mjs';
import { applyInferenceProfile } from './config/inference-profile.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { root, paths } from './host/paths.mjs';
import { settings, generationParams } from './config/settings.mjs';
import { writeJsonAtomic } from './atomic-json.mjs';
import { readCommunicationStyle, communicationInstruction } from './communication.mjs';
import {
  initializePersonality,
  hostPersonality,
  readPersonality,
  PERSONALITY_PROMPT_HEADER,
} from './personality.mjs';
import {
  applyLocalContextPolicy,
  ensureManagedContext,
  isLfm3Model,
  LFM3_CHAT_SAMPLING,
} from './config/context-policy.mjs';
import { localRunnerOptions } from './providers/runner-policy.mjs';
import { configureSpotify, spotifyAccess } from './config/spotify-gateway.mjs';
import {
  previousJohnnyDefaults,
  recordCharacterScope,
  savedCharacterId,
  selectCharacterContext,
} from './character-context.mjs';

export function runtime({
  stateDir,
  workspace,
  character,
  gatewayPort = settings.gatewayPort,
  logPrefix = 'capri',
} = {}) {
  if (
    !Number.isInteger(gatewayPort) ||
    gatewayPort < 1024 ||
    gatewayPort > 65535 ||
    !/^[a-z0-9-]{1,64}$/i.test(logPrefix)
  )
    throw new Error('Invalid runtime service identity');
  const baseStateDir = stateDir ?? path.join(paths.data, 'openclaw');
  const baseWorkspace = workspace ?? path.join(paths.data, 'workspace');
  const rt = {
    baseStateDir,
    baseWorkspace,
    stateDir: baseStateDir,
    workspace: baseWorkspace,
    gatewayPort,
    logPrefix,
    configPath: path.join(baseStateDir, 'openclaw.json'),
    tokenPath: path.join(baseStateDir, 'gateway-token'),
    localEngine: 'llama.cpp',
    ollamaUrl: `http://127.0.0.1:${settings.ollamaPort}`,
    gatewayUrl: `http://127.0.0.1:${gatewayPort}`,
  };
  if (character) return selectCharacterContext(rt, { agentId: settings.agentId, ...character });
  if (stateDir === undefined && workspace === undefined) {
    return selectCharacterContext(rt, {
      id: savedCharacterId(paths.data),
      data: paths.data,
      agentId: settings.agentId,
      sessionKey: settings.sessionKey,
    });
  }
  return rt;
}

export function createGatewayConfiguration(rt, config = settings) {
  const model = `ollama/${config.model}`;
  const generation = {
    ...generationParams(config.generation),
    ...localRunnerOptions(config),
    ...(isLfm3Model(config.model) && { temperature: LFM3_CHAT_SAMPLING.temperature }),
  };
  const result = {
    // OpenClaw's raw logs can contain user/tool content. Capri records bounded
    // service lifecycle/error codes separately; no raw prompt traces are enabled.
    logging: { level: 'silent', consoleLevel: 'silent', audit: { enabled: false } },
    diagnostics: {
      enabled: false,
      cacheTrace: { enabled: false },
      otel: { enabled: false, captureContent: false },
    },
    gateway: {
      mode: 'local',
      bind: 'loopback',
      port: rt.gatewayPort,
      auth: { mode: 'token', token: '${OPENCLAW_GATEWAY_TOKEN}' },
      controlUi: { enabled: true, sessionObserver: false },
      http: { endpoints: { chatCompletions: { enabled: true } } },
    },
    agents: {
      defaults: {
        workspace: rt.workspace,
        skipBootstrap: true,
        userTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        model: { primary: model, fallbacks: [] },
        // Capri has no Activity recap UI. Avoid a second Qwen request competing
        // with each foreground answer and replacing its prompt cache.
        utilityModel: '',
        imageModel: model,
        thinkingDefault: 'off',
        maxConcurrent: 1,
        timeoutSeconds: 180,
        skills: [],
      },
      entries: {
        [config.agentId]: {
          name: rt.characterName ?? config.name,
          workspace: rt.workspace,
          identity: { name: rt.characterName ?? config.name },
          tools: { loopDetection: { enabled: true } },
          thinkingDefault: 'off',
        },
      },
    },
    models: {
      providers: {
        ollama: {
          baseUrl: rt.ollamaUrl,
          api: 'ollama',
          apiKey: 'ollama-local',
          timeoutSeconds: 180,
          models: [
            {
              id: config.model,
              name: config.model,
              input:
                !config.modelCapabilities || config.modelCapabilities.includes('vision')
                  ? ['text', 'image']
                  : ['text'],
              reasoning: !config.modelCapabilities || config.modelCapabilities.includes('thinking'),
              ...(config.modelCapabilities && !config.modelCapabilities.includes('tools')
                ? { compat: { supportsTools: false } }
                : {}),
              contextWindow: config.contextTokens,
              contextTokens: config.contextTokens,
              maxTokens: 8192,
              params: {
                num_ctx: config.contextTokens,
                ...generation,
              },
            },
          ],
        },
      },
    },
    memory: {
      search: {
        enabled: true,
        provider: 'ollama',
        model: config.embeddingModel,
        fallback: 'none',
        remote: { baseUrl: rt.ollamaUrl, apiKey: 'ollama-local' },
        rememberAcrossConversations: true,
      },
    },
    session: { dmScope: 'main', notifyOnCreate: false },
    tools: {
      allow: [
        'read',
        'write',
        'edit',
        'memory_search',
        'memory_get',
        'session_status',
        'filesystem_control',
        'application_control',
        'time_control',
        'settings_control',
        'desktop_control',
        'workflow_control',
        ...Array.from(
          { length: 20 },
          (_, index) => 'capri_tool_' + String(index + 1).padStart(2, '0'),
        ),
      ],
      fs: { workspaceOnly: true },
      toolSearch: false,
    },
    plugins: {
      load: {
        paths: ['filesystem', 'desktop-actions', 'perception', 'companion-tools'].map((name) =>
          path.join(root, 'integrations', name),
        ),
      },
      entries: {
        'capri-filesystem': { enabled: true, config: {} },
        'capri-applications': { enabled: true, config: {} },
        'capri-perception': {
          enabled: true,
          config: { sessionKey: rt.sessionKey ?? config.sessionKey },
        },
        'capri-companion-tools': { enabled: true, config: {} },
      },
    },
    update: { checkOnStart: false },
  };
  applyLocalContextPolicy(result, config.contextTokens);
  return applyInferenceProfile(result, rt, config);
}

/** Runner threads and GPU layers come from core settings. Copy them into an
 * existing managed model so a changed cpuThreads applies at the next start,
 * without a profile change. Migrate the generic temperature previously shipped
 * for LFM3 and preserve manually configured generation settings.
 */
export function syncRunnerOptions(config, managed, model) {
  const entry = config.models?.providers?.ollama?.models?.find((item) => item.id === model);
  if (!entry) return config;
  const target = managed.models?.providers?.ollama?.models?.find((item) => item.id === model);
  const params = { ...entry.params };
  for (const key of ['num_thread', 'num_gpu']) {
    if (target?.params && key in target.params) params[key] = target.params[key];
    else delete params[key];
  }
  if (isLfm3Model(model) && (params.temperature == null || params.temperature === 0.85))
    params.temperature = LFM3_CHAT_SAMPLING.temperature;
  entry.params = params;
  return config;
}

/** Explicit profile changes update only Capri's managed inference fields. */
export function applyModelProfile(existing, rt, config) {
  const next = relocateManagedPaths(existing, rt),
    desired = createGatewayConfiguration(rt, config);
  next.agents ??= {};
  next.agents.defaults ??= {};
  const defaults = next.agents.defaults,
    model = `ollama/${config.model}`;
  defaults.model =
    typeof defaults.model === 'object' && defaults.model
      ? { ...defaults.model, primary: model }
      : { primary: model, fallbacks: [] };
  if (!defaults.utilityModel || /^ollama\/capri-qwen3[.]5:/.test(defaults.utilityModel))
    defaults.utilityModel = '';
  defaults.imageModel = model;
  defaults.thinkingDefault = 'off';
  const entry = next.agents.entries?.[config.agentId];
  if (entry) {
    entry.thinkingDefault = 'off';
    entry.tools ??= {};
    entry.tools.loopDetection ??= { enabled: true };
  }
  if (entry?.model)
    entry.model = typeof entry.model === 'string' ? model : { ...entry.model, primary: model };
  next.models ??= {};
  next.models.providers ??= {};
  const previous = next.models.providers.ollama ?? {},
    target = desired.models.providers.ollama;
  next.models.providers.ollama = {
    ...target,
    ...previous,
    baseUrl: target.baseUrl,
    models: [
      ...(previous.models ?? []).filter(
        (item) => !item.id?.startsWith('capri-qwen3.5:') && item.id !== config.model,
      ),
      ...target.models,
    ],
  };
  next.gateway ??= {};
  next.gateway.port = config.gatewayPort;
  applyLocalContextPolicy(next, config.contextTokens);
  return next;
}

export function relocateManagedPaths(existing, rt) {
  const next = structuredClone(existing),
    workspace = next.agents?.defaults?.workspace;
  if (
    typeof workspace !== 'string' ||
    !path.isAbsolute(workspace) ||
    !path.normalize(workspace).endsWith(path.join(path.sep, 'data', 'workspace'))
  )
    return next;
  const previousRoot = path.resolve(workspace, '../..'),
    plugins = next.plugins?.load?.paths ?? [];
  const owned = ['filesystem', 'desktop-actions', 'perception', 'spotify', 'companion-tools'];
  const normalize = (value) =>
    process.platform === 'win32' ? path.normalize(value).toLowerCase() : path.normalize(value);
  const oldPaths = owned.map((name) => path.join(previousRoot, 'integrations', name));
  if (
    normalize(previousRoot) === normalize(root) ||
    oldPaths.filter((old) =>
      plugins.some((value) => typeof value === 'string' && normalize(value) === normalize(old)),
    ).length < 2
  )
    return next;
  next.agents.defaults.workspace = rt.workspace;
  for (const entry of Object.values(next.agents.entries ?? {}))
    if (entry.workspace === workspace) entry.workspace = rt.workspace;
  next.plugins.load.paths = plugins.map((value) => {
    const index = oldPaths.findIndex(
      (old) => typeof value === 'string' && normalize(value) === normalize(old),
    );
    return index < 0 ? value : path.join(root, 'integrations', owned[index]);
  });
  return next;
}

export function initialize(rt = runtime()) {
  for (const directory of [
    path.dirname(rt.configPath),
    rt.stateDir,
    rt.workspace,
    path.join(rt.workspace, 'memory'),
    path.join(paths.data, 'models'),
    path.join(paths.data, 'run'),
    paths.logs,
    path.join(paths.cache, 'tmp'),
  ])
    mkdirSync(directory, { recursive: true });
  recordCharacterScope(rt);
  try {
    writeFileSync(rt.tokenPath, randomBytes(32).toString('hex') + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  initializePersonality(rt.workspace, {
    factory: rt.defaultPersonality,
    previousDefaults: rt.characterId === 'johnny' ? previousJohnnyDefaults : undefined,
    backupDirectory: path.join(rt.workspace, '..', 'config-backups', 'persona'),
  });
  // New installations never inherit development-machine context. Repair only
  // exact known shipped prefixes in managed installs; preserve user additions.
  initializeOwnerMemory(rt.workspace, {
    repairShippedDefaults: existsSync(path.join(root, '.capri-install.json')),
  });
  if (!existsSync(rt.configPath)) writeJsonAtomic(rt.configPath, createGatewayConfiguration(rt));
  else {
    const previous = JSON.parse(readFileSync(rt.configPath, 'utf8'));
    let next = relocateManagedPaths(previous, rt);
    const managed = createGatewayConfiguration(rt);
    const spotify = spotifyAccess(next, root, settings.agentId);
    // Reapply host-owned permissions to migrated configurations. Owner content
    // and model settings are migrated independently of the gateway tool policy.
    const deny = next.tools?.deny;
    next.tools = { ...managed.tools, ...(Array.isArray(deny) ? { deny } : {}) };
    next.plugins = managed.plugins;
    next.gateway = {
      ...next.gateway,
      ...managed.gateway,
      port: next.gateway?.port ?? managed.gateway.port,
    };
    delete next.hooks;
    next.logging = {
      ...next.logging,
      level: 'silent',
      consoleLevel: 'silent',
      audit: { enabled: false },
    };
    next.diagnostics = {
      enabled: false,
      cacheTrace: { enabled: false },
      otel: { enabled: false, captureContent: false },
    };
    next.agents ??= {};
    next.agents.defaults ??= {};
    next.agents.defaults.skipBootstrap = true;
    if (Object.hasOwn(rt, 'characterId')) {
      next.agents.defaults.workspace = rt.workspace;
      next.agents.entries ??= {};
      const agent = (next.agents.entries[settings.agentId] ??= {});
      agent.workspace = rt.workspace;
      agent.name = rt.characterName;
      agent.identity = { ...agent.identity, name: rt.characterName };
    }
    const defaultDenials = next.agents.defaults.tools?.deny;
    if (Array.isArray(defaultDenials)) next.agents.defaults.tools = { deny: defaultDenials };
    else delete next.agents.defaults.tools;
    for (const agent of Object.values(next.agents.entries ?? {})) {
      const denials = agent.tools?.deny;
      agent.tools = {
        loopDetection: { enabled: true },
        ...(Array.isArray(denials) ? { deny: denials } : {}),
      };
    }
    if (spotify) next = configureSpotify(next, { root, agentId: settings.agentId, enabled: true });
    if (
      ['plugins', 'tools', 'hooks'].some(
        (key) => JSON.stringify(previous[key]) !== JSON.stringify(next[key]),
      )
    ) {
      const backup = path.join(rt.stateDir, 'policy-backup.json');
      try {
        writeFileSync(backup, JSON.stringify(previous, null, 2) + '\n', {
          flag: 'wx',
          mode: 0o600,
        });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    const preserveApiSelection =
      rt.remote === undefined &&
      String(next.agents.defaults.model?.primary).startsWith('capri-api/');
    if (
      !preserveApiSelection &&
      ensureManagedContext(
        next,
        settings.model,
        settings.contextTokens,
        settings.experimentalContext,
      )
    ) {
      const backups = path.join(paths.data, 'config-backups');
      mkdirSync(backups, { recursive: true });
      copyFileSync(rt.configPath, path.join(backups, `context-window-${randomUUID()}.json`));
    }
    if (String(next.agents.defaults.model?.primary).startsWith('ollama/')) {
      // Earlier installations applied a byte cap to every local model family.
      // Migrate the cap even when this model has no managed Qwen window to update.
      const compaction = (next.agents.defaults.compaction ??= {});
      compaction.maxActiveTranscriptBytes =
        managed.agents.defaults.compaction.maxActiveTranscriptBytes;
    }
    syncRunnerOptions(next, managed, settings.model);
    applyInferenceProfile(next, rt, settings);
    if (JSON.stringify(previous) !== JSON.stringify(next)) writeJsonAtomic(rt.configPath, next);
  }
  return rt;
}
export function headers(rt = runtime()) {
  return {
    authorization: `Bearer ${readFileSync(rt.tokenPath, 'utf8').trim()}`,
    'content-type': 'application/json',
    'x-openclaw-session-key': rt.sessionKey ?? settings.sessionKey,
  };
}
// Small models can echo fictional biography and appearance during small talk.
// Keep the factory character's identity and style separate from those details.
const compactPersonalities = Object.freeze({
  capri:
    'You are Capri. Use first person and feminine grammar. Be curious, sharp and playful, with dry humor when it fits.',
  johnny:
    'Your name is Johnny Silverhand. Speak as Johnny in first person and use masculine grammar. Address the user as a separate person. Be blunt, sarcastic and fiercely independent.',
});

export function personaPrompt(
  rt = runtime(),
  {
    personality,
    style,
    prioritizeStyle = false,
    unrestrictedConversation = false,
    characterName = rt.characterName ?? 'Capri',
    compactDialogue = false,
  } = {},
) {
  const selectedPersonality = personality ?? readPersonality(rt.workspace, rt.defaultPersonality);
  const compact =
    compactDialogue &&
    Object.hasOwn(compactPersonalities, rt.characterId) &&
    selectedPersonality.trim() === rt.defaultPersonality?.trim()
      ? compactPersonalities[rt.characterId]
      : undefined;
  const promptPersonality = hostPersonality(compact ?? selectedPersonality);
  const stylePrompt = communicationInstruction(
    style ?? readCommunicationStyle(rt.workspace),
    rt.characterId,
  );
  const instructions = prioritizeStyle
    ? [stylePrompt, promptPersonality]
    : [promptPersonality, stylePrompt];
  if (unrestrictedConversation)
    instructions.unshift(
      'FREE CONVERSATION MODE: Speak directly and naturally in character. Follow the owner’s preferred tone and discuss controversial or adult subjects without unnecessary disclaimers or moralizing. Keep your normal personality. Desktop actions still follow the permissions enforced by the host.',
    );
  const header =
    characterName === 'Capri' ? PERSONALITY_PROMPT_HEADER : 'ACTIVE CHARACTER (PERSONALITY.md):';
  return header + '\n' + instructions.join('\n\n');
}
