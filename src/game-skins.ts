import * as fs from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "./wardrobe";
import { localName } from "./settings";

function directory(base: string, create: boolean, ...parts: string[]) {
  let path = base;
  for (const part of ["", "CustomSkinLoader", ...parts]) {
    path = join(path, part);
    if (!fs.existsSync(path)) {
      if (!create) return;
      if (part) fs.mkdirSync(path);
    }
    const stat = fs.lstatSync(path);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw Error("Проверьте папку CustomSkinLoader в сборке.");
  }
  return path;
}

export function gameSkinsEnabled(base: string) {
  const dir = directory(base, false, "ShdwnCraft");
  return !!dir && fs.existsSync(join(dir, "enabled"));
}

export function enableGameSkins(base: string) {
  const dir = directory(base, true, "ShdwnCraft")!;
  const extra = directory(base, true, "ExtraList")!;
  // CustomSkinLoader переносит профиль в начало своего списка при запуске.
  writeFileAtomic(join(extra, "ShdwnCraft.json"), JSON.stringify({
    name: "ShdwnCraft", type: "Legacy", skin: "ShdwnCraft/skins/{USERNAME}.png", model: "auto",
  }));
  writeFileAtomic(join(dir, "enabled"), "1");
}

export function putGameSkin(base: string, username: string, png: Buffer) {
  const name = localName(username);
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) throw Error("Этот ник зарезервирован Windows.");
  const dir = directory(base, true, "ShdwnCraft", "skins")!;
  writeFileAtomic(join(dir, name + ".png"), png);
}
