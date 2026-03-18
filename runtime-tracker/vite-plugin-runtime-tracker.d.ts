export {};

declare module './runtime-tracker/vite-plugin-runtime-tracker.js' {
  interface RuntimeTrackerOptions {
    enabled?: boolean;
    srcDir?: string;
    port?: number;
  }
  export function runtimeTrackerPlugin(options?: RuntimeTrackerOptions): import('vite').Plugin;
}
