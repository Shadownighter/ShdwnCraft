const { existsSync, readFileSync } = require("node:fs");
const { parseEnv } = require("node:util");
const { build } = require("esbuild");

async function main() {
  const local = {};
  for (const file of [".env", ".env.local"]) {
    if (existsSync(file)) Object.assign(local, parseEnv(readFileSync(file, "utf8")));
  }
  const value = (...names) => {
    for (const source of [process.env, local]) {
      for (const name of names) {
        const result = source[name]?.trim();
        if (result) return result;
      }
    }
    return "";
  };
  const shared = {
    bundle: true, platform: "node", packages: "external",
    outdir: "out", outExtension: { ".js": ".cjs" }, format: "cjs",
    logLevel: "silent",
  };
  await Promise.all([
    build({ ...shared, entryPoints: ["src/main.ts"], define: {
      __BUILD_MS_CLIENT_ID__: JSON.stringify(value("MS_CLIENT_ID", "SHD_MSA_ID", "SHDWNCRAFT_MS_CLIENT_ID")),
      __BUILD_DISCORD_CLIENT_ID__: JSON.stringify(value("DISCORD_CLIENT_ID", "SHD_DISCORD_ID")),
    } }),
    build({ ...shared, entryPoints: ["src/preload.ts"] }),
  ]);
}

main().catch(() => {
  console.error("Не удалось собрать основной процесс. Проверьте .env, .env.local и конфигурацию esbuild.");
  process.exitCode = 1;
});
