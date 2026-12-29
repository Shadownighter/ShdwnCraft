import * as net from "node:net";
import { randomUUID } from "node:crypto";

export type DiscordActivity = {
  details: string;
  state?: string;
  startTimestamp?: number;
  largeImageKey?: string;
  largeImageText?: string;
  smallImageKey?: string;
  smallImageText?: string;
};

function publicCover(value?: string): string | undefined {
  if (!value?.startsWith("https://") || value.length > 300) return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password && url.hostname.includes(".") &&
        !net.isIP(url.hostname) && !/\.(?:local|localhost|internal)$/i.test(url.hostname))
      return value;
  } catch { /* Используем логотип. */ }
}

/**
 * Кодирует пакет протокола Discord IPC (op + length + UTF-8 JSON).
 */
export function encodeFrame(op: number, payload: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  const head = Buffer.allocUnsafe(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

/**
 * Лёгкий клиент Discord Rich Presence поверх Windows Named Pipe (без внешних зависимостей).
 * Если Discord не запущен или Application ID не указан, работает абсолютно бесшумно.
 */
export class DiscordPresence {
  private enabled = false;
  private clientId = "";
  private sock: net.Socket | null = null;
  private ready = false;
  private connecting = false;
  private activity: DiscordActivity | null = null;
  private retry?: ReturnType<typeof setTimeout>;
  private coverRequest?: string;
  private lastSent = 0;

  refreshPlaying(): void {
    if (this.activity?.startTimestamp && Date.now() - this.lastSent >= 2500) this.pushActivity();
  }

  setConfig(enabled: boolean, clientId?: string): void {
    const cleanId = (clientId || "").trim();
    const changedId = cleanId !== this.clientId;
    this.enabled = enabled && /^\d{17,20}$/.test(cleanId);
    this.clientId = cleanId;
    if (!this.enabled) {
      if (this.sock && this.ready) {
        const socket = this.sock;
        this.sock = null;
        socket.end(encodeFrame(1, {cmd:"SET_ACTIVITY", args:{pid:process.pid, activity:null}, nonce:randomUUID()}));
        socket.setTimeout(1000, () => socket.destroy());
      }
      this.disconnect();
      return;
    }
    if (changedId) {
      this.disconnect();
    }
    if (!this.activity) this.setMenu();
    else if (!this.sock) this.pushActivity();
  }

  setMenu(): void {
    this.activity = {
      details: "В главном меню",
      largeImageKey: "logo",
      largeImageText: "ShdwnCraft",
    };
    this.pushActivity();
  }

  setPlaying(packName: string, mc: string, loader: string, cover?: string, startTimestamp = Math.floor(Date.now() / 1000)): void {
    const image = publicCover(cover);
    const loaderName = {fabric:"Fabric", forge:"Forge", neoforge:"NeoForge", quilt:"Quilt", vanilla:"Vanilla"}[loader] || loader;
    this.activity = {
      details: `Играет в ${packName}`.slice(0, 120),
      state: `Minecraft ${mc} · ${loaderName}`.slice(0, 120),
      startTimestamp,
      largeImageKey: image || "logo",
      largeImageText: "ShdwnCraft",
      smallImageKey: image ? "logo" : undefined,
      smallImageText: image ? "ShdwnCraft" : undefined,
    };
    this.pushActivity();
  }

  dispose(): void {
    this.enabled = false;
    this.disconnect();
  }

  private disconnect(): void {
    clearTimeout(this.retry);
    this.retry = undefined;
    this.coverRequest = undefined;
    this.ready = false;
    this.connecting = false;
    if (this.sock) {
      try {
        this.sock.destroy();
      } catch {
        // ignore
      }
      this.sock = null;
    }
  }

  private pushActivity(): void {
    if (!this.enabled || !this.activity) return;
    if (!this.sock && !this.connecting && !this.retry) {
      this.connectPipe(0);
      return;
    }
    if (!this.ready || !this.sock || this.sock.destroyed) return;
    try {
      const nonce = randomUUID();
      this.coverRequest = this.activity.smallImageKey ? nonce : undefined;
      const payload = {
        cmd: "SET_ACTIVITY",
        args: {
          pid: process.pid,
          activity: {
            details: this.activity.details,
            state: this.activity.state,
            timestamps: this.activity.startTimestamp
              ? { start: this.activity.startTimestamp }
              : undefined,
            assets: {
              large_image: this.activity.largeImageKey,
              large_text: this.activity.largeImageText,
              small_image: this.activity.smallImageKey,
              small_text: this.activity.smallImageText,
            },
            instance: false,
          },
        },
        nonce,
      };
      this.sock.write(encodeFrame(1, payload));
      this.lastSent = Date.now();
    } catch {
      this.disconnect();
      this.scheduleRetry();
    }
  }

  private connectPipe(idx: number): void {
    if (!this.enabled || idx > 9) {
      this.connecting = false;
      if (this.enabled) this.scheduleRetry();
      return;
    }
    this.connecting = true;
    const pipePath =
      process.platform === "win32"
        ? `\\\\.\\pipe\\discord-ipc-${idx}`
        : `${process.env.XDG_RUNTIME_DIR || "/tmp"}/discord-ipc-${idx}`;
    const socket = net.createConnection(pipePath);
    this.sock = socket;
    let pending = Buffer.alloc(0);
    let settled = false;

    socket.on("connect", () => {
      if (!this.enabled || this.sock !== socket) return socket.destroy();
      settled = true;
      this.sock = socket;
      this.connecting = false;
      try {
        socket.write(encodeFrame(0, { v: 1, client_id: this.clientId }));
      } catch {
        this.disconnect();
        this.scheduleRetry();
      }
    });

    socket.on("data", (buf) => {
      if (this.sock !== socket) return;
      pending = Buffer.concat([pending, buf]);
      while (pending.length >= 8) {
        const op = pending.readUInt32LE(0);
        const size = pending.readUInt32LE(4);
        if (size > 1024 * 1024) return socket.destroy();
        if (pending.length < 8 + size) return;
        const body = pending.subarray(8, 8 + size);
        pending = pending.subarray(8 + size);
        if (op === 2) return socket.destroy();
        if (op === 3) {
          const pong = Buffer.alloc(8);
          pong.writeUInt32LE(4, 0);
          pong.writeUInt32LE(size, 4);
          socket.write(Buffer.concat([pong, body]));
        }
        if (op !== 1) continue;
        let frame;
        try { frame = JSON.parse(body.toString("utf8")); } catch { continue; }
        if (frame?.evt === "READY" && !this.ready) {
          this.ready = true;
          this.pushActivity();
        } else if (frame?.evt === "ERROR" && this.coverRequest &&
                   frame.nonce === this.coverRequest && this.activity) {
          this.activity.largeImageKey = "logo";
          delete this.activity.smallImageKey;
          delete this.activity.smallImageText;
          this.pushActivity();
        }
      }
    });

    socket.on("error", () => {
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      if (this.sock !== socket) return;
      if (!settled) {
        this.sock = null;
        this.connectPipe(idx + 1);
      } else {
        this.disconnect();
        this.scheduleRetry();
      }
    });

    socket.on("close", () => {
      if (this.sock === socket) {
        this.disconnect();
        this.scheduleRetry();
      }
    });
  }

  private scheduleRetry(): void {
    if (!this.enabled || this.retry) return;
    this.retry = setTimeout(() => {
      this.retry = undefined;
      this.pushActivity();
    }, 15000);
    this.retry.unref();
  }
}
