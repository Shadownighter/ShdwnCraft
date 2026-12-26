import * as fs from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

function directories(path: string): string[] {
  try {
    return fs.readdirSync(path, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && !entry.isSymbolicLink())
      .map(entry => entry.name);
  } catch {
    return [];
  }
}

function readText(path: string): string {
  try {
    if (!fs.statSync(path).isFile() || fs.statSync(path).size > 4 * 1024 * 1024) return "";
    return fs.readFileSync(path, "utf8").replace(/^﻿/, "");
  } catch {
    return "";
  }
}

function readJson(path: string) {
  try {
    return JSON.parse(readText(path));
  } catch {
    return undefined;
  }
}

function properties(path: string, key: string): string {
  const row = readText(path).split(/\r?\n/).find(line => line.slice(0, line.indexOf("=")).trim() === key);
  if (!row) return "";
  return row.slice(row.indexOf("=") + 1).trim()
    .replace(/\\u([a-f0-9]{4})|\\([\\:= ])/gi, (_, code, char) => code ? String.fromCharCode(parseInt(code, 16)) : char);
}

const iconLimit = 5 * 1024 * 1024;
const iconTypes = ["png", "jpg", "jpeg", "webp"];

async function fetchInstanceArt(url: URL, limit: number) {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(6000) });
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel();
    return;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

// Внешняя сборка может содержать недоверенные пути и ссылки.
type DecodeArt = (bytes: Buffer) => Buffer | undefined;
export function readInstanceIcon(source: string, decode: DecodeArt) {
  return readInstanceArt(source, decode, false);
}

export async function readInstanceCover(source: string, decode: DecodeArt, lookup?: () => Promise<string[]>) {
  const original = await readInstanceArt(source, decode, true);
  if (original || !lookup) return original;
  for (const candidate of (await lookup()).slice(0, 2)) {
    try {
      const url = new URL(candidate);
      if (url.protocol !== "https:" || url.username || url.password || url.port ||
          !["cdn.modrinth.com", "media.forgecdn.net", "mediafilez.forgecdn.net",
            "mediafiles.forgecdn.net", "edge.forgecdn.net"].includes(url.hostname)) continue;
      const bytes = await fetchInstanceArt(url, 12 * 1024 * 1024);
      const cover = bytes && decode(bytes);
      if (cover?.length) return cover;
    } catch { /* Попробуем другую галерею. */ }
  }
}

async function readInstanceArt(source: string, decode: DecodeArt, cover: boolean) {
  const limit = cover ? 12 * 1024 * 1024 : iconLimit;
  const roots = [source];
  const parent = dirname(source);
  if (/^\.?minecraft$/i.test(basename(source)) &&
      ["instance.cfg","mmc-pack.json","profile.json","instance.json","minecraftinstance.json"]
        .some(name => fs.existsSync(join(parent,name)))) roots.push(parent);
  const local = new Set<string>();
  const remote = new Set<string>();
  for (const root of roots) {
    const cfg = join(root, "instance.cfg");
    const key = cover ? "" : properties(cfg, "iconKey");
    if (/^[\w .-]{1,100}$/.test(key) && !/^(default|grass)$/i.test(key)) {
      for (const ext of iconTypes) {
        local.add(join(root, key + "." + ext));
        if (basename(dirname(root)).toLowerCase() === "instances") {
          const icons = join(dirname(dirname(root)), "icons");
          if (fs.lstatSync(icons, {throwIfNoEntry:false})?.isDirectory())
            local.add(join(icons, key + "." + ext));
        }
      }
    }
    const fields: unknown[] = cover && fs.existsSync(cfg)
      ? ["cover","coverPath","banner","background","backgroundImage"].map(k => properties(cfg,k)) : [];
    for (const file of ["minecraftinstance.json","profile.json","instance.json","config.json"]) {
      const meta = readJson(join(root,file));
      if (!meta) continue;
      if (cover) {
        for (const target of [meta, meta.metadata, meta.installedModpack]) {
          if (!target) continue;
          for (const name of ["cover","banner","background","backgroundImage","coverImage"]) {
            fields.push(target[name], target[name]?.url, target[name]?.path,
              target[name+"Url"], target[name+"Path"], target[name+"_url"], target[name+"_path"]);
          }
        }
      } else fields.push(meta.icon,meta.icon_path,meta.iconPath,meta.customImageUrl,
        meta.icon_url,meta.iconUrl,meta.metadata?.icon,meta.installedModpack?.thumbnailUrl,
        meta.installedModpack?.logo?.url,meta.thumbnailUrl,meta.logo?.url);
    }
    for (const field of fields) {
        if (typeof field !== "string" || field.length > 2048) continue;
        if (/^https:\/\/(?:media(?:filez)?|edge)\.forgecdn\.net\/(?:avatars|attachments)\//i.test(field) ||
            /^https:\/\/cdn\.modrinth\.com\/data\//i.test(field)) remote.add(field);
        else if (/^[^\\/:]+?\.(?:png|jpe?g|webp)$/i.test(field)) local.add(join(root,field));
        else if (isAbsolute(field) && dirname(resolve(field)) === resolve(root) &&
                 /\.(?:png|jpe?g|webp)$/i.test(field)) local.add(field);
    }
    for (const stem of cover ? ["cover",".cover","banner","background","wallpaper","pack-cover"] : ["icon",".icon","pack","instance","logo"])
      for (const ext of iconTypes) local.add(join(root,stem+"."+ext));
  }
  for (const path of local) {
    try {
      const stat = fs.lstatSync(path, {throwIfNoEntry:false});
      if (!stat?.isFile() || stat.size > limit) continue;
      const png = decode(await fs.promises.readFile(path));
      if (png?.length) return png;
    } catch { /* Следующий вариант. */ }
  }
  for (const raw of [...remote].slice(0, 2)) {
    try {
      const url = new URL(raw);
      if (url.origin + url.pathname !== raw.split(/[?#]/)[0]) continue;
      const bytes = await fetchInstanceArt(url, limit);
      const png = bytes && decode(bytes);
      if (png?.length) return png;
    } catch { /* Без сети остаётся автоподбор из модов. */ }
  }
}

function configuredPath(base: string, value: string): string {
  const path = value.trim().replace(/^"(.*)"$/, "$1")
    .replace(/%([^%]+)%/g, (original, name) => process.env[name] || original);
  return path ? resolve(base, path) : "";
}


export type ExternalVersion = {
  mc: string;
  loader: "vanilla" | "fabric" | "forge" | "neoforge" | "quilt";
  build: string;
};

type SharedFolder = {
  isSharedRoot: true;
  availableVersions: ExternalVersion[];
  modsCount: number;
  worldsCount: number;
  packsCount: number;
  modsBytes?: number;
  worldsBytes?: number;
  packsBytes?: number;
  settingsBytes?: number;
  copyMods?: boolean;
  copyWorlds?: boolean;
  copyPacks?: boolean;
  copySettings?: boolean;
  detectedModsVersion?: boolean;
};

export type ExternalInstance = ExternalVersion & {
  id: string;
  launcher: string;
  name: string;
  sourceDir: string;
  modCount: number;
  hasSaves: boolean;
  needsVersionInference?: boolean;
} & (SharedFolder | { isSharedRoot?: false });

function countFiles(dir: string, ext: RegExp): number {
  if (!fs.existsSync(dir)) return 0;
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.isSymbolicLink() && ext.test(e.name))
      .length;
  } catch {
    return 0;
  }
}

function parseIniName(cfgPath: string, fallback: string): string {
  try {
    const lines = fs.readFileSync(cfgPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const m = /^name\s*=\s*(.+)$/i.exec(line.trim());
      if (m && m[1].trim()) return m[1].trim().slice(0, 60);
    }
  } catch {
    // ignore invalid cfg
  }
  return fallback;
}

function parseMmcPack(mmcPath: string): {
  mc: string;
  loader: ExternalInstance["loader"];
  build: string;
} {
  let mc = "";
  let loader: ExternalInstance["loader"] = "vanilla";
  let build = "";
  try {
    const data = JSON.parse(fs.readFileSync(mmcPath, "utf8"));
    const comps = Array.isArray(data?.components) ? data.components : [];
    for (const c of comps) {
      const uid = String(c?.uid || "");
      const ver = String(c?.version || "");
      if (uid === "net.minecraft" && ver) mc = ver;
      else if (uid === "net.fabricmc.fabric-loader") {
        loader = "fabric";
        build = ver;
      } else if (uid === "org.quiltmc.quilt-loader") {
        loader = "quilt";
        build = ver;
      } else if (uid === "net.neoforged" || uid === "net.neoforged.neoforge") {
        loader = "neoforge";
        build = ver;
      } else if (uid === "net.minecraftforge") {
        loader = "forge";
        build = ver;
      }
    }
  } catch {
    // ignore invalid mmc-pack.json
  }
  return { mc: mc || "1.21.4", loader, build };
}

function scanMmcRoot(
  rootDir: string,
  launcherName: string,
): ExternalInstance[] {
  if (!fs.existsSync(rootDir)) return [];
  const out: ExternalInstance[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const sourceLabel = instanceLauncher(rootDir, launcherName);
  for (const e of entries) {
    if (!e.isDirectory() || e.isSymbolicLink() || e.name.startsWith("."))
      continue;
    const instRoot = join(rootDir, e.name);
    const cfg = join(instRoot, "instance.cfg");
    const mmc = join(instRoot, "mmc-pack.json");
    if (!fs.existsSync(cfg) && !fs.existsSync(mmc)) continue;
    const gameDir = fs.existsSync(join(instRoot, ".minecraft"))
      ? join(instRoot, ".minecraft")
      : fs.existsSync(join(instRoot, "minecraft"))
        ? join(instRoot, "minecraft")
        : instRoot;
    if (gameDir === instRoot && basename(rootDir).toLowerCase() === "instances" &&
        !["mods", "saves", "options.txt", "resourcepacks", "shaderpacks"].some(n => fs.existsSync(join(instRoot, n)))) {
      const sibling = join(dirname(rootDir), e.name);
      if (fs.existsSync(join(sibling, "mmc-pack.json")) &&
          ["minecraft", ".minecraft"].some(n => fs.existsSync(join(sibling, n)))) continue;
    }
    const meta = parseMmcPack(mmc);
    const name = parseIniName(cfg, e.name);
    const modCount = countFiles(join(gameDir, "mods"), /\.jar(\.disabled)?$/i);
    const hasSaves = directories(join(gameDir, "saves"))
      .some(name => fs.existsSync(join(gameDir, "saves", name, "level.dat")));
    out.push({
      id: `${sourceLabel}:${instRoot}`,
      launcher: sourceLabel,
      name,
      mc: meta.mc,
      loader: meta.loader,
      build: meta.build,
      sourceDir: gameDir,
      modCount,
      hasSaves,
    });
  }
  return out;
}

function parseCfLoader(rawId: string): {
  loader: ExternalInstance["loader"];
  build: string;
} {
  const s = String(rawId || "").trim();
  const dash = s.indexOf("-");
  const head = (dash > 0 ? s.slice(0, dash) : s).toLowerCase();
  const build = dash > 0 ? s.slice(dash + 1) : "";
  if (
    head === "fabric" ||
    head === "forge" ||
    head === "neoforge" ||
    head === "quilt"
  ) {
    return { loader: head, build };
  }
  return { loader: "vanilla", build: "" };
}

function scanCurseForgeRoot(rootDir: string): ExternalInstance[] {
  if (!fs.existsSync(rootDir)) return [];
  const out: ExternalInstance[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const e of entries) {
    if (!e.isDirectory() || e.isSymbolicLink()) continue;
    const dir = join(rootDir, e.name);
    const jsonPath = join(dir, "minecraftinstance.json");
    if (!fs.existsSync(jsonPath)) continue;
    try {
      const info = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
      const name =
        String(info?.name || e.name)
          .trim()
          .slice(0, 60) || e.name;
      const mc = String(info?.gameVersion || "1.21.4");
      const { loader, build } = parseCfLoader(info?.baseModLoader?.name || "");
      const modCount = countFiles(join(dir, "mods"), /\.jar(\.disabled)?$/i);
      const hasSaves =
        fs.existsSync(join(dir, "saves")) &&
        fs
          .readdirSync(join(dir, "saves"), { withFileTypes: true })
          .some(
            (s) =>
              s.isDirectory() &&
              fs.existsSync(join(dir, "saves", s.name, "level.dat")),
          );
      out.push({
        id: `CurseForge:${dir}`,
        launcher: "CurseForge App",
        name,
        mc,
        loader,
        build,
        sourceDir: dir,
        modCount,
        hasSaves,
      });
    } catch {
      // skip invalid instance json
    }
  }
  return out;
}


function versionInfo(game: string, version: string) {
  if (!/^[\w.-]+$/.test(version) || version.includes("..")) return undefined;
  const meta = readJson(join(game, "versions", version, version + ".json"));
  const library = (Array.isArray(meta?.libraries) ? meta.libraries : [])
    .map((item: {name?: string}) => String(item?.name || ""))
    .find((name: string) => /^(net\.fabricmc:fabric-loader|org\.quiltmc:quilt-loader|net\.neoforged:neoforge|net\.minecraftforge:forge):/.test(name));
  const nameLoader = /(?:^|[-_])(neoforge|forge|fabric|quilt)(?:[-_]|$)/i.exec(version)?.[1]?.toLowerCase();
  const build = library?.split(":")[2] || "";
  const loader: ExternalInstance["loader"] = library?.includes("fabric") ? "fabric"
    : library?.includes("quilt") ? "quilt"
    : library?.includes("neoforged") ? "neoforge"
    : library?.includes("minecraftforge") ? "forge"
    : (nameLoader as ExternalInstance["loader"]) || "vanilla";
  const mc = [meta?.inheritsFrom, meta?.jar, meta?.clientVersion, version.match(/^\d+\.\d+(?:\.\d+)?-(?:pre|rc)\d+$|^\d{2}w\d{2}[a-z]$|\d+\.\d+(?:\.\d+)?/i)?.[0]]
    .find(value => typeof value === "string" && /^[\w.-]+$/.test(value));
  return mc ? {mc, loader, build: build.replace(mc + "-", "") || (loader === "fabric" || loader === "quilt" ? version.match(/(?:fabric|quilt)-loader-([\d.]+)-/i)?.[1] || "" : "")} : undefined;
}

function sameVersion(a: ExternalVersion, b: ExternalVersion) {
  return a.mc === b.mc && a.loader === b.loader && a.build === b.build;
}

function scanVanillaDotMinecraft(game: string, label = "Обычный Minecraft", shared = true): ExternalInstance[] {
  const modsCount = countFiles(join(game, "mods"), /\.jar(\.disabled)?$/i);
  const worldsCount = directories(join(game, "saves"))
    .filter(name => fs.existsSync(join(game, "saves", name, "level.dat"))).length;
  const packsCount = ["resourcepacks", "shaderpacks"].reduce((count, name) =>
    count + countFiles(join(game, name), /\.zip$/i) + directories(join(game, name)).length, 0);
  const installed = directories(join(game, "versions")).map(version => ({
    version,
    time: fs.statSync(join(game, "versions", version), { throwIfNoEntry: false })?.mtimeMs ?? 0,
  })).sort((a, b) => b.time - a.time || b.version.localeCompare(a.version, undefined, { numeric: true }));

  const profile = readJson(join(game, "launcher_profiles.json")) ||
    readJson(join(game, "launcher_profiles_microsoft_store.json"));
  type Profile = { lastVersionId?: string; lastUsed?: string; gameDir?: string };
  const profiles: Profile[] = Object.values(profile?.profiles || {});
  const preferred = [
    profile?.profiles?.[profile?.selectedProfile] as Profile | undefined,
    ...profiles.sort((a, b) => (b.lastUsed || "").localeCompare(a.lastUsed || "")),
  ].filter(p => p?.lastVersionId && (!p.gameDir || resolve(game, p.gameDir).toLowerCase() === resolve(game).toLowerCase()));
  const availableVersions: ExternalVersion[] = [];
  for (const version of [...preferred.map(p => p!.lastVersionId!), ...installed.map(x => x.version)]) {
    const info = versionInfo(game, version);
    if (info && !availableVersions.some(existing => sameVersion(existing, info))) {
      availableVersions.push(info);
    }
  }

  const info = availableVersions[0];
  if (!info && !modsCount && !worldsCount && !packsCount &&
      !["options.txt", "servers.dat", "config", "screenshots"].some(name => fs.existsSync(join(game, name)))) return [];
  const fallback: ExternalVersion = { mc: "1.21.4", loader: "vanilla", build: "" };
  const row: ExternalInstance = {
    id: label + ":" + game, launcher: label, name: basename(game),
    ...(info || fallback), needsVersionInference: !info,
    sourceDir: game, modCount: modsCount, hasSaves: worldsCount > 0,
  };
  return [shared ? {
    ...row, isSharedRoot: true, availableVersions: info ? availableVersions : [fallback],
    modsCount, worldsCount, packsCount,
  } : row];
}

export function detectExternalLaunchersFromPaths(paths: {
  prismInstances?: string[];
  multimcInstances?: string[];
  curseforgeInstances?: string[];
  dotMinecraft?: string[];
}): ExternalInstance[] {
  const results: ExternalInstance[] = [];
  for (const dir of paths.prismInstances || []) {
    results.push(...scanMmcRoot(dir, "Prism Launcher"));
  }
  for (const dir of paths.multimcInstances || []) {
    results.push(...scanMmcRoot(dir, "MultiMC"));
  }
  for (const dir of paths.curseforgeInstances || []) {
    results.push(...scanCurseForgeRoot(dir));
  }
  for (const dir of paths.dotMinecraft || []) {
    results.push(...scanVanillaDotMinecraft(dir));
  }
  const dedup = new Map<string, ExternalInstance>();
  for (const r of results) {
    if (!dedup.has(r.sourceDir.toLowerCase())) {
      dedup.set(r.sourceDir.toLowerCase(), r);
    }
  }
  return [...dedup.values()];
}

export function scanExternal(
  root: string,
  launcher = "Из папки",
  inspectChildren = true,
): ExternalInstance[] {
  if (!fs.existsSync(root) || basename(root).toLowerCase() === "versions") return [];
  const result = new Map<string, ExternalInstance>();
  function add(x: ExternalInstance) {
    if (!result.has(x.sourceDir)) result.set(x.sourceDir, x);
  }
  try {
    if (launcher === "Из папки" && inspectChildren) {
      launcher = /^(instances|profiles)$/i.test(basename(root))
        ? instanceLauncher(root, launcher)
        : identifyRoot(root)?.label || instanceLauncher(dirname(root), launcher);
      for (const sub of ["instances", ".minecraft/instances", "profiles"]) {
        const nested = join(root, sub);
        if (fs.lstatSync(nested, {throwIfNoEntry:false})?.isDirectory()) {
          scanExternal(nested, launcher, false).forEach(add);
        }
      }
    }
    scanMmcRoot(root, launcher).forEach(add);
    scanCurseForgeRoot(root).forEach(add);
    const dirs = [
      root,
      ...fs
        .readdirSync(root, { withFileTypes: true })
        .filter((x) => x.isDirectory() && !x.isSymbolicLink())
        .map((x) => join(root, x.name)),
    ];
    for (const dir of dirs) {
      try {
        // Папки самого лаунчера и общей установки не являются сборками.
        if (fs.existsSync(join(dir, "instances")) || fs.existsSync(join(dir, ".minecraft", "instances")) ||
            (launcher === "Modrinth App" && fs.existsSync(join(dir, "profiles"))) ||
            (launcher === "CurseForge App" && basename(dir).toLowerCase() === "install" &&
             fs.existsSync(join(dirname(dir), "Instances")))) continue;
        const hasPack = fs.existsSync(join(dir, "mmc-pack.json"));
        const game = [".minecraft", "minecraft", ""]
          .map((x) => join(dir, x))
          .find((x) =>
            (hasPack && x !== dir && fs.existsSync(x)) || ["mods", "saves", "options.txt", "versions", "profile.json", "instance.json", "mmc-pack.json", "minecraftinstance.json", "resourcepacks", "shaderpacks", "servers.dat", "config", "screenshots"].some((n) =>
              fs.existsSync(join(x, n)),
            ),
          );
        if (!game || result.has(game)) continue;
        // Дочерние экземпляры уже обработаны scanMmcRoot, включая пустые копии.
        if (hasPack && dir !== root) continue;
        const meta: any = {};
        for (const file of [
          "profile.json",
          "instance.json",
          "minecraftinstance.json",
          "config.json",
        ]) {
          try {
            Object.assign(
              meta,
              JSON.parse(fs.readFileSync(join(dir, file), "utf8")),
            );
          } catch {}
        }
        const mmc = parseMmcPack(join(dir, "mmc-pack.json"));
        const isolated = /^(home|instances|profiles)$/i.test(basename(dirname(dir))) ||
          /^(ElyPrismLauncher|Prism Launcher|MultiMC|Modrinth App|CurseForge App)$/i.test(launcher) ||
          fs.existsSync(join(dir, "mmc-pack.json"));
        const shared = !isolated && (
          basename(game).toLowerCase() === ".minecraft" ||
          fs.existsSync(join(game, "versions")) ||
          /^(Legacy Launcher|TLauncher)/i.test(launcher) && dir === root
            && !/^(home|instances|profiles)$/i.test(basename(root))
        );
        const vanilla = scanVanillaDotMinecraft(game, launcher, shared)[0];
        if (vanilla?.isSharedRoot) {
          add(vanilla);
          continue;
        }
        const raw = String(
          meta.loader?.type ||
            (typeof meta.loader === "string" ? meta.loader : "") ||
            meta.modloader ||
            meta.baseModLoader?.name ||
            meta.modLoader?.name ||
            meta.version?.loader?.type ||
            meta.launcher?.modLoader?.type ||
            meta.gameLoader ||
            "",
        ).toLowerCase();
        const loader =
          (["neoforge", "forge", "fabric", "quilt"] as const).find((x) =>
            raw.includes(x),
          ) || (mmc.loader !== "vanilla" ? mmc.loader : vanilla?.loader || "vanilla");
        const perVersion = basename(dirname(game)).toLowerCase() === "versions"
          ? versionInfo(dirname(dirname(game)), basename(game)) : undefined;
        add({
          id: launcher + ":" + game,
          launcher,
          sourceDir: game,
          name: String(
            meta.name || parseIniName(join(dir, "instance.cfg"), basename(dir)),
          ),
          mc: String(
            meta.game_version ||
              meta.gameVersion ||
              meta.minecraftVersion ||
              meta.version?.minecraft ||
              meta.version?.release ||
              meta.minecraft?.version ||
              meta.launcher?.minecraft ||
              (typeof meta.version === "string" ? meta.version : "") ||
              (fs.existsSync(join(dir, "mmc-pack.json"))
                ? mmc.mc
                : perVersion?.mc || vanilla?.mc) ||
              mmc.mc,
          ),
          needsVersionInference: !meta.game_version && !meta.gameVersion && !meta.minecraftVersion && !perVersion && (vanilla?.needsVersionInference ?? true),
          loader: loader === "vanilla" ? perVersion?.loader || loader : loader,
          build: String(meta.loader_version || meta.loader?.version || meta.version?.loader?.version ||
            meta.launcher?.modLoader?.version || parseCfLoader(raw).build || mmc.build || perVersion?.build || vanilla?.build || ""),
          modCount: vanilla?.modCount || 0,
          hasSaves: !!vanilla?.hasSaves,
        });
      } catch {
        continue;
      }
    }
  } catch {}
  return [...result.values()];
}

const launchers = [
  { label: "PineconeMC", names: /pinecone/i, paths: ["PineconeMC", ".pineconemc", "Pinecone"] },
  { label: "Legacy Launcher / TL Legacy", names: /legacy[\s._-]*launcher|tl[\s._-]*legacy|tllauncher/i, paths: [".legacylauncher", "LegacyLauncher", ".tlauncher/legacy", ".minecraft/legacy", "TL Legacy"] },
  { label: "TLauncher", names: /(?<![a-z])tlauncher/i, paths: [".tlauncher", "TLauncher"] },
  { label: "Modrinth App", names: /modrinth|theseus/i, paths: ["ModrinthApp", "com.modrinth.theseus", "Modrinth App", "Modrinth"] },
  { label: "ElyPrismLauncher", names: /ely[\s._-]*prism(?:[\s._-]*launcher)?/i, paths: ["ElyPrismLauncher", "Ely Prism Launcher", ".elyprismlauncher"] },
  { label: "Prism Launcher", names: /prism[\s._-]*launcher/i, paths: ["PrismLauncher", "Prism Launcher"] },
  { label: "MultiMC", names: /multimc/i, paths: ["MultiMC"] },
  { label: "CurseForge App", names: /curseforge/i, paths: ["curseforge/minecraft", "CurseForge", "Overwolf/CurseForge"] },
  { label: "ATLauncher", names: /atlauncher/i, paths: ["ATLauncher"] },
  { label: "GDLauncher", names: /gdlauncher/i, paths: ["gdlauncher_next", "GDLauncher", "gdlauncher_carbon", "GDLauncher Carbon"] },
  { label: "SKlauncher", names: /sklauncher/i, paths: [".sklauncher", "SKlauncher", ".minecraft/sklauncher"] },
  { label: "Обычный Minecraft", names: /^(?:\.minecraft|minecraft(?: launcher)?)$/i, paths: [".minecraft"] },
];

type Launcher = (typeof launchers)[number];
type Shortcut = { target: string; cwd?: string; args?: string };
const knownLauncher = (name: string) =>
  launchers.find(x => x.names.test(name.replace(/\.(?:exe|lnk)$/i, "")));

const elyPrism = knownLauncher("ElyPrismLauncher")!;
const prism = knownLauncher("PrismLauncher")!;
const multi = knownLauncher("MultiMC")!;
const tlauncher = knownLauncher("TLauncher")!;
const legacy = knownLauncher("TL Legacy")!;

function identifyRoot(root: string, hint?: Launcher) {
  const named = knownLauncher(basename(root));
  const has = (file: string) => fs.existsSync(join(root, file));
  if (has("elyprismlauncher.cfg") || has("ElyPrismLauncher.exe")) return elyPrism;
  if (has("multimc.cfg") && !has("prismlauncher.cfg")) return multi;
  if (named === elyPrism || hint === elyPrism) return elyPrism;
  if (has("prismlauncher.cfg")) return prism;
  if (has("tlauncher-2.0.properties")) return tlauncher;
  if (has("tlauncher.properties")) return legacy;
  return hint || named;
}

function instanceLauncher(parent: string, fallback: string) {
  const base = /^(instances|profiles)$/i.test(basename(parent)) ? dirname(parent) : parent;
  const hint = /^\.?minecraft$/i.test(basename(base)) ? knownLauncher(basename(dirname(base))) : undefined;
  const detected = identifyRoot(base, hint);
  if (detected === elyPrism || detected === multi || detected === prism)
    return detected === prism && fallback === elyPrism.label ? fallback : detected.label;
  return fallback === "Из папки" && detected ? detected.label : fallback;
}

function localPath(value: string) {
  const path = value.trim().replace(/^"(.*)"$/, "$1")
    .replace(/%([^%]+)%/g, (original, name) => process.env[name] || original);
  return isAbsolute(path) && /^[a-z]:[\\/]/i.test(path) ? path : "";
}

async function registryLocations() {
  const script = `
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $paths = @(
      'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
      'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
      'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
    )
    @(Get-ItemProperty -Path $paths -ErrorAction SilentlyContinue |
      Where-Object DisplayName |
      Select-Object DisplayName,InstallLocation,DisplayIcon) | ConvertTo-Json -Compress
  `;
  try {
    const {stdout} = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      windowsHide: true, shell: false, timeout: 6000, maxBuffer: 4 * 1024 * 1024,
    });
    const raw = JSON.parse(stdout || "[]");
    const entries: {DisplayName: string; InstallLocation?: string; DisplayIcon?: string}[] = Array.isArray(raw) ? raw : [raw];
    return entries.flatMap(entry => {
      const launcher = knownLauncher(entry.DisplayName || "");
      if (!launcher) return [];
      const icon = localPath(entry.DisplayIcon?.match(/^\s*"?([^"]+?\.(?:exe|ico))(?=["\s,]|$)/i)?.[1] || "");
      return [{ launcher, paths: [localPath(entry.InstallLocation || ""), icon && dirname(icon)] }];
    });
  } catch {
    return [];
  }
}

function shortcutLocations(readShortcut: (file: string) => Shortcut) {
  const roots = [
    process.env.USERPROFILE && join(process.env.USERPROFILE, "Desktop"),
    process.env.OneDrive && join(process.env.OneDrive, "Desktop"),
    process.env.PUBLIC && join(process.env.PUBLIC, "Desktop"),
    ...[process.env.APPDATA, process.env.ProgramData].map(base => base && join(base, "Microsoft/Windows/Start Menu/Programs")),
  ];
  const locations: { launcher: Launcher; paths: string[] }[] = [];
  function visit(dir: string, depth: number) {
    try {
      for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = join(dir, item.name);
        if (item.isDirectory() && depth > 0) visit(file, depth - 1);
        if (!item.isFile() || !/\.lnk$/i.test(item.name)) continue;
        try {
          const shortcut = readShortcut(file);
          const target = localPath(shortcut.target);
          const candidates = [basename(target), item.name, basename(dirname(target)), basename(dir)].map(knownLauncher);
          const launcher = candidates.includes(elyPrism) ? elyPrism : candidates.find(Boolean);
          if (!launcher) continue;
          const dataDir = /(?:--dir|--data-dir|--gameDir|--workDir)(?:=|\s+)(?:"([^"]+)"|(\S+))/i.exec(shortcut.args || "");
          locations.push({launcher, paths: [target && dirname(target), localPath(shortcut.cwd || ""), localPath(dataDir?.[1] || dataDir?.[2] || "")]});
        } catch {
          // Ярлык мог остаться после удаления программы.
        }
      }
    } catch {
      // Папка ярлыков может отсутствовать.
    }
  }
  for (const root of roots) if (root) visit(root, 4);
  return locations;
}

export async function detectExternalLaunchers(readShortcut?: (file: string) => Shortcut) {
  const found = new Map<string, ExternalInstance>();
  const checked = new Set<string>();
  function add(row: ExternalInstance) {
    const key = fs.realpathSync.native(row.sourceDir).toLowerCase();
    const previous = found.get(key);
    if (!previous || (row.launcher === elyPrism.label && previous.launcher === prism.label) || (row.isSharedRoot && !previous.isSharedRoot) ||
        (row.isSharedRoot === previous.isSharedRoot && previous.launcher === "Обычный Minecraft")) {
      found.set(key, row);
    }
  }
  function inspect(root: string, launcher: Launcher, nestedData = false) {
    if (!root || root === "." || !fs.existsSync(root)) return;
    launcher = identifyRoot(root, launcher)!;
    const id = resolve(root).toLowerCase() + ":" + launcher.label;
    if (checked.has(id)) return;
    checked.add(id);
    const data = join(root, ".minecraft");
    if (!nestedData && (fs.existsSync(join(data, "instances")) || fs.existsSync(join(data, "elyprismlauncher.cfg"))))
      inspect(data, launcher, true);
    const paths = ["instances", "profiles", "home", "minecraft/home", ".minecraft/home", "data/instances", "data/profiles", "game", "minecraft/instances", "minecraft/Instances", "minecraft", ".minecraft", ""];
    for (const sub of paths) {
      const dir = join(root, sub);
      try {
        for (const row of scanExternal(dir, launcher.label)) add(row);
      } catch {
        // Недоступный каталог не останавливает поиск.
      }
    }
    for (const file of ["elyprismlauncher.cfg", "prismlauncher.cfg", "multimc.cfg", "tlauncher-2.0.properties", "tlauncher.properties"]) {
      for (const key of file.endsWith(".properties") ? ["minecraft.gamedir"] : ["InstanceDir"]) {
        const value = properties(join(root, file), key);
        if (value) {
          const dir = configuredPath(root, value);
          try { scanExternal(dir, launcher.label).forEach(add); } catch {}
        }
      }
    }
    for (const filename of ["launcher_profiles.json", "launcher_profiles_microsoft_store.json"]) {
      for (const profile of Object.values(readJson(join(root, filename))?.profiles || {}) as {name?: string; lastVersionId?: string; gameDir?: string}[]) {
        if (!profile?.gameDir) continue;
        const info = versionInfo(root, profile.lastVersionId || "");
        const dir = configuredPath(root, profile.gameDir);
        if (dir.toLowerCase() === resolve(root).toLowerCase()) continue;
        if (!info || !fs.existsSync(dir)) continue;
        const data = scanVanillaDotMinecraft(dir, launcher.label, false)[0];
        try {
          add({
            ...data, ...info, id: launcher.label + ":" + dir + ":" + profile.lastVersionId,
            launcher: launcher.label, name: profile.name || profile.lastVersionId!,
            sourceDir: dir, modCount: data?.modCount || 0, hasSaves: data?.hasSaves || false,
          });
        } catch {}
      }
    }
  }
  for (const base of [process.env.APPDATA, process.env.LOCALAPPDATA, process.env.USERPROFILE,
    ...["C:\\", "D:\\", "E:\\"].flatMap(disk => ["", "Games", "Minecraft", "Launchers"].map(folder => join(disk, folder)))]) {
    if (!base) continue;
    for (const launcher of launchers) for (const path of launcher.paths) inspect(join(base, path), launcher);
    for (const name of directories(base)) {
      const launcher = knownLauncher(name);
      if (!launcher) continue;
      const root = join(base, name);
      inspect(root, launcher);
      for (const child of directories(root)) {
        const nested = knownLauncher(child);
        if (nested && nested.label !== "Обычный Minecraft") inspect(join(root, child), nested);
      }
    }
    const custom = properties(join(base, "tlauncher-2.0.properties"), "minecraft.gamedir");
    if (custom) inspect(configuredPath(base, custom), tlauncher);
    for (const [file, launcher] of [
      ["tlauncher-2.0.properties", tlauncher],
      ["tlauncher.properties", legacy],
    ] as const) {
      const game = join(base, ".minecraft");
      if (fs.existsSync(join(game, file))) {
        inspect(game, launcher);
      }
    }
  }
  if (process.platform === "win32") {
    for (const {launcher, paths} of [...await registryLocations(), ...(readShortcut ? shortcutLocations(readShortcut) : [])])
      for (const path of paths) inspect(path, launcher);
  }
  return { checked: launchers.length, instances: [...found.values()] };
}
const transferGroups = [
  { key: "copyMods", text: "Копируем моды и настройки…", paths: ["mods", "config"] },
  { key: "copyWorlds", text: "Копируем миры…", paths: ["saves"] },
  { key: "copyPacks", text: "Копируем ресурспаки и шейдеры…", paths: ["resourcepacks", "shaderpacks", "screenshots"] },
  { key: "copySettings", text: "Копируем управление и список серверов…", paths: ["options.txt", "servers.dat"] },
] as const;

export type ExternalCopyOptions = Record<(typeof transferGroups)[number]["key"], boolean>;
type CopyFile = { path: string; size: number };

function canSkip(error: unknown) {
  return ["EBUSY", "EACCES", "EPERM", "ENOENT"].includes((error as NodeJS.ErrnoException)?.code || "");
}

async function* userFiles(path: string): AsyncGenerator<CopyFile> {
  if (/^(session\.lock|thumbs\.db|desktop\.ini|\.DS_Store)$/i.test(basename(path))) return;
  let stat: fs.Stats;
  try {
    stat = await fs.promises.lstat(path);
  } catch (error) {
    if (canSkip(error)) return;
    throw error;
  }
  if (stat.isSymbolicLink()) return;
  if (stat.isFile()) {
    yield { path, size: stat.size };
  } else if (stat.isDirectory()) {
    let children: string[];
    try {
      children = await fs.promises.readdir(path);
    } catch (error) {
      if (canSkip(error)) return;
      throw error;
    }
    for (const name of children) yield* userFiles(join(path, name));
  }
}

export async function describeSharedFolders(
  instances: ExternalInstance[],
  infer: (path: string) => Promise<ExternalVersion>,
) {
  for (const item of instances) {
    if (!item.isSharedRoot) continue;
    const [mods, worlds, packs, settings] = await Promise.all(transferGroups.map(async group => {
      let files = 0;
      let bytes = 0;
      for (const path of group.paths) {
        for await (const file of userFiles(join(item.sourceDir, path))) {
          files++;
          bytes += file.size;
        }
      }
      return { files, bytes };
    }));
    Object.assign(item, {
      modsBytes: mods.bytes, worldsBytes: worlds.bytes, packsBytes: packs.bytes,
      settingsBytes: settings.bytes, copyMods: mods.files > 0, copyWorlds: worlds.files > 0,
      copyPacks: packs.files > 0, copySettings: settings.files > 0,
    });
    if (!item.modsCount) continue;
    try {
      const profile = await infer(item.sourceDir);
      // Модуль возвращает 1.21.4 по умолчанию, если в JAR не нашлось версии.
      const inferredVersion = profile.mc !== "1.21.4" ||
        (profile.loader !== "vanilla" && item.availableVersions.some(v =>
          v.mc === profile.mc && v.loader === profile.loader));
      if (!inferredVersion && profile.loader === "vanilla") continue;
      const mc = inferredVersion ? profile.mc : item.mc;
      const loader = profile.loader === "vanilla" ? item.loader : profile.loader;
      const best = item.availableVersions.find(v => v.mc === mc && v.loader === loader) ||
        { mc, loader, build: "" };
      Object.assign(item, best, { detectedModsVersion: inferredVersion });
      item.availableVersions = [best, ...item.availableVersions.filter(v => !sameVersion(v, best))];
    } catch {
      // Если JAR нельзя прочитать, используем профиль лаунчера или установленную версию.
    }
  }
  return instances;
}

type CopyProgress = { text: string; current?: number; total?: number; percent: number };

export async function importExternalInstance(
  sourceDir: string,
  targetDir: string,
  options: ExternalCopyOptions | boolean = true,
  report: (progress: CopyProgress) => void = () => {},
): Promise<{ copiedItems: number; skippedFiles: number }> {
  const source = await fs.promises.realpath(sourceDir);
  const destinationParent = await fs.promises.realpath(dirname(targetDir)).catch(() => resolve(dirname(targetDir)));
  const destination = join(destinationParent, basename(targetDir));
  const inside = relative(source, destination);
  if (!inside || (!inside.startsWith(".." + sep) && inside !== ".." && !isAbsolute(inside))) {
    throw Error("Выберите папку назначения вне исходной сборки");
  }
  await fs.promises.mkdir(targetDir, { recursive: true });
  const groups = transferGroups.filter(group => typeof options === "boolean"
    ? group.key !== "copyWorlds" || options
    : options[group.key]);
  let copiedItems = 0;
  let skippedFiles = 0;
  for (const [index, group] of groups.entries()) {
    const start = 10 + 85 * index / groups.length;
    const end = 10 + 85 * (index + 1) / groups.length;
    report({ text: group.text, percent: start });
    const files: CopyFile[] = [];
    for (const name of group.paths) {
      for await (const file of userFiles(join(source, name))) files.push(file);
    }
    let lastReport = 0;
    for (const [position, file] of files.entries()) {
      const dest = join(targetDir, relative(source, file.path));
      await fs.promises.mkdir(dirname(dest), { recursive: true });
      try {
        await fs.promises.copyFile(file.path, dest, fs.constants.COPYFILE_EXCL);
        copiedItems++;
      } catch (error) {
        if (!canSkip(error)) throw error;
        skippedFiles++;
      }
      const current = position + 1;
      const now = Date.now();
      if (now - lastReport >= 80 || current === files.length) {
        report({ text: group.text, current, total: files.length,
          percent: start + (end - start) * current / files.length });
        lastReport = now;
      }
    }
  }
  return { copiedItems, skippedFiles };
}
