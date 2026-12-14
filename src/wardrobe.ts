import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import { join } from "node:path";

export type WardrobeItem = {
  id: string;
  name: string;
  file: string;
  headFile?: string;
  slim: boolean;
  createdAt: string;
  source?: string;
};

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function writeFileAtomic(filePath: string, data: string | Buffer): void {
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, filePath);
}

export function isValidPngBuffer(buf: Buffer): boolean {
  return Buffer.isBuffer(buf) && buf.length >= 64 && buf.length <= 1024 * 1024 && buf.subarray(0, 8).equals(PNG_SIG);
}

export function manifestPath(dir: string): string {
  return join(dir, "wardrobe.json");
}

export function loadWardrobe(dir: string): WardrobeItem[] {
  const file = manifestPath(dir);
  if (!fs.existsSync(file)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(
        (x): x is WardrobeItem =>
          !!x &&
          typeof x === "object" &&
          typeof x.id === "string" &&
          typeof x.name === "string" &&
          typeof x.file === "string" &&
          /^[a-zA-Z0-9._-]{1,80}\.png$/i.test(x.file) &&
          !x.file.includes("..") &&
          fs.existsSync(join(dir, x.file)),
      )
      .map((x) => ({
        id: x.id,
        name: x.name.trim().slice(0, 40) || "Мой скин",
        file: x.file,
        headFile:
          typeof x.headFile === "string" &&
          /^[a-zA-Z0-9._-]{1,80}\.png$/i.test(x.headFile) &&
          fs.existsSync(join(dir, x.headFile))
            ? x.headFile
            : undefined,
        slim: !!x.slim,
        createdAt: typeof x.createdAt === "string" ? x.createdAt : new Date().toISOString(),
        source: typeof x.source === "string" ? x.source : undefined,
      }));
  } catch {
    return [];
  }
}

export function saveWardrobeAtomic(dir: string, items: WardrobeItem[]): void {
  fs.mkdirSync(dir, { recursive: true });
  writeFileAtomic(manifestPath(dir), JSON.stringify(items, null, 2));
}

export function addWardrobeSkin(
  dir: string,
  name: string,
  pngBuffer: Buffer,
  headPng: Buffer | null,
  slim: boolean,
  source = "local",
): WardrobeItem {
  if (!isValidPngBuffer(pngBuffer)) {
    throw new Error("Выберите корректный PNG-файл скина (до 1 МБ)");
  }
  fs.mkdirSync(dir, { recursive: true });
  const id = randomUUID().slice(0, 12);
  const file = `skin-${id}.png`;
  writeFileAtomic(join(dir, file), pngBuffer);
  let headFile: string | undefined;
  if (headPng && isValidPngBuffer(headPng)) {
    headFile = `skin-${id}-head.png`;
    writeFileAtomic(join(dir, headFile), headPng);
  }
  const item: WardrobeItem = {
    id,
    name: String(name || "").trim().slice(0, 40) || "Новый скин",
    file,
    headFile,
    slim: !!slim,
    createdAt: new Date().toISOString(),
    source,
  };
  const next = [item, ...loadWardrobe(dir)];
  saveWardrobeAtomic(dir, next);
  return item;
}

export function deleteWardrobeSkin(dir: string, id: string): boolean {
  const list = loadWardrobe(dir);
  const target = list.find((x) => x.id === id);
  if (!target) return false;
  for (const rel of [target.file, target.headFile]) {
    if (rel) {
      fs.rmSync(join(dir, rel), { force: true });
    }
  }
  saveWardrobeAtomic(
    dir,
    list.filter((x) => x.id !== id),
  );
  return true;
}
