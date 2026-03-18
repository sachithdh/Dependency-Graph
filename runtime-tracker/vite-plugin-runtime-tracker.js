import * as fs from 'fs';
import * as path from 'path';
import { parse } from '@babel/parser';
import traversePkg from '@babel/traverse';
import MagicString from 'magic-string';

const traverse = traversePkg.default || traversePkg;

/**
 * Vite Plugin: Runtime Tracker
 * ─────────────────────────────────────────────────────────────────────────
 * Instruments React component functions to call window.__RT__.enterComponent()
 * at entry and window.__RT__.exitComponent() at exit (via try/finally).
 *
 * Also intercepts:
 *  - import() dynamic calls → emit 'dynamic-import' edge
 *  - React Router route changes via history/window patching (injected via HTML)
 */

export function runtimeTrackerPlugin(options = {}) {
  const {
    /** Set to false to completely disable instrumentation */
    enabled = true,
    /** Only instrument files under this relative directory (default: src) */
    srcDir = 'src',
    /** Port of the runtime server */
    port = 7723,
  } = options;

  if (!enabled) {
    return { name: 'vite-plugin-runtime-tracker-disabled' };
  }

  const trackerClientPath = path.resolve(
    path.dirname(new URL(import.meta.url).pathname),
    'tracker-client.js'
  );

  let trackerCode;
  try {
    trackerCode = fs.readFileSync(trackerClientPath, 'utf-8');
  } catch (e) {
    console.warn('[RuntimeTracker] tracker-client.js not found at', trackerClientPath);
    trackerCode = '';
  }

  // Replace PORT placeholder in tracker client
  trackerCode = trackerCode.replace(/__TRACKER_PORT__/g, String(port));

  return {
    name: 'vite-plugin-runtime-tracker',
    enforce: 'pre',

    // ── 1. Inject tracker + route-watcher into index.html ──────────────
    transformIndexHtml(html) {
      return [
        {
          tag: 'script',
          attrs: { type: 'module' },
          children: trackerCode,
          injectTo: 'head-prepend',
        },
      ];
    },

    // ── 2. Instrument source files ──────────────────────────────────────
    transform(code, id) {
      // Only instrument user source files
      const normalizedSrc = path.resolve(process.cwd(), srcDir);
      if (!id.startsWith(normalizedSrc)) return null;
      if (id.includes('node_modules')) return null;
      if (!/\.[jt]sx?$/.test(id)) return null;

      // Avoid double-injection
      if (code.includes('__RT__.enterComponent(')) return null;

      const filename = path.relative(process.cwd(), id).replace(/\\/g, '/');
      const s = new MagicString(code);
      let changed = false;

      let ast;
      try {
        ast = parse(code, {
          sourceType: 'module',
          strictMode: false,
          plugins: ['typescript', 'jsx', 'decorators-legacy', 'classProperties'],
        });
      } catch {
        return null;
      }

      traverse(ast, {
        Function(pathObj) {
          let name = null;

          // Named function: function MyComponent() { ... }
          if (pathObj.node.id?.name?.match(/^[A-Z]/)) {
            name = pathObj.node.id.name;
          }
          // Arrow / function expression assigned to uppercase variable
          else if (
            pathObj.parent.type === 'VariableDeclarator' &&
            pathObj.parent.id?.name?.match(/^[A-Z]/)
          ) {
            name = pathObj.parent.id.name;
          }
          // export default function() { ... }
          else if (pathObj.parent.type === 'ExportDefaultDeclaration') {
            name = path.basename(id, path.extname(id));
            if (name.toLowerCase() === 'index') {
              name = path.basename(path.dirname(id));
            }
          }

          if (!name) return;

          // Must return JSX to be a React component
          let returnsJSX = false;
          pathObj.traverse({
            JSXElement() { returnsJSX = true; },
            JSXFragment() { returnsJSX = true; },
          });

          if (!returnsJSX) return;
          if (pathObj.node.body?.type !== 'BlockStatement') return;

          // ── Inject try/finally around the body ────────────────────────
          // We rewrite:
          //   function Foo() { <body> }
          // Into:
          //   function Foo() {
          //     if (window.__RT__) window.__RT__.enterComponent(file, name);
          //     try { <body> } finally {
          //       if (window.__RT__) window.__RT__.exitComponent(file, name);
          //     }
          //   }

          const body = pathObj.node.body;
          const bodyStart = body.start + 1; // position after opening `{`
          const bodyEnd   = body.end - 1;   // position before closing `}`

          const fileStr = JSON.stringify(filename);
          const nameStr = JSON.stringify(name);

          const enterSnippet = `\n  /* RT */ if(typeof window!=='undefined'&&window.__RT__)window.__RT__.enterComponent(${fileStr},${nameStr});\n  try {`;
          const exitSnippet  = `\n  } finally { if(typeof window!=='undefined'&&window.__RT__)window.__RT__.exitComponent(${fileStr},${nameStr}); }\n`;

          s.appendLeft(bodyStart, enterSnippet);
          s.appendLeft(bodyEnd, exitSnippet);
          changed = true;
        },
      });

      if (!changed) return null;

      return {
        code: s.toString(),
        map: s.generateMap({ hires: true }),
      };
    },
  };
}
