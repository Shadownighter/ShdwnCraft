import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_INTEGRATIONS,
  configure,
  checked,
  environmentFor,
} from "../src/integrations";

test("Проверка канала и формата приложения", () => {
  for (const invalid of [
    "repo",
    "org/../repo",
    "https://example.org/repo",
    "org/repo?test",
  ])
    assert.throws(() => checked("SHD_RELEASES", invalid));
  assert.equal(checked("SHD_RELEASES", " MyTeam/My-repo "), "MyTeam/My-repo");
  assert.throws(() => checked("SHD_MSA_ID", "incorrect"));
  assert.throws(() => checked("SHD_MSA_ID", "a\rb"));
  assert.equal(DEFAULT_INTEGRATIONS.SHD_ELY_ID, "shdwncraft");
  assert.equal(DEFAULT_INTEGRATIONS.SHD_RELEASES, "Shadownighter/ShdwnCraft");
});

test("Обновление только заполненных полей и защита каждого значения", () => {
  const old = { SHD_MSA_ID: "existing" };
  assert.deepEqual(
    configure(
      old,
      { SHD_MSA_ID: "", SHD_ELY_ID: "example" },
      (v) => "protected:" + v,
    ),
    { SHD_MSA_ID: "existing", SHD_ELY_ID: "protected:example" },
  );
  assert.throws(() =>
    configure(old, { SHD_MSA_ID: "12345678-abcd-abcd-abcd-123456789012", SHD_RELEASES: "bad" }, (v) => v),
  );
  assert.deepEqual(old, { SHD_MSA_ID: "existing" });
});

test("Рабочий процесс получает только нужные параметры", () => {
  const env = {
    shd_ely_secret: "fixture",
    Path: "test",
    SHD_CF_KEY: "fixture", CURSEFORGE_API_KEY: "fixture",
    SHD_RELEASES: "none",
  };
  const run = (cmd: string, kind = "") =>
    environmentFor(cmd, kind, (k) => k, env);
  assert.deepEqual(run("play", "Локальный"), { Path: "test" });
  assert.deepEqual(run("auth", "Microsoft"), {
    Path: "test",
    SHD_MSA_ID: "SHD_MSA_ID",
  });
  for (const c of [
    "install", "search", "import", "projectDetails",
    "projectInfo",
    "checkUpdates",
    "updateMods",
    "inspectArchive",
    "modVersions",
    "switchModVersion",
  ]) {
    assert.deepEqual(run(c), { Path: "test" });
  }
  assert.deepEqual(run("export"), { Path: "test" });
  assert.deepEqual(run("auth", "Ely.by"), {
    Path: "test",
    SHD_ELY_ID: "SHD_ELY_ID",
  });
  assert.throws(() => checked("SHD_DISCORD_ID", "not-digits"));
  assert.equal(checked("SHD_DISCORD_ID", " 123456789012345678 "), "123456789012345678");
  assert.deepEqual(
    environmentFor("play", "Локальный", (k) => k, {
      Path: "test",
      SHD_DISCORD_ID: "123456789012345678",
    }),
    { Path: "test" },
  );
});
