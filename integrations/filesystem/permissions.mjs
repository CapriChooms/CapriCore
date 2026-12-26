import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, realpathSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../packages/runtime/src/atomic-json.mjs';

export const INSTALLATION_SCOPE_ID = 'ca9f1000-0000-4000-8000-000000000001';
const directoryIdentity = ({ dev, ino, birthtimeNs }) => [dev, ino, birthtimeNs].join(':');
const accessError = (code, message) => Object.assign(new Error(message), { code });

export const within = (root, target) => {
  const relative = path.relative(root, target);
  return (
    relative === '' ||
    (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))
  );
};
export function protectedLocations(root) {
  return [
    root,
    process.env.SystemRoot,
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.APPDATA,
    process.env.LOCALAPPDATA,
  ]
    .filter(Boolean)
    .map((value) => path.resolve(value));
}
export function protectedLaunchLocations(root) {
  return [
    root,
    process.env.SystemRoot,
    process.env.ProgramData,
    process.env.APPDATA,
    process.env.LOCALAPPDATA,
  ]
    .filter(Boolean)
    .map((value) => path.resolve(value));
}
export class FilePermissions {
  constructor(
    file,
    {
      protectedRoots = [],
      launchDeniedRoots = protectedRoots,
      privatePaths = [],
      applicationRoot = null,
      computerScopes = () => [],
    } = {},
  ) {
    Object.assign(this, { file, protectedRoots, launchDeniedRoots, computerScopes });
    this.privatePaths = privatePaths.map((value) => path.resolve(value));
    this.applicationRoot = applicationRoot ? realpathSync(applicationRoot) : null;
    if (
      this.applicationRoot &&
      (this.applicationRoot === path.parse(this.applicationRoot).root ||
        !lstatSync(this.applicationRoot).isDirectory())
    )
      throw new Error('The installation scope must be a dedicated application directory.');
  }
  load() {
    if (!existsSync(this.file)) {
      if (!this.applicationRoot) return [];
      const scopes = [{ id: INSTALLATION_SCOPE_ID, root: this.applicationRoot, write: false }];
      this.save(scopes);
      return scopes;
    }
    const bytes = readFileSync(this.file);
    if (bytes.length > 32768) throw new Error('File permissions are invalid. Reopen File access.');
    const saved = JSON.parse(bytes.toString('utf8'));
    if (
      saved.schemaVersion !== 1 ||
      !Array.isArray(saved.scopes) ||
      saved.scopes.length > 21 ||
      saved.scopes.filter((s) => s?.id !== INSTALLATION_SCOPE_ID).length > 20 ||
      (saved.applicationScopeInitialized !== undefined &&
        typeof saved.applicationScopeInitialized !== 'boolean') ||
      !saved.scopes.every(
        (s) =>
          s &&
          /^[a-f0-9-]{36}$/.test(s.id) &&
          typeof s.root === 'string' &&
          s.root.length < 2048 &&
          typeof s.write === 'boolean' &&
          (s.launchOnly === undefined ||
            (s.launchOnly === true && !s.write && s.id !== INSTALLATION_SCOPE_ID)),
      )
    )
      throw new Error('Invalid file permissions');
    if (new Set(saved.scopes.map((s) => s.id)).size !== saved.scopes.length)
      throw new Error('Duplicate file permission IDs');
    if (this.applicationRoot) {
      const own = saved.scopes.find((s) => s.id === INSTALLATION_SCOPE_ID);
      const migrated = saved.applicationScopeInitialized === true;
      const wasWritable = own?.write;
      if (own) {
        own.root = this.applicationRoot;
        own.write = false;
      }
      // Revocation survives every later load and restart.
      if (!migrated && !own)
        saved.scopes.unshift({
          id: INSTALLATION_SCOPE_ID,
          root: this.applicationRoot,
          write: false,
        });
      if (!migrated || wasWritable) this.save(saved.scopes);
    }
    return saved.scopes;
  }
  isInstallation(scope) {
    return Boolean(
      this.applicationRoot &&
      scope.id === INSTALLATION_SCOPE_ID &&
      path.resolve(scope.root).toLowerCase() === this.applicationRoot.toLowerCase(),
    );
  }
  isComputer(scope) {
    return this.computerScopes().some(
      (entry) => entry.id === scope.id && entry.root.toLowerCase() === scope.root.toLowerCase(),
    );
  }
  canActWithoutConfirmation(scope) {
    return this.isComputer(scope);
  }
  all() {
    return [...this.load().filter((scope) => !scope.launchOnly), ...this.computerScopes()];
  }
  allowedRoot(folder, id) {
    const root = realpathSync(folder);
    const computer = this.isComputer({ id, root });
    if (
      (!computer && root === path.parse(root).root) ||
      root.startsWith('\\\\') ||
      !lstatSync(root).isDirectory() ||
      (!computer &&
        !this.isInstallation({ id, root }) &&
        this.protectedRoots.some((p) => within(p, root)))
    )
      throw new Error('Choose a personal folder outside system and Capri application data.');
    return root;
  }
  grant(folder) {
    const own =
      this.applicationRoot &&
      realpathSync(folder).toLowerCase() === this.applicationRoot.toLowerCase();
    const id = own ? INSTALLATION_SCOPE_ID : randomUUID();
    const root = this.allowedRoot(folder, id),
      scopes = this.load();
    if (scopes.some((s) => !s.launchOnly && s.root.toLowerCase() === root.toLowerCase()))
      return this.snapshot();
    if (!own && scopes.filter((s) => s.id !== INSTALLATION_SCOPE_ID).length >= 20)
      throw new Error('Remove a folder before adding another one.');
    scopes.push({ id, root, write: false });
    this.save(scopes);
    return this.snapshot();
  }
  grantLaunch(folder) {
    const root = path.resolve(folder);
    this.assertLaunchLocation(root);
    this.assertUnlinked(root);
    const stat = lstatSync(root, { bigint: true });
    if (!stat.isDirectory()) throw new Error('Choose a local folder or drive.');
    const scopes = this.load();
    const rootIdentity = directoryIdentity(stat);
    const existing = scopes.find((s) => s.root.toLowerCase() === root.toLowerCase());
    if (existing) {
      if (existing.launchOnly && existing.rootIdentity !== rootIdentity) {
        existing.rootIdentity = rootIdentity;
        this.save(scopes);
      }
      return;
    }
    if (scopes.filter((s) => s.id !== INSTALLATION_SCOPE_ID).length >= 20)
      throw new Error('Remove a folder before adding another one.');
    scopes.push({
      id: randomUUID(),
      root,
      write: false,
      launchOnly: true,
      rootIdentity,
    });
    this.save(scopes);
  }
  assertLaunchLocation(file) {
    if (
      file.startsWith('\\\\') ||
      [...this.launchDeniedRoots, ...this.privatePaths, this.applicationRoot]
        .filter(Boolean)
        .some((denied) => within(denied, file))
    )
      throw new Error('Windows and private application data are outside this launch grant.');
  }
  assertUnlinked(file) {
    for (let cursor = file; cursor !== path.dirname(cursor); cursor = path.dirname(cursor)) {
      if (lstatSync(cursor).isSymbolicLink()) throw new Error('Linked paths are not supported.');
    }
    if (path.relative(file, realpathSync(file))) throw new Error('The selected path changed.');
  }
  launchTarget(file, grantId) {
    if (
      typeof file !== 'string' ||
      !path.isAbsolute(file) ||
      path.extname(file).toLowerCase() !== '.exe' ||
      file.startsWith('\\\\')
    )
      return null;
    const absolute = path.resolve(file);
    const scope = this.load()
      .filter(
        (entry) =>
          entry.id !== INSTALLATION_SCOPE_ID &&
          entry.kind !== 'computer' &&
          path.isAbsolute(entry.root) &&
          (!grantId || entry.id === grantId) &&
          Boolean(path.relative(entry.root, absolute)) &&
          within(entry.root, absolute),
      )
      .sort((left, right) => right.root.length - left.root.length)[0];
    if (!scope) return null;
    this.assertLaunchLocation(absolute);
    if (
      /^(?:cmd|powershell|pwsh|wscript|cscript|mshta|rundll32|regsvr32)\.exe$/iu.test(
        path.basename(absolute),
      )
    )
      throw new Error('Shell and script launchers are outside this launch grant.');
    if (scope.launchOnly) {
      if (scope.rootIdentity !== directoryIdentity(lstatSync(scope.root, { bigint: true })))
        throw new Error('The approved folder target changed. Select it again.');
    } else {
      this.allowedRoot(scope.root, scope.id);
      if (this.protectedRoots.some((root) => within(root, absolute)))
        throw new Error('Choose a separate application launch grant for this folder.');
    }
    this.assertUnlinked(absolute);
    const stat = lstatSync(absolute, { bigint: true });
    if (!stat.isFile() || stat.nlink !== 1n) throw new Error('Choose a regular executable file.');
    return {
      file: absolute,
      grantId: scope.id,
      scopeRoot: scope.root,
      identity: [stat.dev, stat.ino, stat.birthtimeNs, stat.mtimeNs, stat.size].join(':'),
    };
  }
  save(scopes) {
    writeJsonAtomic(this.file, {
      schemaVersion: 1,
      scopes,
      ...(this.applicationRoot ? { applicationScopeInitialized: true } : {}),
    });
  }
  update(id, write) {
    if (typeof write !== 'boolean') throw new Error('Invalid folder permission');
    const scopes = this.load(),
      scope = scopes.find((s) => s.id === id);
    if (!scope) throw new Error('Folder permission no longer exists');
    if (scope.launchOnly) throw new Error('This folder only allows application launches.');
    if (write) {
      this.allowedRoot(scope.root, scope.id);
      if (this.isInstallation(scope)) throw new Error('The Capri installation is read-only.');
    }
    scope.write = write;
    this.save(scopes);
    return this.snapshot();
  }
  revoke(id) {
    if (this.computerScopes().some((scope) => scope.id === id))
      throw new Error('Use Revoke all access or turn off Full computer access.');
    const scopes = this.load();
    this.save(scopes.filter((s) => s.id !== id));
    return this.snapshot();
  }
  snapshot({ includeLaunchOnly = false } = {}) {
    const scopes = includeLaunchOnly ? [...this.load(), ...this.computerScopes()] : this.all();
    return scopes.map((s) => ({
      ...s,
      label: path.basename(s.root) || s.root,
      ...(this.isInstallation(s) ? { kind: 'installation' } : {}),
      ...(s.launchOnly ? { kind: 'launch' } : {}),
    }));
  }
  scope(id, write = false) {
    const scope = this.all().find((s) => s.id === id);
    if (!scope)
      throw accessError(
        'CAPRI_FILE_SCOPE_MISSING',
        'Choose an allowed folder in Menu → File access first.',
      );
    if (write && this.isInstallation(scope))
      throw accessError('CAPRI_FILE_READ_ONLY', 'The Capri installation is read-only.');
    if (write && !scope.write)
      throw accessError(
        'CAPRI_FILE_READ_ONLY',
        'This folder is read-only. The owner can allow file changes in File access.',
      );
    const root = this.allowedRoot(scope.root, scope.id);
    if (root.toLowerCase() !== scope.root.toLowerCase())
      throw accessError(
        'CAPRI_FILE_SCOPE_CHANGED',
        'The approved folder target changed. Select it again.',
      );
    return { ...scope, root };
  }
  target(id, relative = '', write = false) {
    const scope = this.scope(id, write);
    if (
      typeof relative !== 'string' ||
      relative.length > 1024 ||
      path.isAbsolute(relative) ||
      path.win32.isAbsolute(relative) ||
      /[\x00-\x1f<>:"|?*]/.test(relative)
    )
      throw accessError(
        'CAPRI_FILE_RELATIVE_PATH_REQUIRED',
        'Use a path relative to the approved folder.',
      );
    const parts = relative ? relative.split(/[\\/]/) : [];
    if (
      parts.some(
        (part) =>
          !part ||
          part === '.' ||
          part === '..' ||
          /[. ]$/.test(part) ||
          /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
      )
    )
      throw accessError('CAPRI_FILE_INVALID_PATH', 'Invalid relative file path');
    let target = scope.root;
    for (const part of parts) {
      target = path.join(target, part);
      if (this.privatePaths.some((privatePath) => within(privatePath, target)))
        throw accessError(
          'CAPRI_FILE_PROTECTED_PATH',
          'Private application data is available only through its dedicated controls.',
        );
      if (
        !this.isComputer(scope) &&
        !this.isInstallation(scope) &&
        this.protectedRoots.some((p) => within(p, target))
      )
        throw accessError(
          'CAPRI_FILE_PROTECTED_PATH',
          'Application and system data cannot be accessed by this tool.',
        );
      if (existsSync(target)) {
        const stat = lstatSync(target);
        if (
          stat.isSymbolicLink() ||
          (stat.isFile() && stat.nlink > 1) ||
          !within(scope.root, realpathSync(target))
        )
          throw accessError(
            'CAPRI_FILE_LINKED_PATH',
            'Linked paths are not supported. Select the real folder.',
          );
      }
    }
    if (this.privatePaths.some((privatePath) => within(privatePath, target)))
      throw accessError(
        'CAPRI_FILE_PROTECTED_PATH',
        'Private application data is available only through its dedicated controls.',
      );
    if (write && this.applicationRoot && within(this.applicationRoot, target))
      throw accessError('CAPRI_FILE_READ_ONLY', 'The Capri installation is read-only.');
    return { scope, path: target, relative: parts.join(path.sep) };
  }
}
