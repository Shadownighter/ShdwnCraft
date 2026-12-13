import test from "node:test";
import assert from "node:assert/strict";
import { analyzeCrash, sanitizeReport } from "../src/diagnostics";

test("распознаёт нехватку памяти, несовместимую Java и конфликт Fabric", () => {
  const oom = analyzeCrash("java.lang.OutOfMemoryError: Java heap space", 1, {
    mc: "1.21.1",
    loader: "fabric",
    ram: 2048,
  });
  assert.match(oom.title, /памяти/i);

  const java = analyzeCrash(
    "UnsupportedClassVersionError: compiled by a more recent version of the Java Runtime (class file version 65.0)",
    1,
    { mc: "1.21.1", loader: "vanilla", ram: 3072 },
  );
  assert.match(java.title, /Java/i);

  const fabric = analyzeCrash(
    "Incompatible mods found!\nMod 'sodium' requires any version of fabric-api",
    1,
    { mc: "1.21.1", loader: "fabric", ram: 4096 },
  );
  assert.match(fabric.title, /Конфликт|зависимостей/i);
  assert(fabric.conflicts.includes("sodium"));
});

test("очищает отчёт от пути пользователя и секретов", () => {
  const raw =
    "User dir: C:\\Users\\Shadownighter\\AppData\\Roaming\\ShdwnCraft\n--accessToken secret123 --uuid abc\nAuthorization: Bearer tok999\nSHD_CF_KEY=my-key";
  const clean = sanitizeReport(raw, ["Shadownighter"]);
  assert(!clean.includes("Shadownighter"));
  assert(!clean.includes("secret123"));
  assert(!clean.includes("tok999"));
  assert(!clean.includes("my-key"));
  assert(clean.includes("<USER>"));
  assert(clean.includes("<REDACTED>"));
});
