const { _electron } = require("playwright"),
  fs = require("fs"),
  os = require("os"),
  path = require("path"),
  assert = require("node:assert/strict");

// Минимальный валидный 1x1 PNG для теста галереи скриншотов
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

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
      env: { ...process.env, SHD_TEST_NO_TRAY: "1" },
      timeout: 15000,
    });
    const w = await app.firstWindow({ timeout: 15000 });
    w.setDefaultTimeout(15000);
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

    // Стартовый экран: увеличенный Hero + Обзор лаунчера + frameless titlebar
    await check("Твой мир — твои правила");
    await check("Обзор лаунчера");
    const heroBox = await w.locator(".home-hero").boundingBox();
    assert(heroBox && Math.round(heroBox.height) >= 350, "Hero-баннер должен быть увеличен: " + heroBox?.height);
    await w.locator('[data-win="minimize"]').waitFor();
    await w.locator('[data-win="close"]').waitFor();

    // Empty State в Моих сборках (3 стилизованные карточки)
    await click("nav:Boxes");
    await check("Создать с нуля");
    await check("Выбрать в каталоге");
    await check("Импортировать архив");

    // Профили + отмена входа Ely.by + Account Switcher Popover в шапке
    await click("nav:Users");
    await w.fill("#nickname", "Test_Profile");
    await click("offline");
    await check("Test_Profile");

    await w.fill("#nickname", "Second_Player");
    await click("offline");
    await check("Second_Player");

    await click("toggleAccountPopover");
    await w.locator("#account-popover").waitFor();
    await w.locator('#account-popover [data-cmd^="switchAccount:local:test_profile"]').click();
    await idle();
    await w.waitForFunction(
      () => document.querySelector(".tb-user")?.textContent?.includes("Test_Profile"),
    );

    await app.evaluate(({ shell }) => {
      shell.openExternal = async () => {};
    });
    await w.locator('[data-cmd="auth:Ely.by"]').click();
    await check("Вход через Ely.by");
    await w.locator('dialog [data-cmd="cancelOp"]').click();
    await w.locator("dialog").waitFor({ state: "hidden" });
    await idle();

    // Настройки: подключения, мини-карточки тем, плотность, шрифт, RAM-пресеты, трей, Discord RPC, хранилище
    await click("nav:Settings");
    await click("providersDialog");
    await w.locator("#SHD_CF_KEY").waitFor();
    await w.locator("#SHD_DISCORD_ID").waitFor();
    assert.equal(
      await w.locator("#SHD_CF_KEY").getAttribute("type"),
      "password",
    );
    await click("cancel");

    await w.uncheck("#set-discordRpc");
    await idle();
    await click("setTheme:obsidian");
    await w.waitForFunction(
      () => document.documentElement.getAttribute("data-theme") === "obsidian",
    );
    await click("setDensity:compact");
    await w.waitForFunction(
      () => document.documentElement.getAttribute("data-density") === "compact",
    );
    await click("setFont:gaming");
    await w.waitForFunction(
      () => document.documentElement.getAttribute("data-font") === "gaming",
    );
    await click("setRamPreset:4096");
    await w.getByText("4096 МБ").first().waitFor();
    await click("setCloseAction:quit");
    await click("setLaunchAction:keep");
    await click("storageInfo");
    await w.getByText(/Игра:/).first().waitFor();
    if (process.env.SHD_SHOT_DIR) {
      fs.mkdirSync(process.env.SHD_SHOT_DIR, { recursive: true });
      await w.evaluate(() => {
        const c = document.querySelector("#content");
        if (c) c.scrollTop = 0;
        document.querySelector("#toasts")?.replaceChildren();
      });
      await w.waitForTimeout(450);
      await w.screenshot({ path: path.join(process.env.SHD_SHOT_DIR, "settings_polished.png") });
    }
    await w.uncheck("#set-motion");
    await w.waitForSelector("body.still");
    await w.check("#set-lowSpec");
    await w.waitForSelector("body.still.low-spec");

    // Редактор скинов: слои, заливка, undo, redo, 3D-рисование, ракурсы
    await click("nav:Shirt");
    await w.locator('[data-layer="overlay"]').click();
    await w.locator('[data-layer="base"]').click();
    await click("fill");
    await w.locator("#paint").click();
    await click("undo");
    await click("redo");
    await click("cam:front");
    await w.locator('[data-3d-mode="paint"]').click();
    await w.locator("#model-box.is-paint").waitFor();
    await click("brush");
    await w.locator('[data-cmd="swatch:#e05263"]').click();
    await w.evaluate(() => document.querySelector("#toasts")?.replaceChildren());
    const mBox = await w.locator("#model").boundingBox();
    assert(mBox && mBox.width > 100 && mBox.height > 100);
    await w.locator("#model").click({
      position: { x: Math.round(mBox.width * 0.5), y: Math.round(mBox.height * 0.48) },
    });
    const has3dStroke = await w.evaluate(() => {
      const d = document.querySelector("#paint").getContext("2d").getImageData(0, 0, 64, 64).data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] === 0xe0 && d[i + 1] === 0x52 && d[i + 2] === 0x63 && d[i + 3] === 255) {
          return true;
        }
      }
      return false;
    });
    assert(has3dStroke, "Рисование по 3D-модели должно переносить цвет на развёртку");
    if (process.env.SHD_SHOT_DIR) {
      fs.mkdirSync(process.env.SHD_SHOT_DIR, { recursive: true });
      await w.screenshot({ path: path.join(process.env.SHD_SHOT_DIR, "skin_3d_paint.png") });
    }
    await w.locator('[data-3d-mode="rotate"]').click();
    await w.waitForFunction(() => !document.querySelector("#model-box")?.classList.contains("is-paint"));

    // Каталог
    await click("nav:Compass");
    await click("type:mod");

    // Офлайн-фикстура для сборок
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
    await w.locator("#pack-icon-btn").click();
    await w.locator("#pack-icon-picker").waitFor();
    await w.locator('[data-cmd="pickModalIconPreset:emblem:sword"]').click();
    await w.locator('[data-cmd="pickModalLoader:fabric"]').click();
    if (process.env.SHD_SHOT_DIR) {
      await w.screenshot({ path: path.join(process.env.SHD_SHOT_DIR, "new_pack_modal.png") });
    }
    await click("savePack");
    await w.locator("#choose").waitFor();

    const db = JSON.parse(
      fs.readFileSync(path.join(home, "library.json"), "utf8"),
    );
    const game = path.join(home, "instances", db.current),
      saves = path.join(game, "saves"),
      world = path.join(saves, "Test"),
      shotsDir = path.join(game, "screenshots");
    fs.mkdirSync(world, { recursive: true });
    fs.mkdirSync(shotsDir, { recursive: true });
    fs.writeFileSync(path.join(world, "level.dat"), "snapshot 1");
    fs.writeFileSync(path.join(game, "mods", "example.jar"), "test");
    fs.writeFileSync(path.join(shotsDir, "2026-12-14_test.png"), TINY_PNG);

    // Вкладка Скриншоты и полноэкранный лайтбокс
    await click("nav:Camera");
    await check("Мир №1");
    await click("openShot:0");
    await w.locator("#lightbox-layer").waitFor();
    await w.keyboard.press("Escape");
    await w.locator("#lightbox-layer").waitFor({ state: "hidden" });

    // Вкладка Миры и Моды (переключатель вкл/выкл)
    await click("nav:Boxes");
    await click("dir:worlds");
    await check("Test");
    await click("dir:mods");
    await click("toggle:0");
    await w.locator('[data-cmd="toggle:0"][title="Включить"]').waitFor();
    assert(fs.existsSync(path.join(game, "mods", "example.jar.disabled")));

    // Проверка восстановления мира и нового диалога выбора экспорта через меню ⋯
    fs.writeFileSync(path.join(world, "level.dat"), "current");
    if (process.env.SHD_SHOT_DIR) {
      await w.screenshot({ path: path.join(process.env.SHD_SHOT_DIR, "packs_polished.png") });
    }
    await click("togglePackMenu");
    await w.locator('[data-cmd="exportModal"]').click();
    await check("Лёгкий манифест (.shdwn)");
    await check("Полный оффлайн-архив (.zip)");
    await click("cancel");

    await click("togglePackMenu");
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
    await click("pickModalChannel:snapshot");
    await click("savePack");
    await w.waitForSelector("#choose");
    const second = JSON.parse(
      fs.readFileSync(path.join(home, "library.json"), "utf8"),
    );
    assert.notEqual(second.current, db.current);
    assert.equal(second.packs[1].mc, "24w03a");

    // Ручной файл и клонирование через меню ⋯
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
    await click("togglePackMenu");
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

    // Живая консоль >_
    await click("toggleConsole");
    await w.locator("#console-drawer").waitFor();
    await click("closeConsole");
    await w.locator("#console-drawer").waitFor({ state: "hidden" });

    // Быстрая палитра команд Ctrl+K
    await w.keyboard.press("Control+k");
    await w.locator("#cmd-input").waitFor();
    await w.fill("#cmd-input", "Каталог");
    await w.keyboard.press("Escape");
    await w.locator("#cmd-palette").waitFor({ state: "hidden" });

    // Проверка загрузок: пустой поповер -> живой виджет загрузки -> очередь -> отмена
    await click("togglePopover");
    await w.locator("#popover-layer").waitFor();
    await check("Активных загрузок нет");
    await click("togglePopover");
    await w.locator("#popover-layer").waitFor({ state: "hidden" });

    await app.evaluate(({ BrowserWindow }) => {
      const mw = BrowserWindow.getAllWindows()[0];
      mw.webContents.send("queue", [
        { id: "q1", name: "Minecraft 1.21.4", status: "running" },
        { id: "q2", name: "Sodium 0.6", status: "pending" },
        { id: "q3", name: "Iris Shaders", status: "error", error: "Таймаут сети" },
      ]);
      mw.webContents.send("progress", {
        text: "Загрузка · Minecraft 1.21.4",
        stage: "download",
        percent: 48,
        current: 48,
        total: 100,
        speed: 5242880,
        eta: 4,
      });
    });

    await w.locator("#download-dock").waitFor();
    await w.locator('#download-dock .dl-dock-pct:has-text("48%")').waitFor();
    await w.locator('#download-dock [data-cmd="cancelOp"]').waitFor();
    if (process.env.SHD_SHOT_DIR) {
      fs.mkdirSync(process.env.SHD_SHOT_DIR, { recursive: true });
      await w.screenshot({ path: path.join(process.env.SHD_SHOT_DIR, "download_dock.png") });
    }

    await w.locator('#download-dock [data-cmd="togglePopover"]').click();
    await w.locator("#popover-layer").waitFor();
    await check("Sodium 0.6");
    await check("Отменить всё");
    if (process.env.SHD_SHOT_DIR) {
      await w.screenshot({ path: path.join(process.env.SHD_SHOT_DIR, "download_popover.png") });
    }

    await w.locator('#download-dock [data-cmd="cancelOp"]').click();
    await w.locator("#download-dock").waitFor({ state: "hidden" });
    await w.locator("#popover-layer").click().catch(() => {});
    await click("togglePopover").catch(() => {});
    if (!(await w.locator("#popover-layer").isHidden())) {
      await w.locator('[data-cmd="togglePopover"]').first().click();
    }

    // Проверка избранного, сброса кнопки «Играть» при отмене и компактного окна (1366x768 @ 125% DPI ~ 1090x610)
    await w.setViewportSize({ width: 1090, height: 610 });
    const activePackId = await w.locator("#choose").inputValue();
    await click("favPack:" + activePackId);
    await click("nav:House");
    await check("Мир №1");
    await app.evaluate(({ BrowserWindow }) => {
      const mw = BrowserWindow.getAllWindows()[0];
      mw.webContents.send("progress", {
        text: "Загрузка библиотек…",
        stage: "install",
        percent: 35,
      });
    });
    await w.locator('.home-hero .play-btn[data-cmd="play"]:has-text("Загрузка библиотек…")').waitFor();
    await w.locator('.home-hero .play-btn .play-btn-bar').waitFor();
    await w.locator('#download-dock [data-cmd="cancelOp"]').click();
    await w.locator("#download-dock").waitFor({ state: "hidden" });
    await w.locator('.home-hero .play-btn[data-cmd="play"]:has-text("Играть")').waitFor();
    assert.equal(await w.locator('.home-hero .play-btn .play-btn-bar').count(), 0);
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
