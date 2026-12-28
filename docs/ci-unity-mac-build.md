# Automated Unity WebGL + Mac `.dmg` Builds

The workflow [`.github/workflows/build-webgl-mac.yml`](../.github/workflows/build-webgl-mac.yml) (**Build Unity WebGL & Mac DMG**) runs on `self-hosted` runners and triggers automatically on `v*` version tags or on manual dispatch from the GitHub **Actions** tab.

## What It Builds

1. **`build-unity-webgl`**
   - Runs the Unity Editor installed on the Mac runner, in the version named in `unity/ProjectSettings/ProjectVersion.txt`, with `Bm.Match.EditorTools.WebBuild.Run`. No Unity login is needed in the repository's secrets.
   - Keeps `unity/Library` in `~/Library/Caches/bm-unity-library` between runs, so only the first run is slow.
   - Uploads **`unity-webgl`** and passes the files to the Mac job.
   - Stops with an error if Unity is missing or fails. The older match in `match-web/` is packed only when `rebuild_unity` is unchecked.

2. **`build-mac-dmg` (`macos-latest`)**
   - Embeds the freshly built Unity WebGL files into `match-web/`.
   - Runs `npm ci` and `npm run prepare:app` (fonts, flags, Three.js bundle, Tailwind CSS).
   - Builds a **Universal** (`arm64` + `x64`) macOS `.app` bundle by default via `electron-builder` (or `arm64` / `x64` when selected via manual dispatch).
   - Ad-hoc signs the `.app` (`codesign --force --deep --sign -`), packs a compressed `.dmg` with an `/Applications` drag-install shortcut, verifies `match-web/` is bundled inside `app.asar`, runs the Electron self-check (`SMOKE_TEST=1`), and uploads **`macos-dmg-universal`**.

3. **`release` (on `v*` tags or when `create_release` is checked)**
   - Publishes both the `.dmg` and `unity-webgl.zip` to a GitHub Release.

---

## One-Time Setup

On the Mac runner, install the Unity version from `ProjectVersion.txt` in Unity Hub with **Web Build Support**, and sign in there once. Publishing a release also needs the GitHub command line tool: `brew install gh`.

---

## Opening the Unnotarized `.dmg` on macOS

Because the `.dmg` is ad-hoc signed without a paid Apple Developer ID certificate:
1. Open `Unity-Spark-GM-Mac-Universal.dmg` and drag the app to **Applications**.
2. On first launch, either **Right-click → Open**, or if macOS blocks it, open **System Settings → Privacy & Security** and click **Open Anyway**.
