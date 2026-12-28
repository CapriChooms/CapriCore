// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import voiceRuntime from '../config/voice-runtime.json' with { type: 'json' };
import {
  setupPythonVersion,
  setupSpeechPackages,
} from '../packages/installer/src/installed-speech.mjs';
import { temporaryFolders } from './temporary-folders.mjs';

const folder = temporaryFolders('capri-speech-reuse-');

function fixture(profile) {
  const root = folder();
  const spec = voiceRuntime.profiles[profile];
  const version = spec.python ?? setupPythonVersion;
  const write = (name, value = 'fixture') => {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, value);
    return file;
  };
  write('.runtime/voice-runtime.json', JSON.stringify({ profile, ...spec }));
  write(`.runtime/python/cpython-${version}-windows-x86_64-none/python.exe`);
  const env = '.runtime/voice-training-venv';
  write(`${env}/Scripts/python.exe`);
  write(`${env}/pyvenv.cfg`, `version_info = ${version}\n`);
  const install = (name, pin) =>
    write(`${env}/Lib/site-packages/${name.replaceAll('-', '_')}-${pin}.dist-info/METADATA`);
  install('torch', spec.torch);
  const check = (lines) => {
    write(spec.requirements, [`torch==${spec.torch}`, ...lines].join('\n'));
    return setupSpeechPackages(root, root, {
      hasVoicePack: true,
      rocmVoice: profile === 'amd',
      hardware: { gpus: profile === 'blackwell' ? [{ name: 'RTX 5090' }] : [] },
    }).voiceProfile;
  };
  return { check, install };
}

for (const [profile, spec] of Object.entries(voiceRuntime.profiles)) {
  test(`Setup checks the Windows markers shipped with the ${profile} voice lock`, () => {
    const { install, check } = fixture(profile);
    const lines = readFileSync(new URL('../' + spec.requirements, import.meta.url), 'utf8')
      .split(/\r?\n/u)
      .filter((line) => /^[\w.-]+==\S+\s*;/u.test(line));
    assert.ok(lines.length > 0);
    const metadata = lines.map((line) => {
      const [, name, pin] = /^([\w.-]+)==([^\s;]+)/u.exec(line);
      return install(name, pin);
    });
    assert.equal(check(lines), profile);
    for (const file of metadata) {
      unlinkSync(file);
      assert.equal(check(lines), null);
      writeFileSync(file, 'fixture');
    }
  });
}

test('Setup rejects incompatible pins, unknown conditions and partially understood alternatives', () => {
  const { install, check } = fixture('legacy');
  install('example', '1.0');
  assert.equal(check(["example==2.0 ; sys_platform != 'emscripten'"]), null);
  assert.equal(check(["example==1.0 ; unknown_marker == 'win32'"]), null);
  assert.equal(check(["example==1.0 ; platform_machine == 'AMD64' or unknown == 'x'"]), null);
  assert.equal(check(["example==1.0 ; platform_machine == 'AMD64' and unknown == 'x'"]), null);
  assert.equal(check(["example==1.0 ; platform_machine == 'ARM64'"]), null);
  assert.equal(check(["example==2.0 ; python_version >= '3.12'"]), 'legacy');
  assert.equal(check(["example==2.0 ; python_version >= '3.11'"]), null);
});
