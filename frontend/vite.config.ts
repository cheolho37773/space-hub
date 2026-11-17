import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { resolveLocalServer } from './config/proxy.ts';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'API_PROXY_TARGET');
  const localServer = resolveLocalServer(mode, env.API_PROXY_TARGET);

  return {
    plugins: [react()],
    // The browser uses a fixed relative /api path and needs no env values.
    envPrefix: [],
    server: localServer,
    preview: localServer,
  };
});
