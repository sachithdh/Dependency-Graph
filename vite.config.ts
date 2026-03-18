import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-ignore – JS plugin, no type declarations needed
import { runtimeTrackerPlugin } from './runtime-tracker/vite-plugin-runtime-tracker.js';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    runtimeTrackerPlugin({
      enabled: true,
      srcDir: 'src',
      port: 7723,
    }),
  ],
});
