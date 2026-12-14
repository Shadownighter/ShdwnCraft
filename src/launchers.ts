import * as fs from "node:fs";
import { basename, join } from "node:path";

export type ExternalInstance = {
  id: string;
  launcher: string;
  name: string;
  mc: string;
  loader: "vanilla" | "fabric" | "forge" | "neoforge" | "quilt";
  build: string;
  sourceDir: string;
  modCount: number;
  hasSaves: boolean;
};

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
      } else if (uid === "net.neoforged") {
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

function scanMmcRoot(rootDir: string, launcherName: string): ExternalInstance[] {
  if (!fs.existsSync(rootDir)) return [];
  const out: ExternalInstance[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const e of entries) {
    if (!e.isDirectory() || e.isSymbolicLink() || e.name.startsWith(".")) continue;
    const instRoot = join(rootDir, e.name);
    const cfg = join(instRoot, "instance.cfg");
    const mmc = join(instRoot, "mmc-pack.json");
    if (!fs.existsSync(cfg) && !fs.existsSync(mmc)) continue;
    const gameDir = fs.existsSync(join(instRoot, ".minecraft"))
      ? join(instRoot, ".minecraft")
      : fs.existsSync(join(instRoot, "minecraft"))
        ? join(instRoot, "minecraft")
        : instRoot;
    const meta = parseMmcPack(mmc);
    const name = parseIniName(cfg, e.name);
    const modCount = countFiles(join(gameDir, "mods"), /\.jar(\.disabled)?$/i);
    const hasSaves =
      fs.existsSync(join(gameDir, "saves")) &&
      fs
        .readdirSync(join(gameDir, "saves"), { withFileTypes: true })
        .some((s) => s.isDirectory() && fs.existsSync(join(gameDir, "saves", s.name, "level.dat")));
    out.push({
      id: `${launcherName}:${instRoot}`,
      launcher: launcherName,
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
  if (head === "fabric" || head === "forge" || head === "neoforge" || head === "quilt") {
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
      const name = String(info?.name || e.name).trim().slice(0, 60) || e.name;
      const mc = String(info?.gameVersion || "1.21.4");
      const { loader, build } = parseCfLoader(info?.baseModLoader?.name || "");
      const modCount = countFiles(join(dir, "mods"), /\.jar(\.disabled)?$/i);
      const hasSaves =
        fs.existsSync(join(dir, "saves")) &&
        fs
          .readdirSync(join(dir, "saves"), { withFileTypes: true })
          .some((s) => s.isDirectory() && fs.existsSync(join(dir, "saves", s.name, "level.dat")));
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

function scanVanillaDotMinecraft(dotMc: string): ExternalInstance[] {
  if (!fs.existsSync(dotMc)) return [];
  const modCount = countFiles(join(dotMc, "mods"), /\.jar(\.disabled)?$/i);
  const savesDir = join(dotMc, "saves");
  const hasSaves =
    fs.existsSync(savesDir) &&
    fs
      .readdirSync(savesDir, { withFileTypes: true })
      .some((s) => s.isDirectory() && fs.existsSync(join(savesDir, s.name, "level.dat")));
  if (!modCount && !hasSaves && !fs.existsSync(join(dotMc, "options.txt"))) {
    return [];
  }
  let mc = "1.21.4";
  const versionsDir = join(dotMc, "versions");
  if (fs.existsSync(versionsDir)) {
    try {
      const vers = fs
        .readdirSync(versionsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /^1\.\d+(\.\d+)?$|^26\.\d+(\.\d+)?$/.test(d.name))
        .map((d) => d.name)
        .sort()
        .reverse();
      if (vers[0]) mc = vers[0];
    } catch {
      // ignore
    }
  }
  return [
    {
      id: `Vanilla:${dotMc}`,
      launcher: "Обычный Minecraft",
      name: "Обычный Minecraft (.minecraft)",
      mc,
      loader: "vanilla",
      build: "",
      sourceDir: dotMc,
      modCount,
      hasSaves,
    },
  ];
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

export function detectExternalLaunchers(): ExternalInstance[] {
  const appData = process.env.APPDATA || "";
  const userProfile = process.env.USERPROFILE || "";
  return detectExternalLaunchersFromPaths({
    prismInstances: appData ? [join(appData, "PrismLauncher", "instances")] : [],
    multimcInstances: [
      ...(appData ? [join(appData, "MultiMC", "instances")] : []),
      "C:\\MultiMC\\instances",
    ],
    curseforgeInstances: userProfile
      ? [join(userProfile, "curseforge", "minecraft", "Instances")]
      : [],
    dotMinecraft: appData ? [join(appData, ".minecraft")] : [],
  });
}

export async function importExternalInstance(
  sourceDir: string,
  targetDir: string,
  includeSaves = true,
): Promise<{ copiedItems: number }> {
  const entries = [
    "mods",
    "resourcepacks",
    "shaderpacks",
    "config",
    "defaultconfigs",
    "options.txt",
    "servers.dat",
    ...(includeSaves ? ["saves"] : []),
  ];
  fs.mkdirSync(targetDir, { recursive: true });
  let copiedItems = 0;
  for (const name of entries) {
    const src = join(sourceDir, name);
    if (!fs.existsSync(src)) continue;
    const st = fs.lstatSync(src);
    if (st.isSymbolicLink()) continue;
    const dst = join(targetDir, name);
    await fs.promises.cp(src, dst, {
      recursive: true,
      force: true,
      filter: (p) => !fs.lstatSync(p).isSymbolicLink(),
    });
    copiedItems++;
  }
  for (const ensureDir of ["mods", "resourcepacks", "shaderpacks", "saves", "config"]) {
    fs.mkdirSync(join(targetDir, ensureDir), { recursive: true });
  }
  void basename(targetDir);
  return { copiedItems };
}
