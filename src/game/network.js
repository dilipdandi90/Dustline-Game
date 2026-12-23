import { MSG_TYPES } from '../../shared/protocol.js';

export class NetworkClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.connecting = false;
    this.playerId = null;
    this.ping = 0;
    this.pingTimer = null;
    this.listeners = new Map();
    this.serverUrl = null;
  }

  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    return () => this.off(type, fn);
  }

  off(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }

  emit(type, data) {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of set) fn(data);
  }

  getDefaultWsUrl() {
    // Static hosts (Netlify) can't run the room server: set VITE_WS_URL to where it is hosted
    const configured = import.meta.env?.VITE_WS_URL;
    if (configured) return configured;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  connect(customUrl = null) {
    if (this.connected && this.ws?.readyState === WebSocket.OPEN) {
      return Promise.resolve(true);
    }
    if (this.connecting) return Promise.resolve(false);

    const url = customUrl || this.serverUrl || this.getDefaultWsUrl();
    this.serverUrl = url;
    this.connecting = true;

    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        this.connecting = false;
        resolve(ok);
      };

      try {
        const ws = new WebSocket(url);
        this.ws = ws;

        const timeout = setTimeout(() => {
          if (!this.connected) {
            try { ws.close(); } catch { /* ignore */ }
            done(false);
          }
        }, 4000);

        ws.onopen = () => {
          clearTimeout(timeout);
          this.connected = true;
          this.emit('_status', { connected: true });
          this._startPing();
          done(true);
        };

        ws.onmessage = (ev) => {
          let msg;
          try {
            msg = JSON.parse(ev.data);
          } catch {
            return;
          }
          if (msg.type === MSG_TYPES.PONG && typeof msg.ts === 'number') {
            this.ping = Math.max(1, Math.round(performance.now() - msg.ts));
            this.emit('_ping', this.ping);
            return;
          }
          if (msg.type === MSG_TYPES.ROOM_JOINED && msg.playerId) {
            this.playerId = msg.playerId;
          }
          this.emit(msg.type, msg);
          this.emit('*', msg);
        };

        ws.onclose = () => {
          clearTimeout(timeout);
          this.connected = false;
          this._stopPing();
          this.emit('_status', { connected: false });
          done(false);
        };

        ws.onerror = () => {
          clearTimeout(timeout);
          this.connected = false;
          this.emit('_status', { connected: false });
          done(false);
        };
      } catch {
        this.connecting = false;
        done(false);
      }
    });
  }

  _startPing() {
    this._stopPing();
    this.pingTimer = setInterval(() => {
      this.send({ type: MSG_TYPES.PING, ts: performance.now(), rtt: this.ping });
    }, 2500);
  }

  _stopPing() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(payload));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  disconnect() {
    this._stopPing();
    if (this.ws) {
      try { this.ws.close(); } catch { /* ignore */ }
      this.ws = null;
    }
    this.connected = false;
    this.connecting = false;
  }
}

export async function fetchLanInfo() {
  try {
    const res = await fetch('/api/lan-info', { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}
