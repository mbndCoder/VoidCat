import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  const isEitaaBuild = process.env.VITE_PLATFORM === 'eitaa';
  return {
    plugins: [
      ...(isEitaaBuild
        ? [
            {
              name: 'eitaa-sdk-inject',
              transformIndexHtml(html: string) {
                // Eitaa requires loading eitaa-web-app.js directly from Eitaa's official domain
                // before any other script in <head> (only injected in VITE_PLATFORM=eitaa builds).
                return html.replace(
                  '<head>',
                  '<head>\n    <script src="https://developer.eitaa.com/eitaa-web-app.js"></script>'
                );
              },
            },
          ]
        : []),
      react(),
      tailwindcss(),
      VitePWA({
        // autoUpdate + skipWaiting + onNeedReload no-op installs updates immediately so returning
        // users ALWAYS get the newest build on next open/reload without ever mid-session reloading.
        registerType: 'autoUpdate',
        includeAssets: [
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'cat/voidcat_idle.png',
          'cat/voidcat_thinking.png',
          'cat/voidcat_offline.png',
          'cat/voidcat_hibernation.png',
          'cat/voidcat_empty_box.png',
          'cat/voidcat_resting.png',
          'cat/voidcat_overtime.png',
          'cat/voidcat_urge.png',
          'cat/voidcat_shredder.png',
          'cat/voidcat_stargazer.png',
          'cat/voidcat_coach.png',
          'cat/voidcat_coach_talk.png',
          'cat/voidcat_privacy_lock.png',
          'cat/voidcat_pencil_btn.png',
          'cat/voidcat_capture.png',
          'cat/voidcat_battery_check.png',
          'cat/voidcat_icon_transparent.png',
          'cat/voidcat_icon_192.png',
        ],
        manifest: {
          id: '/',
          name: 'VoidCat',
          short_name: 'VoidCat',
          description:
            'Turns scattered tasks into one clear step at a time. AI drives the core flow, with a simple manual offline queue.',
          theme_color: '#0D0C0B',
          background_color: '#0D0C0B',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          ignoreURLParametersMatching: [/^v$/, /^eitaa$/, /^utm_/, /^fbclid$/],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          importScripts: ['/sw-notify.js'],
          navigateFallbackDenylist: [/^\/api\//],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : {
              ignored: ['**/launch-film/**', '**/docs/**', '**/.hyperframes/**'],
            },
    },
    build: {
      outDir: isEitaaBuild ? 'dist-eitaa' : 'dist',
      chunkSizeWarningLimit: 700,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('react') || id.includes('scheduler')) return 'vendor-react';
              if (id.includes('dexie')) return 'vendor-dexie';
              if (id.includes('lucide-react')) return 'vendor-icons';
            }
            if (id.includes('/src/locales/') && id.endsWith('.json')) {
              return 'locales-data';
            }
          },
        },
      },
    },
  };
});
