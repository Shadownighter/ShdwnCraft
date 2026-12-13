import test from "node:test";
import assert from "node:assert/strict";
import { validate, localName, goodId, memory, loaders } from "../src/settings";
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
    };
    assert.equal(validate(p), p);
    assert.throws(() => validate({ ...p, ram: -1 }));
    assert.throws(() => validate({ ...p, loader: "bad" }));
  }
});
