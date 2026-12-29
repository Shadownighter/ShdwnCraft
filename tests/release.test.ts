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
import { cacheFiles, playerFiles, migrate, MigrationAccessError, MigrationTargetError } from "../src/storage";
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

test("Перенос показывает все закрытые папки до копирования и допускает повтор", async t => {
  const root = fixture(t), src = join(root, "source"), dst = join(root, "target");
  const paths = ["pack", "temp"].map(name => join("instances", name));
  for (const path of paths) fs.mkdirSync(join(src, path), {recursive:true});
  fs.writeFileSync(join(src, paths[0], "world"), "data");
  const read = fs.promises.readdir;
  const mock = t.mock.method(fs.promises, "readdir", async (dir: string) => {
    if (paths.some(path => join(src, path) === dir))
      throw Object.assign(new Error("denied"), {code:"EPERM"});
    return read(dir);
  });
  let committed = false;
  const move = () => migrate(src, dst, () => { committed = true; }, () => {});
  await assert.rejects(move(), error => {
    assert(error instanceof MigrationAccessError);
    assert.deepEqual(error.paths.sort(), paths);
    return true;
  });
  assert.equal(committed, false);
  assert.deepEqual(fs.readdirSync(dst), []);
  assert.equal(fs.readFileSync(join(src, paths[0], "world"), "utf8"), "data");
  mock.mock.restore();
  await move();
  assert.equal(committed, true);
  assert.equal(fs.readFileSync(join(dst, paths[0], "world"), "utf8"), "data");
});

test("Очистка кэша не затрагивает каталоги сборок и отката", t => {
  const root = fixture(t);
  for (const dir of ["MyPack.tmp", "Pack.partial", ".rollback-123"]) {
    fs.mkdirSync(join(root,"instances",dir), { recursive:true });
    fs.writeFileSync(join(root,"instances",dir,"world"),"data");
  }
  fs.writeFileSync(join(root,"versions.json"),"[]");
  fs.writeFileSync(join(root,"instances","data.tmp"),"tmp");
  assert.deepEqual(cacheFiles(root).map(x => x.size),[2,3]);
});

test("Изменение проверенного файла при копировании другой папки отменяет перенос", async t => {
  const dir = fixture(t), src = join(dir,"src"), dst = join(dir,"dst");
  for (const folder of ["game","instances"]) fs.mkdirSync(join(src,folder),{recursive:true});
  const file = join(src,"game","file");
  fs.writeFileSync(file,"before");
  let committed = false;
  await assert.rejects(migrate(src,dst,()=>{committed=true;},text=>{
    if (text.startsWith("Копируем") && text.includes("2 из 2")) fs.writeFileSync(file,"changed");
  }), /изменились/);
  assert.equal(committed,false);
  assert.equal(fs.readFileSync(file,"utf8"),"changed");
  assert.deepEqual(fs.readdirSync(dst),[]);
});

test("Новые файлы в старой папке не удаляются после переключения пути", async t => {
  const dir = fixture(t), src = join(dir,"src"), dst = join(dir,"dst");
  fs.mkdirSync(join(src,"instances"),{recursive:true});
  const file = join(src,"instances","world");
  fs.writeFileSync(file,"before");
  const left = await migrate(src,dst,()=>{
    fs.writeFileSync(file,"changed");
    fs.writeFileSync(file+".new","new");
  },()=>{});
  assert.deepEqual(left,["instances"]);
  assert.equal(fs.readFileSync(file,"utf8"),"changed");
  assert.equal(fs.readFileSync(file+".new","utf8"),"new");
  assert.equal(fs.readFileSync(join(dst,"instances","world"),"utf8"),"before");
});

test("Отказ записи в новой папке не выдаётся за ошибку чтения сборки", async t => {
  const dir = fixture(t), src = join(dir,"src"), dst = join(dir,"dst");
  fs.mkdirSync(join(src,"instances"),{recursive:true});
  t.mock.method(fs.promises,"mkdtemp",async ()=>{
    throw Object.assign(new Error("denied"),{code:"EPERM",path:dst});
  });
  await assert.rejects(migrate(src,dst,()=>{},()=>{}),MigrationTargetError);
  assert(fs.existsSync(join(src,"instances")));
});

test("При откате сохраняются сторонние файлы в новой папке", async t => {
  const dir = fixture(t), src = join(dir,"src"), dst = join(dir,"dst");
  fs.mkdirSync(join(src,"instances"), {recursive:true});
  fs.writeFileSync(join(src,"instances","world"),"data");
  await assert.rejects(migrate(src,dst,()=>{
    fs.writeFileSync(join(dst,"instances","other"),"new");
    throw Error("Ошибка сохранения");
  },()=>{}), /остались копии/);
  assert.equal(fs.readFileSync(join(dst,"instances","other"),"utf8"),"new");
  assert.equal(fs.readFileSync(join(src,"instances","world"),"utf8"),"data");
  assert(!fs.existsSync(join(dst,"instances","world")));
});
