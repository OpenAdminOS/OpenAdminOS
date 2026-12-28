# Publishing the local model catalog

The source is [model-catalog-data.ts](../packages/agent-sdk/src/model-catalog-data.ts). Each desktop release contains a full catalog. A newer, signed snapshot can replace that list in the browser, recommendations and download service. This feed is independent of the agent registry and the license service.

## Enable a release channel

The checkout ships without an approved publisher key. The desktop makes no catalog requests in this configuration. To enable them, the maintainer must provision a dedicated Ed25519 signing key under their own custody. Verify its public fingerprint independently. Pin only the SPKI public PEM in `MODEL_CATALOG_PUBLIC_KEY` in [model-catalog-format.ts](../apps/desktop/electron/model-catalog-format.ts) through a reviewed desktop release. Never put private material in this repository, build environment, app settings or a command argument.

The desktop only accepts the embedded key. Rotation requires a desktop release with a replacement pin. Raise `BUNDLED_CATALOG_VERSION` when shipping an updated bundle so an older publication cannot supersede it. In an emergency, ship the corrected bundle with a higher version and remove or replace the pin.

## Review a change

1. Check the upstream model card for license, total and active parameters, maximum context, KV heads, head size and layer layout. Record sources alongside each row. Keep measured task scores restricted to documented benchmark results.
2. Check each local Ollama tag against the exact registry manifest. SHA-256 the unmodified manifest bytes for `manifestDigest`. Count model and projector layers for `bytes` and all layers plus the config blob for `downloadBytes`. Check the prompt template for tool support and any context pin. Exclude cloud aliases.
3. For LM Studio use the exact Hugging Face repository and GGUF quantization or the MLX repository. Check file sizes in the repository tree, including supporting files in download size. Check the runtime's model key when published. Test discovery, download, load and measurement on the target runtime and hardware before release.
4. Use a clean, reviewed checkout. Run `npm ci`, `npm run build:packages -w @openadminos/desktop`, `npm run test -w @openadminos/agent-sdk` and the desktop catalog and management tests. The publisher reads the built SDK. Rebuild after edits.

## Sign and publish

Use a trusted offline signing environment with reviewed code and dependencies. Choose a strictly increasing integer above the bundled and last published versions. Set an ISO 8601 UTC expiry within 90 days. The signing command reads an Ed25519 private PEM on standard input and writes only the signed envelope to standard output. Use a protected key source outside the checkout. The command checks the result against the pinned key before emitting it.

```sh
node --import tsx scripts/model-catalog.mts sign "$VERSION" "$EXPIRES_AT" < "$PROTECTED_KEY_PATH" > models/catalog-v1.json.new
node --import tsx scripts/model-catalog.mts verify < models/catalog-v1.json.new
mv models/catalog-v1.json.new models/catalog-v1.json
```

Stop on any error. Verify the artifact again in the review checkout. Review its decoded payload against the intended SDK rows. Publish only the public envelope at `models/catalog-v1.json` through a PR to `main`. The app fetches this file from `raw.githubusercontent.com/OpenAdminOS/OpenAdminOS/main` on explicit request. Check the displayed version and a new row after publication. Renew before expiration. To revert content, publish corrected rows with a higher version. Never reuse a version for different bytes.

For a local rehearsal, `fixture` has the same inputs as `sign` and verifies with the temporary key's public half. Keep its output outside the checkout. It cannot change desktop trust. The automated test [model-catalog-updates.test.ts](../apps/desktop/electron/model-catalog-updates.test.ts) injects ephemeral test keys and a loopback server and exercises replacement, replay, invalid responses and restart.

## Format and fallback

The UTF-8 envelope is capped at 512 KiB. It contains a compact JSON string `payload` and an unpadded base64url Ed25519 `signature`. Sign the UTF-8 bytes of `openadminos-local-model-catalog-v1\n` followed by the exact payload string. The payload contains `schema: 1`, `version`, `publishedAt` and `expiresAt` in Unix milliseconds, and the complete `models` array. The desktop validates nested fields, ranges, unique references and runtime destinations. An identical signed payload is a successful repeat check.

The last accepted envelope is stored by atomic rename in the profile. A failed refresh preserves the valid copy. An expired or unverifiable cache falls back to the bundle. A verified expired version still prevents rollback. Deleting the user profile also deletes its version history. The signature authenticates catalog metadata. Ollama and LM Studio handle model file transfer and integrity.
