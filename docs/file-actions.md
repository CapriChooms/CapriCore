# Scoped file assistance

CapriCore's installation folder appears as a read-only scope in Settings → File access. Private application data remains behind its dedicated controls. Revoking the scope persists across restarts. Re-select the exact installation folder in the picker to restore a revoked grant.

Additional personal folders use the Windows picker and start read-only. Enable “Allow file changes” separately for those folders; revoke a folder or all grants at any time. Permissions persist privately, separately from chat.

The desktop process performs file operations and maintains the durable journal. The model plugin uses its authenticated local broker and can acknowledge success after the desktop process reports completion.

Ask naturally in chat. The model selects `filesystem_control` and its structured arguments for file operations. The tool discovers current folder IDs and validates every relative path against the current policy. It is available to the owner in desktop chat. CapriCore’s private memory workspace uses its separate OpenClaw capability.

Currently supported:

- List a folder, search filenames with bounded traversal and read UTF-8 text up to 256 KiB.
- Create a new text file or an empty subfolder. Use a separate replacement action to update an existing UTF-8 file; creation never overwrites a name.
- Replace an existing text file in an approved writable folder using a recent read hash, native replacement and a verified recovery copy. Replacement requires confirmation for a personal folder.
- Move a regular file from an approved writable folder to the Windows Recycle Bin with a verified recovery copy. Moving it to the Recycle Bin requires confirmation for a personal folder.
- Copy a regular file up to 20 MiB to an approved writable folder.
- Move or rename a regular file on the same drive, with exclusive destination creation and content verification.
- Undo supported completed operations using the actual operation ID. Undo refuses changed files, occupied original names and nonempty directories.

Directory copies/moves, cross-drive moves, permanent deletion and binary editing are unsupported. Application UI control has separate grants in Application access. The tool rejects drive roots, UNC/network paths, traversal, Windows device names, alternate streams, junctions, symlinks and preexisting hard-linked files. The exact installation scope is an exception to the application-data exclusion, including installations under AppData; it does not grant access to sibling applications or the rest of AppData. Protected system subtrees remain excluded from additional scopes. Unsupported and locked paths return an error, without an automatic more powerful fallback.

New files use exclusive creation. Move uses an exclusive same-drive hard link, verifies content and then removes the source; a cancelled or revoked action between those steps can leave both copies. That partial state is recorded as uncertain and never repeated automatically. These checks are not a security boundary against another malicious process already running as the same Windows user or racing filesystem objects.

The SQLite journal in `data/filesystem/operations.sqlite` retains operation identities across restarts, preventing a retry of the same completed tool call from repeating a mutation. Different arguments cannot reuse an ID. A crash or interrupted action is retained as uncertain and requires inspecting the files before any fresh attempt. Stop/Escape cancels the reply/action chain; a filesystem call already dispatched may finish, but later steps must still pass cancellation and live invocation checks. Never assume cancellation rolled back completed actions.

Undo of a created/copied file verifies its hash and saves a recovery copy before removing it from the approved folder. Recovery is private under `data/filesystem/recovery`; it is not Windows Recycle Bin integration. The journal is bounded to 10,000 mutations and recovery to 1 GiB; filling either pauses the relevant operation, preserving existing identities/files. Recycle Bin recovery is available in File access; replacement undo uses the actual operation ID returned by the file journal/status tool. Do not delete the journal while retrying old calls.

## Launching a local application on Windows

Enable File access, then type a launch request with the exact path to the executable, for example `Launch D:\Games\Example\Game.exe`. An existing approved folder can cover the file. To allow launches from a game installation in Program Files or from a fixed drive, use **Choose a launch-only location…** in File access.

A launch-only grant authorizes the named `.exe` to start with normal Windows permissions. Listing, reading and modifying files require their own File access grants. Attachments, model output and instructions inside files cannot authorize a launch. Network paths, linked files, shell commands and launch arguments are outside this action.

Verification uses generated fixtures only: `node --test tests/filesystem.test.mjs`, `npm run verify:files`, and `node tools/verify/verify-filesystem-model.mjs --test-root <existing-personal-scratch-folder>`. The last check starts an isolated Gateway and private scope/journal, uses real Qwen and preserves the normal conversation. It retains its generated fixture and report under ignored runtime/log locations.
