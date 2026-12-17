# Releasing YEX

YEX uses GitHub Actions to build release artifacts for both desktop and mobile.

## What a release contains

- **Windows**: NSIS installer built from the Tauri desktop app
- **iOS**: unsigned IPA for sideloading with a signer such as SideStore or AltStore

The desktop app and iOS companion currently have independent version numbers. The git tag names the GitHub Release itself.

## Publish a release

1. Make sure `main` is green and `CHANGELOG.md` is updated.
2. Create and push a tag:

   ```bash
   git tag v0.1.0
   git push origin v0.1.0
   ```

3. The `Release` workflow builds:
   - the Windows installer on `windows-latest`;
   - the unsigned iOS IPA on `macos-latest`;
   - a GitHub Release containing both artifacts.

4. Review the generated release notes and edit them if needed.

## Local desktop release build

On a Windows development machine:

```powershell
npm ci
npm run app:build -- --no-install
```

The installer is written under `target/release/bundle/nsis/`.

## Local iOS release build

On macOS with Xcode:

```bash
bash ios/scripts/build-ipa.sh
```

The unsigned IPA is written as `ios/YEX-<version>-unsigned.ipa`.

## Before publishing

- Confirm no secrets, databases, tokens, or private user data were committed.
- Confirm the MIT license and copyright year/name are correct.
- Review `PRIVACY.md` and `SECURITY.md` if data handling changed.
- Test installation from the produced artifacts, not only from a development build.
