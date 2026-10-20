// Creates (if missing) and prepares the native project of one platform: `node scripts/native.mjs android|ios`.
// The android/ and ios/ folders are generated, not kept in git: CI makes them fresh on every build, and this script
// is the only place where they differ from Capacitor's template. Running it twice changes nothing.
//
// Firebase config comes from the environment (CI secrets) or from native/ (git-ignored, for a local build):
//   GOOGLE_SERVICES_JSON / native/google-services.json            (Android)
//   GOOGLE_SERVICE_INFO_PLIST / native/GoogleService-Info.plist   (iOS)
// Either the file content itself or its base64.
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
  writeFileSync(join(values, 'suypay_colors.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <color name="suypay_brand">${BRAND}</color>\n  <color name="suypay_icon">#FFFF3D7F</color>\n  <color name="suypay_bg">#FF0C0B0D</color>\n</resources>\n`)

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
  // the splash icon carries its own pink: some phones skip windowSplashScreenIconBackgroundColor, and the dark S
  // alone vanished into the dark splash ("logo escura")
  writeFileSync(join(drawable, 'ic_splash_s.xml'), S('#FF1A0510').replace('>\n  <group', '>\n  <path android:pathData="M0,0h108v108h-108z" android:fillColor="#FFFF3D7F"/>\n  <group'))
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

  // Android 12+ draws its own splash before the app's: dark like the app, the icon on its pink circle (it used the
  // system default background, white or grey, before the dark splash of the app took over)
  const styles = join(values, 'styles.xml')
  ensure(styles, 'windowSplashScreenBackground', `
        <item name="windowSplashScreenBackground">@color/suypay_bg</item>
        <item name="windowSplashScreenIconBackgroundColor">@color/suypay_icon</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/ic_splash_s</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
    `, /<\/style>\s*<\/resources>/)
  // edge to edge on every Android version, not only 15+ (where the system forces it): the panel's own background is
  // under the status bar and pads itself (SystemBars in capacitor.config.ts), so the bar always matches the theme
  const activity = at('android/app/src/main/java/com/suypay/app/MainActivity.java')
  if (!readFileSync(activity, 'utf8').includes('EdgeToEdge')) writeFileSync(activity, `package com.suypay.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        EdgeToEdge.enable(this);
        super.onCreate(savedInstanceState);
    }
}
`)
  const manifest = at('android/app/src/main/AndroidManifest.xml')
  ensure(manifest, 'default_notification_icon', `
        <!-- SuyPay: sale notifications (FCM) -->
        <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/ic_stat_suypay" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_color" android:resource="@color/suypay_brand" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="sales" />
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
