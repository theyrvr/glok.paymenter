import type { CapacitorConfig } from '@capacitor/cli'

/**
 * The SuyPay app opens the panel itself (dash.suypay.com): the same screens, always up to date, with no store
 * release for each change. What only an app can do is native: sale notifications (Firebase Cloud Messaging on
 * Android and iOS), the Android back button and the splash. Without internet it shows www/index.html.
 *
 * SUYPAY_DASH_URL changes the address (a preview, or http://10.0.2.2:5173/app in the Android emulator).
 */
const url = process.env.SUYPAY_DASH_URL || 'https://dash.suypay.com'

const config: CapacitorConfig = {
  appId: 'com.suypay.app',
  appName: 'SuyPay',
  webDir: 'www',
  backgroundColor: '#0c0b0d',
  server: {
    url,
    cleartext: url.startsWith('http://'),
    // everything of SuyPay stays inside the app, and so does the GitHub sign-in that comes back to it
    allowNavigation: ['*.suypay.com', 'suypay.com', 'github.com', '*.github.com'],
    errorPath: 'index.html',
  },
  android: { allowMixedContent: false, captureInput: true },
  ios: { contentInset: 'never', limitsNavigationsToAppBoundDomains: false, scheme: 'SuyPay' },
  // two Firebase packages under the same SwiftPM identity otherwise (capacitor-firebase#959)
  experimental: { ios: { spm: { packageOptions: { '@capacitor-firebase/messaging': { symlink: true } } } } },
  plugins: {
    SplashScreen: { launchShowDuration: 900, launchAutoHide: true, backgroundColor: '#0c0b0d', showSpinner: false, androidScaleType: 'CENTER_INSIDE', splashFullScreen: false, splashImmersive: false },
    StatusBar: { overlaysWebView: false, style: 'DARK', backgroundColor: '#0c0b0d' },
    // a sale arriving with the app open also shows as a banner (iOS); the panel shows its own toast too
    FirebaseMessaging: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
}

export default config
