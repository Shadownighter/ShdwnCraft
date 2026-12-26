import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import {
  describeSharedFolders,
  detectExternalLaunchersFromPaths,
  scanExternal,
  importExternalInstance,
  readInstanceIcon,
  readInstanceCover,
} from "../src/launchers";

test("Поиск и перенос сборок из Prism, CurseForge и .minecraft (включая кириллицу)", async () => {
  const root = fs.mkdtempSync(join(os.tmpdir(), "shd-кириллица-"));
  try {
    // Prism Launcher instance
    const prismDir = join(root, "Prism", "instances", "MyPack");
    fs.mkdirSync(join(prismDir, ".minecraft", "mods"), { recursive: true });
    fs.writeFileSync(join(prismDir, "instance.cfg"), "name=Create Техно\n");
    fs.writeFileSync(
      join(prismDir, "mmc-pack.json"),
      JSON.stringify({
        components: [
          { uid: "net.minecraft", version: "1.21.1" },
          { uid: "net.fabricmc.fabric-loader", version: "0.16.9" },
        ],
      }),
    );
    fs.writeFileSync(join(prismDir, ".minecraft", "mods", "create.jar"), "jar");
    fs.writeFileSync(join(prismDir, ".minecraft", "options.txt"), "fov:90");
    fs.writeFileSync(join(prismDir, ".minecraft", "servers.dat"), "srv");

    // CurseForge App instance
    const cfDir = join(root, "CF", "AllTheMods");
    fs.mkdirSync(join(cfDir, "saves", "World1"), { recursive: true });
    fs.writeFileSync(join(cfDir, "saves", "World1", "level.dat"), "lvl");
    fs.writeFileSync(
      join(cfDir, "minecraftinstance.json"),
      JSON.stringify({
        name: "ATM Фикстура",
        gameVersion: "1.21.1",
        baseModLoader: { name: "neoforge-21.1.77" },
      }),
    );

    // Обычный .minecraft
    const vanillaDir = join(root, ".minecraft");
    fs.mkdirSync(join(vanillaDir, "versions", "1.21.4"), { recursive: true });
    fs.writeFileSync(join(vanillaDir, "options.txt"), "lang:ru_ru");

    const detected = detectExternalLaunchersFromPaths({
      prismInstances: [join(root, "Prism", "instances")],
      curseforgeInstances: [join(root, "CF")],
      dotMinecraft: [vanillaDir],
    });
    assert.equal(detected.length, 3);

    const prism = detected.find((x) => x.launcher === "Prism Launcher")!;
    assert.equal(prism.name, "Create Техно");
    assert.equal(prism.mc, "1.21.1");
    assert.equal(prism.loader, "fabric");
    assert.equal(prism.build, "0.16.9");
    assert.equal(prism.modCount, 1);

    const cf = detected.find((x) => x.launcher === "CurseForge App")!;
    assert.equal(cf.loader, "neoforge");
    assert.equal(cf.build, "21.1.77");
    assert.equal(cf.hasSaves, true);

    const target = join(root, "Imported", "Target");
    const res = await importExternalInstance(prism.sourceDir, target, true);
    assert(res.copiedItems >= 3);
    assert.equal(fs.readFileSync(join(target, "options.txt"), "utf8"), "fov:90");
    assert.equal(fs.readFileSync(join(target, "servers.dat"), "utf8"), "srv");
    assert(fs.existsSync(join(target, "mods", "create.jar")));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("Общая папка Legacy даёт одну запись и переносит только выбранные файлы", async () => {
  const root = fs.mkdtempSync(join(os.tmpdir(), "shd-shared-"));
  try {
    const game = join(root, ".minecraft");
    const files = {
      "mods/sample-forge-1.19.2.jar": "mod",
      "config/sample.toml": "setting",
      "saves/Shared World/level.dat": "world",
      "saves/Shared World/session.lock": "lock",
      "resourcepacks/texture.zip": "texture",
      "shaderpacks/effects.zip": "shaders",
      "screenshots/shot.png": "screenshot",
      "options.txt": "controls",
      "servers.dat": "servers",
      "assets/indexes/13.json": "cache",
      "libraries/test/library.jar": "library",
      "versions/1.19.2/1.19.2.json": "{}",
      "versions/1.20.1/1.20.1.json": "{}",
      "versions/1.21.4/1.21.4.json": "{}",
      "launcher_profiles.json": JSON.stringify({
        selectedProfile: "vanilla",
        profiles: { vanilla: { lastVersionId: "1.20.1" } },
      }),
    };
    for (const [relative, content] of Object.entries(files)) {
      const file = join(game, relative);
      fs.mkdirSync(join(file, ".."), { recursive: true });
      fs.writeFileSync(file, content);
    }

    const found = scanExternal(game, "Legacy Launcher");
    assert.equal(found.length, 1);
    assert.equal(found[0].mc, "1.20.1");
    await describeSharedFolders(found, async (path) => {
      assert.equal(path, game);
      return { mc: "1.19.2", loader: "forge", build: "" };
    });
    const [shared] = found;
    assert(shared.isSharedRoot);
    assert.equal(shared.mc, "1.19.2");
    assert.equal(shared.loader, "forge");
    assert.deepEqual(new Set(shared.availableVersions.map(version => version.mc)), new Set(["1.19.2", "1.20.1", "1.21.4"]));
    assert.equal(shared.modsCount, 1);
    assert.equal(shared.modsBytes, Buffer.byteLength("modsetting"));
    assert.equal(shared.worldsCount, 1);
    assert.equal(shared.worldsBytes, Buffer.byteLength("world"));
    assert.equal(shared.packsCount, 2);
    assert.equal(shared.packsBytes, Buffer.byteLength("textureshadersscreenshot"));

    const target = join(root, "Imported");
    const progress: { text: string; percent: number }[] = [];
    await importExternalInstance(game, target, {
      copyMods: true, copyWorlds: true, copyPacks: false, copySettings: false,
    }, update => progress.push(update));
    assert.deepEqual(fs.readdirSync(target).sort(), ["config", "mods", "saves"]);
    assert.deepEqual(fs.readdirSync(join(target, "saves", "Shared World")), ["level.dat"]);
    assert.equal(fs.readFileSync(join(target, "mods", "sample-forge-1.19.2.jar"), "utf8"), "mod");
    for (const [relative, content] of Object.entries(files)) {
      assert.equal(fs.readFileSync(join(game, relative), "utf8"), content);
    }
    assert(progress.some(update => update.text === "Копируем миры…"));
    assert(progress.every((update, i) => i === 0 || update.percent >= progress[i - 1].percent));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("Импорт иконки из CurseForge, локального файла и каталога Prism", async t => {
  const root = fs.mkdtempSync(join(os.tmpdir(), "shd-icon-"));
  t.after(() => fs.rmSync(root, {recursive:true,force:true}));
  const pack = join(root,"instances","Example");
  const game = join(pack,".minecraft");
  fs.mkdirSync(game,{recursive:true});
  const png = Buffer.from("image fixture");
  const decode = (b:Buffer) => b.equals(png) ? b : undefined;
  const url = "https://media.forgecdn.net/avatars/thumbnails/879/602/256/256/test.png";
  const request = t.mock.method(globalThis, "fetch", async (input:URL) => {
    assert.equal(input.href, url);
    return new Response(new Uint8Array(png));
  });
  const meta = join(pack,"minecraftinstance.json");
  fs.writeFileSync(meta,JSON.stringify({installedModpack:{thumbnailUrl:url}}));
  fs.writeFileSync(join(pack,"icon.png"),png);
  assert.deepEqual(await readInstanceIcon(pack,decode),png);
  assert.equal(request.mock.callCount(),0);
  fs.writeFileSync(join(pack,"icon.png"),"broken");
  assert.deepEqual(await readInstanceIcon(pack,decode),png);
  assert.equal(request.mock.callCount(),1);
  fs.writeFileSync(meta,JSON.stringify({icon:"../../private.png",iconUrl:"https://example.org/icon.png"}));
  fs.writeFileSync(join(root,"private.png"),png);
  assert.equal(await readInstanceIcon(pack,decode),undefined);
  assert.equal(request.mock.callCount(),1);
  fs.writeFileSync(join(pack,"instance.cfg"),"iconKey=MyPack");
  fs.mkdirSync(join(root,"icons"));
  fs.writeFileSync(join(root,"icons","MyPack.png"),png);
  assert.deepEqual(await readInstanceIcon(game,decode),png);
});

test("Различаем лаунчеры при ручном выборе каталога и не путаем ATLauncher с TLauncher", t => {
  const root = fs.mkdtempSync(join(os.tmpdir(), "shd-sources-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [dir, label] of [
    ["PineconeMC","PineconeMC"], ["TL Legacy","Legacy Launcher / TL Legacy"],
    ["TLauncher","TLauncher"], ["com.modrinth.theseus","Modrinth App"],
    ["Ely Prism Launcher","ElyPrismLauncher"], ["PrismLauncher","Prism Launcher"],
    ["MultiMC","MultiMC"], ["CurseForge","CurseForge App"], ["ATLauncher","ATLauncher"],
    ["gdlauncher_carbon","GDLauncher"], [".sklauncher","SKlauncher"], [".minecraft","Обычный Minecraft"],
  ]) {
    const folder = join(root,dir);
    fs.mkdirSync(join(folder,"mods"), {recursive:true});
    assert.equal(scanExternal(folder)[0]?.launcher, label, dir);
  }
});

test("Конфиг ElyPrismLauncher важнее общего имени Prism, пустая копия не дублирует игру", t => {
  const root = fs.mkdtempSync(join(os.tmpdir(), "shd-ely-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const data = join(root,"PrismLauncher");
  const instances = join(data,"instances");
  for (const folder of [data,instances]) {
    fs.mkdirSync(join(folder,"Test"),{recursive:true});
    fs.writeFileSync(join(folder,"Test","mmc-pack.json"),"{}");
  }
  fs.mkdirSync(join(data,"Test","minecraft","mods"),{recursive:true});
  fs.writeFileSync(join(data,"prismlauncher.cfg"),"");
  assert.equal(scanExternal(data)[0]?.launcher,"Prism Launcher");
  fs.writeFileSync(join(data,"elyprismlauncher.cfg"),"");
  const rows = scanExternal(data);
  assert.equal(rows.length,1);
  assert.equal(rows[0].launcher,"ElyPrismLauncher");
  assert.equal(rows[0].sourceDir,join(data,"Test","minecraft"));
  fs.mkdirSync(join(instances,"Other","minecraft"),{recursive:true});
  fs.writeFileSync(join(instances,"Other","instance.cfg"),"name=Other");
  assert.equal(detectExternalLaunchersFromPaths({prismInstances:[instances]})[0]?.launcher,"ElyPrismLauncher");
});

test("Обложка импортируется отдельно от иконки и не читает файлы за пределами сборки", async t => {
  const root = fs.mkdtempSync(join(os.tmpdir(), "shd-cover-"));
  t.after(() => fs.rmSync(root, {recursive:true,force:true}));
  const pack = join(root,"Test");
  const game = join(pack,"minecraft");
  fs.mkdirSync(game,{recursive:true});
  fs.writeFileSync(join(pack,"icon.png"),"icon");
  fs.writeFileSync(join(root,"private.jpg"),"private");
  fs.writeFileSync(join(pack,"profile.json"),JSON.stringify({cover:"../private.jpg"}));
  const decode = (b:Buffer) => b.toString() === "broken" ? undefined : b;
  assert.equal(await readInstanceCover(game,decode),undefined);
  fs.writeFileSync(join(game,"cover.png"),"broken");
  fs.writeFileSync(join(pack,"banner.webp"),"banner");
  assert.equal((await readInstanceCover(game,decode))?.toString(),"banner");
  fs.writeFileSync(join(pack,"profile.json"),JSON.stringify({backgroundImage:"art.jpg"}));
  fs.writeFileSync(join(pack,"art.jpg"),"art");
  assert.equal((await readInstanceCover(game,decode))?.toString(),"art");
  assert.equal((await readInstanceIcon(game,decode))?.toString(),"icon");
});

test("Поиск обложки в каталогах только при отсутствии оригинала и только с доверенных CDN", async t => {
  const root = fs.mkdtempSync(join(os.tmpdir(), "shd-cover-search-"));
  t.after(() => fs.rmSync(root, {recursive:true,force:true}));
  const url = "https://cdn.modrinth.com/data/abc/images/art.png";
  const lookup = t.mock.fn(async () => ["https://example.org/art.png",url]);
  const request = t.mock.method(globalThis, "fetch", async (input:URL) => {
    assert.equal(input.href,url);
    return new Response("catalog");
  });
  const read = () => readInstanceCover(root, bytes => bytes, lookup);
  fs.writeFileSync(join(root,"cover.png"),"original");
  assert.equal((await read())?.toString(),"original");
  assert.equal(lookup.mock.callCount(),0);
  fs.unlinkSync(join(root,"cover.png"));
  assert.equal((await read())?.toString(),"catalog");
  assert.equal(request.mock.callCount(),1);
});
