// SPDX-License-Identifier: GPL-3.0-only
// Opt-in benchmark scope. The caller owns the visible overlay and emergency stop.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { callApplicationBridge } from '../../integrations/desktop-actions/service.mjs';

const execute = promisify(execFile);
const renameCases = new Map([
  ['D11', { source: 'draft label.txt', destination: 'Final Label.txt', kind: 'file' }],
  ['H06', { source: 'fonds/provisoire', destination: 'fonds/Archive locale', kind: 'directory' }],
]);
export const EXPLORER_BENCHMARK_CASES = Object.freeze([...renameCases.keys()]);
const binding = ['windowId', 'processId', 'startedAtTicks'];
const decimal = (value) => /^[1-9]\d{0,18}$/u.test(String(value ?? ''));
const norm = (value) => path.resolve(value).toLowerCase();
const sameBinding = (a, b) => binding.every((key) => String(a[key]) === String(b[key]));

function directInfo(file) {
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (info) {
    assert(
      !info.isSymbolicLink() && norm(realpathSync(file)) === norm(file),
      'A fixture path is linked.',
    );
    assert(
      info.isDirectory() || (info.isFile() && info.nlink === 1),
      'Expected a direct fixture path.',
    );
  }
  return info;
}

function scratchPath(scratch, relative) {
  const parts = relative.split('/');
  assert(
    parts.every(
      (part) =>
        /^[a-z\d][a-z\d ._-]{0,80}$/iu.test(part) &&
        !/[ .]$/u.test(part) &&
        !/^(?:con|nul|prn|aux|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part),
    ),
    'Expected a simple scratch-relative path.',
  );
  let cursor = scratch;
  for (const [index, part] of parts.entries()) {
    cursor = path.join(cursor, part);
    const info = directInfo(cursor);
    if (info && index < parts.length - 1) assert(info.isDirectory());
  }
  return cursor;
}

function openScope(root, scratch, scenario) {
  const rename = renameCases.get(scenario.id);
  assert(rename && scenario.apps.length === 1 && scenario.apps[0] === 'File Explorer');
  const parent = path.resolve(root, '.runtime/computer-control-benchmark');
  const folder = path.dirname(scratch);
  assert(path.isAbsolute(scratch) && path.basename(scratch) === 'workspace');
  assert.equal(norm(path.dirname(folder)), norm(parent));
  assert.match(path.basename(folder), new RegExp('^' + scenario.id + '-[A-Za-z0-9]{6}$', 'u'));
  for (const directory of [path.dirname(parent), parent, folder, scratch])
    assert(directInfo(directory)?.isDirectory(), 'Expected an existing benchmark directory.');
  const snapshot = path.join(folder, 'case.json');
  assert(directInfo(snapshot)?.size < 64 * 1024, 'Expected a bounded prepared case record.');
  assert.deepEqual(JSON.parse(readFileSync(snapshot, 'utf8')), scenario);
  const source = scratchPath(scratch, rename.source);
  const destination = scratchPath(scratch, rename.destination);
  assert.equal(norm(path.dirname(source)), norm(path.dirname(destination)));
  return { ...rename, source, destination, folder: path.dirname(source) };
}

/** Inspect one Explorer shell view by HWND. Never read a different window's path or selection. */
async function readShellView(windowId, { signal } = {}) {
  assert(decimal(windowId));
  const system = process.env.SystemRoot;
  assert(system && path.isAbsolute(system), 'Windows system directory is unavailable.');
  const powershell = path.join(system, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const command = [
    "$ErrorActionPreference='Stop'",
    '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)',
    '$capriShell=New-Object -ComObject Shell.Application',
    '$capriViews=@(foreach($capriView in $capriShell.Windows()){',
    "if([string]$capriView.HWND -cne '" + windowId + "'){continue}",
    '$capriDocument=$capriView.Document',
    '$capriCount=[int]$capriDocument.SelectedItems().Count',
    '$capriSelected=@(if($capriCount -eq 1){[string]$capriDocument.SelectedItems().Item(0).Path})',
    '@{folder=[string]$capriDocument.Folder.Self.Path; selectedCount=$capriCount; selected=$capriSelected}',
    '})',
    'ConvertTo-Json -Compress -InputObject $capriViews',
  ].join('\n');
  const { stdout } = await execute(
    powershell,
    ['-NoProfile', '-NonInteractive', '-Command', command],
    {
      signal,
      windowsHide: true,
      timeout: 3500,
      maxBuffer: 8 * 1024,
      encoding: 'utf8',
    },
  );
  const records = JSON.parse(stdout);
  assert(
    Array.isArray(records) && records.length === 1,
    'Explorer shell view is absent or ambiguous.',
  );
  const [record] = records;
  assert(
    typeof record.folder === 'string' &&
      Array.isArray(record.selected) &&
      Number.isInteger(record.selectedCount) &&
      record.selectedCount >= 0,
  );
  return record;
}

function isSourceRow(field, names) {
  return (
    /^ControlType\.(?:ListItem|DataItem)$/u.test(field.type) &&
    names.has(field.untrustedName) &&
    !field.surface &&
    !field.editable
  );
}

function editField(field, value) {
  return (
    field?.type === 'ControlType.Edit' &&
    field.editable &&
    field.focused &&
    !field.surface &&
    field.untrustedValue === value
  );
}

/** Return read-only, file-backed results independently of the model receipt. */
export function verifyExplorerProofs({ root, scratch, scenario }) {
  const { source, destination, kind } = openScope(root, scratch, scenario);
  const destinationInfo = directInfo(destination);
  const results = [
    { type: 'rename-origin-absent', passed: !directInfo(source) },
    {
      type: 'rename-destination-kind',
      passed:
        kind === 'file'
          ? destinationInfo?.isFile() === true
          : destinationInfo?.isDirectory() === true,
    },
  ];
  for (const { type, target, expected } of scenario.success) {
    const file = scratchPath(scratch, target);
    const info = directInfo(file);
    if (type === 'file-absent') results.push({ type, target, passed: expected === true && !info });
    else if (type === 'file-contents')
      results.push({
        type,
        target,
        passed:
          info?.isFile() === true &&
          info.size <= 64 * 1024 &&
          readFileSync(file, 'utf8') === expected,
      });
    else results.push({ type, target, passed: false });
  }
  return results;
}

/** The owner must open a new Explorer window on the source's exact parent directory first. */
export function createExplorerRenameScope({ root, scratch, scenario, identity, signal }) {
  assert(process.platform === 'win32');
  assert(
    binding.every((key) => decimal(identity?.[key])),
    'An exact observed HWND/PID/start is required.',
  );
  const expectedExecutable = path.resolve(process.env.SystemRoot || 'C:/Windows', 'explorer.exe');
  const scope = openScope(root, scratch, scenario);
  const source = directInfo(scope.source);
  assert(
    (scope.kind === 'file' ? source?.isFile() : source?.isDirectory()) &&
      !directInfo(scope.destination),
    'The scratch rename must begin in its prepared state.',
  );
  for (const { path: file, text } of scenario.preparation.files) {
    const fixture = scratchPath(scratch, file);
    const info = directInfo(fixture);
    assert(
      info?.isFile() && info.size <= 64 * 1024 && readFileSync(fixture, 'utf8') === text,
      'Prepared scratch input no longer matches.',
    );
  }
  const sourceName = path.basename(scope.source);
  const destinationName = path.basename(scope.destination);
  const names = new Set([
    sourceName,
    ...(scope.kind === 'file' ? [path.parse(sourceName).name] : []),
  ]);
  const destinationNames = new Set([destinationName, path.parse(destinationName).name]);
  let phase = 'select';
  let nameToCommit;
  let pending = false;
  const alive = (options) => {
    signal?.throwIfAborted();
    options.signal?.throwIfAborted();
    if (options.stillAllowed?.() === false)
      throw new Error('Explorer benchmark permission was revoked.');
  };
  const checkedState = async (options) => {
    alive(options);
    const guarded = async () => {
      const state = await callApplicationBridge(root, { action: 'computer_state' }, options);
      assert(
        sameBinding(identity, state) &&
          !state.modal &&
          typeof state.executable === 'string' &&
          norm(state.executable) === norm(expectedExecutable),
        'The selected Explorer window lost focus.',
      );
      return state;
    };
    await guarded();
    const shell = await readShellView(String(identity.windowId), options);
    assert(
      path.isAbsolute(shell.folder) &&
        norm(shell.folder) === norm(scope.folder) &&
        directInfo(scope.folder)?.isDirectory(),
      'Explorer left the selected scratch folder.',
    );
    const view = await guarded();
    return { view, shell };
  };
  const sameItem = ({ selectedCount, selected }) =>
    selectedCount === 1 &&
    selected.length === 1 &&
    path.isAbsolute(selected[0]) &&
    norm(selected[0]) === norm(scope.source);
  return {
    folder: scope.folder,
    async bridge(command, options = {}) {
      if (command.action === 'computer_release')
        return callApplicationBridge(root, command, options);
      assert(!pending, 'Only one Explorer action may be verified at a time.');
      pending = true;
      try {
        const { view, shell } = await checkedState(options);
        const controls = view.untrustedControls.filter(
          (field) =>
            isSourceRow(field, names) ||
            isSourceRow(field, destinationNames) ||
            [...names, nameToCommit].some(
              (value) => value !== undefined && editField(field, value),
            ),
        );
        if (command.action === 'computer_state')
          return { ...view, desktopSurfaces: [], untrustedControls: controls };
        assert(
          !command.surface && sameBinding(command, identity),
          'Explorer action targets a different window.',
        );
        if (command.action === 'computer_window_exists')
          return callApplicationBridge(root, command, options);
        const field = controls.find(({ id }) => id === command.controlId);
        const focus = controls.find(
          ({ id, focused }) => focused && id === command.focusedControlId,
        );
        const oneKey = (key) =>
          command.action === 'computer_keys' &&
          command.holdMs === 0 &&
          command.keys.length === 1 &&
          command.keys[0] === key;
        const sourceUnchanged =
          directInfo(scope.source)?.ino === source.ino && !directInfo(scope.destination);
        assert(sourceUnchanged, 'Only the original scratch source may be renamed once.');
        let next;
        if (
          phase === 'select' &&
          command.action === 'computer_click' &&
          command.button === 'left' &&
          command.clickCount === 1 &&
          field &&
          isSourceRow(field, names) &&
          field.x === command.x &&
          field.y === command.y
        )
          next = 'select';
        else if (
          phase === 'select' &&
          sameItem(shell) &&
          oneKey('F2') &&
          focus &&
          isSourceRow(focus, names)
        )
          next = 'edit';
        else if (
          phase === 'edit' &&
          sameItem(shell) &&
          command.action === 'computer_type' &&
          command.mode === 'replace' &&
          field &&
          names.has(field.untrustedValue) &&
          editField(field, field.untrustedValue)
        ) {
          nameToCommit =
            field.untrustedValue === sourceName
              ? destinationName
              : path.parse(destinationName).name;
          assert.equal(
            command.text,
            nameToCommit,
            'Use the exact new scratch basename for this field.',
          );
          next = 'typed';
        } else if (
          phase === 'typed' &&
          sameItem(shell) &&
          oneKey('ENTER') &&
          editField(focus, nameToCommit)
        )
          next = 'commit';
        assert(next, 'Explorer benchmark only allows an exact, single-item scratch rename.');
        alive(options);
        // Never repeat a mutation whose native outcome was uncertain.
        phase = 'uncertain';
        const receipt = await callApplicationBridge(root, command, options);
        if (receipt.ok === true) phase = next;
        return receipt;
      } finally {
        pending = false;
      }
    },
    verify: () => verifyExplorerProofs({ root, scratch, scenario }),
  };
}
