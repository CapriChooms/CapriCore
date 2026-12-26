# Private experimental updates

Capri v1.1.0 and later can check the private repository for experimental builds. Stable updates use [CapriChooms/CapriCore releases](https://github.com/CapriChooms/CapriCore/releases) without an account or token. See [update instructions](updates.md).

Anyone who has accepted an invitation to **CapriChooms/Capri** and has Read
access can update inside Capri. Membership in the CapriChooms organization is
optional. The repository stays private.

### Connect once on Windows or Android

1. Sign in to the GitHub account that accepted the invitation. Check that you can open
   [CapriChooms/Capri](https://github.com/CapriChooms/Capri). A token cannot grant missing access.
2. In **Settings → Updates**, open the GitHub section. The token button opens GitHub’s
   **Personal access token (classic)** form. Leave only the preset `repo` scope selected.
   Use a short expiry. This scope can allow writes to other private repositories you can edit.
   If your current connection works, keep it. You do not need to replace an approved read-only token.
3. Generate the token, paste it into CapriCore and save it. After GitHub verifies access,
   CapriCore enables experimental updates. The automatic check schedule stays as you set it.
   Installing an update is still a separate action.

GitHub does not require organization approval for classic tokens. An organization can
block them or require SSO authorization. If you see a request marked **Pending**, you
opened the fine-grained token form. Use the classic link in the app instead.
Existing installations with a working GitHub CLI login can still use it on Windows.

Keep the token private. Replace it when it expires or is revoked.

The token stays in the main process. On Windows its local file under
`data/secrets` contains OS-encrypted ciphertext, not the token. Electron uses
Windows DPAPI, tied to the Windows account; this does not protect against another
application already running with that same user's access. The renderer only gets
connection status and clears the password field after submission or panel close.
Diagnostics omit the credential file and redact known token formats. Never paste
a token into a conversation, issue or bug report.

**Remove saved access** removes Capri's saved credential. It does not sign out of
GitHub in a browser, revoke the token on GitHub or change an existing GitHub CLI
login. Existing environment/CLI credentials remain supported as a fallback when
no credential is stored in Capri. The same saved read access can retrieve a
missing release voice pack; it does not authorize desktop actions.

The first upgrade from an older build without this connection screen may need a
one-time manual run of the new Capri Setup. Keep the current installation folder
to preserve data. Subsequent private update checks can use the saved access.

References: [GitHub token creation and prefilled permissions](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens),
[Electron safeStorage and Windows protection](https://www.electronjs.org/docs/latest/api/safe-storage).
