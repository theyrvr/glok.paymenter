// Creates (if missing) and prepares the native project of one platform: `node scripts/native.mjs android|ios`.
// The android/ and ios/ folders are generated, not kept in git: CI makes them fresh on every build, and this script
// is the only place where they differ from Capacitor's template. Running it twice changes nothing.
//
// Firebase config comes from the environment (CI secrets) or from native/ (git-ignored, for a local build):
//   GOOGLE_SERVICES_JSON / native/google-services.json            (Android)
//   GOOGLE_SERVICE_INFO_PLIST / native/GoogleService-Info.plist   (iOS)
// Either the file content itself or its base64.
import { execSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const platform = process.argv[2]
if (!['android', 'ios'].includes(platform)) { console.error('Use: node scripts/native.mjs android|ios'); process.exit(1) }
const run = (cmd) => execSync(cmd, { cwd: root, stdio: 'inherit' })
const at = (...p) => join(root, ...p)
const BRAND = '#D8135C'

/** A secret as given: raw text, or base64 of it */
function secret(envName, file) {
  const v = process.env[envName]?.trim()
  if (v) return v.startsWith('{') || v.startsWith('<') ? v : Buffer.from(v, 'base64').toString('utf8')
  return existsSync(at('native', file)) ? readFileSync(at('native', file), 'utf8') : null
}

/** Inserts `text` once, before the first match of `before` (or at the end) */
function ensure(file, marker, text, before) {
  let s = readFileSync(file, 'utf8')
  if (s.includes(marker)) return
  if (before) {
    const i = s.search(before)
    if (i < 0) throw new Error(`${file}: não achei onde inserir ${marker}`)
    s = s.slice(0, i) + text + s.slice(i)
  } else s += text
  writeFileSync(file, s)
}

if (!existsSync(at(platform))) run(`npx cap add ${platform}`)
// app icon and splash from assets/ (icon-only, icon-foreground, icon-background, splash, splash-dark)
run(`npx capacitor-assets generate --${platform} --iconBackgroundColor '#ff3d7f' --iconBackgroundColorDark '#ff3d7f' --splashBackgroundColor '#0c0b0d' --splashBackgroundColorDark '#0c0b0d'`)

if (platform === 'android') {
  const json = secret('GOOGLE_SERVICES_JSON', 'google-services.json')
  if (json) writeFileSync(at('android/app/google-services.json'), json)
  else console.warn('⚠ sem google-services.json: o app abre, mas não recebe notificações')

  // the small icon in the status bar: the S of the symbol, white on transparent (Android tints it)
  const drawable = at('android/app/src/main/res/drawable')
  mkdirSync(drawable, { recursive: true })
  writeFileSync(join(drawable, 'ic_stat_suypay.xml'), `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="48" android:viewportHeight="48">
  <group android:translateX="14.08" android:translateY="11.6" android:scaleX="0.62" android:scaleY="0.62">
    <path android:pathData="M30,5H13.5A7.5,7.5 0,0 0,13.5 20H18.5A7.5,7.5 0,0 1,18.5 35H2" android:strokeColor="#FFFFFFFF" android:strokeWidth="10" android:fillColor="#00000000"/>
  </group>
</vector>
`)
  // version from CI (the run number always grows; Play refuses a code it already has)
  const gradle = at('android/app/build.gradle')
  let g = readFileSync(gradle, 'utf8')
  if (process.env.APP_VERSION_CODE) g = g.replace(/versionCode \d+/, `versionCode ${Number(process.env.APP_VERSION_CODE)}`)
  if (process.env.APP_VERSION_NAME) g = g.replace(/versionName "[^"]*"/, `versionName "${process.env.APP_VERSION_NAME.replace(/[^\w.-]/g, '')}"`)
  // EdgeToEdge (MainActivity below) comes from androidx.activity, which the app otherwise only gets through other libraries
  if (!g.includes('androidx.activity:activity:')) g = g.replace(/dependencies \{/, 'dependencies {\n    implementation "androidx.activity:activity:$androidxActivityVersion"')
  writeFileSync(gradle, g)

  const values = at('android/app/src/main/res/values')
  mkdirSync(values, { recursive: true })
  // suypay_bg is the panel's --bg (design/tokens.css) in the phone's theme, like the panel itself inside the app
  const colors = (bg) => `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <color name="suypay_brand">${BRAND}</color>\n  <color name="suypay_icon">#FFFF3D7F</color>\n  <color name="suypay_bg">${bg}</color>\n</resources>\n`
  writeFileSync(join(values, 'suypay_colors.xml'), colors('#FFF7F4F2'))
  const night = at('android/app/src/main/res/values-night')
  mkdirSync(night, { recursive: true })
  writeFileSync(join(night, 'suypay_colors.xml'), colors('#FF0C0B0D'))

  // The launcher icon, drawn here instead of capacitor-assets' PNG pair: its adaptive XML insets the background by
  // 16.7%, so the launcher mask showed a black ring around the pink. Solid pink layer + the S as a vector (same
  // geometry as the 48-unit logo, scaled to the 108dp canvas), and a monochrome layer for Android 13 themed icons.
  const S = (color) => `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
  <group android:translateX="31.68" android:translateY="26.1" android:scaleX="1.395" android:scaleY="1.395">
    <path android:pathData="M30,5H13.5A7.5,7.5 0,0 0,13.5 20H18.5A7.5,7.5 0,0 1,18.5 35H2" android:strokeColor="${color}" android:strokeWidth="10" android:fillColor="#00000000"/>
  </group>
</vector>
`
  writeFileSync(join(drawable, 'ic_launcher_s.xml'), S('#FF1A0510'))
  // The splash mark is the panel's loading mark (Boot in App.tsx, index.html): the 40dp tile with the S, alone in the
  // middle of the screen. The splash icon is drawn on a 240dp canvas, so a 40dp tile in its center sits exactly where
  // the panel draws its own, and the hand-off from the phone's splash to the panel doesn't move or change anything.
  // No icon background: that was a pink circle around a pink square ("um quadrado e a logo").
  const k = 40 / 48
  writeFileSync(join(drawable, 'ic_splash_s.xml'), `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="240dp" android:height="240dp" android:viewportWidth="240" android:viewportHeight="240">
  <path android:pathData="M109.6,100h20.8a9.6,9.6 0,0 1,9.6 9.6v20.8a9.6,9.6 0,0 1,-9.6 9.6h-20.8a9.6,9.6 0,0 1,-9.6 -9.6v-20.8a9.6,9.6 0,0 1,9.6 -9.6z" android:fillColor="#FFFF3D7F"/>
  <group android:translateX="${(100 + 14.08 * k).toFixed(3)}" android:translateY="${(100 + 11.6 * k).toFixed(3)}" android:scaleX="${(0.62 * k).toFixed(4)}" android:scaleY="${(0.62 * k).toFixed(4)}">
    <path android:pathData="M30,5H13.5A7.5,7.5 0,0 0,13.5 20H18.5A7.5,7.5 0,0 1,18.5 35H2" android:strokeColor="#FF1A0510" android:strokeWidth="10" android:fillColor="#00000000"/>
  </group>
</vector>
`)
  writeFileSync(join(drawable, 'ic_launcher_s_mono.xml'), S('#FFFFFFFF'))
  const anydpi = at('android/app/src/main/res/mipmap-anydpi-v26')
  mkdirSync(anydpi, { recursive: true })
  const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/suypay_icon" />
    <foreground android:drawable="@drawable/ic_launcher_s" />
    <monochrome android:drawable="@drawable/ic_launcher_s_mono" />
</adaptive-icon>
`
  writeFileSync(join(anydpi, 'ic_launcher.xml'), adaptive)
  writeFileSync(join(anydpi, 'ic_launcher_round.xml'), adaptive)

  // The launch theme, whole: the splash is the phone's background color with the loading mark, on every Android
  // version (Theme.SplashScreen draws it the same way below 12). Capacitor's template also put the splash PNG as the
  // window background, which Android stretches to the screen: a second, deformed mark under the first.
  const styles = join(values, 'styles.xml')
  const launch = `<style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@color/suypay_bg</item>
        <item name="windowSplashScreenBackground">@color/suypay_bg</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/ic_splash_s</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
        <item name="android:windowActionBar">false</item>
        <item name="android:windowNoTitle">true</item>
    </style>`
  const st = readFileSync(styles, 'utf8')
  if (!/<style name="AppTheme.NoActionBarLaunch"[\s\S]*?<\/style>/.test(st)) throw new Error('styles.xml: não achei AppTheme.NoActionBarLaunch')
  // No title bar, ever. Capacitor's template gives the application theme (AppTheme) an action bar with the app's name;
  // any window that falls back to it (the activity before its own theme is set, a system dialog of the app) showed
  // a "SuyPay" bar on top of the panel. The panel draws its own top bar.
  const noBar = `<style name="AppTheme" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowActionBar">false</item>
        <item name="android:windowNoTitle">true</item>
        <item name="android:windowBackground">@color/suypay_bg</item>
    </style>
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowActionBar">false</item>
        <item name="android:windowNoTitle">true</item>
        <item name="android:background">@null</item>
    </style>`
  writeFileSync(styles, st.replace(/<style name="AppTheme.NoActionBarLaunch"[\s\S]*?<\/style>/, launch).replace(/\s*<style name="AppTheme.NoActionBar" parent[\s\S]*?<\/style>/, '').replace(/<style name="AppTheme" [\s\S]*?<\/style>/, noBar))
  // the sale sound (sounds/venda.mp3): a raw resource, the only place a notification channel can take a sound from
  const raw = at('android/app/src/main/res/raw')
  mkdirSync(raw, { recursive: true })
  copyFileSync(at('sounds/venda.mp3'), join(raw, 'suypay_venda.mp3'))

  // Edge to edge on every Android version, not only 15+ (where the system forces it): the panel's own background is
  // under the status bar and pads itself (SystemBars in capacitor.config.ts), so the bar always matches the theme.
  // The "vendas" channel is made here, not by the panel: a channel's sound can never change after it exists, and the
  // panel (always the newest) runs inside older builds that don't have the sound. The panel only drops the old
  // "sales" channel once this one exists (lib/native.ts).
  const activity = at('android/app/src/main/java/com/suypay/app/MainActivity.java')
  if (!readFileSync(activity, 'utf8').includes('vendas_teste')) writeFileSync(activity, `package com.suypay.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // No title bar of any kind: the window's own (Android draws one with the app's name when the window is made
        // under a theme that allows it) and AppCompat's. Both sat over the panel's top bar, leaving only "SuyPay".
        supportRequestWindowFeature(android.view.Window.FEATURE_NO_TITLE);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        hideTitleBars();
        keyboardOnce();
        salesChannel("vendas", "Vendas", "Vendas aprovadas e assinaturas novas", NotificationManager.IMPORTANCE_HIGH);
        salesChannel("vendas_teste", "Vendas de teste", "Vendas do modo de teste, com o mesmo som das reais", NotificationManager.IMPORTANCE_DEFAULT);
    }

    @Override
    public void onResume() {
        super.onResume();
        hideTitleBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideTitleBars();
    }

    private void hideTitleBars() {
        if (getSupportActionBar() != null) getSupportActionBar().hide();
        android.app.ActionBar platform = getActionBar();
        if (platform != null) platform.hide();
    }

    // SystemBars (Capacitor) already lifts the whole window by the keyboard's height; newer WebViews lifted the page
    // a second time from the same keyboard inset, leaving an empty band between a dialog and the keyboard. The WebView
    // gets the insets without the keyboard, so it is lifted once.
    private void keyboardOnce() {
        View parent = (View) getBridge().getWebView().getParent();
        if (parent == null) return;
        ViewCompat.setOnApplyWindowInsetsListener(parent, (v, insets) ->
            new WindowInsetsCompat.Builder(insets).setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE).build());
    }

    // a sale's sound: "vendas" for real money, "vendas_teste" for the test mode (silenced apart in the phone)
    private void salesChannel(String id, String name, String description, int importance) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(id) != null) return;
        NotificationChannel c = new NotificationChannel(id, name, importance);
        c.setDescription(description);
        Uri sound = Uri.parse(ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + getPackageName() + "/raw/suypay_venda");
        c.setSound(sound, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        c.enableVibration(true);
        c.enableLights(true);
        c.setLightColor(0xFFD8135C);
        c.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(c);
    }
}
`)
  const manifest = at('android/app/src/main/AndroidManifest.xml')
  ensure(manifest, 'default_notification_icon', `
        <!-- SuyPay: sale notifications (FCM) -->
        <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/ic_stat_suypay" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_color" android:resource="@color/suypay_brand" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="vendas" />
        <meta-data android:name="firebase_analytics_collection_enabled" android:value="false" />
    `, /<\/application>/)
  ensure(manifest, 'POST_NOTIFICATIONS', `    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n`, /<\/manifest>/)
  // the GitHub sign-in happens in Chrome and comes back here (com.suypay.app://auth, see server/routes/auth.ts)
  ensure(manifest, 'android:scheme="com.suypay.app"', `
            <!-- SuyPay: back from the sign-in in the browser -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.suypay.app" android:host="auth" />
            </intent-filter>
        `, /<\/activity>/)
}

if (platform === 'ios') {
  const app = at('ios/App/App')
  const plist = secret('GOOGLE_SERVICE_INFO_PLIST', 'GoogleService-Info.plist')
  if (plist) writeFileSync(join(app, 'GoogleService-Info.plist'), plist)
  else console.warn('⚠ sem GoogleService-Info.plist: o app abre, mas não recebe notificações')

  // the push token reaches the Firebase plugin (capacitor-firebase/messaging README, iOS)
  const delegate = join(app, 'AppDelegate.swift')
  ensure(delegate, 'capacitorDidRegisterForRemoteNotifications', `
    // SuyPay: the APNs token goes to the Firebase plugin, which trades it for the FCM token the server sends to
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any], fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
        NotificationCenter.default.post(name: Notification.Name.init("didReceiveRemoteNotification"), object: completionHandler, userInfo: userInfo)
    }

`, /\n}\s*$/)

  // remote notifications as a background mode
  const info = join(app, 'Info.plist')
  ensure(info, 'remote-notification', `\t<key>UIBackgroundModes</key>\n\t<array>\n\t\t<string>remote-notification</string>\n\t</array>\n`, /<\/dict>\s*<\/plist>\s*$/)
  // back from the sign-in in Safari: com.suypay.app://auth (server/routes/auth.ts)
  ensure(info, '<string>com.suypay.app</string>\n\t\t\t</array>', `\t<key>CFBundleURLTypes</key>\n\t<array>\n\t\t<dict>\n\t\t\t<key>CFBundleURLName</key>\n\t\t\t<string>com.suypay.app.auth</string>\n\t\t\t<key>CFBundleURLSchemes</key>\n\t\t\t<array>\n\t\t\t\t<string>com.suypay.app</string>\n\t\t\t</array>\n\t\t</dict>\n\t</array>\n`, /<\/dict>\s*<\/plist>\s*$/)

  // push entitlement + the plist as a bundle resource, in the Xcode project
  const entitlements = join(app, 'App.entitlements')
  const apsEnv = process.env.IOS_APS_ENVIRONMENT || 'production'
  writeFileSync(entitlements, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>aps-environment</key>
\t<string>${apsEnv}</string>
</dict>
</plist>
`)
  const { default: xcode } = await import('xcode')
  const pbx = at('ios/App/App.xcodeproj/project.pbxproj')
  const project = xcode.project(pbx)
  project.parseSync()
  const group = project.findPBXGroupKey({ name: 'App' }) ?? project.findPBXGroupKey({ path: 'App' })
  if (plist && !project.hasFile('GoogleService-Info.plist')) project.addResourceFile('GoogleService-Info.plist', {}, group)
  const configs = project.pbxXCBuildConfigurationSection()
  for (const key of Object.keys(configs)) {
    const bs = configs[key]?.buildSettings
    if (bs && bs.PRODUCT_BUNDLE_IDENTIFIER) bs.CODE_SIGN_ENTITLEMENTS = 'App/App.entitlements'
  }
  writeFileSync(pbx, project.writeSync())
}

console.log(`✓ ${platform} pronto`)
