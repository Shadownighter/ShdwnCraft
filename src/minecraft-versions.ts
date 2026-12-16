const versionTypes = ["release", "snapshot", "old_beta", "old_alpha"] as const;
export type MinecraftVersionType = typeof versionTypes[number];
export type VersionChannel = "release" | "snapshot" | "classic";

export type MinecraftVersion = {
  id: string;
  type: MinecraftVersionType;
  legacyRelease: boolean;
  experimental: boolean;
  installed: boolean;
};

export const versionFilterDefaults = {
  showSnapshots: true,
  showLegacyReleases: true,
  showBeta: false,
  showAlpha: false,
  showExperimental: false,
  onlyInstalled: false,
};

export type VersionFilterKey = keyof typeof versionFilterDefaults;
export type VersionFilters = Record<VersionFilterKey, boolean>;
export const versionFilterLabels: Record<VersionFilterKey, string> = {
  showSnapshots: "Снапшоты",
  showLegacyReleases: "Релизы до 1.7.10",
  showBeta: "Бета (2010–2011 гг.)",
  showAlpha: "Альфа (2010 г.)",
  showExperimental: "Экспериментальные",
  onlyInstalled: "Только установленные",
};
export const versionFilterKeys = Object.keys(versionFilterLabels) as VersionFilterKey[];

export function readVersionFilters(values: Partial<Record<VersionFilterKey, unknown>>): VersionFilters {
  const result = { ...versionFilterDefaults };
  for (const key of versionFilterKeys) {
    const value = values[key];
    if (typeof value === "boolean") result[key] = value;
  }
  return result;
}

export function isMinecraftVersionId(id: unknown): id is string {
  return typeof id === "string" && /^[a-z0-9][a-z0-9+_. -]{0,90}$/i.test(id) &&
    !id.endsWith(" ") && !id.endsWith(".") && !id.includes("..") &&
    !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(id);
}

export function isMinecraftVersionType(type: unknown): type is MinecraftVersionType {
  return versionTypes.some(known => known === type);
}

export function minecraftVersion(
  id: string, type: MinecraftVersionType, installed: boolean, nonstandard = false,
): MinecraftVersion {
  const oldRelease = type === "release" ? /^1\.(\d+)(?:\.(\d+))?$/.exec(id) : null;
  const legacyRelease = !!oldRelease && (+oldRelease[1] < 7 || (+oldRelease[1] === 7 && +(oldRelease[2] || 0) < 10));
  const regularRelease = /^\d+(?:\.\d+)+$/.test(id);
  const regularSnapshot = /^\d{2}w\d{2}[a-z]$/i.test(id) ||
    /^\d+(?:\.\d+)+(?:[- ](?:pre(?:-release)?|rc|snapshot)[- ]?\d+)?$/i.test(id);
  const experimental = nonstandard || (type === "release" && !regularRelease) ||
    (type === "snapshot" && (!regularSnapshot || id.toLowerCase() === "15w14a"));
  return { id, type, legacyRelease, experimental, installed };
}

export function matchesVersionFilter(version: MinecraftVersion, channel: VersionChannel, filters: VersionFilters) {
  if ((filters.onlyInstalled && !version.installed) || (version.experimental && !filters.showExperimental)) return false;
  if (channel === "release") return version.type === "release" && (!version.legacyRelease || filters.showLegacyReleases);
  if (channel === "snapshot") return version.type === "snapshot" && (version.experimental || filters.showSnapshots);
  return (version.type === "old_beta" && filters.showBeta) || (version.type === "old_alpha" && filters.showAlpha);
}
