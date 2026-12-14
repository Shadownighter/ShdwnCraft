import { gunzipSync } from "node:zlib";

class NbtReader {
  private pos = 0;
  private view: DataView;

  constructor(private readonly buf: Buffer) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  readByte(): number {
    const v = this.view.getInt8(this.pos);
    this.pos += 1;
    return v;
  }

  readUByte(): number {
    const v = this.view.getUint8(this.pos);
    this.pos += 1;
    return v;
  }

  readShort(): number {
    const v = this.view.getInt16(this.pos, false);
    this.pos += 2;
    return v;
  }

  readUShort(): number {
    const v = this.view.getUint16(this.pos, false);
    this.pos += 2;
    return v;
  }

  readInt(): number {
    const v = this.view.getInt32(this.pos, false);
    this.pos += 4;
    return v;
  }

  readLong(): bigint {
    const v = this.view.getBigInt64(this.pos, false);
    this.pos += 8;
    return v;
  }

  readString(): string {
    const len = this.readUShort();
    const out = this.buf.toString("utf8", this.pos, this.pos + len);
    this.pos += len;
    return out;
  }

  skipPayload(tagType: number): void {
    switch (tagType) {
      case 0:
        return;
      case 1:
        this.pos += 1;
        return;
      case 2:
        this.pos += 2;
        return;
      case 3:
      case 5:
        this.pos += 4;
        return;
      case 4:
      case 6:
        this.pos += 8;
        return;
      case 7: {
        const n = this.readInt();
        this.pos += Math.max(0, n);
        return;
      }
      case 8:
        this.readString();
        return;
      case 9: {
        const elType = this.readUByte();
        const n = this.readInt();
        for (let i = 0; i < n; i++) this.skipPayload(elType);
        return;
      }
      case 10:
        while (this.pos < this.buf.length) {
          const t = this.readUByte();
          if (t === 0) break;
          this.readString();
          this.skipPayload(t);
        }
        return;
      case 11: {
        const n = this.readInt();
        this.pos += Math.max(0, n * 4);
        return;
      }
      case 12: {
        const n = this.readInt();
        this.pos += Math.max(0, n * 8);
        return;
      }
      default:
        throw new Error(`Неизвестный NBT тег: ${tagType}`);
    }
  }

  findSeedInRootCompound(): string | null {
    const rootType = this.readUByte();
    if (rootType !== 10) return null;
    this.readString();
    return this.scanCompound(0);
  }

  private scanCompound(depth: number): string | null {
    if (depth > 16) return null;
    let fallbackRandomSeed: string | null = null;
    let modernSeed: string | null = null;
    while (this.pos < this.buf.length) {
      const tagType = this.readUByte();
      if (tagType === 0) break;
      const name = this.readString();
      if (tagType === 10 && (name === "Data" || name === "WorldGenSettings")) {
        const nested = this.scanCompound(depth + 1);
        if (nested !== null) modernSeed = nested;
      } else if (tagType === 4 && name === "seed") {
        modernSeed = this.readLong().toString();
      } else if (tagType === 4 && name === "RandomSeed") {
        fallbackRandomSeed = this.readLong().toString();
      } else {
        this.skipPayload(tagType);
      }
    }
    return modernSeed ?? fallbackRandomSeed;
  }
}

/**
 * Извлекает ключ мира (Сид) из level.dat (gzipped или несжатый NBT).
 */
export function extractWorldSeed(rawBuffer: Buffer): string | null {
  try {
    const isGzip =
      rawBuffer.length >= 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b;
    const data = isGzip ? gunzipSync(rawBuffer) : rawBuffer;
    const reader = new NbtReader(data);
    return reader.findSeedInRootCompound();
  } catch {
    return null;
  }
}
