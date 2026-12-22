import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.tripilove.app',
  appName: 'Tripilove',
  webDir: 'dist/app/browser',
  // Plugin README: avoids a SwiftPM package identity collision. Not on Windows, where symlinks need admin rights
  // and nothing builds iOS; the macOS release job runs `cap sync` itself.
  experimental: { ios: { spm: { packageOptions: { '@capacitor-firebase/messaging': { symlink: process.platform !== 'win32' } } } } },
};

export default config;
