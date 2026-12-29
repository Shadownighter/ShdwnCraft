import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { defaults } from "../src/settings";

test("Оформление сохраняет сведения на главной и выделение текущей сборки", async () => {
  const dom = new JSDOM("");
  const { document } = dom.window;
  Object.assign(globalThis, { window: dom.window, document });
  try {
    const { store } = await import("../src/ui/store");
    const { renderHome } = await import("../src/ui/pages/home");
    const { renderPacks, syncPackPlayButtons } = await import("../src/ui/pages/packs");
    const pack = { id: "one", name: "Мир", mc: "1.21.1", loader: "fabric", ram: 4096, icon: "auto" };
    Object.assign(store, { state: {
      ...defaults, mb: 16384, current: pack.id, packs: [pack, {...pack, id: "two"}],
      active: "user", users: [{id:"user", name:"Игрок", kind:"Microsoft"}],
    }});
    const style = document.createElement("style");
    style.textContent = readFileSync("src/ui/shdwncraft.css", "utf8");
    document.head.append(style);
    document.body.innerHTML = renderHome();
    for (const [selector, text] of [
      ["#hero-choose-value small", "Fabric · 1.21.1"],
      [".profile-summary .profile-copy small", "Профиль Microsoft"],
      [".profile-card > .profile-stats", "Сборок: 2"],
      [".profile-card > .profile-stats + .player-info", "Последняя игра"],
      [".profile-card > .player-info + .status-row-home", "Статус"],
      [".overview-ram + small", "Выбрано 4 ГБ из 16 ГБ"],
      [".home-hero-identity", "4096 МБ ОЗУ"],
    ]) {
      const el = document.querySelector(selector);
      assert.ok(el?.textContent?.includes(text), selector);
      assert.notEqual(dom.window.getComputedStyle(el!).display, "none", selector);
    }
    assert.ok(document.querySelector('.profile-summary > .mesh-trigger[aria-controls="profile-palette"]'));
    assert.deepEqual(Array.from(document.querySelectorAll(".profile-actions button"), b => b.getAttribute("data-cmd")),
      ["toggleAccountPopover", "nav:Users", "nav:Shirt"]);
    assert.equal(document.querySelectorAll(".recent-pack-list .recent-card").length, 2);
    document.body.innerHTML = renderPacks();
    assert.ok(document.querySelector('[data-cmd="quickPlay:one"].is-primary'));
    assert.ok(document.querySelector('[data-cmd="quickPlay:two"]:not(.is-primary)'));
    const btn = (id: string) => document.querySelector<HTMLButtonElement>(`[data-pack-launch="${id}"]`)!;
    store.launchingPackId = "two";
    syncPackPlayButtons(document.body);
    assert.equal(btn("two").textContent, "Запуск…");
    store.launchingPackId = "";
    store.state.playing = true;
    store.state.playingPackId = "two";
    syncPackPlayButtons(document.body);
    assert.equal(btn("one").textContent, "Играть");
    assert.equal(btn("two").textContent, "Игра запущена");
    assert.ok(btn("two").disabled);
    store.packView = "detail";
    store.state.current = "two";
    document.body.innerHTML = renderPacks();
    assert.equal(btn("two").textContent, "Игра запущена");
    store.state.playing = false;
    store.state.playingPackId = undefined;
    syncPackPlayButtons(document.body);
    assert.equal(btn("two").textContent, "Играть");
    assert.equal(btn("two").disabled, false);
  } finally {
    dom.window.close();
  }
});
