export const loaders = [
  "vanilla",
  "fabric",
  "forge",
  "neoforge",
  "quilt",
] as const;
export type Pack = {
  id: string;
  name: string;
  mc: string;
  loader: string;
  build: string;
  icon: string;
  ram: number;
  java: string;
};
export type User = {
  id: string;
  name: string;
  kind: "Microsoft" | "Ely.by" | "Локальный";
};
export type State = {
  packs: Pack[];
  users: User[];
  current: string;
  active: string;
  color: string;
  motion: boolean;
};
export const defaults: State = {
  packs: [],
  users: [],
  current: "",
  active: "",
  color: "#ae8bff",
  motion: true,
};
export const symbol = ["◇", "❖", "⚡", "☾", "✧", "♜", "☀", "❄"];
export const goodId = (v: string) =>
  typeof v === "string" &&
  /^[a-zA-Z0-9][a-zA-Z0-9+_.-]{0,90}$/.test(v) &&
  !v.endsWith(".") &&
  !v.includes("..");
export function validate(p: Pack) {
  if (
    !p.name.trim() ||
    p.name.length > 60 ||
    !goodId(p.mc) ||
    !loaders.some((x) => x === p.loader) ||
    (p.build && !goodId(p.build)) ||
    !symbol.includes(p.icon) ||
    !Number.isInteger(p.ram) ||
    (p.ram !== 0 && (p.ram < 1024 || p.ram > 65536))
  )
    throw Error("Проверьте название, версию, загрузчик и объём памяти.");
  return p;
}
export function memory(mods: number, total: number, loader: string) {
  const desired =
    mods > 100 ? 8192 : mods > 40 ? 6144 : loader === "vanilla" ? 3072 : 4096;
  return Math.max(1024, Math.min(desired, Math.floor(total / 2048) * 1024));
}
export function localName(raw: string) {
  const name = raw.trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name))
    throw Error("Ник: 3–16 латинских букв, цифр или _");
  return name;
}
