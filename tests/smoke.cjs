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

async function saveShot(w, name) {
  if (!process.env.SHD_SHOT_DIR) return;
  fs.mkdirSync(process.env.SHD_SHOT_DIR, { recursive: true });
  await w.evaluate(() => {
    const c = document.querySelector("#content");
    if (c) c.scrollTop = 0;
    document.querySelector("#toasts")?.replaceChildren();
  });
  await w.waitForTimeout(380);
  await w.screenshot({ path: path.join(process.env.SHD_SHOT_DIR, name) });
}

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
    await w.setViewportSize({ width: 1280, height: 800 });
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

    // Стартовый экран: высокий Hero + 3-колоночный Обзор лаунчера + frameless titlebar
    await check("Твой мир — твои правила");
    await check("Обзор лаунчера");
    const heroBox = await w.locator(".home-hero").boundingBox();
    assert(
      heroBox && Math.round(heroBox.height) >= 320,
      "Hero-баннер должен быть увеличен: " + heroBox?.height,
    );
    await w.locator('[data-win="minimize"]').waitFor();
    await w.locator('[data-win="close"]').waitFor();
    await saveShot(w, "home_empty_1280x800.png");

    // Empty State в Моих сборках (3 стилизованные карточки)
    await click("nav:Boxes");
    await check("Создать с нуля");
    await check("Выбрать в каталоге");
    await check("Импорт или перенос");

    // Профили + отмена входа Ely.by + Account Switcher Popover в шапке + отсутствие OAuth-спойлера
    await click("nav:Users");
    assert.equal(await w.locator('[data-cmd="providersDialog"]').count(), 0);
    await w.fill("#nickname", "Test_Profile");
    await click("offline");
    await check("Test_Profile");

    await w.fill("#nickname", "Second_Player");
    await click("offline");
    await check("Second_Player");

    await click("toggleAccountPopover");
    await w.locator("#account-popover").waitFor();
    await w
      .locator(
        '#account-popover [data-cmd^="switchAccount:local:test_profile"]',
      )
      .click();
    await idle();
    await w.waitForFunction(() =>
      document.querySelector(".tb-user")?.textContent?.includes("Test_Profile"),
    );

    await app.evaluate(({ shell }) => {
      shell.openExternal = async () => {};
    });
    await w.locator('[data-cmd="auth:Ely.by"]').click();
    await check("Вход через Ely.by");
    await w.locator('dialog [data-cmd="cancelOp"]').click();
    await w.locator("dialog").first().waitFor({ state: "hidden" });
    await idle();
    await saveShot(w, "accounts_1280x800.png");

    // Настройки: новичковый язык, отсутствие Подключений API, режим памяти, GPU, темы
    await click("nav:Settings");
    assert.equal(await w.locator('[data-cmd="providersDialog"]').count(), 0);
    await check("Подсветка под обложку");
    await check("Свой цвет");
    await check("Режим работы памяти");
    await check("Использовать мощную видеокарту");

    await w.uncheck("#set-discordRpc");
    await idle();
    await click("setMemoryMode:large");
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
    await saveShot(w, "settings_1280x800.png");
    await w.uncheck("#set-motion");
    await w.waitForSelector("body.still");
    await w.check("#set-lowSpec");
    await w.waitForSelector("body.still.low-spec");

    // Полноэкранный 3D-редактор скинов + скрытие частей тела + Гардероб
    await click("nav:Shirt");
    await w.locator('[data-view-mode="3d"].is-active').waitFor();
    await w.locator("#model-box.is-paint").waitFor();

    // Переключение в Плоский вид, заливка, undo, redo
    await w.locator('[data-view-mode="2d"]').click();
    await w.locator(".skin-2d-pane").waitFor({ state: "visible" });
    await w.locator('[data-layer="overlay"]').click();
    await w.locator('[data-layer="base"]').click();
    await click("fill");
    await w.locator("#paint").click();
    await click("undo");
    await click("redo");

    // Возврат в 3D-редактор, скрытие/показ головы и 3D-рисование
    await w.locator('[data-view-mode="3d"]').click();
    await w.locator('[data-body-part="head"]').click();
    await w.locator('[data-body-part="head"]').click();
    await click("cam:front");
    await click("brush");
    await w.locator('[data-cmd="swatch:#e05263"]').click();
    await w.evaluate(() =>
      document.querySelector("#toasts")?.replaceChildren(),
    );
    const mBox = await w.locator("#model").boundingBox();
    assert(mBox && mBox.width > 150 && mBox.height > 150);
    await w.locator("#model").click({
      position: {
        x: Math.round(mBox.width * 0.5),
        y: Math.round(mBox.height * 0.48),
      },
    });
    const has3dStroke = await w.evaluate(() => {
      const d = document
        .querySelector("#paint")
        .getContext("2d")
        .getImageData(0, 0, 64, 64).data;
      for (let i = 0; i < d.length; i += 4) {
        if (
          d[i] === 0xe0 &&
          d[i + 1] === 0x52 &&
          d[i + 2] === 0x63 &&
          d[i + 3] === 255
        ) {
          return true;
        }
      }
      return false;
    });
    assert(
      has3dStroke,
      "Рисование по 3D-модели должно переносить цвет на холст",
    );

    // Гардероб: сохранить текущий скин и надеть его
    await click("saveToWardrobe");
    await w.fill("#wardrobe-name", "Тестовый скин");
    await click("confirmSaveWardrobe");
    await check("Тестовый скин");
    await saveShot(w, "skins_1280x800.png");
    await w.locator(".wardrobe-item").first().hover();
    await w
      .locator('.wardrobe-item [data-cmd^="wearWardrobe:"]')
      .first()
      .click();
    await idle();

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
    await click("savePack");
    await w.locator("#choose").waitFor();

    const db = JSON.parse(
      fs.readFileSync(path.join(home, "library.json"), "utf8"),
    );
    const game = path.join(
        home,
        "instances",
        db.packs.find((x) => x.id === db.current).dir || db.current,
      ),
      saves = path.join(game, "saves"),
      world = path.join(saves, "Test"),
      shotsDir = path.join(game, "screenshots");
    fs.mkdirSync(world, { recursive: true });
    fs.mkdirSync(shotsDir, { recursive: true });
    fs.writeFileSync(path.join(world, "level.dat"), "snapshot 1");
    fs.writeFileSync(path.join(game, "mods", "example.jar"), "test");
    fs.writeFileSync(path.join(shotsDir, "2026-12-14_test.png"), TINY_PNG);

    // Проверка модалки Импорта (2 вкладки: Из файла / Из другого лаунчера)
    await click("openImport");
    await check("Из другого лаунчера");
    await click("importTab:launcher");
    await w
      .getByText(/Prism Launcher/)
      .first()
      .waitFor();
    await click("cancel");

    // Двухуровневая Библиотека сборок: Уровень 1 (сетка) -> Уровень 2 (детали) -> Esc обратно -> снова детали
    await click("nav:Boxes");
    await w.locator(".packs-grid").waitFor();
    await check("Мир №1");
    await saveShot(w, "packs_grid_1280x800.png");

    await w
      .locator(`[data-cmd="openPackDetail:${db.current}"]`)
      .first()
      .click();
    await idle();
    await w.locator("#choose").waitFor();
    await w.locator('[data-cmd="backToPacksGrid"]').waitFor();
    await w.keyboard.press("Escape");
    await w.locator(".packs-grid").waitFor();
    await w
      .locator(`[data-cmd="openPackDetail:${db.current}"]`)
      .first()
      .click();
    await idle();
    await w.locator("#choose").waitFor();

    // Вкладка Скриншоты и полноэкранный лайтбокс (включая «Сделать обложкой»)
    await click("nav:Camera");
    await check("Мир №1");
    await click("openShot:0");
    await w.locator("#lightbox-layer").waitFor();
    await check("Сделать обложкой");
    await w.keyboard.press("Escape");
    await w.locator("#lightbox-layer").waitFor({ state: "hidden" });

    // Вкладка Миры и Моды (переключатель вкл/выкл + кнопка FPS)
    await click("nav:Boxes");
    await w
      .locator(`[data-cmd="openPackDetail:${db.current}"]`)
      .first()
      .click();
    await idle();
    await click("dir:worlds");
    await check("Test");
    // Проверка модалки Импорта
    await click("dir:mods");
    await check("Моды для FPS");
    await w.locator('.item-row [data-cmd="toggle:0"]').click();
    await idle();
    await w.locator('[data-cmd="toggle:0"][title="Включить"]').waitFor();
    assert(fs.existsSync(path.join(game, "mods", "example.jar.disabled")));
    await saveShot(w, "packs_detail_1280x800.png");

    // Проверка восстановления мира и нового диалога выбора экспорта через меню ⋯
    fs.writeFileSync(path.join(world, "level.dat"), "current");
    await click("togglePackMenu");
    await w.locator('[data-cmd="exportModal"]').click();
    await check("Лёгкий файл для друзей (~50 КБ — моды скачаются сами)");
    await check("Полный архив со всеми модами (.zip)");
    await click("cancel");

    await click("togglePackMenu");
    await click("restoreList");
    await w.locator('[data-cmd^="restore:"]').first().click();
    await w.locator("dialog").first().waitFor({ state: "hidden" });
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

    // Снапшот-сборка + проверка выбора копирования управления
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

    // Ручной файл и 3-режимное клонирование через меню ⋯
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
    }, fixture);
    await w.locator('[data-cmd="manualFile"]').first().click();
    await w.locator("#confirm-dialog button").last().click();
    await w.getByText("local.jar", { exact: true }).first().waitFor();
    assert.equal(
      fs.readFileSync(path.join(game, "mods", "local.jar"), "utf8"),
      "fixture",
    );

    fs.writeFileSync(path.join(game, "options.txt"), "fixture settings");
    await click("togglePackMenu");
    await click(`clonePackModal:${db.current}`);
    await check("Без миров (рекомендуется)");
    await click(`doClone:${db.current}:no-worlds`);
    await w.waitForFunction(
      () => document.querySelectorAll("#choose option").length === 3,
    );
    const cloned = path.join(
      home,
      "instances",
      JSON.parse(
        fs.readFileSync(path.join(home, "library.json"), "utf8"),
      ).packs.at(-1).dir,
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
        {
          id: "q3",
          name: "Iris Shaders",
          status: "error",
          error: "Таймаут сети",
        },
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

    await w.locator('#download-dock [data-cmd="cancelOp"]').click();
    await w.locator("#download-dock").waitFor({ state: "hidden" });

    // Скриншоты Главной с активной сборкой в 1280x800 и 1920x1080 (при стандартной плотности)
    await click("nav:Settings");
    await click("setDensity:default");
    await click("setFont:sans");
    await click("nav:House");
    await saveShot(w, "home_pack_1280x800.png");

    await w.setViewportSize({ width: 1920, height: 1080 });
    await idle();
    const hero1080 = await w.locator(".home-hero").boundingBox();
    assert(
      hero1080 && Math.round(hero1080.height) === 350,
      "В 1920x1080 Hero-баннер должен быть === 350px: " + hero1080?.height,
    );
    await saveShot(w, "home_pack_1920x1080.png");

    await click("nav:Settings");
    await saveShot(w, "settings_1920x1080.png");
    await click("nav:Shirt");
    await saveShot(w, "skins_1920x1080.png");
    await click("nav:House");

    // Проверка компактного окна и сброса кнопки Играть при отмене
    await w.setViewportSize({ width: 1090, height: 610 });
    await app.evaluate(({ BrowserWindow }) => {
      const mw = BrowserWindow.getAllWindows()[0];
      mw.webContents.send("progress", {
        text: "Загрузка библиотек…",
        stage: "install",
        percent: 35,
      });
    });
    await w
      .locator(
        '.home-hero .play-btn[data-cmd="play"]:has-text("Загрузка библиотек…")',
      )
      .waitFor();
    await w.locator(".home-hero .play-btn .play-btn-bar").waitFor();
    await w.locator('#download-dock [data-cmd="cancelOp"]').click();
    await w.locator("#download-dock").waitFor({ state: "hidden" });
    await w
      .locator('.home-hero .play-btn[data-cmd="play"]:has-text("Играть")')
      .waitFor();
    assert.equal(
      await w.locator(".home-hero .play-btn .play-btn-bar").count(),
      0,
    );
    const overflow = await w.evaluate(() => {
      const m = document.querySelector("main");
      return m ? m.scrollWidth - m.clientWidth : 0;
    });
    assert(
      overflow <= 2,
      "Обнаружено горизонтальное переполнение: " + overflow,
    );

    await w.setViewportSize({ width: 1280, height: 800 });
    await click("nav:Boxes");
    if (!(await w.locator(".pack-grid-card").count()))
      await w.keyboard.press("Escape");
    const cards = w.locator(".pack-grid-card");
    await cards.first().waitFor();
    const firstId = await cards.first().getAttribute("data-pack-id");
    await cards.first().dragTo(cards.last());
    await idle();
    assert.equal(await cards.last().getAttribute("data-pack-id"), firstId);
    assert(await w.locator("#drop-overlay").isHidden());
    await click("nav:Settings");
    const target = home + "-Игры с пробелами";
    try {
      await app.evaluate(({ dialog }, dir) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [dir],
        });
      }, target);
      for (const cmd of ["pickDataDir", "resetDataDir"]) {
        await w.locator(`[data-cmd="${cmd}"]`).click();
        await w.locator("#confirm-dialog").waitFor();
        await w.keyboard.press("Enter");
        await idle();
        assert(
          fs.existsSync(
            path.join(
              cmd === "pickDataDir" ? target : home,
              "instances",
              path.basename(game),
              "options.txt",
            ),
          ),
        );
        assert(fs.existsSync(path.join(home, "library.json")));
      }
    } finally {
      if (fs.existsSync(target))
        fs.rmSync(target, { recursive: true, force: true });
    }
    const batchPromise = w.evaluate(
      async (id) =>
        window.shd.call("enqueueBatch", {
          packId: id,
          items: [1, 2].map(() => ({
            source: "mr",
            type: "mod",
            key: "same",
            name: "Проверка повтора",
          })),
        }),
      db.current,
    );
    await w.locator("#confirm-dialog").waitFor();
    assert.equal(
      (await w.locator("#confirm-dialog p").innerText()).split(
        "Проверка повтора",
      ).length,
      2,
    );
    await w.keyboard.press("Escape");
    assert(!(await batchPromise).error);
    const snapshot = (await w.evaluate(() => window.shd.call("state"))).value;
    await app.evaluate(({ BrowserWindow }, state) => {
      const frame = BrowserWindow.getAllWindows()[0].webContents.mainFrame;
      const items = [
        "Северные земли",
        "Сосновый лес",
        "Горные тропы",
        "Долина рек",
      ].map((name, i) => ({
        name,
        source: "mr",
        key: "test" + i,
        desc: "Новые пейзажи и природные биомы",
        author: "Astra",
        count: 14500,
        image: "mark.png",
      }));
      frame.ipc.handle("shd", (_, cmd) => ({
        value: {
          state,
          featuredModpacks: [],
          search: items,
          getCatalogProjectDetails: {
            title: items[0].name,
            downloads: 14500,
            icon_url: "mark.png",
            url: "https://modrinth.com",
            body: "## Новые биомы\n\nИсследуйте **заснеженные горы** и хвойные леса.\n\n<script>throw Error()</script><a href='javascript:alert(1)' data-cmd='deletePack'>Ссылка</a><img onerror='alert(1)'><iframe></iframe>",
            videos: [],
            gallery: ["mark.png"],
            versions: [
              {
                versionNumber: "1.2",
                fileName: "forest.jar",
                gameVersions: ["1.21"],
                compatible: true,
              },
            ],
          },
        }[cmd],
      }));
    }, snapshot);
    for (const [width, height] of [
      [1280, 800],
      [1920, 1080],
    ]) {
      await w.setViewportSize({ width, height });
      await click("nav:Boxes");
      if (!(await w.locator(".pack-grid-card").count()))
        await w.keyboard.press("Escape");
      await w.locator(".pack-grid-card").first().waitFor();
      await saveShot(w, "packs_" + width + ".png");
      await click("nav:Compass");
      await click("type:mod");
      await w.locator(".project-select").first().check({ force: true });
      await idle();
      await w.locator("#catalog-batch-dock").waitFor();
      await saveShot(w, "catalog_" + width + ".png");
      await w.keyboard.press("Escape");
      await idle();
      await w.locator("#catalog-batch-dock").waitFor({ state: "detached" });
      await click("projInfo:0");
      await w.locator("#detail-body strong").waitFor();
      assert.equal(
        await w
          .locator(
            "#detail-body :is(script,iframe,[onerror],[href],[data-cmd])",
          )
          .count(),
        0,
      );
      await saveShot(w, "details_" + width + ".png");
      await click("detailTab:versions");
      await check("Установить эту версию");
      await click("detailTab:media");
      await click("detailShot:0");
      await w.locator(".detail-lightbox").click();
      await click("cancel");
      assert(
        await w.evaluate(() => {
          const c = document.querySelector("#content");
          return (
            c.scrollWidth <= c.clientWidth + 2 &&
            c.getBoundingClientRect().top >=
              document.querySelector("#titlebar").getBoundingClientRect()
                .bottom -
                1
          );
        }),
      );
    }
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
