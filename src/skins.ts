import { createHash } from "node:crypto";

export type SkinUser = {
  id: string;
  name: string;
  kind: string;
};

type NativeImageCrop = {
  getSize(): { width: number; height: number };
  crop(rect: { x: number; y: number; width: number; height: number }): NativeImageCrop;
  toBitmap(): Buffer;
  toPNG(): Buffer;
};

export type NativeImageFactory = {
  createFromBuffer(buffer: Buffer): NativeImageCrop;
  createFromBitmap(
    buffer: Buffer,
    options: { width: number; height: number },
  ): NativeImageCrop;
};

export const OFFICIAL_STEVE_URL =
  "https://textures.minecraft.net/texture/1a4af718455d4aab528e7a61f86fa25e6a369d1768dcb13f7df319a713eb810b";

const ALLOWED_SKIN_HOSTS = new Set([
  "ely.by",
  "www.ely.by",
  "skinsystem.ely.by",
  "textures.minecraft.net",
]);

export function skinCacheKey(user: SkinUser): string {
  return createHash("sha256")
    .update(`${user.kind}:${user.id}:${user.name.toLowerCase()}`)
    .digest("hex")
    .slice(0, 20);
}

/**
 * Вырезает 8×8 (или кратную HD-масштабу) голову из скина (64×64 / 64×32)
 * и накладывает внешний слой шляпы (Overlay) поверх лица.
 */
export function extractSkinHeadPng(
  pngBuf: Buffer,
  nativeImageApi: NativeImageFactory,
): Buffer | null {
  try {
    const img = nativeImageApi.createFromBuffer(pngBuf);
    const { width, height } = img.getSize();
    if (width < 64 || height < 32) return null;
    const scale = Math.max(1, Math.floor(width / 64));
    const faceSize = 8 * scale;
    const face = img.crop({
      x: 8 * scale,
      y: 8 * scale,
      width: faceSize,
      height: faceSize,
    });
    const out = Buffer.from(face.toBitmap());
    if (width >= 48 * scale && height >= 16 * scale) {
      const hat = img.crop({
        x: 40 * scale,
        y: 8 * scale,
        width: faceSize,
        height: faceSize,
      });
      const hatBuf = hat.toBitmap();
      const len = Math.min(out.length, hatBuf.length);
      for (let i = 0; i + 3 < len; i += 4) {
        const alpha = hatBuf[i + 3] / 255;
        if (alpha <= 0) continue;
        out[i] = Math.round(hatBuf[i] * alpha + out[i] * (1 - alpha));
        out[i + 1] = Math.round(hatBuf[i + 1] * alpha + out[i + 1] * (1 - alpha));
        out[i + 2] = Math.round(hatBuf[i + 2] * alpha + out[i + 2] * (1 - alpha));
        out[i + 3] = 255;
      }
    }
    // Обеспечиваем непрозрачность фона лица
    for (let i = 3; i < out.length; i += 4) {
      if (out[i] === 0) {
        out[i - 3] = 0;
        out[i - 2] = 0;
        out[i - 1] = 0;
        out[i] = 255;
      }
    }
    return nativeImageApi
      .createFromBitmap(out, { width: faceSize, height: faceSize })
      .toPNG();
  } catch {
    return null;
  }
}

async function fetchJson(url: string): Promise<any | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(6000),
      headers: { "User-Agent": "ShdwnCraft/1.0" },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function downloadSkinImage(rawUrl: unknown): Promise<Buffer | null> {
  if (typeof rawUrl !== "string" || !rawUrl) return null;
  let u: URL;
  try {
    u = new URL(rawUrl.trim());
    if (u.protocol === "http:") u.protocol = "https:";
    const host = u.hostname.toLowerCase();
    if (
      u.protocol !== "https:" ||
      (!ALLOWED_SKIN_HOSTS.has(host) && !host.endsWith(".ely.by"))
    ) {
      return null;
    }
  } catch {
    return null;
  }
  try {
    const res = await fetch(u.toString(), {
      signal: AbortSignal.timeout(6000),
      headers: { "User-Agent": "ShdwnCraft/1.0" },
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 64 || buf.length > 512 * 1024) return null;
    // Проверка заголовка PNG (\x89PNG)
    if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
      return null;
    }
    return buf;
  } catch {
    return null;
  }
}

async function fetchElySkin(name: string): Promise<Buffer | null> {
  if (!name) return null;
  const data = await fetchJson(
    `https://skinsystem.ely.by/textures/${encodeURIComponent(name)}`,
  );
  return downloadSkinImage(data?.SKIN?.url);
}

async function fetchMojangSkinByUuid(uuid: string): Promise<Buffer | null> {
  const clean = uuid.replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(clean)) return null;
  const data = await fetchJson(
    `https://sessionserver.mojang.com/session/minecraft/profile/${clean}`,
  );
  const prop = Array.isArray(data?.properties)
    ? data.properties.find((x: any) => x?.name === "textures" && x?.value)
    : null;
  if (!prop) return null;
  try {
    const tex = JSON.parse(Buffer.from(prop.value, "base64").toString("utf8"));
    return downloadSkinImage(tex?.textures?.SKIN?.url);
  } catch {
    return null;
  }
}

async function fetchMojangSkinByName(name: string): Promise<Buffer | null> {
  if (!name) return null;
  const profile = await fetchJson(
    `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(name)}`,
  );
  if (!profile?.id) return null;
  return fetchMojangSkinByUuid(String(profile.id));
}

/**
 * Автоматически определяет и скачивает PNG-скин игрока:
 * - Ely.by → skinsystem.ely.by
 * - Microsoft → sessionserver.mojang.com по UUID
 * - Локальный → сначала Mojang по нику, затем Ely.by по нику
 * Если у игрока нет скина или нет сети, возвращает null (UI покажет оригинального Steve).
 */
export async function fetchOfficialStevePng(): Promise<Buffer | null> {
  return downloadSkinImage(OFFICIAL_STEVE_URL);
}

export async function fetchSkinPng(user: SkinUser): Promise<Buffer | null> {
  if (user.kind === "Ely.by") {
    return fetchElySkin(user.name);
  }
  if (user.kind === "Microsoft") {
    const uuid = user.id.split(":").pop() || "";
    const byUuid = await fetchMojangSkinByUuid(uuid);
    return byUuid || fetchMojangSkinByName(user.name);
  }
  const mojang = await fetchMojangSkinByName(user.name);
  if (mojang) return mojang;
  return fetchElySkin(user.name);
}
