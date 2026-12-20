export type CatalogVersionEvidence = {
  loaders?: string[];
  gameVersions?: string[];
  compatible?: boolean;
  available?: boolean;
};

export type CatalogEvidence = {
  type: string;
  loaders?: string[];
  gameVersions?: string[];
  game_versions?: string[];
  versions?: CatalogVersionEvidence[];
  compatible?: boolean | null;
  checking?: boolean;
  installed?: boolean;
};

export type CatalogCheck = {
  choice?: {source:string;key:string;versionId:string};
  compatible: boolean | null;
  installed: boolean;
  evidence?: Pick<CatalogEvidence, "loaders" | "gameVersions" | "versions">;
};

const loaders: Record<string, string> = {
  vanilla: "Vanilla", forge: "Forge", fabric: "Fabric", quilt: "Quilt", neoforge: "NeoForge",
};
const versionOrder = new Intl.Collator("en", { numeric: true });
const latest = (versions: string[]) =>
  versions.filter(version => /^\d+(?:\.\d+)+$/.test(version)).sort(versionOrder.compare).pop();
const unique = (values: string[]) => [...new Set(values)];

export function getCompatibilityReason(item: CatalogEvidence, pack?: { mc: string; loader: string }) {
  const reason = (status: "ok" | "installed" | "incompatible" | "unknown" | "pending", badge: string, text = "") =>
    ({ status, badge, text });
  if (!pack) return reason("unknown", "Нет сборки", "Сначала выберите сборку для установки.");
  if (item.installed) return reason("installed", "Уже установлен");

  const versions = item.versions || [];
  const games = unique([...(item.gameVersions || item.game_versions || []),
    ...versions.flatMap(version => version.gameVersions || [])]);
  const supported = unique([...(item.loaders || []), ...versions.flatMap(version => version.loaders || [])]
    .map(loader => loader.toLowerCase()).filter(loader => loader !== "vanilla" && loader in loaders));
  const names = supported.map(loader => loaders[loader]).join(" / ");
  const loader = loaders[pack.loader] || pack.loader;
  const isMod = item.type === "mod";
  const content = isMod ? "мод" : item.type === "shader" ? "шейдер" : "ресурспак";

  if (isMod && pack.loader === "vanilla") {
    return reason("incompatible", "Нужен загрузчик",
      "На Vanilla моды не работают — выберите сборку с " +
      (names || "Fabric, Forge или NeoForge") + ".");
  }
  if (item.compatible === true) return reason("ok", "Подходит");
  if (item.checking) return reason("pending", "Проверяем…");
  if (item.compatible === null) {
    return reason("unknown", "Не проверено", "Не удалось получить данные каталога — повторите проверку позже.");
  }

  const wrongGame = games.length > 0 && !games.includes(pack.mc);
  const matchingGameRows = versions.filter(version => version.gameVersions?.includes(pack.mc));
  const gameLoaders = unique(matchingGameRows.flatMap(version => version.loaders || [])
    .map(name => name.toLowerCase()).filter(name => name in loaders && name !== "vanilla"));
  const wrongLoader = isMod && supported.length > 0 && !supported.includes(pack.loader);
  const wrongLoaderForGame = isMod && gameLoaders.length > 0 && !gameLoaders.includes(pack.loader);
  const cap = latest(games);
  if (wrongLoader && wrongGame) {
    return reason("incompatible", "Не подходит",
      `Нет под ${loader} ${pack.mc} · ${content} выходит для ${names}${cap ? " (до " + cap + ")" : ""}.`);
  }
  if (wrongLoader || wrongLoaderForGame) {
    const available = !wrongGame && gameLoaders.length ? gameLoaders : supported;
    const availableNames = available.map(name => loaders[name]).join(" / ");
    const label = available.length === 1 ? "Только для " + availableNames : "Нет для " + loader;
    return reason("incompatible", label,
      `У сборки ${loader}, а ${content} работает на ${availableNames}${wrongLoaderForGame ? " для Minecraft " + pack.mc : ""}.`);
  }

  const loaderGames = isMod
    ? versions.filter(version => version.loaders?.some(name => name.toLowerCase() === pack.loader))
      .flatMap(version => version.gameVersions || [])
    : games;
  if (isMod && !loaderGames.length && supported.length === 1 && supported[0] === pack.loader) loaderGames.push(...games);
  const wrongGameForLoader = loaderGames.length > 0 && !loaderGames.includes(pack.mc);
  if (wrongGame || wrongGameForLoader) {
    const matchingCap = latest(loaderGames);
    const detail = matchingCap
      ? `Последняя известная версия ${isMod ? "мода под " + loader : "для Minecraft"} — ${matchingCap} (у сборки ${pack.mc}).`
      : `Нет под Minecraft ${pack.mc}${cap ? " · " + content + " выходит до " + cap : ""}.`;
    return reason("incompatible", "Нет под " + pack.mc, detail);
  }
  const matchesTarget = (version: CatalogVersionEvidence) =>
    version.gameVersions?.includes(pack.mc) &&
    (!isMod || version.loaders?.some(name => name.toLowerCase() === pack.loader));
  if (item.compatible === undefined && versions.some(version => matchesTarget(version) && version.available === true))
    return reason("ok", "Подходит");
  if (versions.some(version => matchesTarget(version) && version.available === false)) {
    return reason("incompatible", "Нет загрузки", "Подходящую версию можно скачать на сайте проекта и добавить через «Из файла».");
  }
  if (item.compatible === undefined) return reason("unknown", "Не проверено", "Каталог не подтвердил наличие файла для этой сборки.");
  return reason("incompatible", "Нет под " + pack.mc,
    `В каталоге нет файла для ${isMod ? loader + " " : "Minecraft "}${pack.mc}.`);
}
