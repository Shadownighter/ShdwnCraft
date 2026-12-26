import test from "node:test";
import assert from "node:assert/strict";
import {
  validate,
  localName,
  goodId,
  memory,
  loaders,
  isValidPackIcon,
  normalizeState,
  readProfileTheme,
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
  assert.equal(next.adaptiveGlow, true);
  assert.equal(next.density, "default");
  assert.equal(next.fontStyle, "sans");
  assert.equal(next.packs[0].cover, "");
  assert.equal(next.packs[0].accountId, "");

  const custom = normalizeState({
    ...legacy,
    theme: "charcoal",
    closeAction: "quit",
    launchAction: "keep",
    defaultRam: 4096,
    defaultJava: "C:/Java/bin/javaw.exe",
    discordRpc: false,
    adaptiveGlow: false,
    density: "compact",
    fontStyle: "gaming",
  });
  assert.equal(custom.theme, "charcoal");
  assert.equal(custom.closeAction, "quit");
  assert.equal(custom.launchAction, "keep");
  assert.equal(custom.defaultRam, 4096);
  assert.equal(custom.defaultJava, "C:/Java/bin/javaw.exe");
  assert.equal(custom.discordRpc, false);
  assert.equal(custom.adaptiveGlow, false);
  assert.equal(custom.density, "compact");
  assert.equal(custom.fontStyle, "gaming");
  assert.equal(next.memoryMode, "auto");

  // Бесшовная миграция с 1.0.0-rc.1 и повреждёнными/устаревшими полями
  const brokenRc1 = normalizeState({
    packs: [
      { id: "p-ok", name: "", mc: "1.21.4", loader: "unknown", icon: "javascript:bad", ram: -5 },
      { bad: true },
    ],
    users: [{ id: "local:a", name: "Alex", kind: "Локальный" }, { id: "bad", kind: "Other" }],
    current: "missing-id",
    active: "missing-user",
    memoryMode: "smooth",
  });
  assert.equal(brokenRc1.packs.length, 1);
  assert.equal(brokenRc1.packs[0].name, "Minecraft 1.21.4");
  assert.equal(brokenRc1.packs[0].loader, "vanilla");
  assert.equal(brokenRc1.packs[0].icon, "auto");
  assert.equal(brokenRc1.packs[0].ram, 0);
  assert.equal(brokenRc1.current, "p-ok");
  assert.equal(brokenRc1.active, "local:a");
  assert.equal(brokenRc1.memoryMode, "smooth");
});

test("валидация умных иконок сборки", () => {
  assert.equal(isValidPackIcon("auto"), true);
  assert.equal(isValidPackIcon("emblem:sword"), true);
  assert.equal(isValidPackIcon("file:icon-abc123.png"), true);
  assert.equal(
    isValidPackIcon("https://cdn.modrinth.com/data/AANobbMI/icon.png"),
    true,
  );
  assert.equal(isValidPackIcon("◇"), true);
  assert.equal(isValidPackIcon("emblem:invalid"), false);
  assert.equal(isValidPackIcon("file:../bad.png"), false);
  assert.equal(isValidPackIcon("javascript:alert(1)"), false);
  assert.equal(isValidPackIcon("https://evil.example/icon.png"), false);
});

test("Масштаб сохраняется после перезапуска, неизвестные значения включают авто", () => {
  const saved = JSON.stringify(normalizeState({uiScale: 150}));
  assert.equal(normalizeState(JSON.parse(saved)).uiScale, 150);
  assert.equal(normalizeState({uiScale: 900}).uiScale, 0);
  assert.equal(normalizeState({}).uiScale, 0);
});

test("Цвета фона игрока сохраняются вместе с параметрами подсветки", () => {
  const theme = {style:"gradient",color:"#ac9412",end:"#2367fd",dynamic:true,cover:true};
  assert.deepEqual(normalizeState(JSON.parse(JSON.stringify({profileTheme:theme}))).profileTheme, theme);
  assert.equal(readProfileTheme({...theme,end:"invalid"})?.end, undefined);
});
