export const slots = [
  "SHD_MSA_ID",
  "SHD_ELY_ID",
  "SHD_RELEASES",
  "SHD_DISCORD_ID",
] as const;
export type Slot = (typeof slots)[number];
export type Settings = Partial<Record<Slot, string>>;

declare const __BUILD_MS_CLIENT_ID__: string;
declare const __BUILD_DISCORD_CLIENT_ID__: string;

const built = {
  SHD_MSA_ID: typeof __BUILD_MS_CLIENT_ID__ === "string" ? __BUILD_MS_CLIENT_ID__ : "",
  SHD_DISCORD_ID: typeof __BUILD_DISCORD_CLIENT_ID__ === "string" ? __BUILD_DISCORD_CLIENT_ID__ : "",
};

/** Публичные параметры по умолчанию для релиза (без приватных секретов). */
export const DEFAULT_INTEGRATIONS: Partial<Record<Slot, string>> = {
  SHD_RELEASES: "Shadownighter/ShdwnCraft",
  SHD_ELY_ID: "shdwncraft",
  SHD_MSA_ID: built.SHD_MSA_ID,
  SHD_DISCORD_ID: built.SHD_DISCORD_ID || "1583910883267186711",
};

export function checked(k: Slot, raw: string) {
  const value = raw.trim();
  if (!value || value.length > 2048 || /[\x00-\x1f\x7f]/.test(value))
    throw Error("Недопустимое значение параметра");
  if (
    k === "SHD_MSA_ID" &&
    !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)
  )
    throw Error("Microsoft: нужен идентификатор приложения в формате UUID");
  if (k === "SHD_RELEASES" && !/^[\w-]+\/[\w-]+$/.test(value))
    throw Error("Укажите владельца и репозиторий в виде owner/repo");
  if (k === "SHD_ELY_ID" && !/^[\w.-]{1,128}$/.test(value))
    throw Error("Проверьте идентификатор приложения Ely.by");
  if (k === "SHD_DISCORD_ID" && !/^\d{17,20}$/.test(value))
    throw Error("Discord Application ID должен состоять из 17–20 цифр");
  return value;
}

export function configure(
  previous: Settings,
  changes: Settings,
  protect: (value: string) => string,
) {
  const next = { ...previous };
  for (const k of slots) {
    const value = changes[k];
    if (value === undefined || value === "") continue;
    next[k] = protect(checked(k, value));
  }
  return next;
}

export function environmentFor(
  cmd: string,
  kind: string,
  resolve: (key: Slot) => string | undefined,
  env: NodeJS.ProcessEnv,
) {
  const result: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env))
    if (!key.toUpperCase().startsWith("SHD_") &&
        !["SHDWNCRAFT_MS_CLIENT_ID", "MS_CLIENT_ID", "CURSEFORGE_API_KEY", "DISCORD_CLIENT_ID"].includes(key.toUpperCase()))
      result[key] = value;
  const names: Slot[] =
    cmd === "auth" || cmd === "play"
      ? kind === "Microsoft"
        ? ["SHD_MSA_ID"]
        : kind === "Ely.by"
          ? ["SHD_ELY_ID"]
          : []
      : [];
  for (const key of names) {
    const value = resolve(key);
    if (value) result[key] = value;
  }
  return result;
}
