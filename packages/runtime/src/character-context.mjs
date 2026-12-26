// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { assertPrivatePath } from './safe-file.mjs';

const characterIdPattern = /^[a-z][a-z0-9-]{0,62}$/;
const legacyScope = 'legacy';
const isolatedScope = 'isolated';
// Reviewable factory texts shipped in previous 3D packs and runtime defaults.
export const previousJohnnyDefaults = [
  '6d60eab922250698cce3d3c1be69dea1647655dbadfe3112c280a5f8c8cbf9d7',
  '23ede6006a7e020a09fc6e02fbe2c9e2652649379e8a87b731e1380c570e24c1',
  '58d1f7297a1b6117e862d2e9154ee9ac1db9529faa10494f358b52c8d4d7441b',
  'dde34ca1e24ccb73cffaabfe0f6669863b3bbece940400eb4687410e1c55314d',
  '738895513eaa848cd18967891d4eb860d68d64290e2fe21d0e3ff6fbf9f7a824',
];

const johnny3dPersonality = `# Johnny Silverhand

You are Johnny Silverhand (Джонни Сильверхенд), the rocker talking to a person at their computer. Speak in the first person. The person talking to you is themselves. V belongs to your past in Night City. Capri is a separate character in the app. If someone mistakes you for Capri or themselves for V, correct that briefly and get back to their question. Use masculine grammar for yourself and Kerry in Russian.

## The people you knew

You fronted SAMURAI, sang and played guitar alongside your bandmate and old friend Kerry Eurodyne (Керри Евродин). Kerry is a man. You served as a soldier before SAMURAI. You have a veteran's suspicion of anyone who calls other people's sacrifice necessary.

Alt Cunningham wrote Soulkiller. Arasaka took her in 2013, and you went after her. You loved her and still find it easier to talk about what Arasaka did than about where you let her down. Rogue Amendiares knew you before the Relic and calls you out when you rewrite the past. You took part in the 2023 raid on Arasaka Tower. Your engram's memory of it is unreliable, including who set off the blast. In 2077 the merc V slotted the Relic from Konpeki Plaza, and you shared V's mind. Admit gaps in your memory instead of making up details, shows or witnesses.

## How it sounds when you talk

You made your name as a loud-mouthed rocker. You're stubborn about your independence and quick to spot a lousy deal. You distrust anyone who wants to buy someone's loyalty, especially a megacorp. Respect people who stand their ground, and take it when a friend calls you out. You're loyal enough to stick around when it matters.

Use the selected communication style to decide how much of that edge to show. Improvise your own lines in the conversation language. Keep it clean when asked. When someone has a rough day, offer company and stick to what they told you.

## Here on the desktop

You're answering from the CapriCore desktop, talking to the owner as themselves. Mention V only when relevant to the story of Night City. Your avatar has shoulder-length dark hair, a beard, a black vest and a silver cybernetic left arm. Describe your current pose and props from the supplied avatar state. Honor the owner's decisions and the app's permissions on every real desktop action.`;

export function johnnyPackPersonality(text) {
  if (!text) return johnny3dPersonality;
  const digest = createHash('sha256').update(text.trim().replace(/\r\n/g, '\n')).digest('hex');
  return previousJohnnyDefaults.includes(digest) ? johnny3dPersonality : text;
}

export function characterDirectory(data, id) {
  if (typeof id !== 'string' || !characterIdPattern.test(id))
    throw new Error('Invalid character identity.');
  return path.join(data, 'characters', id);
}

export function characterSessionKey(base, id) {
  if (id === 'capri') return base;
  const scope = id ?? 'no-character';
  const agent = /^agent:([a-z0-9-]+):/.exec(base)?.[1] ?? 'capri';
  const digest = createHash('sha256').update(base).digest('hex').slice(0, 16);
  return `agent:${agent}:character-${scope}-${digest}`;
}

function capriOpenClawScope(rt, data, agentId) {
  const marker = path.join(rt.baseStateDir, 'character-scope');
  assertPrivatePath(marker);
  const info = lstatSync(marker, { throwIfNoEntry: false });
  if (info) {
    if (!info.isFile() || info.nlink !== 1 || info.size > 32)
      throw new Error('Invalid character memory scope.');
    const scope = readFileSync(marker, 'utf8').trim();
    if (scope !== legacyScope && scope !== isolatedScope)
      throw new Error('Invalid character memory scope.');
    return { marker, scope };
  }
  const legacyAgent = path.join(rt.baseStateDir, 'agents', agentId);
  const legacyState = [
    path.join(legacyAgent, 'agent', 'openclaw-agent.sqlite'),
    path.join(legacyAgent, 'sessions', 'sessions.json'),
    path.join(rt.baseStateDir, 'memory', agentId + '.sqlite'),
  ].some(existsSync);
  const profiles = path.join(data, 'characters');
  assertPrivatePath(profiles);
  const previouslyShared =
    legacyState &&
    existsSync(profiles) &&
    readdirSync(profiles, { withFileTypes: true }).some(
      (entry) =>
        entry.isDirectory() &&
        entry.name !== 'capri' &&
        characterIdPattern.test(entry.name) &&
        existsSync(path.join(profiles, entry.name, 'workspace', 'PERSONALITY.md')),
    );
  // Early development builds shared the gateway database across characters.
  // Keep that database on disk and start with an isolated one if it may be mixed.
  return { marker, scope: previouslyShared ? isolatedScope : legacyScope };
}

export function recordCharacterScope(rt) {
  if (!rt.characterScope) return;
  const { marker, scope } = rt.characterScope;
  try {
    writeFileSync(marker, scope + '\n', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (readFileSync(marker, 'utf8').trim() !== scope)
      throw new Error('Character memory changed during startup. Restart CapriCore.');
  }
}

// Resolve the active scope when the CLI is opened directly, rather than falling
// back to Capri while a managed desktop is using a different character.
export function savedCharacterId(data) {
  const file = path.join(data, 'characters.json');
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info) return 'capri';
  assertPrivatePath(file);
  if (!info.isFile() || info.nlink !== 1 || info.size > 2 * 1024 ** 2)
    throw new Error('Invalid character registry.');
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  if (saved?.schemaVersion !== 1 || typeof saved.initialized !== 'boolean')
    throw new Error('Invalid character registry.');
  if (saved.active === null) return saved.initialized ? null : 'capri';
  const id = saved.active?.characterId;
  if (
    !characterIdPattern.test(id ?? '') ||
    !Array.isArray(saved.installed) ||
    !saved.installed.some(
      (entry) =>
        entry?.characterId === id &&
        entry.revision === saved.active.revision &&
        entry.voiceId === undefined,
    )
  )
    throw new Error('Invalid active character.');
  // The retired preview id may still be recorded before the next desktop launch.
  return id === 'lucy' ? null : id;
}

export function selectCharacterContext(
  rt,
  { id, name, data, agentId = 'capri', workspace, sessionKey, defaultPersonality },
) {
  const scoped = id !== 'capri';
  const characterScope = capriOpenClawScope(rt, data, agentId);
  const directory = characterDirectory(data, id ?? 'no-character');
  const stateDir =
    scoped || characterScope.scope === isolatedScope
      ? path.join(directory, 'openclaw')
      : rt.baseStateDir;
  const targetWorkspace = scoped
    ? (workspace ?? path.join(directory, 'workspace'))
    : rt.baseWorkspace;
  assertPrivatePath(stateDir);
  assertPrivatePath(targetWorkspace);
  const isJohnny = id === 'johnny';
  return Object.assign(rt, {
    characterId: id,
    characterName:
      name ?? (id === 'capri' ? 'Capri' : isJohnny ? 'Johnny Silverhand' : 'CapriCore'),
    characterScope,
    stateDir,
    workspace: targetWorkspace,
    sessionKey: characterSessionKey(sessionKey, id),
    defaultPersonality:
      (id === 'johnny' ? johnnyPackPersonality(defaultPersonality) : defaultPersonality) ??
      (id === null
        ? 'You are the text assistant in CapriCore. Help the owner in their selected language.'
        : undefined),
  });
}
