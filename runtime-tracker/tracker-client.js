/**
 * Runtime Dependency Tracker — Browser Client
 * ─────────────────────────────────────────────────────────────────────────
 * Auto-injected by the Vite plugin into the app's HTML.
 *
 * Responsibilities:
 *  1. Track React component enter/exit → build execution-stack edges
 *  2. Track route changes (React Router / History API / Hash)
 *  3. Track dynamic import() calls (patched at module level)
 *  4. Batch & stream events to the local WebSocket server
 *
 * Global API (window.__RT__):
 *   enterComponent(file, name)   — called at the top of each component
 *   exitComponent(file, name)    — called in the finally block
 *   trackDynamicImport(from, to) — called around dynamic import()
 *   trackRouteChange(from, to)   — called on route navigation
 */

const PORT = typeof __TRACKER_PORT__ !== 'undefined' ? __TRACKER_PORT__ : 7723;
const BATCH_SIZE = 30;
const BATCH_INTERVAL_MS = 80;
const MAX_BUFFER = 800;

class RuntimeTracker {
  constructor() {
    this.ws             = null;
    this.eventBuffer    = [];
    this.flushTimeout   = null;
    this.connecting     = false;
    this.connected      = false;
    this.executionStack = [];   // [{fileId, componentName, enterTime}]
    this.currentRoute   = window.location.pathname + window.location.hash;

    this._connect();
    this._patchHistory();
    this._patchHashChange();
  }

  // ── WebSocket ──────────────────────────────────────────────────────────
  _connect() {
    if (this.connecting || this.connected) return;
    this.connecting = true;
    try {
      this.ws = new WebSocket(`ws://localhost:${PORT}`);
      this.ws.onopen  = () => { this.connected = true; this.connecting = false; if (this.eventBuffer.length) this.flush(); };
      this.ws.onclose = () => { this.connected = false; this.connecting = false; setTimeout(() => this._connect(), 4000); };
      this.ws.onerror = () => { this.connecting = false; };
    } catch { this.connecting = false; }
  }

  // ── Route tracking ─────────────────────────────────────────────────────
  _patchHistory() {
    const self = this;
    const wrap = (orig) => function(...args) {
      const result = orig.apply(this, args);
      const next = window.location.pathname + window.location.hash;
      if (next !== self.currentRoute) {
        const prev = self.currentRoute;
        self.currentRoute = next;
        self.trackRouteChange(prev, next);
      }
      return result;
    };
    try {
      history.pushState    = wrap(history.pushState);
      history.replaceState = wrap(history.replaceState);
    } catch {}
  }

  _patchHashChange() {
    window.addEventListener('popstate', () => {
      const next = window.location.pathname + window.location.hash;
      if (next !== this.currentRoute) {
        const prev = this.currentRoute;
        this.currentRoute = next;
        this.trackRouteChange(prev, next);
      }
    });
    window.addEventListener('hashchange', () => {
      const next = window.location.pathname + window.location.hash;
      if (next !== this.currentRoute) {
        const prev = this.currentRoute;
        this.currentRoute = next;
        this.trackRouteChange(prev, next);
      }
    });
  }

  // ── Public API ─────────────────────────────────────────────────────────
  enterComponent(fileId, componentName) {
    const parentId = this.lastFileId || this.currentRoute || '/';

    if (parentId !== fileId) {
      this._emit({
        from: parentId,
        to: fileId,
        type: 'render',
        metadata: {
          fromComponent: this.lastComponentName || 'Route',
          toComponent: componentName,
          fromType: this.lastFileId ? 'file' : 'route',
          toType: 'file',
          route: this.currentRoute,
        },
      });
    }

    this.lastFileId = fileId;
    this.lastComponentName = componentName;

    this.executionStack.push({ fileId, componentName, enterTime: Date.now() });
  }

  exitComponent(fileId, componentName) {
    // Pop the last matching frame
    for (let i = this.executionStack.length - 1; i >= 0; i--) {
      if (this.executionStack[i].fileId === fileId && this.executionStack[i].componentName === componentName) {
        this.executionStack.splice(i, 1);
        break;
      }
    }
  }

  trackDynamicImport(fromFile, toModule) {
    this._emit({
      from: fromFile,
      to: toModule,
      type: 'dynamic-import',
      metadata: { fromType: 'file', toType: 'module', route: this.currentRoute },
    });
  }

  trackRouteChange(fromRoute, toRoute) {
    this._emit({
      from: fromRoute || '/',
      to: toRoute,
      type: 'route-change',
      metadata: { fromType: 'route', toType: 'route', route: toRoute },
    });
  }

  // ── Internal ───────────────────────────────────────────────────────────
  _emit(event) {
    this.eventBuffer.push({ ...event, timestamp: Date.now() });
    if (this.eventBuffer.length >= MAX_BUFFER) {
      this.eventBuffer = this.eventBuffer.slice(-MAX_BUFFER);
    }
    if (this.eventBuffer.length >= BATCH_SIZE && !this.flushTimeout) {
      this.flush();
    } else if (!this.flushTimeout) {
      this.flushTimeout = setTimeout(() => this.flush(), BATCH_INTERVAL_MS);
    }
  }

  flush() {
    clearTimeout(this.flushTimeout);
    this.flushTimeout = null;
    if (!this.connected || this.ws?.readyState !== WebSocket.OPEN) return;
    if (this.eventBuffer.length === 0) return;
    const payload = this.eventBuffer.splice(0);
    try {
      this.ws.send(JSON.stringify({ type: 'batch', events: payload }));
    } catch {}
  }
}

// ── Singleton bootstrap ──────────────────────────────────────────────────
if (typeof window !== 'undefined' && !window.__RUNTIME_TRACKER__) {
  window.__RUNTIME_TRACKER__ = new RuntimeTracker();
  window.__RT__ = window.__RUNTIME_TRACKER__;
}
