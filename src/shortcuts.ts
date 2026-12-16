import { ROUTES } from "./ui/routes";

export const actions = [
  ...ROUTES.map(r => ({ id: r.id as string, label: r.label, key: r.shortcut, cmd: "nav:" + r.id })),
  { id: "search", label: "Быстрый поиск", key: "Ctrl+K", cmd: "openCmd" },
  { id: "help", label: "Справка по клавишам", key: "Ctrl+/", cmd: "hotkeys" },
  { id: "console", label: "Консоль отладки", key: "Ctrl+J", cmd: "toggleConsole" },
];
export type Bindings = Record<string, string>;
export const defaults: Bindings = Object.fromEntries(actions.map(a => [a.id, a.key]));
export function bindings(value: unknown): Bindings {
  const result = { ...defaults };
  if (value && typeof value === "object") for (const {id} of actions) {
    const key = (value as Bindings)[id];
    if (typeof key === "string" && /^(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9/.,;'\x60\[\]\\=-]|F(?:[1-9]|1[0-2]))$/.test(key)
        && (key.includes("+") || /^F\d+$/.test(key))) result[id] = key;
  }
  return new Set(Object.values(result)).size === actions.length ? result : {...defaults};
}
const punctuation: Bindings = { Slash:"/",Comma:",",Period:".",Semicolon:";",Quote:"'",Backquote:"\x60",
  BracketLeft:"[",BracketRight:"]",Backslash:"\\",Equal:"=",Minus:"-" };
export function combination(e: KeyboardEvent) {
  const key = punctuation[e.code] || e.code.replace(/^(Key|Digit)/, "");
  if (!/^(?:.|F(?:[1-9]|1[0-2]))$/.test(key) || (!e.ctrlKey && !e.metaKey && !e.altKey && key.length === 1)) return "";
  return [e.ctrlKey || e.metaKey ? "Ctrl" : "", e.altKey ? "Alt" : "", e.shiftKey ? "Shift" : "", key].filter(Boolean).join("+");
}

export function searchTerms(query: string) {
  const en = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
  const ru = "йцукенгшщзхъфывапролджэячсмитьбюё";
  const q = query.trim().toLowerCase();
  const swap = (a:string,b:string) => Array.from(q, c => b[a.indexOf(c)] || c).join("");
  const terms = [q,swap(en,ru),swap(ru,en)];
  if (terms.includes("моди")) terms.push("моды");
  if (terms.includes("фабрик")) terms.push("fabric");
  return terms;
}
