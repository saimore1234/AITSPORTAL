import type { ExpoConfig } from 'expo/config';

// APP_VARIANT=development lets the app talk to a plain http:// API on your PC (Android blocks cleartext traffic otherwise). Preview and production builds never do.
const dev = process.env.APP_VARIANT === 'development';

const config: ExpoConfig = {
  name: dev ? 'AITS Service (Dev)' : 'AITS Service',
  slug: 'aits-service',
  scheme: 'aits',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  ios: {
    supportsTablet: true,
    bundleIdentifier: dev ? 'com.aits.service.dev' : 'com.aits.service',
    infoPlist: {
      NSCameraUsageDescription: 'Take photographs of equipment and of work done, to attach to a service ticket.',
      NSPhotoLibraryUsageDescription: 'Choose photographs of equipment to attach to a service ticket.',
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: dev ? 'com.aits.service.dev' : 'com.aits.service',
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#FBFAF6' },
    permissions: ['CAMERA', 'POST_NOTIFICATIONS'],
  },
  web: { bundler: 'metro', output: 'single' },
  plugins: [
    'expo-router',
    'expo-secure-store',
    ['expo-splash-screen', { image: './assets/splash.png', imageWidth: 220, resizeMode: 'contain', backgroundColor: '#0B1F3A' }],
    ['expo-location', { locationWhenInUsePermission: 'Record where you check in and check out of a service visit.' }],
    ['expo-notifications', { icon: './assets/notification-icon.png', color: '#C8963E' }],
    ['expo-image-picker', { cameraPermission: 'Take photographs of equipment and of work done.', photosPermission: 'Choose photographs to attach to a service ticket.' }],
    ['expo-build-properties', { android: { usesCleartextTraffic: dev } }],
  ],
  experiments: { typedRoutes: false },
  extra: {
    // The API address comes from the environment, never from source. See .env.example.
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? '',
    defaultCompany: process.env.EXPO_PUBLIC_DEFAULT_COMPANY ?? '',
    eas: { projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID ?? undefined },
  },
};
export default config;
