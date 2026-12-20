import { test } from "node:test";
import { strict as assert } from "node:assert";
import { normalizeState, defaults } from "../src/settings";
import { resolveAccent } from "../src/ui/accent";

const color = "#1188cc";
const end = "#fc7766";

test("Старые настройки сохраняют сплошной акцент", () => {
  const state = normalizeState({color});
  assert.equal(state.accentMode, "solid");
  assert.deepEqual(resolveAccent(state, end), {color, end:color});
});

test("Оба цвета градиента сохраняются в JSON", () => {
  const state = normalizeState({color, accentMode:"gradient", accentEnd:end});
  assert.deepEqual(resolveAccent(normalizeState(JSON.parse(JSON.stringify(state)))), {color, end});
  assert.equal(normalizeState({accentEnd:"invalid"}).accentEnd, defaults.accentEnd);
});

test("Акцент следует за скином и возвращается к выбранному цвету без текстуры", () => {
  const state = normalizeState({color, accentMode:"skin", accentEnd:end});
  for (const tone of ["#458888", "#777777", null]) {
    assert.deepEqual(resolveAccent(state, tone), {color:tone || color, end:tone || color});
  }
  assert.equal(state.color, color);
});

import { execFileSync } from "node:child_process";
import { presets, gradient, accentFill } from "../src/ui/palette";

test("Все пресеты восстанавливаются в новом процессе из сохранённого JSON", () => {
  const states = presets.flatMap(({stops}) => ["solid", "gradient"].map(accentMode =>
    normalizeState({accentMode, color: stops[0], accentEnd: stops[stops.length - 1]})));
  const output = execFileSync(process.execPath, ["--import", "tsx", "-e", `
    const { normalizeState } = require("./src/settings.ts");
    const { resolveAccent } = require("./src/ui/accent.ts");
    const { accentFill, matchPreset } = require("./src/ui/palette.ts");
    const rows = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    console.log(JSON.stringify(rows.map(row => {
      const state = normalizeState(row);
      const {color, end} = resolveAccent(state);
      return [matchPreset(color, state.accentMode === "gradient" ? end : undefined)?.name,
        accentFill(color, end)];
    })));
  `], {input:JSON.stringify(states), encoding:"utf8"});
  assert.equal(presets.length, 6);
  assert.deepEqual(JSON.parse(output), presets.flatMap(({name, stops}) =>
    [[name, stops[0]], [name, gradient(stops)]]));
  assert.equal(accentFill("#ec4899", "#10b981"),
    "linear-gradient(125deg, #ec4899, #8b5cf6, #06b6d4, #10b981)");
  assert.equal(accentFill("#ec4899", "#112233"), "linear-gradient(125deg, #ec4899, #112233)");
});
