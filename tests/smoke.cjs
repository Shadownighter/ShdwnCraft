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
      timeout: 12000,
    });
    const w = await app.firstWindow({ timeout: 10000 });
    w.setDefaultTimeout(4500);
    let errors = [];
    w.on("pageerror", (e) => errors.push(e.message));
    const click = (id) => w.locator(`[data-cmd="${id}"]`).first().click();
    const check = async (text) =>
      w.getByText(text, { exact: true }).first().waitFor();
    await check("Твоя первая сборка");
    await click("nav:Users");
    await w.fill("#nickname", "Test_Profile");
    await click("offline");
    await check("Test_Profile");
    await click("nav:Settings");
    await click("providersDialog");
    await w.locator("#SHD_CF_KEY").waitFor();
    assert.equal(
      await w.locator("#SHD_CF_KEY").getAttribute("type"),
      "password",
    );
    await click("cancel");
    await w.selectOption("#theme", "lagoon");
    await w.uncheck("#motion");
    await click("theme");
    await w.waitForSelector("body.still");
    assert.equal(await w.locator("html").getAttribute("data-theme"), "lagoon");
    await click("nav:Shirt");
    await w.locator("#paint").click();
    await click("undo");
    await click("nav:Compass");
    await click("type:mod");
    await click("nav:House");
    // Use a fixture cache and a simulated network failure so smoke tests do not require external requests.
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
    fs.writeFileSync(path.join(world, "level.dat"), "current");
    await click("restoreList");
    await click("restore");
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
    assert.equal(
      fs.readdirSync(path.join(home, "instances", second.current, "saves"))
        .length,
      0,
    );
    await w.selectOption("#choose", db.current);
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
    await w.selectOption("#choose", db.current);
    await w.waitForFunction(
      () =>
        document.querySelector("#choose").value ===
        document.querySelector("#choose option").value,
    );
    await click("dir:resourcepacks");
    await click("nav:House");
    await check("Мир №1");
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
