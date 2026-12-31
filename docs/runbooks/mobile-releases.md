---
type: runbook
description: Read when building a development client, shipping to TestFlight, or publishing an OTA update.
version: 4.0.0
---

# iOS test builds and OTA updates

For error reporting configuration, see
[mobile Sentry](sentry.md). New builds need the Sentry environment
values there; OTA updates also need their source maps uploaded.

Run these commands from `apps/mobile`. Foundry has three builds: Development,
Preview and Production. TestFlight testers get the `production` build; there
is no TestFlight preview app. `preview-internal` is the ad hoc Preview build
for registered devices, on the EAS `preview` environment and update channel.
The `development` profile is a Metro development client; it does not provide
the same automatic update flow.

The EAS profile name does not determine the backend environment. As verified
on 2026-09-29, the EAS `preview` environment points to the live Convex deployment `fine-akita-444`,
also used by the production web app. Check the target before deploying backend
changes.

## Production Convex first

Preview and production builds both call production Convex, so deploy any Convex
change a release needs before the release ships. These scripts run
`node scripts/convex-drift.mjs --target HEAD` first and stop when this checkout has
Convex commits that production lacks: `pnpm production:ios:build:local`,
`pnpm mobile:update:<channel>`, and the CI `preview-internal` build in
[CI builds](#ci-builds). Development builds use the dev deployment and skip
it. It checks commits only, so commit Convex edits before building.

When production lags `main`, run **Actions → Deploy → Run workflow** on `main`.
Wait for it to finish and retry. Append `-- --allow-convex-drift` to a local build only when the
missing commits are known not to matter to the app; the CI build's equivalent is
the `allow_convex_drift` input. OTA updates have no override
on purpose; an `--upload-only` source-map retry publishes no JavaScript and skips
the check. The check needs `gh auth login`; see
[deploy](deploy.md#production-convex-drift) for how it finds the deployed commit. A
raw `eas build` skips it, so run `pnpm convex:drift --target HEAD` from the
repository root before one.

### Store hotfixes that change shared code

Convex imports `packages/core`, so the production drift check covers it even
when a [hotfix branch](../standards/releases.md#hotfix-branch) leaves `convex/`
untouched. Even after the same fix ships from `main`, the check can block the
OTA if a file the hotfix changed differs from the deployed version. The
workflow runs this check before the runtime fingerprint check. Only the
fingerprint check accepts `force`.

Compare the files changed by the reported commit with the deployed revision.
Keep the fix mobile-only if possible. Otherwise, align the shared files with
production and rerun `pnpm convex:drift --target HEAD` from the repository root.
Avoid merging all of `main` to clear drift. Native changes can alter the runtime
fingerprint, so the installed store build would never receive the update.

## Install variants

Each EAS profile builds its own app, so all three install side by side on one
device. `app.config.ts` picks the identity from `APP_VARIANT`, which
`eas.json` sets per profile:

| Variant | Profiles | Bundle ID / package | Home screen | Scheme | Distribution |
|---|---|---|---|---|---|
| Production | `production` | `com.appelent.foundry` | Foundry | `foundry` | App Store |
| Preview | `preview-internal` | `com.appelent.foundry.preview` | Foundry Preview | `foundry-preview` | Ad hoc (registered devices), no TestFlight |
| Development | `development` | `com.appelent.foundry.dev` | Foundry Dev | `foundry-dev` | Internal dev client |

An unset `APP_VARIANT` means development, so local `expo run` builds never
replace the App Store install. Preview and development icons carry a coloured
PREVIEW / DEV band. `pnpm mobile:update:<channel>` derives `APP_VARIANT` from
the channel; a raw `eas update` must set it explicitly, or the update carries
the development scheme and bundle ID.

Each bundle ID needs its own App ID (with Sign in with Apple, grouped under
`com.appelent.foundry`) and Clerk registration: see
[social sign-in](social-sign-in.md#install-variants). Account deletion revokes
the Apple grant against the bundle ID of the build that asks.

Each phone App ID also needs the **HealthKit** capability (Apple Health
import, [ADR 0019](../adr/0019-opt-in-apple-health-imports.md)). Without it
the build fails in Xcode: "Provisioning Profile … does not support the
HealthKit capability". A `--non-interactive` or CI build with remote
credentials does not sync capabilities, so after adding one to the app run
one interactive build, or `eas credentials -p ios` › Build Credentials ›
set up all, per profile, signed in to Apple. EAS then enables the capability
on the App ID and regenerates the profile. The watch targets do not get it here (APP-1184).

## Build for TestFlight

TestFlight takes the `production` build. Only the owner starts one. From macOS
(zsh), in `apps/mobile`:

```sh
# Stops before building when production Convex lags; see "Production Convex first".
node ../../scripts/convex-drift.mjs --target HEAD &&
  EXPO_NO_DOTENV=1 pnpm exec eas build --platform ios --profile production --clear-cache --auto-submit
```

The environment setting prevents local `.env.local` values from entering the
release configuration. EAS supplies `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` and
`EXPO_PUBLIC_CONVEX_URL` from its `production` environment.

The first submission may ask for Apple credentials. After Apple processes the
build, install it through TestFlight.
`eas submission:view` does not reliably report whether the upload arrived. Check
App Store Connect instead with `asc builds list --app 6811609419 --limit 1` (the
Foundry app, `submit.production` in `apps/mobile/eas.json`).

The Preview variant is not on TestFlight: build `preview-internal` (ad hoc) in
[CI builds](#ci-builds) or locally, and install it on a registered device.
Allow about 30 minutes before re-submitting. Apple rejects a second upload of
the same build number, so an early retry fails as a duplicate. Native
compilation, signing, and submission are verified by that cloud build; local
TypeScript checks and bundle exports cannot verify them.

## Local iOS development on macOS

Use Xcode with an installed iOS simulator runtime and CocoaPods. Run from
`apps/mobile` with the development values in `.env.local`:

Clerk enables Sign in with Apple, so Expo's local build command requires a
development signing identity even when selecting a simulator. Add your Apple
Developer account under Xcode → Settings → Accounts and create an Apple
Development certificate through Manage Certificates before the first run.
Without one, build the ad-hoc simulator client described under
[Store screenshots](#store-screenshots).

```sh
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8   # pod install crashes without a UTF-8 locale
SENTRY_DISABLE_AUTO_UPLOAD=true pnpm devbuild:ios --device
```

The build and `expo prebuild` run `pod install`, which fails with a Ruby
`Encoding::CompatibilityError` when the terminal's locale is not UTF-8; the
export (or the same line in your shell profile) prevents it.

This compiles and installs the development client and starts Metro. JavaScript
changes then use Fast Refresh. Metro listens on `runMobile.port` from
`apps/mobile/package.json` (8090), the port `scripts/run-mobile.mjs` also uses;
pass `--port <port>` for another one. The build bakes that port in. With
`--no-bundler` the script installs without opening the app or starting Metro,
and prints the Metro command to run. A bare `--device` takes the one connected
iPhone; name a simulator, iPhone or iPad with `--device "<name|udid>"`. Without
`--device` it takes the first booted iPhone simulator, whatever its name (else
the first available one). `APP_VARIANT` defaults to `development`.

Agents build with `--build-only`, which installs nothing and boots no simulator.
They lease a simulator through T3's `device_open` and run
`node scripts/run-mobile.mjs up --device <command>`, which installs the new
build and opens it on its own Metro ([mobile run](../standards/mobile-run.md#dev-client)).

`devbuild:ios` (and `pnpm ios`) runs `scripts/devbuild-ios.mjs`, a copy of the
toolkit's [`devbuild-ios.mjs` template](../standards/mobile-baseline/templates/devbuild-ios.mjs);
change the template in developer-home, not this copy. It does not run plain
`expo run:ios`: since the watch target, `@expo/cli` picks the shortest build
folder (`Debug-watchsimulator`) and installs the watch app instead of the phone
app (APP-1305). The script runs prebuild, builds with `xcodebuild`, and hands the
phone app to `expo run:ios --binary`.

After native dependency or config-plugin changes, regenerate the ignored iOS
project first. Preserve any manual native changes before using `--clean`:

```sh
pnpm exec expo prebuild --platform ios --clean
```

Prebuild rewrites `apps/mobile/package.json` (the `ios`/`android` scripts and
its indentation). Restore it with `git checkout -- package.json`.

Expo Device Hub is the standard local simulator/emulator dashboard. Start Metro
with `pnpm start:dev-client` from `apps/mobile`, then open the Device Hub URL
printed in the terminal (`http://localhost:<port>/_expo/plugins/expo-device-hub`).
It registers automatically and uses Metro's selected port. Use host device tools when available, or this dashboard to
view and control local devices; Android requires the Android SDK's `emulator`
and `adb`. The workspace explicitly allows `node-datachannel`'s native install
script for Android streaming. Application device acceptance still follows the
[verification workflow](verification.md).

Keep durable native settings in `app.json`, `app.config.ts` (per-variant
identity) and config plugins; `ios/` and
`android/` remain generated and ignored. Disabling Sentry uploads is only for
local development without upload credentials; EAS preview builds use their
configured `SENTRY_AUTH_TOKEN` and upload source maps normally.

Simulator development does not need `eas build --local`.

## The Apple Watch app

The watch app is `apps/mobile/targets/watch/` (APP-1178, design
`designs/watch/watch_final.md`): SwiftUI, watchOS 11, linked into the Xcode
project by `@bacons/apple-targets` at prebuild, one per variant
(`<app id>.watchkitapp`, app group `group.<app id>`). `Shell/` is the UI and
system glue. The phone half is the local Expo module
`apps/mobile/modules/watch-connectivity/`, fed by
`src/features/watch/watch-pairing.ts`.

Its complications are a second target, `targets/watch-widgets/` (APP-1183,
`<app id>.watchkitapp.widgets`, the same app group). Both compile the
Foundation-only `targets/watch-core/`, which `plugins/with-watch-core.js` adds
at prebuild. The rest timer in the Smart Stack is no watch code: it is the
iPhone's Live Activity, whose `bannerSmall` slot expo-widgets draws there. The
watch app's `Info.plist` names that activity's Swift type, so a tap opens the
watch app.

- **A new build, never an OTA.** `targets/**` is in the runtime fingerprint
  (`fingerprint.config.js`), so a Swift change makes the next update a
  **store build due** instead of reaching builds without it.
- **Core tests on the Mac:** `pnpm --filter @foundry/mobile watch:test`
  (`swift test`; CI has no Xcode, so run them for every change to `watch-core/`).
- **Build numbers:** `plugins/with-extension-versions.js` copies the app's
  `CFBundleVersion` and `CFBundleShortVersionString` into the watch app, its
  complications and the Live Activity extension at build time (APP-464).
- **Key:** every variant pairs for real through `watch.pair` (APP-1180) once
  a watch with Foundry on it is paired with the phone; the key lives in the
  phone's SecureStore and the watch's Keychain, never in a log.
- **Production store submission** needs Apple Watch screenshots in App Store
  Connect: watchOS installs the watch app automatically on paired watches.
- **Credentials, once per variant, before the first CI or `--non-interactive`
  build with the watch.** Each variant has two more App IDs,
  `com.appelent.foundry{.dev,.preview,}.watchkitapp` and the same with
  `.widgets` behind it. Each needs the App Groups capability with
  `group.<app id>` and its own provisioning profile.
  Run one interactive build (`eas build -p ios --profile <profile>`) or
  `eas credentials` per profile so EAS registers them; the CI runner cannot
  answer those prompts. A development build on a real watch also needs the
  watch's UDID in the ad hoc profile (`eas device:create`).

The T3 device tools and `agent-device` drive iOS only, so the watch simulator
is driven with `simctl`. After `expo prebuild` (above), from `apps/mobile/ios`:

```sh
# Once: a watch paired with an iPhone simulator.
xcrun simctl create agent-foundry-watch "Apple Watch Series 12 (46mm)"
xcrun simctl pair <watch udid> <iphone udid>
xcrun simctl boot <watch udid>

# The watch app alone (seconds; no pods, no Metro):
xcodebuild -project FoundryDev.xcodeproj -target watch -configuration Debug \
  -sdk watchsimulator SYMROOT=$PWD/build-watch build
xcrun simctl install <watch udid> build-watch/Debug-watchsimulator/watch.app
xcrun simctl launch <watch udid> com.appelent.foundry.dev.watchkitapp
xcrun simctl io <watch udid> screenshot watch.png
```

- A full app build for the simulator uses `-destination 'generic/platform=iOS Simulator'`
  and no `-sdk`: `-sdk iphonesimulator` would force the embedded watch app
  onto the iOS SDK too. The app then carries `Watch/watch.app`.
- The build also leaves a standalone `Debug-watchsimulator/watch.app`, so the
  `development-simulator` profile sets `applicationArchivePath` to
  `*-iphonesimulator/*.app`; EAS's default `*simulator/*.app` would archive
  the watch app too and the e2e job could install it on the iPhone.
- Without the phone, a Debug watch build takes the context as a launch
  argument, base64 of the JSON the phone would send:
  `xcrun simctl launch <watch udid> com.appelent.foundry.dev.watchkitapp -FoundryWatchContext "$(base64 < context.json)"`.
  Release compiles this out.
- `xcrun simctl spawn <watch udid> log show --predicate 'eventMessage CONTAINS "[watch]"' --last 5m`
  shows whether the pairing came from the Keychain on launch (never the key).
- `-FoundryWatchFake YES` instead of a context runs a Debug build on sample data.
- **Complications on a face:** the simulator's face editor needs a hand on the
  screen. Without one, shut the watch down, write the complication into
  `data/Library/NanoTimeKit/CollectionStores/GlobalStores/LibraryFaces/Faces/*/face.json`
  of that simulator, and boot it. A slot of a Modular face
  (`com.apple.NTKInfographModularFaceBundle`; `center`, `bottom left`, …) takes
  `{ "type": 56, "app": W, "extension": W, "descriptor": { "containerBundleIdentifier": W, "extensionBundleIdentifier": W + ".widgets", "kind": "today" | "week" | "start" } }`
  with `W` the watch app's bundle ID.
- Delete the simulators you made when done (`xcrun simctl delete <udid>`).

## Build a TestFlight app locally

When the EAS cloud build allowance runs low, build the `production` profile on
this Mac. `eas build --local` does not use cloud builds; EAS still provides the
project, managed signing credentials, and non-secret environment variables.
Once, install `brew install fastlane` and run `infisical login`. Then, from
`apps/mobile`:

```sh
pnpm production:ios:build:local
```

[`scripts/eas-local-build.mjs`](../../scripts/eas-local-build.mjs) reads the
secret values that [`env.manifest.ts`](../../env.manifest.ts) routes to EAS
(currently `SENTRY_AUTH_TOKEN`) from Infisical and passes them only to the
build process, because EAS does not serve "Secret" variables to local builds.
Add any new secret EAS variable to the manifest, or local builds will lack it.
The script takes its profiles from `apps/mobile/eas.json`, sets
`EXPO_NO_DOTENV=1`, writes `dist/<profile>.ipa` (`.tar.gz` for a simulator
profile), and uploads it with `eas submit` when `eas.json` has a submit profile
of that name; other profiles only build. Append `-- --no-submit` to skip the upload.

If the credentials phase fails with "Distribution certificate … hasn't been
imported successfully", the Mac lacks Apple's current intermediate
certificate. Download `AppleWWDRCAG3.cer` from
<https://www.apple.com/certificateauthority/> and import it into the login
keychain (`security import AppleWWDRCAG3.cer -k ~/Library/Keychains/login.keychain-db`).

Local builds have no build cache and ignore the tool versions in `eas.json`,
so the installed Xcode and CocoaPods must suit the Expo SDK. Build numbers
still increment remotely, so the duplicate-upload rule above applies.

## CI builds

> **Android is paused (Eric, 18 Nov 2026).** Until the repository variable
> `ANDROID_ENABLED` is `true`, Mobile Build ignores `build:android`, and both
> Mobile Update workflows publish iOS only. Re-enable with
> `gh variable set ANDROID_ENABLED --body true` (developer-home
> `toolkit/standards/releases.md`, "Android pause").

`.github/workflows/mobile-build.yml` runs `eas build --local` on GitHub-hosted
runners (`macos-26` for iOS, Ubuntu for Android). This spends no EAS Build
credits. The repository is public, so runner minutes are free too.

| Trigger | Builds |
|---|---|
| PR label `build:ios` | iOS `development` profile when labelled, then on every push |
| PR label `build:android` | Android `development` profile (APK), same rules |
| Actions → Mobile Build → Run workflow | Chosen platform, branch and profile (`development` or `preview-internal`) |

Remove the label to stop rebuilding. Forked PRs never build.

A profile that talks to production Convex (`preview-internal`; the rule in
[Production Convex first](#production-convex-first), read from `eas.json`) first
runs the **Production Convex** job on Ubuntu:
`node scripts/eas-build-convex-guard.mjs --profile <profile>` fetches the
branch's full history and compares this commit with the last successful
`production` deployment. When production lacks Convex commits, or the check
cannot tell, the job fails with an error annotation and a step-summary line, and
the build job never starts. Deploy production and rerun, or tick
`allow_convex_drift` on the manual run to build anyway: the job then passes with
a warning that lists the missing commits. Development builds skip the check and
the history fetch. The calling jobs grant `deployments: read` for that job only;
the build job keeps `contents: read`. The `.ipa` or
`.apk` is a workflow artifact for 14 days, linked from the run summary. Nothing
is submitted to a store; TestFlight stays on the `production` flow in
[Build for TestFlight](#build-for-testflight).

The `PREVIEW_EXPO_TOKEN` repository secret (written by `pnpm env:apply preview --only github`) authenticates with EAS. It is needed for the
project, the profile's EAS environment variables and managed credentials. The
runner cannot answer signing prompts, so the iOS ad hoc credentials for the
profile's bundle ID must already exist on EAS, with your device registered
(`pnpm devbuild:ios:eas` once, or `eas credentials`). Install the unzipped
`.ipa` with `xcrun devicectl device install app --device <id> <file>.ipa` or
Apple Configurator. EAS variables with Secret visibility do not reach local
builds, and Sentry source-map upload is disabled in CI.

## Automatic OTA updates

The release standard (developer-home `toolkit/standards/releases.md`) ships the app's
JavaScript without anyone running a command:

| Channel | When | Workflow | Gates |
| --- | --- | --- | --- |
| `preview` | Every merge, after the production web and Convex deploy | `mobile-update.yml`, called by `deploy.yml` | Something under `apps/mobile`, `packages/core` or the lockfile changed since `ota-preview`; production Convex has the commit; per platform, an update or finished build on `preview` has this fingerprint |
| `production` | Daily, 06:23 UTC at the earliest (07:23 Amsterdam in winter), often [many hours later](#late-scheduled-runs) | `mobile-update-production.yml` | Per platform: publishes the newest commit that has been on that platform's `preview` for 24 hours; skips when nothing the app bundles changed since `ota-production-<platform>`; production Convex has the commit; an update or finished build on `production` has this fingerprint, otherwise the run reports **store build due** |

Both move their tags (`ota-preview`; `ota-production-ios` and
`ota-production-android`, per platform because each platform soaks and
publishes on its own) after publishing, and
both publish through `publish-update.mjs` with `--without-build`, since the
workflow already did the fingerprint check (`apps/mobile/scripts/channel-runtime.mjs`).
The production run uploads source maps with the `production` Environment's
Sentry token; preview updates publish without maps for now. Neither waits for a
person. A hotfix-branch publish (dispatch with `ref`), a forced production
publish (dispatch with `force`, for a fingerprint mismatch), and every store
build wait for Eric's decision card first.

Run **Mobile Update (production)** from the `main` branch, including for
hotfixes. The job checks the workflow ref. The `production` GitHub Environment
independently allows only the `main` branch for both mobile updates and web
deploys. It allows no tags and has no required reviewers or wait timer.
For a hotfix, keep **Use workflow from** on `main`. Enter `release/<version>`
in the `ref` input and the approved commit in `sha`.

The production publisher installs dependencies with a read-only token and
checkout credentials off. It never moves a tag. After it finishes, a separate
`tag (<platform>)` job without dependencies moves `ota-production-<platform>`
only when GitHub's record of the same run attempt shows every gate, the
publish and the receipt upload succeeded, and the preserved receipt names this
run, attempt, platform and tag and matches, commit and lease alike, the
selection record (`ota-selection-<platform>-<run>-<attempt>`) the publisher
preserved before the candidate's code ran. A daily commit must be on `main`; a hotfix
commit must equal the approved `sha` (any case). The job uses the receipt's
lease, so a cancelled or lost publisher still gets its tag, and a failed gate,
skipped publish, stale attempt or mismatch leaves the tag unchanged.

If Git rejects the production tag push or loses the reply, the tag job retries
twice with the same expected tag value. A concurrent change is protected.
If it still fails, or it refuses the receipt, **do not rerun the publish**. Immediately
[reconcile the publication](#recover-a-production-publication) because the
next daily run [can start at any time](#late-scheduled-runs).

"Soaked" means published to `preview` at least 24 hours ago. A commit whose
preview update was replaced by a fix less than 24 hours ago still ships; the
fix follows in a later daily run, once it has soaked too. To hold a bad commit
back, roll back the production update or publish the fix by hand after Eric's
card.

A Deploy run whose commit has a newer push run of `deploy.yml` (a slow run, or
a re-run of an old one) skips its preview update: the newer run publishes. A
docs, designs or root-Markdown push starts no Deploy run, so it never
supersedes the code before it; the newest code run, or a re-run of it, still
publishes. The check lists `deploy.yml`'s runs, so the `mobile-preview` caller
and the job need `actions: read` (APP-1912). A manual run of Mobile Update
(preview) publishes only `main`'s tip. The web deploys have their own stale-run
guards: see [Deploy](deploy.md).

Rollback: `pnpm exec eas update:rollback` (from `apps/mobile`) or republish the
previous group, then fix forward. A local build (`eas build --local`) is not
recorded on EAS; after installing one, run the matching workflow by hand with
`force` to seed the channel.

### Late scheduled runs

06:23 UTC is the earliest start of the daily production run, not a promise. In
November and December 2026 GitHub started it 1 to 21 hours late, and it can miss
a day. An update can therefore go live in the evening or at night. That is safe:
every gate is checked when the run starts, so a late run never ships a commit
that has soaked too briefly.

To check a daily update, do not look at a fixed time. Find the actual run under
**Actions → Mobile Update (production)**, filtered on the `schedule` event, or
with `gh run list --workflow mobile-update-production.yml --event schedule`.

### Hotfix-branch production updates

Cut a `release/<MAJOR>.<MINOR>.<PATCH>` branch from the store build's
`v<version>` tag only when production needs a JavaScript hotfix while `main`
has moved on natively, so an update from `main` no longer matches the store
build's runtime fingerprint. In every other case, ship the fix from `main`.
This runs outside the daily job, so it waits for Eric's yes on a decision card
first.

1. Check what is live in EAS for the store runtime on each enabled platform.
   If only the embedded build is live, start at the store tag. If an OTA is
   live, use its full commit SHA as the base, even after deleting the previous
   branch. Confirm the remote `ota-production-<platform>` tag matches that
   SHA for each live OTA. Stop if the live source is uncertain, the tag
   disagrees, or the platforms need different bases. A tag for another runtime
   cannot identify this runtime's live update.

   In a clean checkout, run `git switch -c release/1.0.0 v1.0.0` for version
   1.0.0. For a live iOS OTA, fetch the moving tag directly and compare
   `$live` with the full SHA from EAS (set `EAS_SHA` first). Stop on any
   failure. Skip this block for the embedded build.

   ```sh
   git fetch --no-tags origin refs/tags/ota-production-ios &&
     live=$(git rev-parse 'FETCH_HEAD^{commit}') &&
     test "$live" = "$EAS_SHA" &&
     git merge-base --is-ancestor v1.0.0 "$live" &&
     git merge --ff-only "$live"
   ```

   Commit the JavaScript fix. When starting from a live OTA, require
   `git merge-base --is-ancestor "$live" HEAD` and review `git diff "$live" HEAD`.
   Verify both fixes in the resulting tree. A later edit can undo an earlier
   fix even when ancestry passes. Push the branch to `origin` and obtain
   approval for this exact head. Recheck the live base before dispatch.
   If it changed, rebuild on the new base and get fresh approval.
2. The repository owner starts **Actions → Mobile Update (production) → Run workflow** from **`main`**
   (the workflow skips other branches), with `ref` set to `release/<version>`
   (for example `release/1.0.0`)
   and `sha` set to the exact 40-character commit SHA Eric approved on the
   decision card. Both inputs are required for hotfixes. A collaborator or a
   rerun cannot authorize one. Start a fresh run if needed.
3. The workflow rejects any `ref` that does not match
   `release/<MAJOR>.<MINOR>.<PATCH>`, any branch that does not exist on
   `origin` or does not descend from tag `v<version>` on `main`, and any head
   commit that does not match `sha`. For a valid branch, it skips
   the 24-hour preview soak and on-`main` checks, keeps the production Convex
   drift check (`scripts/convex-drift.mjs`) and the runtime fingerprint match
   (`apps/mobile/scripts/channel-runtime.mjs`, with `force` honoured as usual)
   using gate and publish scripts from `main`, keeps `EXPO_TOKEN` and
   `SENTRY_AUTH_TOKEN` out of checkout/`pnpm install` and `SENTRY_AUTH_TOKEN`
   out of `eas update`, and publishes the branch's head commit to `production`.
4. After publishing, the workflow preserves the receipt before uploading
   source maps, and the separate tag job moves `ota-production-<platform>` to
   the hotfix commit, even if the upload fails. The update is then live and
   the tag protects it. Do not republish. If the tag push
   still fails after retries, follow the tag recovery steps above right
   away: the next daily run can start at any time.
5. Check Sentry for the new release, delete the `release/<version>` branch from
   `origin`, and land the same fix on `main` so the next store build does not
   lose it. For a squash or cherry-pick, include `.github/landed-production-hotfix`
   in that same fix PR with the full published hotfix SHA as its only line.
   Daily updates skip divergent previews until the soaked commit contains
   that acknowledgement or descends from the published commit.

   If the fix landed on `main` by squash or cherry-pick before the published
   hotfix SHA was known, check that `main` still has the fix. Then add
   `.github/landed-production-hotfix` in a follow-up PR, with the full
   published SHA as its only line. That file is not bundled, so merging it
   alone does not publish a preview, and earlier previews still lack it.
   Daily promotion resumes on each platform once the next bundled change
   publishes to `preview` with the file in its tree and soaks for 24 hours.
   The other production gates still apply.

## Versioning

`expo.version` in `apps/mobile/app.json` is the one SemVer version for web and
mobile. Bump `MINOR` for each store build, `PATCH` for a hotfix store build;
OTA updates and web deploys keep the version. Build numbers stay with EAS
(`appVersionSource: remote`). Each store build's commit gets a `v<version>` tag.
The web reports `<version>+<short sha>` at `/version` and as the Sentry release
`foundry@<version>+<short sha>`.

## Publish OTA updates by hand

Only when the automatic flow above cannot, from the repository root, after
`infisical login`:

```sh
EXPO_NO_DOTENV=1 pnpm mobile:update:preview --platform ios --message "Describe the changes"
# Production by hand only after Eric's decision card:
EXPO_NO_DOTENV=1 pnpm mobile:update:production --platform ios --message "Describe the changes"
```

The scripts run `apps/mobile/scripts/publish-update.mjs` through `env:exec`,
which reads `SENTRY_AUTH_TOKEN` from Infisical and passes it only to the
publish command; it is never written to a file or printed. The wrapper sets
`APP_VARIANT` and `--environment` from the channel, refuses to publish when no
finished build on the channel has this checkout's runtime fingerprint
(`--without-build` overrides), and uploads the source maps of the exact `dist/`
it published. Production refuses to publish without the token; preview
publishes without maps and warns. After a failed upload, re-run with
`--upload-only` instead of publishing again.
`node apps/mobile/scripts/fingerprint.mjs` prints the local runtime per variant.

Publish JavaScript and asset changes this way after validation. The app checks
for updates on launch, downloads a compatible update in the background, and
uses it on a subsequent launch. To test delivery, open the app with a network
connection, allow the download to finish, then fully close and reopen it.
An already-running workout is not forcibly reloaded.

`app.json` uses the `fingerprint` runtime policy. Variants have different
native identities, so each gets its own fingerprint and needs its own build. Native dependencies, Expo SDK
upgrades, and native configuration changes can change the runtime fingerprint
and require a new TestFlight build. An OTA update cannot add native modules or
permissions to an existing binary. `apps/mobile/fingerprint.config.js` keeps
Expo's `balanced` preset and also ignores `package.json` scripts, so script edits
do not need a new build. Before publishing, compare against the target build with
`APP_VARIANT=preview pnpm exec eas fingerprint:compare --build-id <id>`. Publish from the same dependency lockfile
and EAS environment as the target build. Backend changes must be deployed to
the matching Convex environment separately; the `mobile:update:*` scripts refuse to
publish while production Convex lacks this checkout's Convex changes.

Keep `virtualStoreDirMaxLength: 60` in the root `pnpm-workspace.yaml`. Expo's
fingerprint includes dependency paths from native autolinking. pnpm otherwise
uses different directory lengths on Windows (60) and EAS macOS (120), causing
the build to fail with a local/EAS runtime-version mismatch even when every
package version matches. After changing pnpm layout settings, run
`pnpm install --frozen-lockfile` at the repository root before building or
publishing updates. Keep the fingerprint policy enabled.

## Store screenshots

`node scripts/store-screenshots.mjs --issue <ISSUE> --name foundry` writes the
App Store screenshots: six per device and language (iPhone 6.9" and iPad 13",
en-US and nl-NL) in `~/Developer/.screenshots/<ISSUE>/foundry/`, with a contact
sheet per device. The script is synced from developer-home like
`run-mobile.mjs`; the flow is `apps/mobile/.maestro/store-screenshots.yaml` and
its labels `store-screenshots.json`. It never uploads to App Store Connect.

The run needs a simulator dev client. Without an Apple Development signing
identity (an agent's usual case), `pnpm devbuild:ios` cannot make one, and an
unsigned build (`CODE_SIGNING_ALLOWED=NO`) shows a blank screen: the keychain
fails with "A required entitlement is not present", so Clerk cannot keep a
session. Build an ad-hoc signed simulator client instead, from `apps/mobile`:

```sh
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
pnpm exec expo prebuild --platform ios
cd ios
xcodebuild -workspace FoundryDev.xcworkspace -scheme FoundryDev -configuration Debug \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath <dir> \
  CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= PROVISIONING_PROFILE_SPECIFIER= build
```

Then pass it to the script with
`RUN_MOBILE_APP=<dir>/Build/Products/Debug-iphonesimulator/FoundryDev.app`.

On a worktree, build the shared package before `convex dev`, or it cannot
bundle: `pnpm --filter @foundry/core build`.

1. Point the dev client at a local or disposable dev Convex deployment, never
   production, with `convex dev` running (`CONVEX_AGENT_MODE=anonymous` for a
   local one). The dev Clerk user is the shared test user.
2. Fill that user with the demo data (it clears the user first and refuses a
   production deployment). `--user` is the shared test user's Clerk user ID:
   in the Clerk dashboard, open the development instance, then Users, then
   `test@test.com`, and copy its `user_...` ID.

   ```sh
   CONVEX_AGENT_MODE=anonymous node scripts/store-screenshots-seed.mjs --user user_...
   ```

   Run it again on the day of the shoot: every date is relative to now, so
   "today" is empty once the date has rolled over.
3. Run the script, one job at a time. It claims `store-<device>` simulators
   in Xcode's device set, outside Simlock's cap, starts its own Metro, signs in with the pre-filled form and
   reads only. `--devices ipad` and `--langs nl` narrow the run.
4. Open every PNG. The flow avoids Profile, sign-in, food search and food
   detail, which would show the test email or a third-party data credit.

The Nutrition tab exposes no accessibility tree to Maestro, so its steps tap
screen points.

## Local preflight

Run the applicable [project checks](verification.md), then Expo dependency
validation and a preview-environment bundle export from `apps/mobile`:

```sh
pnpm dlx expo-doctor
EXPO_NO_DOTENV=1 pnpm exec eas env:exec preview 'APP_VARIANT=preview pnpm exec expo export --platform ios --output-dir dist/ios-preflight' --non-interactive
```

Check the native runtime against the intended binary using the shared
[OTA runtime rules](../standards/mobile-distribution.md#updates).

## Recover a production publication

Use this when the `tag (<platform>)` job failed or did not run after a
successful `eas update`. Never rerun a publish, or rerun only the tag job, to
repair a tag or maps: a new attempt refuses the earlier attempt's receipt. The next daily run can
republish if the tag is stale. With Eric's approval, pause an enabled schedule
with `gh workflow disable mobile-update-production.yml`. Check for queued
and active runs too. Stop and reconcile any overlapping releases first.

Compare the latest production EAS group, platform, message, commit and time
with the GitHub candidate. Check the gates and successful EAS step in that
exact run attempt. Set `run`, `attempt` and `platform` from GitHub and `tag`
to `ota-production-ios` (or `ota-production-android` for Android). Download the receipt into a fresh directory.

```sh
dir=$(mktemp -d)
gh run download "$run" -n "ota-production-$platform-$run-$attempt" -D "$dir"
cat "$dir/publication.txt"
git ls-remote --refs origin "refs/tags/$tag"
```

The single line is `repository:run ID:attempt:production:platform:commit:tag:previous`.
Verify every field independently. Never execute it or treat it as approval.
A missing receipt does not prove publication failed. If the receipt or original
lease is unavailable, the gates are uncertain, or EAS disagrees, stop and
escalate to Eric. Never substitute today's tag for the original lease.

If the remote already matches the published commit, leave it. If it changed
since checkout, stop and reconcile the newer release. Otherwise get Eric's
approval for a tag-only repair. Set `commit` to the verified full SHA and
`previous` to the original tag SHA (empty only for a confirmed absent tag).

```sh
ref="refs/tags/$tag"
git push --force-with-lease="$ref:$previous" origin "$commit:$ref"
git ls-remote --refs origin "$ref"
```

Confirm the remote now matches before restoring a schedule you paused with
`gh workflow enable mobile-update-production.yml`. A failed artifact upload
skips maps even if the tag moved. Never rebuild a bundle to retry maps.
