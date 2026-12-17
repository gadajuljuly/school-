# ITASK native Android wrapper

This is a **separate** Android build from the Play Store TWA already
published (via PWABuilder). It wraps the exact same live site
(`https://gadajuljuly.github.io/school-/tasks.html`, unchanged) in a
Capacitor shell instead of a bare TWA, purely to get real native contact
access — the web Contact Picker API the site otherwise uses is unavailable
inside a TWA (no browser chrome to show its permission prompt).

Nothing here touches the site's own files (`tasks.html`, `tasks-sw.js`,
etc.) or the unrelated survey app at the repo root — this folder only
contains the native wrapper project, and `capacitor.config.json` points it
at the already-deployed live URL. Ship a fix to the site as usual; this
wrapper will pick it up automatically since it just loads that URL, no
rebuild needed for ordinary app changes. A rebuild here is only needed if
this wrapper project itself changes (e.g. a new native plugin).

## One-time setup (run these once)

```
cd android-app
npm install
npx cap add android
npx cap sync android
npx cap open android
```

The last command opens the generated `android-app/android` folder in
Android Studio.

## Building a signed release (each time you want to publish an update)

In Android Studio: **Build → Generate Signed Bundle / APK → Android App
Bundle**, then on the signing step choose **"choose existing..."** and
point it at the SAME `signing.keystore` file downloaded earlier from
PWABuilder (same package name `com.gadajuljuly.itask`, same key — this
makes Play Console treat it as a new version of the SAME already-published
app, not a new one, and keeps `assetlinks.json`'s fingerprint valid with no
changes needed there).

Upload the resulting `.aab` as a new release in Play Console, under the
same Internal testing track already set up.

## Contacts permission

`@capacitor-community/contacts`'s native contact picker (`pickContact()`)
does need `READ_CONTACTS` and `WRITE_CONTACTS` declared in
`AndroidManifest.xml` - without them, `pickContact()` rejects immediately
with "Missing the following permissions..." (confirmed at runtime; an
earlier version of this doc assumed the system picker intent didn't need
them, which turned out to be wrong). Add both as `<uses-permission>`
elements directly under the opening `<manifest ...>` tag, before
`<application>`:
```xml
<uses-permission android:name="android.permission.READ_CONTACTS" />
<uses-permission android:name="android.permission.WRITE_CONTACTS" />
```
Android still shows its own native runtime permission dialog the first
time the picker is used; no website-side change is needed for that part.

## Push notifications (one-time Firebase setup)

The Android WebView this app runs in has no Web Push API support at all, so
reminders/chat notifications use `@capacitor-firebase/messaging` (Firebase
Cloud Messaging) here instead - the website code already detects this and
switches channels automatically (see `capacitorPushAvailable` in
`tasks.html`). Not `@capacitor/push-notifications`: that plugin's
`register()` call is a documented, widely-reported source of silent hangs
on Android (its `registration`/`registrationError` events sometimes never
fire at all, with no native error) - reproduced here even with a correctly
configured Firebase project, verified `google-services.json`, and the
required Cloud APIs enabled. `@capacitor-firebase/messaging`'s `getToken()`
is a real Promise instead of an unreliable one-shot event pair. This needs
a one-time setup in the SAME Firebase project already used for phone-number
login:

1. **Register the Android app in Firebase**: Firebase Console → Project
   settings (gear icon) → your existing project → **Add app → Android**.
   Package name must be exactly `com.gadajuljuly.itask` (same as
   `applicationId` in `android-app/android/app/build.gradle`). Download the
   `google-services.json` file it generates.
2. Place that file at `android-app/android/app/google-services.json` (next
   to `build.gradle (:app)`).
3. **Apply the Google Services Gradle plugin** - this is the step that's
   easy to miss (`npx cap sync` does NOT add it automatically, even though
   it does add the project-level classpath for it): open `build.gradle
   (:app)` and add this as the very last line of the file:
   ```
   apply plugin: 'com.google.gms.google-services'
   ```
   Without this line, Firebase never actually initializes and
   `FirebaseMessaging` silently doesn't show up in
   `window.Capacitor.Plugins` at all - `npm install`/`npx cap sync` still
   report the plugin found, and the build still succeeds, so nothing
   about this failure is visible until you check that at runtime.
5. **Generate a service account key** for the server side: Firebase Console
   → Project settings → **Service accounts** tab → **Generate new private
   key**. This downloads a second JSON file - keep it private, it's not
   committed anywhere in this repo.
6. From that service account JSON, set three Supabase secrets (Supabase
   Dashboard → Edge Functions → Manage secrets, or `supabase secrets set`):
   - `FCM_PROJECT_ID` = the `project_id` field
   - `FCM_CLIENT_EMAIL` = the `client_email` field
   - `FCM_PRIVATE_KEY` = the `private_key` field (paste it exactly as-is,
     `\n` escapes included)
7. Run `supabase/sql/fcm_push_column.sql` once in the Supabase SQL Editor
   (adds the `fcm_token` column `push_subscriptions` needs alongside the
   existing Web Push columns).
8. Redeploy the three notification functions so they pick up the FCM
   sending code: `supabase functions deploy send-reminders`,
   `send-chat-notification --no-verify-jwt`, and
   `send-project-invite-notification --no-verify-jwt`.
9. `npm install` (picks up the `@capacitor-firebase/messaging` dependency),
   then `npx cap sync android`, then rebuild and publish a new signed
   release as above.

Notification tap-through (opening the right task/chat/invite from a
notification while the app was closed) is already wired up in `tasks.html`
via a `notificationActionPerformed` listener, matching what the service
worker does for the browser/TWA build.

## Status bar / navigation bar color

Android 15+ enforces edge-to-edge display and ignores the classic
`android:statusBarColor`/`android:navigationBarColor` theme attributes and
`Window.setStatusBarColor()`/`setNavigationBarColor()` calls entirely, even
with `android:windowOptOutEdgeToEdgeEnforcement="true"` set (tried first;
didn't work) - this isn't a bug in this project, it's a real platform
change with no way to opt back into the old behavior. The fix is
`@capawesome/capacitor-android-edge-to-edge-support`, configured in
`capacitor.config.json` under `plugins.EdgeToEdge` (`backgroundColor`,
`statusBarColor`, `navigationBarColor`, currently all `#35618f` to match
`tasks.html`'s `theme-color` meta tag). No native code needed -
`MainActivity.java` stays the default `BridgeActivity` subclass with no
overrides. After changing the color here, `npm install` + `npx cap sync
android` + rebuild.

## Voice commands

The microphone by the new-task field uses
`@capacitor-community/speech-recognition` (Android's own speech
recognizer, Hebrew `he-IL` / Arabic `ar-IL`). `npm install` + `npx cap sync
android` (both in `prepare-android.bat`) is all it needs - the plugin's own
manifest adds `RECORD_AUDIO` and the `RecognitionService` query, and Android
asks for the microphone permission the first time. Recognition works
offline once the language is downloaded on the phone (Settings → Google →
voice / "Offline speech recognition"). The text is turned into a command by
`src/app/14b-voice-commands.js`, offline; an on-device model plugin
(`ItaskAI`, `available()` + `generate({prompt})`) is used first when present.

### Gemini Nano (optional, version 21+)

`native-src-ai/ItaskAIPlugin.kt` is that model plugin: Gemini Nano
through Android AICore (ML Kit GenAI Prompt API,
`com.google.mlkit:genai-prompt`), on phones that have AICore and Android
12+ (e.g. recent Pixel / Galaxy flagships). It is Kotlin, so adding it
needs a few one-time project edits - `enable-gemini-nano.bat` (run after
`prepare-android.bat`) makes them: the Kotlin Gradle plugin, the ML Kit
dependency, a `tools:overrideLibrary` for its Android-12 minimum (the plugin
checks the version itself, so older phones keep working without it), and
`registerPlugin(ItaskAIPlugin.class)` in `MainActivity.java`. From then on
`prepare-android.bat` keeps the `.kt` file updated. The voice dialog shows
the model's state, downloads it once in the background, says which of the
two understood each command, and has an on/off switch.

## Sharing PDFs/files (reports, site logs, library files)

The Android System WebView this app runs in doesn't implement
`navigator.share()` at all - every share button (reports, site logs, library
file long-press) silently fell back to just saving the file locally with a
"share isn't available here" toast, since that's `tasks.html`'s own web
fallback for a browser with no Web Share API. Two native plugins fix this
here - `@capacitor/filesystem` (writes the generated blob to a real file the
OS can hand off) and `@capacitor/share` (hands that file to Android's native
share sheet) - the website code already detects them and switches to that
path automatically (see `capacitorShareAvailable` in `tasks.html`). This is a
**new native plugin**, so it needs `npm install` (picks up both packages),
then `npx cap sync android`, then rebuild and reinstall - a plain website
update alone won't add this.

## In-app update prompt (one-time native setup)

Ordinary website changes reach everyone on next launch with no Play
release, but native changes (notification channels, launcher icon, new
plugins) only arrive through Play, whose background auto-update can take a
day or more. `@capawesome/capacitor-app-update` closes that gap: `tasks.html`
(see `capacitorAppUpdateAvailable`) asks Play on every launch/resume whether
a newer version exists and, if so, opens Play's full-screen "update now"
flow inside the app. This is a **new native plugin**, so it needs
`npm install`, then `npx cap sync android`, then a rebuilt and published
release - only versions released *after* that one will be offered this way.
It only works for copies installed from Google Play (including test tracks),
not for builds installed straight from Android Studio.

## Alarm-clock task reminders (native plugin in `native-src/`)

A pushed FCM notification can only ring once, so per-task reminders ring
through a small local plugin instead: `tasks.html` (`syncNativeTaskAlarms`)
hands the plugin every active reminder, and it schedules them with
AlarmManager and rings through `TaskAlarmRingingService`, a short foreground
service that chimes a soft "ding-dong" (`native-src/res/raw/task_alarm_dingdong.wav`)
every 10 seconds on the alarm stream - so, like the phone's own alarm clock,
it's heard even on vibrate/silent - until "כבה" or "נודניק" (5 minutes) is
pressed. (The service re-arms itself every two minutes to stay within
Android's short-service limit, so the chiming carries on.) Pressing any side button (power, volume) while it rings
snoozes it for 5 minutes, like an alarm clock. "כבה" turns the reminder off and the page
then removes it from the task; marking the task done pauses its reminder
(un-marking it before its time brings it back). Reminders the app
has picked up are flagged `nativeAlarm`, and `send-reminders` stops also
pushing those to native devices.

The generated `android/` project isn't in git, so the sources live in
`android-app/native-src/` and are copied in:

1. Copy every `.java` file from `native-src/` into
   `android/app/src/main/java/com/gadajuljuly/itask/`.
2. Copy the `native-src/res/` folder over `android/app/src/main/res/`
   (the reminder chime and the widget's layouts/config).
3. In `MainActivity.java`, add `registerPlugin(ItaskAlarmPlugin.class);` as
   the first line of `onCreate`, before `super.onCreate(savedInstanceState);`.
4. Add the permissions and receivers from
   `native-src/AndroidManifest-additions.xml` to `AndroidManifest.xml`.
5. Rebuild and publish.

## "המשימות שלי" home-screen widget (same `native-src/` plugin)

A home-screen widget shaped like the app: project tabs on top (the current
project between its neighbours; tapping a side tab switches) and that
project's open tasks below, with the app's X status marks. Tapping a task
opens the app on that task (like tapping a notification), tapping the
current tab opens that project. The widget can't read Supabase itself:
`tasks.html` (`syncNativeWidget`) pushes the list to it whenever it changes,
so it shows what the app last saw. Its receiver and service are in
`native-src/AndroidManifest-additions.xml`.

## Before every Android build

Run `android-app\prepare-android.bat` (double-click it). It pulls the latest
code, runs `npm install` and `npx cap sync android`, and copies everything in
`native-src/` (Java sources and `res/`) into the local `android/` project.
Then raise `versionCode`/`versionName` in `build.gradle (:app)` and build.
The one-time edits from the sections above (`AndroidManifest.xml`,
`registerPlugin` in `MainActivity.java`) stay in place between builds.

## Calendar and share-to-task (`native-src/ItaskCalendarPlugin.java`, `ItaskAlarmPlugin.java`)

- **לוח שנה** (icon next to the date): `tasks.html` shows month / week / day / list
  views over the phone's own calendars through `ItaskCalendarPlugin`
  (Android `CalendarContract`, READ/WRITE_CALENDAR) - the same store the
  phone's calendar app uses, so Google, Samsung and Outlook (when the
  Outlook app's "Sync calendars" is on) events all appear, and events added
  or edited here sync out through their own account. Needs
  `registerPlugin(ItaskCalendarPlugin.class);` in `MainActivity.java`.
- **Share to ITASK**: an `ACTION_SEND` text/plain intent-filter on
  MainActivity puts ITASK in Android's share sheet; `ItaskAlarmPlugin`
  hands the text to the page (launch view "share"), which opens an
  add-task dialog with the text, a project and a date.

- **Opening files** (version 19+): `ItaskAlarmPlugin.openFile({path, mimeType})`
  opens a file the page wrote to the app's cache (Filesystem, directory
  CACHE) in the phone's own viewer for that type, through Capacitor's
  FileProvider (`${applicationId}.fileprovider`, already in the Capacitor
  template's manifest). Older app versions fall back to the share sheet.

Both need the manifest additions in `native-src/AndroidManifest-additions.xml`.

## Version 33: the camera tape (ARCore)

`native-src/ItaskMeasureActivity.java` - the toolbox's "מדידה" > "מטר במצלמה"
(src/app/14n-site-tools.js calls `ItaskAlarm.measureAR`). `prepare-android.bat`
adds, once:
- `implementation "com.google.ar:core:1.46.0"` in `android/app/build.gradle`;
- `minSdkVersion = 24` in `android/variables.gradle` (ARCore needs Android 7+);
- the activity and `<meta-data android:name="com.google.ar.core" android:value="optional" />`
  in AndroidManifest.xml (AR is optional: the app still installs on phones
  without ARCore - the page then says the phone doesn't support it), plus the
  CAMERA permission.

## Version 35: the floating task's machines (Lottie)

The floating task (`ItaskFloatReceiver`) is now pulled across the screen,
right to left in 8 seconds, by a construction machine - a Lottie animation
from `native-src/assets/lottie/` (loader, roller, excavator; a different one
each time). `prepare-android.bat` copies `native-src/assets` into
`android/app/src/main/assets` and adds `implementation "com.airbnb.android:lottie:6.6.0"`
to `android/app/build.gradle`, once.

## Floating notebook (version 39, `ItaskAlarmPlugin.setUpFloatingWindow`)

On Android 11+ the plugin's `load()` turns MainActivity's window
see-through (`Activity.setTranslucent(true)`, a transparent window format
and background, no dimming) and clears the bar color the edge-to-edge
plugin paints on the WebView's parent. The WebView keeps that plugin's
margins (status bar, navigation bar, keyboard), so the page's own area is
unchanged; around it the phone shows whatever is under the app - the home
screen. The page asks `ItaskAlarm.windowMode()` and, when `floating` is
true, adds `html.native-float`: a transparent page background and a deeper
shadow under the notebook. Older phones (or if the conversion is refused)
keep the opaque window and the usual desk-colored margins. No manifest or
MainActivity change needed - `prepare-android.bat` copies the plugin as
before.
