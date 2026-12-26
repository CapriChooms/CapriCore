import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { applyOpenClawCompatibility } from '../scripts/openclaw-compat.mjs';
import { writePrivateBytesAtomic } from '../packages/runtime/src/safe-file.mjs';
import { d as toolPolicyRestrictsTools } from '../node_modules/openclaw/dist/tool-policy-14GRhbFd.mjs';
import { n as buildAgentSystemPrompt } from '../node_modules/openclaw/dist/system-prompt-Dx_lziwQ.mjs';

function companionPromptMode(attempt, promptMode = 'full') {
  const manifest = JSON.parse(
    readFileSync(new URL('../integrations/openclaw-compat/patches.json', import.meta.url), 'utf8'),
  );
  const patch = manifest.patches.find((entry) =>
    entry.file.includes('attempt-system-prompt-prepare-'),
  );
  const declaration = patch.edits.find((edit) =>
    edit.after.includes('const capriPersonalityPrompt ='),
  ).after;
  const compact = patch.edits.find((edit) =>
    edit.after.includes('const capriLoopbackPrompt ='),
  ).after;
  const choose = new Function(
    'attempt',
    'toolPolicyRestricted',
    'promptMode',
    declaration + '\n' + compact + '\nreturn effectivePromptMode;',
  );
  return choose(attempt, toolPolicyRestrictsTools({ allow: attempt.toolsAllow }), promptMode);
}

function fixture(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'capri-compat-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'node_modules/openclaw/dist'), { recursive: true });
  mkdirSync(path.join(dir, 'integrations/openclaw-compat'), { recursive: true });
  writeFileSync(
    path.join(dir, 'node_modules/openclaw/package.json'),
    JSON.stringify({ version: 'fixture-1' }),
  );
  const digest = (value) => createHash('sha256').update(value).digest('hex');
  const patches = ['a', 'b'].map((name) => ({
    file: `dist/${name}.mjs`,
    before: `before ${name}`,
    after: `after ${name}`,
    beforeSha256: digest(`before ${name}`),
    afterSha256: digest(`after ${name}`),
  }));
  const manifest = path.join(dir, 'integrations/openclaw-compat/patches.json');
  writeFileSync(manifest, JSON.stringify({ version: 'fixture-1', patches }));
  for (const patch of patches)
    writeFileSync(path.join(dir, 'node_modules/openclaw', patch.file), patch.before);
  return {
    dir,
    manifest,
    patches,
    file: (name) => path.join(dir, `node_modules/openclaw/dist/${name}.mjs`),
  };
}

test('reviewed OpenClaw fixes apply once and safely resume a partially patched installation', (t) => {
  const f = fixture(t);
  writeFileSync(f.file('a'), f.patches[0].after);
  assert.equal(applyOpenClawCompatibility(f.dir), true);
  assert.equal(readFileSync(f.file('b'), 'utf8'), 'after b');
  assert.equal(applyOpenClawCompatibility(f.dir), false);
});

test('an interrupted atomic patch run leaves whole files and can restart from reviewed hashes', (t) => {
  const f = fixture(t);
  const interrupted = new Error('Fixture stopped before the second atomic replacement');
  assert.throws(() => applyOpenClawCompatibility(f.dir, { verifyOnly: true }), {
    code: 'CAPRI_OPENCLAW_PATCH_REQUIRED',
  });
  assert.throws(
    () =>
      applyOpenClawCompatibility(f.dir, {
        replace(file, content) {
          if (file === f.file('b')) throw interrupted;
          writePrivateBytesAtomic(file, content);
        },
      }),
    (error) => error === interrupted,
  );
  assert.equal(readFileSync(f.file('a'), 'utf8'), 'after a');
  assert.equal(readFileSync(f.file('b'), 'utf8'), 'before b');
  assert.equal(applyOpenClawCompatibility(f.dir), true);
  assert.equal(applyOpenClawCompatibility(f.dir, { verifyOnly: true }), false);
});

test('an unknown dependency version or changed file prevents all compatibility writes', (t) => {
  const f = fixture(t);
  writeFileSync(f.file('b'), 'an unknown upstream change');
  assert.throws(() => applyOpenClawCompatibility(f.dir), /differs from the reviewed version/);
  assert.equal(readFileSync(f.file('a'), 'utf8'), 'before a');
  writeFileSync(path.join(f.dir, 'node_modules/openclaw/package.json'), '{"version":"fixture-2"}');
  assert.throws(
    () => applyOpenClawCompatibility(f.dir),
    /need review for fixture-2.*Expected fixture-1/,
  );
  assert.equal(readFileSync(f.file('a'), 'utf8'), 'before a');
  const malicious = {
    version: 'fixture-2',
    patches: [{ ...f.patches[0], file: '../outside.mjs' }],
  };
  writeFileSync(f.manifest, JSON.stringify(malicious));
  assert.throws(() => applyOpenClawCompatibility(f.dir), /Invalid OpenClaw patch path/);
});

test('an explicitly reviewed previous patch can upgrade without accepting unknown code', (t) => {
  const f = fixture(t),
    previous = 'reviewed old patch a';
  const manifest = JSON.parse(readFileSync(f.manifest, 'utf8'));
  manifest.patches[0].upgrades = [
    {
      beforeSha256: createHash('sha256').update(previous).digest('hex'),
      edits: [{ before: previous, after: 'after a' }],
    },
  ];
  writeFileSync(f.manifest, JSON.stringify(manifest));
  writeFileSync(f.file('a'), previous);
  assert.equal(applyOpenClawCompatibility(f.dir), true);
  assert.equal(readFileSync(f.file('a'), 'utf8'), 'after a');
});

test('real pinned fixes support a fresh dependency and previously reviewed patches', (t) => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const manifest = JSON.parse(
    readFileSync(path.join(root, 'integrations/openclaw-compat/patches.json'), 'utf8'),
  );
  const hash = (value) => createHash('sha256').update(value).digest('hex');
  for (const previous of [false, true]) {
    const f = fixture(t);
    writeFileSync(
      path.join(f.dir, 'node_modules/openclaw/package.json'),
      JSON.stringify({ version: manifest.version }),
    );
    writeFileSync(f.manifest, JSON.stringify(manifest));
    for (const patch of manifest.patches) {
      let source = readFileSync(path.join(root, 'node_modules/openclaw', patch.file), 'utf8');
      assert.equal(hash(source), patch.afterSha256);
      const upgrade = previous ? patch.upgrades?.at(-1) : null;
      const edits = upgrade?.edits ?? patch.edits ?? [{ before: patch.before, after: patch.after }];
      for (const edit of [...edits].reverse()) {
        assert.equal(source.split(edit.after).length, 2, patch.file);
        source = source.replace(edit.after, edit.before);
      }
      assert.equal(hash(source), upgrade?.beforeSha256 ?? patch.beforeSha256, patch.file);
      const target = path.join(f.dir, 'node_modules/openclaw', patch.file);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, source);
    }
    assert.equal(applyOpenClawCompatibility(f.dir), true);
    assert.equal(applyOpenClawCompatibility(f.dir), false);
  }
});

test('deliberate chat-only profiles tolerate only an empty or memory-only one-turn mask', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../integrations/openclaw-compat/patches.json', import.meta.url), 'utf8'),
  );
  const patch = manifest.patches.find((entry) => entry.file.includes('builtin-openclaw-'));
  const source = patch.edits.findLast((edit) => edit.after.includes('const capriChatOnly =')).after;
  const allowed = new Function('attempt', 'toolsEnabled', source + '\nreturn capriChatOnly;');
  for (const provider of ['capri-api', 'ollama']) {
    const attempt = { provider, model: { compat: { supportsTools: false } } };
    for (const toolsAllow of [undefined, [], ['memory_search'], ['memory_get', 'memory_search']])
      assert.equal(allowed({ ...attempt, toolsAllow }, false), true);
    for (const toolsAllow of [['desktop_control'], ['memory_search', 'write'], ['exec']])
      assert.equal(allowed({ ...attempt, toolsAllow }, false), false);
    assert.equal(allowed(attempt, true), false);
    assert.equal(allowed({ ...attempt, model: { compat: { supportsTools: true } } }, false), false);
    assert.equal(allowed({ ...attempt, model: {} }, false), false);
  }
  assert.equal(
    allowed({ provider: 'unreviewed', model: { compat: { supportsTools: false } } }, false),
    false,
  );
});

test('authenticated Capri conversation may continue when optional memory tools are unavailable', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../integrations/openclaw-compat/patches.json', import.meta.url), 'utf8'),
  );
  const patch = manifest.patches.find((entry) => entry.file.includes('builtin-openclaw-'));
  const edit = patch.edits.findLast((edit) => edit.after.includes('const capriDialogueOnly ='));
  const declaration = edit.after.split('const emptyExplicitToolAllowlistError')[0];
  const allowed = new Function('attempt', declaration + '\nreturn capriDialogueOnly;');
  const owner = { agentId: 'capri', messageChannel: 'webchat', senderIsOwner: true };
  const memoryMask = ['memory_search', 'memory_get'];
  assert.equal(allowed({ ...owner, toolsAllow: [] }), true);
  assert.equal(allowed({ ...owner, toolsAllow: memoryMask }), true);
  assert.equal(allowed({ ...owner, toolsAllow: [...memoryMask].reverse() }), true);
  assert.equal(allowed({ ...owner, toolsAllow: memoryMask, senderIsOwner: false }), false);
  assert.equal(allowed({ ...owner, toolsAllow: memoryMask, messageChannel: 'telegram' }), false);
  assert.equal(allowed({ ...owner, toolsAllow: [], agentId: 'other' }), false);
  for (const toolsAllow of [
    undefined,
    ['memory_search'],
    ['memory_search', 'memory_search'],
    [...memoryMask, 'desktop_control'],
    ['spotify_control'],
    ['application_control'],
    ['missing_plugin'],
  ])
    assert.equal(allowed({ ...owner, toolsAllow }), false);
});

test('host-marked loopback companions keep a compact prompt across dialogue and tool scopes', () => {
  const attempt = {
    agentId: 'capri',
    provider: 'capri-api',
    model: { params: { capriLoopbackContext: true } },
    extraSystemPrompt: 'CAPRI PERSONALITY (PERSONALITY.md):\nFixture persona',
  };
  for (const toolsAllow of [undefined, [], ['memory_search', 'memory_get'], ['desktop_control']]) {
    const scoped = structuredClone({ ...attempt, toolsAllow });
    const before = structuredClone(scoped);
    assert.equal(companionPromptMode(scoped), 'minimal');
    assert.deepEqual(scoped, before, 'prompt selection must not change admitted tool policies');
  }
  assert.equal(companionPromptMode(attempt, 'none'), 'none', 'raw model prompts stay raw');
  assert.equal(companionPromptMode(attempt, 'minimal'), 'minimal');
});

test('compact loopback selection preserves hosted, unmarked and unrelated upstream behavior', () => {
  const attempt = {
    agentId: 'capri',
    provider: 'capri-api',
    model: { params: { capriLoopbackContext: true } },
    extraSystemPrompt: 'CAPRI PERSONALITY (PERSONALITY.md):\nFixture persona',
    toolsAllow: [],
  };
  for (const change of [
    { agentId: 'other' },
    { provider: 'other' },
    { model: undefined },
    { model: { params: {} } },
    { model: { params: { capriLoopbackContext: false } } },
    { model: { params: { capriLoopbackContext: 'true' } } },
    { model: { params: { capriLoopbackContext: 1 } } },
    { extraSystemPrompt: 'Unrelated system instructions' },
    { extraSystemPrompt: undefined },
  ]) {
    const unmarked = { ...attempt, ...change };
    assert.equal(companionPromptMode(unmarked), 'full');
    assert.equal(
      companionPromptMode({ ...unmarked, toolsAllow: ['memory_search'] }),
      'minimal',
      'the existing upstream restriction still selects its compact prompt',
    );
  }
  assert.equal(
    companionPromptMode({
      ...attempt,
      provider: 'ollama',
      model: {},
      extraSystemPrompt: 'CURRENT DESKTOP INTERFACE:',
    }),
    'minimal',
    'the existing local native companion route is unchanged',
  );
});

test('compact loopback rendering retains memory and persona with exactly the admitted tool names', () => {
  const contextFiles = [
    { path: 'MEMORY.md', content: 'PUBLIC_FIXTURE_MEMORY_FACT' },
    { path: 'USER.md', content: 'PUBLIC_FIXTURE_OWNER_FACT' },
  ];
  const originalContext = structuredClone(contextFiles);
  const prompts = [];
  const allTools = ['memory_search', 'memory_get', 'desktop_control'];
  for (const toolsAllow of [[], ['memory_search', 'memory_get'], ['desktop_control']]) {
    const attempt = {
      agentId: 'capri',
      provider: 'capri-api',
      model: { params: { capriLoopbackContext: true } },
      extraSystemPrompt: 'CAPRI PERSONALITY (PERSONALITY.md):\nPUBLIC_FIXTURE_PERSONA',
      toolsAllow,
    };
    const prompt = buildAgentSystemPrompt({
      promptMode: companionPromptMode(attempt),
      workspaceDir: 'E:/fixture',
      toolNames: [...toolsAllow],
      contextFiles,
      extraSystemPrompt: attempt.extraSystemPrompt,
      runtimeInfo: { agentId: 'capri', model: 'capri-api/fixture' },
    });
    for (const fact of [
      'PUBLIC_FIXTURE_MEMORY_FACT',
      'PUBLIC_FIXTURE_OWNER_FACT',
      'PUBLIC_FIXTURE_PERSONA',
    ])
      assert.ok(prompt.includes(fact), fact);
    for (const tool of allTools)
      assert.equal(prompt.includes(tool), toolsAllow.includes(tool), tool);
    assert.doesNotMatch(prompt, /## Documentation|## Conversation Context/);
    assert.match(prompt, /## Subagent Context/);
    prompts.push(prompt);
  }
  const stableEnd =
    prompts[0].indexOf('PUBLIC_FIXTURE_OWNER_FACT') + 'PUBLIC_FIXTURE_OWNER_FACT'.length;
  for (const prompt of prompts)
    assert.equal(prompt.slice(0, stableEnd), prompts[0].slice(0, stableEnd));
  assert.deepEqual(contextFiles, originalContext);
});

test('late memory refresh cannot reuse a released plugin invocation', async () => {
  const { r: Scope } =
    await import('../node_modules/openclaw/dist/registry-inspection-resources-Bbu8-MJ2.mjs');
  const instance = { createRegistryView: () => (value) => value };
  const scope = new Scope({}, [instance]);
  assert.ok(scope.lookup(instance));
  const child = new Scope({}, [], { parent: scope });
  const lateLookup = scope.run(() => Promise.resolve().then(() => scope.lookup(instance)));
  scope.release();
  assert.equal(await lateLookup, undefined);
  assert.equal(child.lookup(instance), undefined);
  assert.throws(() => scope.run(() => {}), /scope is closed/);
  child.release();
});
