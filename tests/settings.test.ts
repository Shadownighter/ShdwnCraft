import test from "node:test";
import assert from "node:assert/strict";
import {
  validate,
  localName,
  goodId,
  memory,
  loaders,
  normalizeState,
} from "../src/settings";

test("не допускаем пути вместо идентификатора", () => {
  for (const s of ["a/b", "..", "1..2", "D:", "x\\y", "abc.", ""])
    assert.equal(goodId(s), false);
  for (const s of ["1.20.1", "26.2-rc-1", "24w10a"]) assert(goodId(s));
});

test("память с учётом модов и ОС", () => {
  assert.equal(memory(115, 8192, "forge"), 4096);
  assert.equal(memory(115, 32768, "fabric"), 8192);
  assert.equal(memory(0, 16384, "vanilla"), 3072);
});

test("профиль и загрузчики", () => {
  assert.equal(localName(" Shadownighter "), "Shadownighter");
  assert.throws(() => localName(" bad.user"));
  for (const loader of loaders) {
    const p = {
      id: "",
      mc: "1.21",
      loader,
      name: "Пример",
      java: "",
      build: "",
      ram: 0,
      icon: "◇",
      jvmArgs: "-XX:+UseG1GC",
      windowWidth: 1280,
      windowHeight: 720,
    };
    assert.equal(validate(p), p);
    assert.throws(() => validate({ ...p, ram: -1 }));
    assert.throws(() => validate({ ...p, loader: "bad" }));
    assert.throws(() => validate({ ...p, jvmArgs: "bad\narg" }));
    assert.throws(() => validate({ ...p, windowWidth: 100 }));
    assert.throws(() => validate({ ...p, cover: "../secret.png" }));
  }
});

test("миграция состояния 0.2.0 к актуальной схеме", () => {
  const legacy = {
    packs: [
      {
        id: "p1",
        name: "Old",
        mc: "1.20.1",
        loader: "fabric",
        build: "",
        icon: "◇",
        ram: 0,
        java: "",
      },
    ],
    users: [],
    current: "p1",
    active: "",
    color: "#ae8bff",
    motion: true,
    theme: "night",
  };
  const next = normalizeState(legacy);
  assert.equal(next.theme, "night");
  assert.equal(next.lowSpec, false);
  assert.equal(next.backupLimit, 10);
  assert.deepEqual(next.favoriteProjects, []);
  assert.equal(next.packs[0].favorite, false);
  assert.equal(next.packs[0].playTime, 0);
  assert.equal(next.closeAction, "tray");
  assert.equal(next.launchAction, "tray");
  assert.equal(next.defaultRam, 0);
  assert.equal(next.defaultJava, "");
  assert.equal(next.discordRpc, true);
  assert.equal(next.packs[0].cover, "");
  assert.equal(next.packs[0].accountId, "");

  const custom = normalizeState({
    ...legacy,
    closeAction: "quit",
    launchAction: "keep",
    defaultRam: 4096,
    defaultJava: "C:/Java/bin/javaw.exe",
    discordRpc: false,
  });
  assert.equal(custom.closeAction, "quit");
  assert.equal(custom.launchAction, "keep");
  assert.equal(custom.defaultRam, 4096);
  assert.equal(custom.defaultJava, "C:/Java/bin/javaw.exe");
  assert.equal(custom.discordRpc, false);
});
