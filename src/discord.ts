import * as net from "node:net";
import { randomUUID } from "node:crypto";

export type DiscordActivity = {
  details: string;
  state: string;
  startTimestamp?: number;
};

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
  private menuStartedAt = Math.floor(Date.now() / 1000);

  setConfig(enabled: boolean, clientId?: string): void {
    const cleanId = (clientId || "").trim();
    const changedId = cleanId !== this.clientId;
    this.enabled = enabled && /^\d{17,20}$/.test(cleanId);
    this.clientId = cleanId;
    if (!this.enabled) {
      this.dispose();
      return;
    }
    if (changedId) {
      this.dispose();
    }
    if (!this.activity) {
      this.setMenu();
    } else {
      this.pushActivity();
    }
  }

  setMenu(): void {
    this.activity = {
      details: "В меню лаунчера",
      state: "ShdwnCraft",
      startTimestamp: this.menuStartedAt,
    };
    this.pushActivity();
  }

  setPlaying(packName: string, mc: string, loader: string): void {
    this.activity = {
      details: `Играет в ${packName}`.slice(0, 120),
      state: `${mc} · ${loader}`.slice(0, 120),
      startTimestamp: Math.floor(Date.now() / 1000),
    };
    this.pushActivity();
  }

  dispose(): void {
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
    if (!this.sock && !this.connecting) {
      this.connectPipe(0);
      return;
    }
    if (!this.ready || !this.sock || this.sock.destroyed) return;
    try {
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
            instance: false,
          },
        },
        nonce: randomUUID(),
      };
      this.sock.write(encodeFrame(1, payload));
    } catch {
      this.dispose();
    }
  }

  private connectPipe(idx: number): void {
    if (!this.enabled || idx > 9) {
      this.connecting = false;
      return;
    }
    this.connecting = true;
    const pipePath =
      process.platform === "win32"
        ? `\\\\.\\pipe\\discord-ipc-${idx}`
        : `${process.env.XDG_RUNTIME_DIR || "/tmp"}/discord-ipc-${idx}`;
    const socket = net.createConnection(pipePath);
    let settled = false;

    socket.on("connect", () => {
      settled = true;
      this.sock = socket;
      this.connecting = false;
      try {
        socket.write(encodeFrame(0, { v: 1, client_id: this.clientId }));
      } catch {
        this.dispose();
      }
    });

    socket.on("data", (buf) => {
      if (buf.length < 8) return;
      const op = buf.readInt32LE(0);
      if (op === 1 && !this.ready) {
        this.ready = true;
        this.pushActivity();
      }
    });

    socket.on("error", () => {
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      if (!settled) {
        this.connectPipe(idx + 1);
      } else {
        this.dispose();
      }
    });

    socket.on("close", () => {
      if (this.sock === socket) {
        this.dispose();
      }
    });
  }
}
