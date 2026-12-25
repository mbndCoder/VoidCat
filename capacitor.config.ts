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
      iconColor: '#D97706',
      sound: undefined, // Strictly silent 12-18h standby ping
    },
  },
};

export default config;
