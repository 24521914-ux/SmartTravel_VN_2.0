import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { legacyCssLayerPlugin } from './build/legacy-css-layer';

function gatewayTargetFromPublish(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed)) return trimmed.replace(/\/+$/, '');
  const match = /^(?:(\[[^\]]+\]|[^:]+):)?(\d+)$/.exec(trimmed);
  if (!match) return undefined;
  const rawHost = match[1] || '127.0.0.1';
  const host = rawHost === '0.0.0.0' || rawHost === '::' || rawHost === '[::]' ? '127.0.0.1' : rawHost;
  return `http://${host}:${match[2]}`;
}

export default defineConfig(({ mode }) => {
  const frontendDir = fileURLToPath(new URL('.', import.meta.url));
  const repoRootDir = resolve(frontendDir, '..');
  const frontendEnv = loadEnv(mode, frontendDir, '');
  const rootEnv = loadEnv(mode, repoRootDir, ['P02_GATEWAY_TARGET', 'GATEWAY_PUBLISH']);
  const target = (
    process.env.P02_GATEWAY_TARGET ||
    frontendEnv.P02_GATEWAY_TARGET ||
    rootEnv.P02_GATEWAY_TARGET ||
    process.env.P00_STUB_TARGET ||
    gatewayTargetFromPublish(process.env.GATEWAY_PUBLISH || rootEnv.GATEWAY_PUBLISH) ||
    'http://127.0.0.1:58080'
  ).replace(/\/+$/, '');

  const apiProxy = {
    '/api': {
      target,
      changeOrigin: true,
      configure(proxy: any) {
        proxy.on('error', (_err: any, _req: any, res: any) => {
          if (res && 'writeHead' in res && !res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(
              JSON.stringify({
                code: 'GATEWAY_UNAVAILABLE',
                message: `Unable to connect to API Gateway at ${target}. Ensure backend containers are running.`,
                traceId: 'vite-proxy',
                fieldErrors: [],
              }),
            );
          }
        });
      },
    },
  };

  return {
    plugins: [legacyCssLayerPlugin(), tailwindcss(), react()],
    resolve: {
      alias: {
        '@': resolve(frontendDir, 'src'),
      },
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      // The application uses the real integration Gateway. P00 fixtures are opt-in.
      proxy: apiProxy,
    },
    preview: {
      host: '127.0.0.1',
      port: 5179,
      strictPort: true,
      proxy: apiProxy,
    },
  };
});
