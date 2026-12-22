import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.tripilove.app',
  appName: 'Tripilove',
  webDir: 'dist/app/browser',
  backgroundColor: '#fcf8f1',
  // Dark status-bar icons: the app is light even when the phone is in dark mode.
  plugins: { SystemBars: { style: 'LIGHT', initialViewportFitValueHint: 'cover' } },
  // Plugin README: avoids a SwiftPM package identity collision. Not on Windows, where symlinks need admin rights
  // and nothing builds iOS; the macOS release job runs `cap sync` itself.
  experimental: { ios: { spm: { packageOptions: { '@capacitor-firebase/messaging': { symlink: process.platform !== 'win32' } } } } },
};

export default config;
