import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import {
  addWardrobeSkin,
  deleteWardrobeSkin,
  loadWardrobe,
} from "../src/wardrobe";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("Гардероб скинов: атомарная запись, загрузка и удаление", () => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), "shd-wardrobe-"));
  try {
    assert.deepEqual(loadWardrobe(dir), []);
    assert.throws(() =>
      addWardrobeSkin(dir, "Битый", Buffer.from("not-a-png"), null, false),
    );

    const added = addWardrobeSkin(dir, "Рыцарь", TINY_PNG, TINY_PNG, true, "studio");
    assert.equal(added.name, "Рыцарь");
    assert.equal(added.slim, true);
    assert(fs.existsSync(join(dir, added.file)));
    assert(added.headFile && fs.existsSync(join(dir, added.headFile)));

    const loaded = loadWardrobe(dir);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].id, added.id);
    assert.equal(loaded[0].name, "Рыцарь");

    assert.equal(deleteWardrobeSkin(dir, added.id), true);
    assert.equal(fs.existsSync(join(dir, added.file)), false);
    assert.deepEqual(loadWardrobe(dir), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
