import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  validDir,
  slugifyPackDir,
  reorderPacks,
  normalizeState,
} from "../src/settings";
import { scanExternal } from "../src/launchers";
import { playerFiles, migrate } from "../src/storage";
function fixture(t: { after: (cb: () => void) => void }) {
  const dir = fs.mkdtempSync(join(tmpdir(), "Тест игры "));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test("Папки Windows и транслитерация", () => {
  assert.equal(
    slugifyPackDir("Мой мир!", ["MOY-MIR", "moy-mir-2"]),
    "moy-mir-3",
  );
  for (const name of [
    "../x",
    "CON",
    "nul",
    "PRN",
    "COM1",
    "lpt9",
    "a\\b",
    "a/",
  ])
    assert(!validDir(name));
  assert(validDir(slugifyPackDir("CON", [])));
  assert.equal(
    normalizeState({ packs: [{ id: "legacy", mc: "1.21" }] }).packs[0].dir,
    undefined,
  );
  assert.equal(normalizeState({}).rememberPlayerDefaults, true);
  assert.equal(
    normalizeState({ rememberPlayerDefaults: false }).rememberPlayerDefaults,
    false,
  );
});
test("Порядок сохраняет все сборки", () => {
  const packs = [{ id: "a" }, { id: "b" }];
  assert.deepEqual(reorderPacks(packs, ["b", "a"]), [packs[1], packs[0]]);
  assert.throws(() => reorderPacks(packs, ["a", "a"]));
});
test("Перенос и откат при ошибке сохранения", async (t) => {
  const dir = fixture(t),
    a = join(dir, "Старый"),
    b = join(dir, "Новый");
  fs.mkdirSync(join(a, "instances"), { recursive: true });
  fs.writeFileSync(join(a, "library.json"), "{}");
  fs.writeFileSync(join(a, "instances", "игра"), "123");
  await assert.rejects(
    migrate(
      a,
      join(a, "внутри"),
      () => {},
      () => {},
    ),
  );
  await assert.rejects(
    migrate(
      a,
      b,
      () => {
        throw Error("сбой");
      },
      () => {},
    ),
  );
  assert(!fs.existsSync(join(b, "instances")));
  await migrate(
    a,
    b,
    () => {},
    () => {},
  );
  assert.equal(fs.readFileSync(join(b, "instances", "игра"), "utf8"), "123");
  assert(fs.existsSync(join(a, "library.json")));
  assert(!fs.existsSync(join(a, "instances")));
  await migrate(
    b,
    a,
    () => {},
    () => {},
  );
});
test("Эталоны не заменяют файлы сборки", (t) => {
  const root = fixture(t),
    pack = join(root, "Новая");
  fs.mkdirSync(pack);
  fs.writeFileSync(join(root, "servers.dat"), Buffer.from([0, 255]));
  fs.writeFileSync(join(root, "options.txt"), "a");
  assert.equal(playerFiles(root, root, true), 2);
  fs.writeFileSync(join(pack, "options.txt"), "b");
  assert.equal(playerFiles(root, pack, false), 1);
  assert.equal(fs.readFileSync(join(pack, "options.txt"), "utf8"), "b");
  assert.deepEqual(
    fs.readFileSync(join(pack, "servers.dat")),
    Buffer.from([0, 255]),
  );
});
test("Поиск профилей и повреждённые метаданные", (t) => {
  const root = fixture(t),
    dir = join(root, "Профиль");
  fs.mkdirSync(join(dir, "mods"), { recursive: true });
  fs.writeFileSync(join(dir, "mods", "test.jar"), "");
  fs.writeFileSync(
    join(dir, "profile.json"),
    JSON.stringify({ game_version: "1.20.1", loader: "fabric" }),
  );
  const [row] = scanExternal(root, "Modrinth App");
  assert.equal(row.mc, "1.20.1");
  assert.equal(row.loader, "fabric");
  assert.equal(row.modCount, 1);
  fs.writeFileSync(join(dir, "profile.json"), "{");
  assert.equal(scanExternal(dir).length, 1);
});
