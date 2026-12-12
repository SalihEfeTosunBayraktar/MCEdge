# Releasing MCEdge

Installed copies of MCEdge update themselves from the latest GitHub release of
[SalihEfeTosunBayraktar/MCEdge](https://github.com/SalihEfeTosunBayraktar/MCEdge/releases): on start and every
6 hours (Preferences > Updates can turn this off; Help > Check for updates always works) they read the release's
`latest.yml`, download the new Setup exe in the background and install it on Restart now or when the app quits. The
portable exe cannot replace itself; it shows the new release in the status bar and links to it.

## Steps

`tools/release/release.ps1` is the only way a release is made, and does all of them. CI (`.github/workflows/ci.yml`)
only checks pushes to `main` and pull requests: types, the app build, the Gradle-free checks and the smoke tests; it
publishes nothing. Run the script on `main` with a clean working tree, after CI passed on it:

```
pwsh tools/release/release.ps1 -Version 0.1.1 -NotesFile notes.md
```

1. **Version bump.** `package.json` and `package-lock.json` get the new version, committed as `MCEdge <version>`.
2. **Build.** `npm run dist` writes to `release/`:
   - `MCEdge-Setup-<version>.exe` (installer)
   - `MCEdge-Setup-<version>.exe.blockmap` (lets the updater download only the changed blocks)
   - `latest.yml` (version, file name and SHA-512 the installed copies read)
   - `MCEdge-Portable-<version>.exe`
3. **Public snapshot.** `tools/release/publish-public.ps1 -Message "MCEdge <version>"` commits the public tree
   (without the paths in `.publicignore`) on the `public` branch. Add `-Push` to `release.ps1` to push it to the public
   repo's `main`.
4. **GitHub release.** The script prints the `gh release create v<version>` command that uploads the four files; with
   `-Push -Publish` it runs it. All four are needed: without `latest.yml` and the blockmap installed copies do not see
   the release. The notes file becomes the release text, which the app shows in its update dialog.

Check after publishing: an installed older copy shows "Update <version>: downloading" in the status bar within a
minute of starting, then "Update <version> is ready" with Restart now.

## Signing the installer

Off until there is a code signing certificate. `release.ps1 -Sign` switches it on: electron-builder signs the Setup and
portable exe, and the script stops unless Windows calls both signatures valid. The certificate stays outside the repo:

- `CSC_LINK`: path (or base64) of the `.pfx`, `CSC_KEY_PASSWORD`: its password. `WIN_CSC_LINK` and
  `WIN_CSC_KEY_PASSWORD` work too. Set them in the shell that runs the script.
- A certificate on a hardware token or in a cloud signing service has no `.pfx`: add its `win.signtoolOptions` or
  `win.azureSignOptions` to `electron-builder.yml` then.
- The first signed release also fixes the publisher: installed signed copies refuse updates signed by another name, so
  renew the certificate under the same subject.

## Toolchain downloads

JDKs, Gradle and the Java language server are pinned in `config/toolchains.json` with the SHA-256 of each archive; an
archive that does not match is not extracted. `node tools/release/pin-toolchains.ts --check` compares the file with what
Adoptium and gradle.org list, `--latest` moves the JDKs to their newest release (build once on every engine before
committing it). Copies a user already has are kept.

## Testing an update locally

`tools/ui-test/auto-update.ts` (manual, slow: two full builds) installs the current version to a temporary folder,
builds the next patch version, serves its `latest.yml`, Setup exe and blockmap from `http://127.0.0.1` and checks that
the installed copy downloads it, restarts and becomes the new version. The installed app reads the local feed from
the `MCEDGE_UPDATE_FEED` environment variable, which only this test sets.

```
node tools/ui-test/auto-update.ts
```
