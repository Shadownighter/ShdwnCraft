import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import {
  detectExternalLaunchersFromPaths,
  importExternalInstance,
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
