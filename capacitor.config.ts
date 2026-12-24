import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.scholasync.threadlens',
  appName: 'ThreadLens',
  webDir: 'dist',
  plugins: {
    NativePurchases: { autoFinishTransactions: false },
  },
  // No server.url: Android always loads the Vite bundle packaged in the APK/AAB.
  server: {
    androidScheme: 'https',
    hostname: 'localhost',
  },
};

export default config;
