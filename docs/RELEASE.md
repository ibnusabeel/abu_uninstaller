# Publishing an update

The update checker reads `https://uninstaller.abuc0de.com/updates/latest.json`. Publish `web/updates/latest.json` at that exact HTTPS URL, with `web/` as the site root. The checker reads `version` and optional plain-text `release_notes` (displayed as text); the complete manifest must not exceed 64 KiB. The download action opens `https://uninstaller.abuc0de.com/`, not an executable from the manifest. This file is an initial 2.0.0 manifest, not evidence that anything has been deployed.

## Release procedure

1. Set the new stable numeric version consistently in `Cargo.toml`, `tauri.conf.json`, `src/install.rs` (`APP_VERSION`), `src/main.rs` (engine version), `src/cli.rs`, and displayed version labels in `ui/index.html`, `ui/install.html` and `web/index.html`. Check for any other version references and update the lockfile as appropriate.
2. Build and test the release; prepare the actual setup and portable binaries. Verify their versions, contents, and behavior. Use only verified release notes; do not imply that a feature is new or that an operation succeeded without evidence.
3. Publish the binaries and updated download page **before** updating the manifest. Confirm the public download links serve the intended artifacts and compare their hashes to the locally verified files. Keep the previous release available for rollback.
4. Update `web/updates/latest.json` with the new version and factual `release_notes`. The version must be exactly three non-negative decimal integer components `major.minor.patch`, with no leading zeroes except `0`, no `v` prefix, prerelease, or build metadata. The version must be greater than the installed version for an update to be offered. Additional fields are ignored by the checker.
5. Publish the manifest last, preferably by atomic replacement. Serve it as JSON over HTTPS with cache revalidation or a short cache lifetime; invalidate any CDN cache if needed. Fetch the public URL and verify the exact JSON, version and response after deployment; check again through the application with an older and an equal version. Check the download page and artifacts once more. If any check fails, restore the prior manifest and investigate; already notified users may still have seen the newer version.

The local static server can serve the manifest as JSON for development: `node web/serve.js`, then request `http://127.0.0.1:8080/updates/latest.json`. This does not deploy or test the production HTTPS endpoint.
