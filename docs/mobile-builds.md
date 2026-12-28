# Mobile builds — Android & iOS

The Capacitor shell lives in `web/` (`android/`, `ios/`,
`capacitor.config.ts`, appId `dev.starapp.star`). Always build against the
target API first:

```bash
cd web
cp .env.capacitor.example .env.capacitor   # then set VITE_API_BASE
npm run build:cap                          # vite build + cap sync
```

`build:cap` fails if `VITE_API_BASE` is unset — there is no silent
default. Production value: `https://api.<DOMAIN>/api/v1`; local dev:
`http://<dev-host>:8002/api/v1` (debug builds allow cleartext; release
does not — see `android/app/src/debug/AndroidManifest.xml`).

## Android

### Signing (release)

Release signing is wired in `web/android/app/build.gradle` but **off until
you provide credentials** — unsigned release builds still compile for
sideloading/testing but cannot go to Play.

1. Generate a keystore (keep it safe — losing it means you can never
   update the app under the same listing):

   ```bash
   keytool -genkeypair -v -keystore star-release.jks \
     -keyalg RSA -keysize 2048 -validity 10000 -alias star
   ```

2. Either:
   - copy `web/android/keystore.properties.example` →
     `web/android/keystore.properties` and fill it in, **or**
   - export `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`,
     `ANDROID_KEYSTORE_KEY_ALIAS`, `ANDROID_KEYSTORE_KEY_PASSWORD`.

   `keystore.properties`, `*.jks`, `*.keystore` are gitignored — never
   commit them.

3. Build:

   ```bash
   cd web/android
   ./gradlew bundleRelease assembleRelease
   ```

   Outputs: `app/build/outputs/bundle/release/app-release.aab` (Play
   upload) and `app/build/outputs/apk/release/app-release.apk` (sideload).

### Play Store listing (when ready)

- App name: STAR; package `dev.starapp.star`
- Content rating questionnaire, data-safety form (declare: email, name,
  health-adjacent clinical logs — be precise, Play reviews this)
- Screenshots from a real device; feature graphic 1024×500
- Requires a Play Console account ($25 one-time) — owner decision.

## iOS

Steps (no account created by automation — owner action required):

1. **Apple Developer Program** membership ($99/yr) — owner enrolls at
   developer.apple.com. Bundle ID `dev.starapp.star` is already set in the
   Xcode project.
2. Open `web/ios/App/App.xcworkspace` in Xcode (not `.xcodeproj`).
3. Signing & Capabilities → Team → select the developer account;
   Xcode manages the provisioning profile automatically.
4. Archive: Product → Archive → Distribute App → App Store Connect.
5. App Store Connect: create the app listing, complete metadata
   (privacy nutrition labels — same data declarations as Android),
   screenshots for 6.7" and 5.5" iPhone, submit for review.

First build on a physical iPhone also needs the device registered to the
team (Xcode does this automatically when the phone is plugged in).

## Icons & splash

`web/public/app-icon.png` is the source asset. Current state: the
Capacitor projects ship the default generated icons. To apply the real
icon to both platforms:

```bash
cd web
npx capacitor-assets generate --assetPath public/app-icon.png --android --ios
```

(or drop the PNG into `android/app/src/main/res/mipmap-*/` and
'the AppIcon set in Assets.xcassets manually). Splash screens follow the
same source file via the same tool (`--splashBackgroundColor` to match
the app theme).
