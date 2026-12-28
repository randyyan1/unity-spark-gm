# Automated Unity WebGL + Mac `.dmg` Builds

The workflow [`.github/workflows/build-webgl-mac.yml`](../.github/workflows/build-webgl-mac.yml) (**Build Unity WebGL & Mac DMG**) runs automatically on every push to `main` (excluding docs-only commits), on `v*` version tags, and on manual dispatch from the GitHub **Actions** tab.

## What It Builds

1. **`build-unity-webgl` (`ubuntu-latest`)**
   - Uses [`game-ci/unity-builder@v6`](https://game.ci/docs/github/builder/) with the official `unityci/editor` image matching `unity/ProjectSettings/ProjectVersion.txt` (`6000.7.1f1` WebGL).
   - Runs `Bm.Match.EditorTools.WebBuild.Run` (`unity/Assets/Editor/WebBuild.cs`) to produce `unity/Build/web/`.
   - Caches `unity/Library` and `~/.cache/unity3d/bee` across runs.
   - Uploads **`unity-webgl`** (`unity-webgl.zip`) as a downloadable workflow artifact and passes the raw `match-web/` files to the macOS job.
   - *Graceful fallback:* If Unity license secrets haven't been added to the repo yet (or `rebuild_unity` is unchecked during manual dispatch), it logs a warning and packages the committed `match-web/` folder so your Mac `.dmg` still builds immediately.

2. **`build-mac-dmg` (`macos-latest`)**
   - Embeds the freshly built Unity WebGL files into `match-web/`.
   - Runs `npm ci` and `npm run prepare:app` (fonts, flags, Three.js bundle, Tailwind CSS).
   - Builds a **Universal** (`arm64` + `x64`) macOS `.app` bundle by default via `electron-builder` (or `arm64` / `x64` when selected via manual dispatch).
   - Ad-hoc signs the `.app` (`codesign --force --deep --sign -`), packs a compressed `.dmg` with an `/Applications` drag-install shortcut, verifies `match-web/` is bundled inside `app.asar`, runs the Electron self-check (`SMOKE_TEST=1`), and uploads **`macos-dmg-universal`**.

3. **`release` (on `v*` tags or when `create_release` is checked)**
   - Publishes both the `.dmg` and `unity-webgl.zip` to a GitHub Release.

---

## One-Time Setup: Unity License Secrets (for Headless Unity Builds)

Headless Unity builds on GitHub Actions require a Unity license stored in **GitHub → Settings → Secrets and variables → Actions → New repository secret**.

### Option A: Unity Personal (Free) License
1. Open **Unity Hub** on your computer and sign in to your Unity account.
2. Go to **Preferences (⚙️) → Licenses → Add → Get a free personal license** (if you don't already have one active).
3. Locate the generated `.ulf` license file on your machine:
   - **macOS:** `/Library/Application Support/Unity/Unity_lic.ulf`
   - **Windows:** `C:\ProgramData\Unity\Unity_lic.ulf`
   - **Linux:** `~/.local/share/unity3d/Unity/Unity_lic.ulf`
4. Add these three Actions repository secrets:
   - `UNITY_LICENSE` — the full XML contents of `Unity_lic.ulf`
   - `UNITY_EMAIL` — your Unity account email
   - `UNITY_PASSWORD` — your Unity account password *(note: if activation fails with shell escaping issues, avoid special characters in the password)*

### Option B: Unity Plus / Pro Serial Key
Add these three Actions repository secrets:
- `UNITY_SERIAL` — your serial key (`XX-XXXX-XXXX-XXXX-XXXX-XXXX`)
- `UNITY_EMAIL` — your Unity account email
- `UNITY_PASSWORD` — your Unity account password

---

## Opening the Unnotarized `.dmg` on macOS

Because the `.dmg` is ad-hoc signed without a paid Apple Developer ID certificate:
1. Open `Unity-Spark-GM-Mac-Universal.dmg` and drag the app to **Applications**.
2. On first launch, either **Right-click → Open**, or if macOS blocks it, open **System Settings → Privacy & Security** and click **Open Anyway**.
