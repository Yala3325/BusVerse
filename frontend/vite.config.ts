import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

/**
 * Serves Vercel Function routes (/api/live/*, /api/health) inside `npm run dev`
 * using the exact same TypeScript handlers deployed on Vercel.
 */
function busverseLocalServerlessPlugin(): Plugin {
  const routeMap: Record<string, string> = {
    '/api/health': '/api/health.ts',
    '/api/live/vehicles': '/api/live/vehicles.ts',
    '/api/live/trip-updates': '/api/live/trip-updates.ts',
    '/api/live/vehicle-info': '/api/live/vehicle-info.ts',
    '/api/live/status': '/api/live/status.ts',
  };

  return {
    name: 'busverse-local-serverless',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url ?? '/';
        const parsed = new URL(rawUrl, 'http://localhost:5173');
        const modulePath = routeMap[parsed.pathname];
        if (!modulePath || req.method !== 'GET') {
          next();
          return;
        }
        try {
          const mod = (await server.ssrLoadModule(modulePath)) as {
            GET: (request: Request) => Promise<Response>;
          };
          const webReq = new Request(parsed.toString(), { method: 'GET' });
          const webResp = await mod.GET(webReq);
          res.statusCode = webResp.status;
          webResp.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          const bodyText = await webResp.text();
          res.end(bodyText);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Local API error' }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [
    busverseLocalServerlessPlugin(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false, // Uses public/manifest.webmanifest directly.
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webp,ico,webmanifest}'],
        globIgnores: ['**/data/timetable/**'],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        navigateFallbackDenylist: [/^\/api\//, /^\/health$/, /^\/ready$/],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks: {
          maplibre: ['maplibre-gl'],
          three: ['three', '@react-three/fiber', '@react-three/drei'],
          motion: ['framer-motion'],
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api/v1': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/health': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/ready': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
});
