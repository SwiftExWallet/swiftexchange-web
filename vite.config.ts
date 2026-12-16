/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';

import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { type Plugin, defineConfig, loadEnv } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import removeConsole from 'vite-plugin-remove-console';

function pimlicoDevProxyPlugin(apiKey: string): Plugin {
  return {
    name: 'pimlico-dev-proxy',
    configureServer(server) {
      server.middlewares.use('/api/gasless/pimlico', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }
        if (!apiKey) {
          res.statusCode = 503;
          res.end(JSON.stringify({ error: 'PIMLICO_API_KEY not set in env' }));
          return;
        }
        const url = new URL(req.url || '', 'http://localhost');
        const chainId = url.searchParams.get('chainId');
        const chunks: Buffer[] = [];
        req.on('data', chunk => chunks.push(chunk));
        req.on('end', async () => {
          try {
            const upstream = await fetch(
              `https://api.pimlico.io/v2/${chainId}/rpc?apikey=${encodeURIComponent(apiKey)}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: Buffer.concat(chunks).toString('utf8'),
              }
            );
            const text = await upstream.text();
            res.statusCode = upstream.status;
            res.setHeader('Content-Type', 'application/json');
            res.end(text);
          } catch {
            res.statusCode = 502;
            res.end(JSON.stringify({ error: 'Failed to reach Pimlico' }));
          }
        });
      });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    define: {
      ...(process.env.VITEST ? {} : { global: 'globalThis' }),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      port: 8081,
      strictPort: true,
      proxy: {
        '/pnl': {
          target: 'https://folioapi.swiftexwallet.com',
          changeOrigin: true,
        },
        '/api-stellar-expert': {
          target: 'https://api.stellar.expert',
          changeOrigin: true,
          rewrite: path => path.replace(/^\/api-stellar-expert/, ''),
          headers: {
            Referer: 'https://stellar.expert',
            Origin: 'https://stellar.expert',
          },
        },
      },
    },
    preview: {
      port: 8081,
      proxy: {
        '/pnl': {
          target: 'https://folioapi.swiftexwallet.com',
          changeOrigin: true,
        },
        '/api-stellar-expert': {
          target: 'https://api.stellar.expert',
          changeOrigin: true,
          rewrite: path => path.replace(/^\/api-stellar-expert/, ''),
          headers: {
            Referer: 'https://stellar.expert',
            Origin: 'https://stellar.expert',
          },
        },
      },
    },

    plugins: [
      pimlicoDevProxyPlugin(env.PIMLICO_API_KEY || ''),
      react(),
      tailwindcss(),
      command === 'build' &&
        removeConsole({
          externalValue: ['Stop!', 'Self-XSS', 'intended for developers'],
        }),
      nodePolyfills({
        globals: { Buffer: true, global: true },
        protocolImports: true,
      }),
    ].filter(Boolean),

    optimizeDeps: {
      exclude: ['buffer', 'process', 'vm-browserify', 'node-stdlib-browser'],
      esbuildOptions: {
        target: 'esnext',
        define: {
          ...(process.env.VITEST ? {} : { global: 'globalThis' }),
        },
      },
    },

    build: {
      target: 'esnext',
      sourcemap: false,
      minify: 'esbuild',
      modulePreload: false,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 2000,

      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/react-router-dom/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/lightweight-charts')) {
              return 'vendor-charts';
            }
            if (id.includes('node_modules/lucide-react/')) {
              return 'vendor-icons';
            }
            if (
              id.includes('node_modules/ethers/') ||
              id.includes('node_modules/@stellar/') ||
              id.includes('node_modules/@walletconnect/') ||
              id.includes('node_modules/bignumber.js/')
            ) {
              return 'vendor-web3';
            }
          },
        },
        onwarn(warning, warn) {
          if (warning.code === 'EVAL') return;
          if (warning.code === 'THIS_IS_UNDEFINED') return;
          if (warning.code === 'INVALID_ANNOTATION') return;
          warn(warning);
        },
      },
    },

    esbuild: {
      legalComments: 'none',
      target: 'esnext',
    },

    test: {
      environment: 'jsdom',
      setupFiles: './src/test/setup.ts',
      globals: true,
      css: false,
      server: {
        deps: {
          inline: [
            'html-encoding-sniffer',
            '@exodus/bytes',
            'uint8array-extras',
            '@stellar/stellar-sdk',
          ],
          external: [],
        },
      },
      coverage: {
        provider: 'v8',
        reporter: ['text', 'html', 'lcov'],
        exclude: ['**/*.d.ts', '**/*.config.*', '**/node_modules/**', 'src/test/**'],
      },
    },
  };
});
