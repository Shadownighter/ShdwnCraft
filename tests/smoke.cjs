const { _electron } = require("playwright"),
  fs = require("fs"),
  os = require("os"),
  path = require("path"),
  assert = require("node:assert/strict");

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "shd-test-"));
  let app;
  try {
    app = await _electron.launch({
      args: [
        ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []),
        "--user-data-dir=" + home,
        process.env.SHD_TEST_APP || ".",
      ],
      timeout: 15000,
    });
    const w = await app.firstWindow({ timeout: 15000 });
    w.setDefaultTimeout(8000);
    let errors = [];
    w.on("pageerror", (e) => errors.push(e.message));
    const idle = () =>
      w.waitForFunction(() => !document.body.classList.contains("busy"));
    const click = async (id) => {
      await idle();
      await w.locator(`[data-cmd="${id}"]`).first().click();
      await idle();
    };
    const check = async (text) =>
      w.getByText(text, { exact: true }).first().waitFor();

    await check("Твоя первая сборка");

    // Профиль
    await click("nav:Users");
    await w.fill("#nickname", "Test_Profile");
    await click("offline");
    await check("Test_Profile");

    // Настройки: подключения, темы, low-spec, хранилище
    await click("nav:Settings");
    await w.getByText("Расширенные параметры подключений (для владельца)").click();
    await click("providersDialog");
    await w.locator("#SHD_CF_KEY").waitFor();
    assert.equal(
      await w.locator("#SHD_CF_KEY").getAttribute("type"),
      "password",
    );
    await click("cancel");
    await w.selectOption("#theme", "obsidian");
    await w.uncheck("#motion");
    await w.check("#lowSpec");
    await click("theme");
    await w.waitForSelector("body.still.low-spec");
    assert.equal(await w.locator("html").getAttribute("data-theme"), "obsidian");
    await click("storageInfo");
    await w.getByText("Игра и Java", { exact: true }).waitFor();

    // Редактор скинов: заливка, undo, redo, ракурсы
    await click("nav:Shirt");
    await click("fill");
    await w.locator("#paint").click();
    await click("undo");
    await click("redo");
    await click("cam:front");

    // Каталог
    await click("nav:Compass");
    await click("type:mod");

    // Создание сборки без сети (через кэш versions.json)
    await click("nav:House");
    fs.writeFileSync(
      path.join(home, "versions.json"),
      JSON.stringify([
        { id: "1.21.1", type: "release" },
        { id: "24w03a", type: "snapshot" },
      ]),
    );
    await app.evaluate(() => {
      globalThis.fetch = async () => {
        throw Error("Offline fixture");
      };
    });

    await click("new");
    await w.fill("#name", "Мир №1");
    await w.selectOption("#loader", "fabric");
    await click("savePack");
    await w.locator("#choose").waitFor();

    const db = JSON.parse(
      fs.readFileSync(path.join(home, "library.json"), "utf8"),
    );
    const game = path.join(home, "instances", db.current),
      saves = path.join(game, "saves"),
      world = path.join(saves, "Test");
    fs.mkdirSync(world);
    fs.writeFileSync(path.join(world, "level.dat"), "snapshot 1");
    fs.writeFileSync(path.join(game, "mods", "example.jar"), "test");

    await click("dir:mods");
    await click("toggle:0");
    await w.getByText("Включить", { exact: true }).waitFor();
    assert(fs.existsSync(path.join(game, "mods", "example.jar.disabled")));

    // Проверка восстановления мира из бэкапа с метаданными
    fs.writeFileSync(path.join(world, "level.dat"), "current");
    await click("restoreList");
    await w.locator('[data-cmd^="restore:"]').first().click();
    await w.locator("dialog").waitFor({ state: "hidden" });
    assert.equal(
      fs.readFileSync(path.join(world, "level.dat"), "utf8"),
      "current",
    );
    const copy = fs
      .readdirSync(saves)
      .find((n) => n.startsWith("Test-restored-"));
    assert(copy);
    assert.equal(
      fs.readFileSync(path.join(saves, copy, "level.dat"), "utf8"),
      "snapshot 1",
    );

    // Снапшот-сборка
    await click("new");
    await w.fill("#name", "Второй мир");
    await w.selectOption("#channel", "snapshot");
    await click("savePack");
    await w.waitForSelector("#choose");
    const second = JSON.parse(
      fs.readFileSync(path.join(home, "library.json"), "utf8"),
    );
    assert.notEqual(second.current, db.current);
    assert.equal(second.packs[1].mc, "24w03a");

    // Ручной файл и клонирование
    await w.selectOption("#choose", db.current);
    await idle();
    await w.waitForSelector('[data-cmd="toggle:0"]');
    const fixture = path.join(home, "local.jar");
    fs.writeFileSync(fixture, "fixture");
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
      dialog.showMessageBox = async () => ({ response: 1 });
    }, fixture);
    await click("manualFile");
    await w.getByText("local.jar", { exact: true }).first().waitFor();
    assert.equal(
      fs.readFileSync(path.join(game, "mods", "local.jar"), "utf8"),
      "fixture",
    );

    fs.writeFileSync(path.join(game, "options.txt"), "fixture settings");
    await click("clone");
    await w.waitForFunction(
      () => document.querySelectorAll("#choose option").length === 3,
    );
    const cloned = path.join(
      home,
      "instances",
      await w.locator("#choose").inputValue(),
    );
    assert.notEqual(cloned, game);
    assert.equal(
      fs.readFileSync(path.join(cloned, "options.txt"), "utf8"),
      "fixture settings",
    );
    assert(fs.existsSync(path.join(cloned, "mods", "example.jar.disabled")));
    assert.deepEqual(fs.readdirSync(path.join(cloned, "saves")), []);

    // Проверка избранного и компактного окна (1366x768 @ 125% DPI ~ 1090x610)
    await w.setViewportSize({ width: 1090, height: 610 });
    const activePackId = await w.locator("#choose").inputValue();
    await click("favPack:" + activePackId);
    await click("nav:House");
    await check("Мир №1");
    const overflow = await w.evaluate(() => {
      const m = document.querySelector("main");
      return m ? m.scrollWidth - m.clientWidth : 0;
    });
    assert(overflow <= 2, "Обнаружено горизонтальное переполнение: " + overflow);

    assert.equal(errors.length, 0, errors.join(";"));
    console.log("Electron UI + IPC: PASS");
  } finally {
    if (app) await app.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
