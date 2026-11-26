import type { CapacitorConfig } from '@capacitor/cli'

/**
 * The Sarah app opens the panel itself (dash.sarah.rest): the same screens, always up to date, with no store
 * release for each change. What only an app can do is native: sale notifications (Firebase Cloud Messaging on
 * Android and iOS), the Android back button and the splash. Without internet it shows www/index.html.
 *
 * Only the panel opens inside the app. The site, the docs, payment pages and the GitHub sign-in open in the phone's
 * browser (Chrome on Android): the panel opens them in a browser tab (lib/native.ts), and any other address outside
 * allowNavigation is handed to the system by Capacitor itself. Sign-in comes back through com.suypay.app://auth.
 *
 * SUYPAY_DASH_URL changes the address (a preview, or http://10.0.2.2:5173/app in the Android emulator).
 */
const url = process.env.SUYPAY_DASH_URL || 'https://dash.sarah.rest'
const host = new URL(url).hostname
/** api.<domain> next to dash.<domain>: the panel calls it, and the sign-in hand-off loads from it */
const api = host.startsWith('dash.') ? host.replace(/^dash\./, 'api.') : host

const config: CapacitorConfig = {
  appId: 'com.suypay.app',
  appName: 'Sarah',
  webDir: 'www',
  backgroundColor: '#0c0b0d',
  // the panel knows it is inside the app before any script of it runs (index.html): no landing, no site chrome
  appendUserAgent: 'SarahApp SuyPayApp',
  server: {
    url,
    cleartext: url.startsWith('http://'),
    allowNavigation: [...new Set([host, api])],
    errorPath: 'index.html',
  },
  android: { allowMixedContent: false, captureInput: true },
  // The visible name is Sarah; the custom scheme is an installed-app contract and must remain unchanged.
  ios: { contentInset: 'never', limitsNavigationsToAppBoundDomains: false, scheme: 'SuyPay' },
  // two Firebase packages under the same SwiftPM identity otherwise (capacitor-firebase#959)
  experimental: { ios: { spm: { packageOptions: { '@capacitor-firebase/messaging': { symlink: true } } } } },
  plugins: {
    // stays until the panel has drawn its first screen (lib/native.ts → hideSplash), at most 6 s
    SplashScreen: { launchShowDuration: 6000, launchAutoHide: true, launchFadeOutDuration: 200, backgroundColor: '#0c0b0d', showSpinner: false, androidScaleType: 'CENTER_INSIDE', splashFullScreen: false, splashImmersive: false },
    // Android 15+ always draws the panel under the status and navigation bars (edge to edge): the panel pads itself
    // with env(safe-area-inset-*) (index.html has viewport-fit=cover) and colors the icons by theme (lib/native.ts)
    SystemBars: { insetsHandling: 'css', initialViewportFitValueHint: 'cover', style: 'DARK' },
    // a sale arriving with the app open also shows as a banner (iOS); the panel shows its own toast too
    FirebaseMessaging: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
}

export default config
