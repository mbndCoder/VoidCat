// Phase 2 Native Mobile Scaffold (Capacitor Android/iOS + Dynamic Widget Bridge)
// Build via: npm run build && npx cap sync
const config = {
  appId: 'app.voidcat.client',
  appName: 'VoidCat',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_voidcat',
      iconColor: '#E59A46',
      sound: undefined, // Strictly silent 12-18h standby ping
    },
    SplashScreen: {
      launchShowDuration: 350,
      launchAutoHide: true,
      launchFadeOutDuration: 220,
      backgroundColor: '#0D0C0B',
      showSpinner: false,
    },
  },
};

export default config;
