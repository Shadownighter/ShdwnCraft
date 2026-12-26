import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enableGameSkins, gameSkinsEnabled, putGameSkin } from "../src/game-skins";
import test from "node:test";
import assert from "node:assert/strict";
import {
  OFFICIAL_STEVE_URL,
  fetchOfficialStevePng,
  fetchSkinPng,
  skinCacheKey,
} from "../src/skins";
import { uvToSkinPixel } from "../src/ui/skin-uv";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
// Дополним до >= 64 байт (PNG-сигнатура проверяется в downloadSkinImage)
const FAKE_SKIN = Buffer.concat([TINY_PNG, Buffer.alloc(40)]);

test("skinCacheKey produces stable 20-char hex key", () => {
  const k1 = skinCacheKey({ id: "Ely.by:1", name: "Shadownighter", kind: "Ely.by" });
  const k2 = skinCacheKey({ id: "Ely.by:1", name: "shadownighter", kind: "Ely.by" });
  assert.match(k1, /^[0-9a-f]{20}$/);
  assert.equal(k1, k2);
});

test("fetchSkinPng resolves Ely.by skin, upgrades http->https and falls back to null", async () => {
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (url: string) => {
      if (url.startsWith("https://skinsystem.ely.by/textures/Shadownighter")) {
        return new Response(
          JSON.stringify({ SKIN: { url: "http://ely.by/storage/skins/demo.png" } }),
          { status: 200 },
        );
      }
      if (url === "https://ely.by/storage/skins/demo.png") {
        return new Response(FAKE_SKIN, { status: 200 });
      }
      return new Response("", { status: 404 });
    }) as typeof fetch;

    const ok = await fetchSkinPng({
      id: "Ely.by:123",
      name: "Shadownighter",
      kind: "Ely.by",
    });
    assert.ok(ok && ok.equals(FAKE_SKIN));

    const missing = await fetchSkinPng({
      id: "local:nobody",
      name: "NoBodyHere",
      kind: "Локальный",
    });
    assert.equal(missing, null);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("fetchSkinPng decodes Mojang session textures for Microsoft accounts", async () => {
  const origFetch = globalThis.fetch;
  const uuid = "069a79f444e94726a5befca90e38aaf5";
  const b64 = Buffer.from(
    JSON.stringify({
      textures: { SKIN: { url: "https://textures.minecraft.net/texture/abc" } },
    }),
    "utf8",
  ).toString("base64");
  try {
    globalThis.fetch = (async (url: string) => {
      if (url === `https://sessionserver.mojang.com/session/minecraft/profile/${uuid}`) {
        return new Response(
          JSON.stringify({ id: uuid, properties: [{ name: "textures", value: b64 }] }),
          { status: 200 },
        );
      }
      if (url === "https://textures.minecraft.net/texture/abc") {
        return new Response(FAKE_SKIN, { status: 200 });
      }
      return new Response("", { status: 404 });
    }) as typeof fetch;

    const png = await fetchSkinPng({
      id: `Microsoft:${uuid}`,
      name: "Notch",
      kind: "Microsoft",
    });
    assert.ok(png && png.equals(FAKE_SKIN));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("fetchOfficialStevePng downloads valid PNG from Mojang CDN", async () => {
  const origFetch = globalThis.fetch;
  try {
    let requested = "";
    globalThis.fetch = (async (url: string) => {
      requested = url;
      return new Response(FAKE_SKIN, { status: 200 });
    }) as typeof fetch;

    const png = await fetchOfficialStevePng();
    assert.equal(requested, OFFICIAL_STEVE_URL);
    assert.ok(png && png.equals(FAKE_SKIN));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("uvToSkinPixel maps UV coordinates into exact clamped 64x64 face bounds", () => {
  // Лицо Стива: x=[8..15], y=[8..15] => u=[8/64..16/64], v=[48/64..56/64]
  const uMin = 8 / 64;
  const uMax = 16 / 64;
  const vMin = 48 / 64;
  const vMax = 56 / 64;
  assert.deepEqual(uvToSkinPixel(uMin, vMax, uMin, uMax, vMin, vMax), { x: 8, y: 8 });
  assert.deepEqual(uvToSkinPixel(uMax, vMin, uMin, uMax, vMin, vMax), { x: 15, y: 15 });
  assert.deepEqual(uvToSkinPixel(12.4 / 64, 1 - 10.6 / 64, uMin, uMax, vMin, vMax), {
    x: 12,
    y: 10,
  });
});

test("Скины двух игроков доступны по нику в одной сборке, настройки мода сохраняются", () => {
  const base = mkdtempSync(join(tmpdir(), "shd-skins-"));
  try {
    assert.equal(gameSkinsEnabled(base), false);
    enableGameSkins(base);
    const root = join(base, "CustomSkinLoader");
    const config = join(root, "CustomSkinLoader.json");
    writeFileSync(config, "existing");
    enableGameSkins(base);
    assert.equal(gameSkinsEnabled(base), true);
    assert.equal(readFileSync(config,"utf8"), "existing");
    const source = JSON.parse(readFileSync(join(root,"ExtraList","ShdwnCraft.json"), "utf8"));
    for (const name of ["Player_1","Friend"]) {
      putGameSkin(base, name, TINY_PNG);
      assert.deepEqual(readFileSync(join(root, source.skin.replace("{USERNAME}",name))), TINY_PNG);
    }
    assert.throws(() => putGameSkin(base, "../bad", TINY_PNG));
    assert.throws(() => putGameSkin(base, "CON", TINY_PNG));
  } finally {
    rmSync(base, {recursive:true,force:true});
  }
});
