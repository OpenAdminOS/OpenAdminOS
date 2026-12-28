# Releasing OpenAdminOS

This is the maintainer runbook for cutting a release. Day-to-day work doesn't touch any of this.

The release surface publishes Windows, macOS, and Linux binaries:

- **macOS → GitHub Releases + electron-updater** (signed + notarized `.dmg` and `.pkg` in CI; `.zip` is published for electron-updater).
- **Linux → GitHub Releases + apt** (unsigned x64 AppImage, `.deb`, and `.rpm` with SHA-256 checksums; the `.deb` is also published into a signed GitHub Pages-backed apt repository).
- **Windows → GitHub Releases + electron-updater** (x64 NSIS `.exe` installer, code signed through Azure Trusted Signing; `latest.yml` is published for electron-updater). AppX packaging validation is still available as an opt-in manual job for the deferred Microsoft Store path, and that AppX is never published.

Auto-tag creates an approved stable tag and dispatches Release to build Windows, macOS, and Linux, publish the release files, and refresh the apt repository from the released `.deb`.

Before publishing either channel, the release job downloads each platform artifact by name and verifies the expected installers and manifests. It checks updater asset sizes and SHA-512 hashes against the update manifests, and checks build-time SHA-256 hashes for the manifests, Linux packages, and stable macOS PKG. The release job also reads the Linux `.deb` data archive with `dpkg-deb --fsys-tarfile`. A failed check names the file and stops publishing. The stable apt job compares its separately downloaded `.deb` with the verified release checksum before building the repository.

Every merge to `main` that changes the app also ships a signed **nightly** prerelease. Nightlies need no maintainer action; see [Nightly builds](#nightly-builds).

The macOS job also verifies the two bundled native helpers inside the packaged
app before uploading artifacts:

- Apple Foundation helper:
  `OpenAdminOS.app/Contents/Resources/native/apple-foundation-helper/openadminos-apple-foundation-helper`
- Menu bar login helper:
  `OpenAdminOS.app/Contents/Library/LoginItems/OpenAdminOS Menu Bar Helper.app`,
  including `Contents/Resources/OpenAdminOS.icns` and
  `CFBundleIconFile=OpenAdminOS`.
- Menu bar status item template icons:
  `OpenAdminOS.app/Contents/Resources/menu-bar-iconTemplate.png` and
  `menu-bar-iconTemplate@2x.png`.
The macOS release job runs on GitHub's `macos-26` image because the bundled
Apple Foundation helper is built against `FoundationModels.framework`.

---

## One-time setup

### macOS — Apple Developer secrets

Add these seven repository secrets at https://github.com/OpenAdminOS/OpenAdminOS/settings/secrets/actions.

| Secret | What | How to get it |
|---|---|---|
| `CSC_LINK` | Base64 of your `Developer ID Application` `.p12`. This signs `OpenAdminOS.app`, the DMG, and the ZIP payload. | Keychain → export the cert + private key as `.p12` → `base64 -i cert.p12 \| pbcopy`. |
| `CSC_KEY_PASSWORD` | Password you set when exporting the `.p12`. | You picked it during the export. |
| `CSC_INSTALLER_LINK` | Base64 of your `Developer ID Installer` `.p12`. This signs the `.pkg` installer wrapper and is separate from `CSC_LINK`. | Keychain → export the installer cert + private key as `.p12` → `base64 -i installer-cert.p12 \| pbcopy`. |
| `CSC_INSTALLER_KEY_PASSWORD` | Password you set when exporting the installer `.p12`. | You picked it during the export. |
| `APPLE_API_KEY` | Contents of an App Store Connect `.p8` private key (the full file, BEGIN/END lines included). | https://appstoreconnect.apple.com/access/integrations/api → Generate API Key with **Developer** access. Download the `.p8` once (Apple doesn't show it again). |
| `APPLE_API_KEY_ID` | 10-char Key ID for the same key. | Shown next to the key after generation. |
| `APPLE_API_ISSUER` | UUID issuer ID for your App Store Connect team. | Shown at the top of the API Keys page (looks like `69a6de80-...`). |

The CI workflow detects when the app-signing secrets are missing and falls back to unsigned macOS artifacts so forks and dry runs still exercise the build path. If app-signing is enabled, `.pkg` publishing requires `CSC_INSTALLER_LINK` and `CSC_INSTALLER_KEY_PASSWORD`; the workflow fails early without them. Don't ship unsigned macOS artifacts.

For the installer certificate, a Keychain Access CSR is not required. A local OpenSSL CSR works as long as the private key is retained and paired with the downloaded Apple certificate:

```bash
mkdir -p ~/.openadminos/apple-signing
chmod 700 ~/.openadminos/apple-signing
openssl req -new -newkey rsa:2048 -nodes \
  -keyout ~/.openadminos/apple-signing/developer-id-installer.key \
  -out ~/.openadminos/apple-signing/developer-id-installer.csr \
  -subj "/emailAddress=support@openadminos.com/CN=OpenAdminOS Developer ID Installer/C=DE"
```

Upload the CSR to Apple, download the Developer ID Installer `.cer`, convert it to PEM if needed, export a `.p12` with a generated password, then set `CSC_INSTALLER_LINK` to the base64 `.p12` and `CSC_INSTALLER_KEY_PASSWORD` to that generated password.

### Windows: Azure Artifact Signing

The Windows installer is signed through Azure Artifact Signing (renamed from
"Trusted Signing" in January 2026; same service, same
`Microsoft.CodeSigning/codeSigningAccounts` resource type, same endpoints),
Microsoft's public-trust code signing service. The certificate is short-lived
(72 hours, rotated daily), issued by Microsoft for the validated identity, and
the private key never exists outside Microsoft's FIPS 140-3 Level 3 HSM. CI
holds only an Entra service principal credential, revocable without touching
the signing setup. Being Microsoft's own trust program, it establishes
SmartScreen reputation faster than a conventional OV certificate.

One-time Azure setup (requires a paid subscription; free and trial
subscriptions are rejected):

1. Register the `Microsoft.CodeSigning` resource provider on the subscription.
2. Portal, search "**Artifact Signing Accounts**", Create: resource group,
   globally unique account name, region **West Europe**, pricing tier
   **Basic** ($9.99/month, 5,000 signatures included; a release consumes about
   four).
3. Grant yourself the **Artifact Signing Identity Verifier** role on the
   account (IAM), or the identity-validation button stays greyed out.
4. Create an **Identity validation** of type Organization (portal only):
   - Legal entity name exactly as registered: `Ugurlabs UG (haftungsbeschränkt)`.
     This becomes the certificate CN verbatim and cannot be customized.
   - Business identifier (for a German UG the Handelsregister number, e.g.
     `HRB xxxxx`), registered address, company website, and a primary plus
     secondary email on the company domain (the verification link expires in
     7 days).
   - A company representative completes an individual verification (government
     ID through Microsoft's AU10TIX flow).
   - Duration is 1 to 20 business days and cannot be expedited. If Microsoft
     requests documents: they must be issued within the last 12 months, match
     the entered data exactly, and there are only **3 upload attempts** before
     the request permanently fails and must be restarted.
5. After validation, create a **certificate profile** of type Public Trust
   linked to the validated identity (Objects, Certificate profiles).
6. Create an Entra **app registration** with a client secret and grant it the
   **Artifact Signing Certificate Profile Signer** role on the account (IAM on
   the account resource; the role was renamed from "Trusted Signing
   Certificate Profile Signer", so name-based scripts must use the new name).

Configure these repository secrets:

| Secret | What |
|---|---|
| `AZURE_TENANT_ID` | Entra tenant id. |
| `AZURE_CLIENT_ID` | App registration (service principal) client id. |
| `AZURE_CLIENT_SECRET` | Client secret for that app registration. |

Configure these repository variables:

| Variable | Value |
|---|---|
| `AZURE_SIGNING_ENDPOINT` | Regional endpoint, `https://weu.codesigning.azure.net` for West Europe (the endpoint domain kept its pre-rename name). An endpoint/region mismatch surfaces as 403 SignerSign failures. |
| `AZURE_SIGNING_ACCOUNT_NAME` | Artifact Signing account name. |
| `AZURE_CERT_PROFILE_NAME` | Certificate profile name. |

Signing is driven per file by `apps/desktop/scripts/sign-windows.cjs`, which
electron-builder calls through `win.signtoolOptions.sign`. The hook invokes
the `Invoke-TrustedSigning` PowerShell cmdlet (the module keeps the
pre-rename name; it is frozen but not deprecated, talks to the unchanged
endpoints, and is what electron-builder and T3 Code ship with in production;
its successor is `ArtifactSigning`/`Invoke-ArtifactSigning`). The hook
refuses to produce an unsigned build unless
`OPENADMINOS_ALLOW_UNSIGNED_WINDOWS=1` is set explicitly, and runs
`signtool verify /pa` after each file so a pass means Windows itself accepts
the signature. Bundled MXC SDK binaries keep Microsoft's vendor signature and
are verified separately after the build.

`win.signtoolOptions.publisherName` must match the certificate subject common
name exactly. electron-builder writes it into the packaged app's
`app-update.yml`, and electron-updater verifies downloaded updates against
it; if it is absent, update signature verification is silently skipped. The
release job asserts that `app-update.yml` contains `publisherName:`, checks
the Authenticode status, and prints the actual signer subject if the common
name does not match, which is also how to discover the exact subject
Microsoft issues after the first signed build.

The previous DigiCert KeyLocker pipeline (OV certificate, order #1504899298,
valid to Aug 2027) was fully working when replaced; see the git history of
this file and `apps/desktop/scripts/sign-windows.cjs` before the Azure switch
if it ever needs to be restored.

### Windows AI helper packages

The signed Windows distribution includes separate x64 and Arm64 helper packages under `resources/native/windows-ai`. Increment the four-part MSIX version in `scripts/build-windows-ai.mjs` when the installed code or its dependencies change. Keep the .NET SDK pins for both Windows helpers aligned. The signing hook signs each executable first so the MSIX publisher matches the certificate's full subject, then signs each package. Release verification checks both packages and the publisher against the installer.

Windows CI uses an ephemeral test certificate on a disposable hosted runner. It checks installation consent and invokes the packaged readiness probe without downloading a model. Check inference on compatible hardware as part of the Windows release smoke test below.

### Windows: AppX build validation

The values in `apps/desktop/package.json` `build.appx` are the Partner Center-assigned identity for this app:

| Field | Value |
|---|---|
| `identityName` | `OpenAdminOS.OpenAdminOS.OpenAdminOS` |
| `publisher` | `CN=E5B1EEE1-CB55-4BCF-9214-2A6446BB2580` |
| `publisherDisplayName` | `OpenAdminOS` |
| Seller ID | `82025760` |

These match the Partner Center reservation for the `OpenAdminOS` Store name. Don't change them without updating the Windows distribution plan. The Store path is deferred, so `appx` is no longer part of `build.win.target`. To validate it, run the **Release** workflow manually with `build_windows` enabled. That job runs `electron-builder --win=appx --publish never` with `OPENADMINOS_ALLOW_UNSIGNED_WINDOWS=1` (an AppX nobody installs isn't worth signing), verifies that an `.appx` was produced under `apps/desktop/release/`, and leaves it on the runner. Version tags never schedule this job.

### Linux — apt repository

The apt repository is a static GitHub Pages deployment served at `https://repo.openadminos.com/debian`. It is regenerated from the published stable release's `.deb`. No package repository vendor, storage bucket, or checked-in package index is required.
The repository builder validates the `.deb` architecture from package control metadata, not from the release asset filename; Electron Builder names assets like `OpenAdminOS-X.Y.Z-linux-amd64.deb`, which is not the Debian `*_amd64.deb` suffix format.

One-time GitHub setup:

1. In repository settings, set **Pages → Build and deployment → Source** to **GitHub Actions**.
2. Configure the Pages custom domain as `repo.openadminos.com`.
3. In DNS, point `repo.openadminos.com` at GitHub Pages for the `OpenAdminOS` organization.
4. Enable HTTPS once GitHub has issued the Pages certificate.

One-time signing setup:

1. Create a dedicated OpenAdminOS Linux archive OpenPGP key. Use a long-lived RSA key for broad apt compatibility.
2. Add the ASCII-armored private key as the `APT_GPG_PRIVATE_KEY` repository secret.
3. If the key has a passphrase, add it as `APT_GPG_PASSPHRASE`.
4. Record the public fingerprint in release notes/docs after the first successful deployment.

Current archive key:

```text
OpenAdminOS Linux Archive <support@openadminos.com>
Fingerprint: 19CE B561 9FD8 BD30 4FFA  F281 8ED8 4B68 EAE8 5363
Expires: 2029-06-04
```

The workflow exports the public key to `https://repo.openadminos.com/debian/openadminos-archive-keyring.pgp`, generates `Packages` / `Packages.gz`, signs `Release` as both `InRelease` and `Release.gpg`, and deploys the static repository through first-party GitHub Pages actions.

To republish an existing published stable release into apt without rebuilding the app, run the
**Release** workflow manually from `main` and set `backfill_apt_tag` to the
stable release tag, for example `v0.7.2`. The workflow checks the downloaded
`.deb` size and SHA-512 against that release's `latest-linux.yml` before
building the repository. A missing manifest or package entry blocks the backfill.

---

## Cutting a release

The normal flow runs entirely in GitHub. A release that changes commit-derived
documentation can require merging the generated-doc follow-up before CI is green.

1. **Run the Release prep workflow.**
   - Actions tab → **Release prep** → **Run workflow** → branch `main`.
   - Inputs: `bump` defaults to `patch` (the right answer for the v0.1.x line). Use `minor`/`major` or set `explicit_version` only when intentionally changing line.
   - On run: the workflow bumps every workspace `package.json`, rolls `CHANGELOG.md` so the `[Unreleased]` section becomes a dated `[X.Y.Z]` section, regenerates `package-lock.json`, and opens a `release: vX.Y.Z` PR.
2. **Review and merge the release PR.**
   - Skim the CHANGELOG roll (the most important review surface — make sure no entries are stuck under Unreleased that should have been edited).
   - Merge the `release: vX.Y.Z` PR after its checks pass.
3. **Let main finish reconciling and pass CI.**
   - If the squash merge changes commit-derived GitBook metadata, the Documentation workflow opens a one-line generated-doc PR. Review and merge it before release tagging; the failed main CI run is expected to remain red until that generated update lands.
4. **Approve the exact stable version and run Auto-tag release versions.**
   - In **Settings > Secrets and variables > Actions > Variables**, set the repository variable `STABLE_RELEASE_APPROVED` to the exact `package.json` version, for example `0.8.0`.
   - In **Actions > Auto-tag release versions > Run workflow**, select `main`. The workflow checks that the current `main` commit passed CI. The automatic trigger after green CI also honors the same approval. A stale successful run is ignored when `main` advances.
   - If the approved version has no tag, Auto-tag creates `vX.Y.Z` and dispatches Release on that tag. Release checks the approval again before building the signed Windows x64 installer, macOS release files, and Linux x64 packages. Keep the variable at that version through the release so a rerun can pass the same check.
   - The GitHub release receives the Windows `.exe` and `latest.yml`, macOS `.dmg`, `.pkg`, `.zip`, `latest-mac.yml`, Linux AppImage/`.deb`/`.rpm`, `latest-linux.yml`, and `SHA256SUMS.txt`. The AppX is not uploaded.
   - The apt repository at `repo.openadminos.com` is regenerated from the release `.deb` and deployed to GitHub Pages.

### Recover a failed stable release

- If **Resolve release channel** (`meta`) passed, use **Re-run failed jobs** on the original Release run. This also covers an apt deployment failure after the release was published.
- If the tag exists and publication has yet to succeed, keep the exact version approved and run **Auto-tag release versions** manually on `main`. After verifying green CI, Auto-tag dispatches Release again if the tag points to the current `main` commit and there is no published release for it. A draft still qualifies for recovery.
- If `main` has advanced and the failed jobs cannot be retried, ask the repository owner how to recover. Never delete or move a release tag without the owner's approval.

### One-time branch packaging test

Use this when validating release workflow changes before they land on `main`.
Run the **Release** workflow manually from the Actions tab, choose the feature
branch, and leave `build_windows` off unless you also need AppX validation. A
manual branch run uploads Windows, macOS, and Linux workflow artifacts. Stable
publication requires an approved tag dispatched by Auto-tag, and nightly
publication requires a main dispatch with `nightly_sha`. A manual packaging run
without the Azure settings configured produces an
explicitly unsigned Windows installer and skips signature verification; a
stable or nightly run fails outright if any of them is missing.

Every CI and stable release run also executes `npm run release:check`. The gate
keeps the macOS application/update identity and Linux package/executable
identity stable, requires every versioned workspace to match the release
version, and requires matching release notes. The desktop host test suite opens
legacy JSON and SQLite fixtures and verifies that additive migrations preserve
tenant, run, agent, chat, and cache data.

### Manual fallback (if the workflow ever breaks)

```bash
# 1. Confirm main is green.
git checkout main && git pull
npm run typecheck && npm run qa && npm run build

# 2. Bump locally with the same script the workflow uses.
BUMP_TYPE=patch node scripts/prepare-release.mjs

# 3. Open the PR by hand.
git checkout -b release/v0.1.X
git add -A
git commit -m "release: v0.1.X"
git push -u origin release/v0.1.X
gh pr create --title "release: v0.1.X" --body "Manual release prep."

# 4. After the PR and any generated-doc follow-up merge and main CI passes,
#    approve the exact version and run Auto-tag release versions on main.
```

## Nightly builds

Nightlies let testers run every merged change within the hour, without a
release-prep PR. They are fully automatic.

| | Stable | Nightly |
|---|---|---|
| Trigger | Green `main` with an approved package version that is untagged or tagged at that commit and unpublished | Green `main` with app changes when stable is not due |
| Version | `0.8.0` | `0.8.0-nightly.20261124103910` (next stable version + UTC build time) |
| GitHub release | Latest release, CHANGELOG notes | Prerelease, never latest, notes for that build only |
| Update files | `latest.yml`, `latest-mac.yml`, `latest-linux.yml` | `nightly.yml`, `nightly-mac.yml`, `nightly-linux.yml` |
| macOS | `.dmg`, `.pkg`, `.zip` | `.dmg`, `.zip` |
| Linux | Release assets + apt repository | Release assets only |
| Signing | Signed, notarized | Signed, notarized |
| Release gate | Runs | Skipped; CI already passed on that commit |
| Retention | Forever | Newest 20 |

How it runs:

1. After CI succeeds on the current `main` commit, `auto-tag.yml` checks whether
   a newly approved or recoverable stable release is due. Otherwise,
   `scripts/nightly-app-changes.sh` diffs the commit
   against the newest `v*` tag of either channel. If anything outside `stats/`, `web/`, `docs/`,
   `tasks/`, `model/`, `remotion/`, `.github/`, or root Markdown changed, it
   dispatches `release.yml` on `main` with `nightly_sha`. Comparing with the
   newest tag, not the parent commit, means a merge whose CI was cancelled by
   the hourly install-stats commit still ships in the next nightly.
   Contributor tooling never triggers a nightly on its own: the scripts the
   filter lists (docs generation, screenshot capture, smoke tests, QA setup,
   script tests, and the release tooling that decides, describes, or checks a
   release: the channel decision, this filter, nightly release notes, release
   prep, and the compatibility check), root `package.json` changes outside the `build` and
   `dist:desktop` scripts, version, workspaces, and engines, and
   `.gitattributes` lines that only set `linguist-*` attributes. A new file
   under `scripts/` counts as an app change until it is added to that list.
   Code under `apps/` always counts, even when it only runs in development,
   and so do `prepare-nightly-build.mjs` and `release-version.mjs`, which
   change what a nightly ships.
2. The `meta` job checks that the commit is on `main` and computes the version
   with `scripts/release-version.mjs`. An unshipped package version supplies the
   base. Once it ships, the base is one patch above the newest stable tag.
3. Each platform job runs `scripts/prepare-nightly-build.mjs`, which sets the
   desktop version and the `nightly` publish channel for that build only. It
   is never committed.
4. `publish-release` creates the tag and the prerelease in one step with
   `gh release create --prerelease --latest=false`, writes notes with
   `scripts/nightly-release-notes.mjs`, and deletes all but the newest 20
   nightlies with their tags. A cancelled or failed nightly leaves no tag.

Nightly notes describe that build only: the pull requests and commits since
the previous release of either channel, and the `[Unreleased]` entries of
`CHANGELOG.md` that were not in the previous release's `CHANGELOG.md`. The
whole `[Unreleased]` section is never copied, so an entry appears in the notes
of the nightly that added it, and again only if its words change later
(rewrapping it does not count). Stable notes keep the full dated section.

Nightly runs share one concurrency group and queue rather than cancel: a
running nightly always finishes, and GitHub keeps only the newest waiting run.
A nightly has no tag until it publishes, so later green commits (the hourly
install-stats commit, for example) dispatch again while it builds. When a
queued run starts, `meta` re-runs `scripts/nightly-app-changes.sh` against the
now-tagged previous nightly; with nothing new it resolves to the `skip` channel
and builds nothing. Stable runs are never cancelled.

Why the website and stable installs never see a nightly: `/releases/latest`
ignores prereleases, and electron-updater on the stable channel reads
`latest*.yml` from the latest release only. In the app, Settings > About >
**Get nightly builds** switches an install between channels. A nightly install
also receives a newer stable release. Turning nightlies off installs the
current stable release even when it is older than the running nightly.

To build a nightly by hand (for example after fixing a failed run):

```bash
gh workflow run release.yml --ref main -f nightly_sha="$(git rev-parse origin/main)"
```

Do not push `v*-nightly.*` tags yourself; `release.yml` refuses them.

## Manual steps after CI

### macOS — smoke-test the release

1. Review the published release on GitHub.
2. Smoke-test the DMG locally (download, open, drag-to-Applications, launch).
3. Smoke-test the PKG locally (`sudo installer -pkg OpenAdminOS-*.pkg -target /`, then launch from Applications).

That's it. electron-updater on existing macOS installs picks up the new `latest-mac.yml` within 4 hours.

### Windows: smoke-test the release

1. Review the published release on GitHub.
2. Download `OpenAdminOS-<version>-win-x64.exe` and `latest.yml`.
3. On a Windows test machine, verify the installer signature:

```powershell
$signature = Get-AuthenticodeSignature .\OpenAdminOS-<version>-win-x64.exe
$signature.Status
$signature.SignerCertificate.Subject
```

The status must be `Valid`, and the signer certificate subject must include
`CN=Ugurlabs UG (haftungsbeschränkt)`.

4. Run the installer as a normal user. It is a per-user NSIS install and should
   not require administrator rights.
5. Launch OpenAdminOS and confirm update metadata reads from GitHub Releases.
6. On a compatible Copilot+ PC, open **Settings → Providers → Windows AI**.
   Cancel **Install helper** and verify no package was installed. Approve the
   installation, check the Windows AI status and, if required, separately
   approve **Prepare model**. On a PC without support, verify the recovery text.
7. With the model ready, select Windows AI, disconnect from the network and
   run **Test**, a text Chat without an organization and a read-only agent
   with no service scopes. Verify the local label and Windows model in the
   results. Check Stop and an oversized prompt. Remove the test helper from
   Windows Settings and refresh providers to verify the setup prompt returns.

Because this is an OV certificate, Windows SmartScreen may still show "Windows
protected your PC" until the installer builds download reputation. That is not
the same as an unsigned installer. If the certificate publisher is correct, use
**More info** → **Run anyway** for the smoke test.

### Linux — smoke-test the apt repository

After a release, verify the repository metadata is reachable and signed:

```bash
curl -fsSL https://repo.openadminos.com/debian/dists/stable/InRelease >/tmp/openadminos-InRelease
curl -fsSL https://repo.openadminos.com/debian/openadminos-archive-keyring.pgp >/tmp/openadminos-archive-keyring.pgp
gpg --show-keys /tmp/openadminos-archive-keyring.pgp
```

On a disposable Ubuntu or Debian-family machine:

```bash
sudo install -d -m 0755 /usr/share/keyrings
curl -fsSL https://repo.openadminos.com/debian/openadminos-archive-keyring.pgp \
  | sudo tee /usr/share/keyrings/openadminos-archive-keyring.pgp >/dev/null
echo "deb [arch=amd64 signed-by=/usr/share/keyrings/openadminos-archive-keyring.pgp] https://repo.openadminos.com/debian stable main" \
  | sudo tee /etc/apt/sources.list.d/openadminos.list
sudo apt update
apt-cache policy openadminos
```

### v0.2.1 macOS PKG backfill

The already-published `v0.2.1` release was backfilled with
`OpenAdminOS-0.2.1-arm64.pkg` on June 5, 2026. The one-off workflow checked out
the immutable `v0.2.1` tag, patched only the CI-local Electron Builder config to
build the arm64 PKG, signed/notarized it with the Developer ID Application and
Developer ID Installer secrets, uploaded it to the existing release, and
refreshed `SHA256SUMS.txt` plus the checksum block in the release notes. The
temporary workflow was removed after the successful run; normal releases now use
the standard `release.yml` path.

### Windows: AppX stays unpublished

The published Windows artifact is the signed NSIS installer. Do not upload AppX
files to GitHub Releases; that packaging validation is explicit, manual, and its
build output is intentionally runner-local until the Microsoft Store path is
actually pursued.

---

## Why this shape

- **NSIS installer, not AppX, as the shipped Windows artifact.** An `.exe` installs from a downloaded file without Store enrollment or sideloading policy, and it is the only Windows target electron-updater can auto-update. AppX remains built on request so the Store path doesn't rot.
- **Per-user install by default.** `nsis.perMachine` is false, so installing and auto-updating never prompt for elevation. An admin tool that demands local admin rights to update itself is a bad trade.
- **Signing key stays in Microsoft's HSM.** Azure Trusted Signing means no `.pfx` and no signing key material in GitHub secrets. The runner holds only an Entra service principal credential, revocable without touching the signing setup, and the certificate itself is short-lived and rotated by Microsoft.
- **Validate AppX only when requested.** Keeping the AppX job available catches packaging regressions when maintainers need it, without spending a signature or publishing an unsigned package.
- **App Store Connect API key, not Apple ID + app-specific password.** Apple is phasing out the app-specific password path; the API key flow is the modern equivalent and works headlessly in CI.
- **DMG stays primary, PKG supports managed deployment.** The DMG is the normal user-facing macOS installer. The PKG exists for MDM/fleet tooling and needs a separate Developer ID Installer certificate.
- **GitHub Pages is enough for apt.** The apt repository is static metadata plus the latest `.deb`. GitHub Actions can regenerate and sign it on every tag, and GitHub Pages can serve it over HTTPS under `repo.openadminos.com` without a package-hosting vendor.
- **Nightlies from every merge, same signing as stable.** Testers get changes within the hour, and an unsigned nightly would teach admins to click through SmartScreen and Gatekeeper warnings. One install switches channels in place, so there is no second app identity to manage.
- **Apple Silicon only for v0.1.** macOS x64 + the per-arch manifest merge land in a follow-up when there's demand. Apple Silicon is the right default for new buyers; legacy Intel Macs are a smaller share each quarter.

## When to update this doc

Any time the secret list, the Partner Center identity, or the release workflow changes. Out-of-date release docs are how teams ship broken builds.
