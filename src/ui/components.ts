import { icon, type IconName } from "./icons";
import { store } from "./store";

export function esc(x: unknown): string {
  return String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("'", "&#39;");
}

export function fmtBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} Б`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} КБ`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} МБ`;
  return `${(bytes / 1073741824).toFixed(2)} ГБ`;
}

export function fmtDuration(sec?: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  if (s < 60) return `${s} с`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60);
  return `${h} ч ${m % 60} м`;
}

export function fmtDate(iso?: string): string {
  if (!iso) return "Никогда";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function Button(opts: {
  cmd?: string;
  label?: string;
  ico?: IconName;
  variant?: "default" | "primary" | "ghost" | "danger" | "icon";
  active?: boolean;
  disabled?: boolean;
  title?: string;
  extraClass?: string;
  attrs?: string;
}): string {
  const cls = [
    "ui-btn",
    opts.variant && opts.variant !== "default" ? `is-${opts.variant}` : "",
    opts.active ? "is-active" : "",
    opts.extraClass || "",
  ]
    .filter(Boolean)
    .join(" ");
  return `<button type="button" ${opts.cmd ? `data-cmd="${esc(opts.cmd)}"` : ""} class="${cls}" ${opts.title ? `title="${esc(opts.title)}" data-tip="${esc(opts.title)}"` : ""} ${opts.disabled ? "disabled" : ""} ${opts.attrs || ""}>${opts.ico ? icon(opts.ico, 16) : ""}${opts.label ? `<span>${esc(opts.label)}</span>` : ""}</button>`;
}

export function Card(body: string, cls = "", attrs = ""): string {
  return `<div class="ui-card spotlight ${cls}" ${attrs}>${body}</div>`;
}

export const PACK_EMBLEMS: {
  id: string;
  label: string;
  ico: IconName;
  a: string;
  b: string;
}[] = [
  { id: "sword", label: "Меч", ico: "Swords", a: "#f87171", b: "#fb923c" },
  { id: "gear", label: "Механизмы", ico: "Cog", a: "#60a5fa", b: "#38bdf8" },
  { id: "potion", label: "Алхимия", ico: "FlaskConical", a: "#c084fc", b: "#f472b6" },
  { id: "portal", label: "Портал", ico: "Orbit", a: "#a855f7", b: "#44e2ed" },
  { id: "cube", label: "Мир", ico: "Box", a: "#4ade80", b: "#2dd4bf" },
  { id: "crystal", label: "Кристалл", ico: "Gem", a: "#38bdf8", b: "#818cf8" },
  { id: "bolt", label: "Энергия", ico: "Zap", a: "#fbbf24", b: "#f97316" },
  { id: "star", label: "Звезда", ico: "Star", a: "#9d7bff", b: "#5be0a8" },
];

export const LOADER_ICONS: Record<string, { label: string; ico: IconName; color: string }> = {
  vanilla: { label: "Vanilla", ico: "Box", color: "#5be0a8" },
  fabric: { label: "Fabric", ico: "Feather", color: "#f4d18c" },
  forge: { label: "Forge", ico: "Hammer", color: "#fb923c" },
  neoforge: { label: "NeoForge", ico: "Flame", color: "#f87171" },
  quilt: { label: "Quilt", ico: "Puzzle", color: "#c084fc" },
};

export function packIconImageUrl(p?: {
  icon?: string;
  autoIconUrl?: string;
} | null): string {
  if (!p) return "";
  const ic = p.icon || "";
  if (/^file:icon-[a-zA-Z0-9._-]{1,64}$/i.test(ic)) {
    return `shd-local://icon/${encodeURIComponent(ic.slice(5))}`;
  }
  if (/^https:\/\/.+/i.test(ic)) return ic;
  return p.autoIconUrl || "";
}

export function PackIcon(
  packOrSpec: { icon?: string; loader?: string; autoIconUrl?: string } | string,
  size = 44,
  extraClass = "",
): string {
  const obj =
    typeof packOrSpec === "string"
      ? { icon: packOrSpec, loader: "vanilla", autoIconUrl: "" }
      : packOrSpec || { icon: "auto", loader: "vanilla", autoIconUrl: "" };
  const ic = obj.icon || "auto";
  const loaderInfo = LOADER_ICONS[obj.loader || "vanilla"] || LOADER_ICONS.vanilla;
  const r = Math.max(8, Math.round(size * 0.24));
  const icoPx = Math.max(14, Math.round(size * 0.48));
  const imgUrl = packIconImageUrl(obj);

  const fallbackHtml = `<span class="pack-badge-inner" style="color:${loaderInfo.color}">${icon(loaderInfo.ico, icoPx)}</span>`;

  if (imgUrl) {
    return `<span class="pack-badge ${extraClass}" style="width:${size}px;height:${size}px;border-radius:${r}px">${fallbackHtml}<img class="pack-badge-img fallback-img" src="${esc(imgUrl)}" alt=""></span>`;
  }

  if (ic.startsWith("emblem:")) {
    const em = PACK_EMBLEMS.find((e) => e.id === ic.slice(7)) || PACK_EMBLEMS[0];
    return `<span class="pack-badge is-emblem ${extraClass}" style="width:${size}px;height:${size}px;border-radius:${r}px;background:linear-gradient(135deg, ${em.a}33, ${em.b}26);border-color:${em.a}44;color:${em.a}">${icon(em.ico, icoPx)}</span>`;
  }

  if (ic === "auto" || !ic) {
    return `<span class="pack-badge ${extraClass}" style="width:${size}px;height:${size}px;border-radius:${r}px;background:linear-gradient(135deg, ${loaderInfo.color}22, rgba(255,255,255,0.03));color:${loaderInfo.color}">${icon(loaderInfo.ico, icoPx)}</span>`;
  }

  // Наследованный текстовый символ
  return `<span class="pack-badge ${extraClass}" style="width:${size}px;height:${size}px;border-radius:${r}px;font-size:${Math.round(size * 0.48)}px">${esc(ic)}</span>`;
}

export function Segmented(
  items: { id: string; label: string; ico?: IconName }[],
  activeId: string,
  cmdPrefix: string,
  extraClass = "",
): string {
  return `<div class="ui-seg ${extraClass}" role="group">${items
    .map(
      (it) =>
        `<button type="button" data-cmd="${esc(cmdPrefix + ":" + it.id)}" class="ui-seg-btn ${it.id === activeId ? "is-active" : ""}">${it.ico ? icon(it.ico, 14) : ""}<span>${esc(it.label)}</span></button>`,
    )
    .join("")}</div>`;
}

/**
 * Отображает реальную голову скина игрока (с внешним слоем шляпы),
 * а если скин ещё не загружен или отсутствует — оригинальную голову Steve из Minecraft.
 */
export function AvatarHead(
  userOrName: { name: string; headUrl?: string } | string,
  size = 32,
): string {
  const headUrl =
    (typeof userOrName === "string" ? "" : userOrName?.headUrl) ||
    store.state?.defaultSteveHeadUrl ||
    "";
  const steveSvg = `<svg class="avatar-head" width="${size}" height="${size}" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true">
    <rect width="8" height="8" fill="#b88a68"/>
    <rect x="0" y="0" width="8" height="2" fill="#2f2116"/>
    <rect x="0" y="2" width="1" height="1" fill="#2f2116"/>
    <rect x="7" y="2" width="1" height="1" fill="#2f2116"/>
    <rect x="1" y="1" width="2" height="1" fill="#3b2a1c"/>
    <rect x="5" y="1" width="2" height="1" fill="#3b2a1c"/>
    <rect x="1" y="4" width="1" height="1" fill="#ffffff"/>
    <rect x="2" y="4" width="1" height="1" fill="#49428b"/>
    <rect x="5" y="4" width="1" height="1" fill="#49428b"/>
    <rect x="6" y="4" width="1" height="1" fill="#ffffff"/>
    <rect x="3" y="5" width="2" height="1" fill="#8f5f42"/>
    <rect x="2" y="6" width="1" height="2" fill="#462f1e"/>
    <rect x="5" y="6" width="1" height="2" fill="#462f1e"/>
    <rect x="3" y="6" width="2" height="1" fill="#784f39"/>
    <rect x="3" y="7" width="2" height="1" fill="#462f1e"/>
  </svg>`;
  if (!headUrl) return steveSvg;
  return `<span class="avatar-wrap" style="width:${size}px;height:${size}px">${steveSvg}<img class="avatar-head-img fallback-img" src="${esc(headUrl)}" alt=""></span>`;
}

export function Dropdown(
  id: string,
  entries: Record<string, string>,
  selected: string,
  cls = "",
  ariaLabel = "",
): string {
  const opts = Object.entries(entries)
    .map(
      ([k, text]) =>
        `<option value="${esc(k)}" ${k === selected ? "selected" : ""}>${esc(text)}</option>`,
    )
    .join("");
  return `<select id="${esc(id)}" class="ui-select ${cls}" ${ariaLabel ? `aria-label="${esc(ariaLabel)}"` : ""}>${opts}</select>`;
}

export function Field(labelText: string, controlHtml: string): string {
  return `<label class="ui-field"><span>${esc(labelText)}</span>${controlHtml}</label>`;
}

export function Switch(
  id: string,
  labelText: string,
  checked: boolean,
  hint = "",
  cmd = "",
): string {
  return `<label class="ui-switch-row">
    <div class="grow">
      <div class="ui-switch-title">${esc(labelText)}</div>
      ${hint ? `<small>${esc(hint)}</small>` : ""}
    </div>
    <input type="checkbox" id="${esc(id)}" ${cmd ? `data-change="${esc(cmd)}"` : ""} class="ui-switch" ${checked ? "checked" : ""}>
  </label>`;
}

export function Tabs(
  items: { id: string; label: string; count?: number; ico?: IconName }[],
  activeId: string,
  prefix: string,
): string {
  return `<div class="ui-tabs" data-tab-group="${esc(prefix)}"><span class="tab-pill" aria-hidden="true"></span>${items
    .map(
      (t) =>
        `<button type="button" data-cmd="${esc(prefix + ":" + t.id)}" class="ui-tab ${t.id === activeId ? "is-active" : ""}">${t.ico ? icon(t.ico, 15) : ""}<span>${esc(t.label)}</span>${typeof t.count === "number" && t.count > 0 ? `<span class="ui-tab-badge">${t.count}</span>` : ""}</button>`,
    )
    .join("")}</div>`;
}

export function Toast(
  container: HTMLElement,
  msg: string,
  kind: "info" | "success" | "error" = "info",
): void {
  if (!msg) return;
  const el = document.createElement("div");
  el.className = `ui-toast is-${kind}`;
  el.innerHTML = `<span class="grow">${esc(msg)}</span><button type="button" aria-label="Закрыть">${icon("X", 14)}</button>`;
  el.querySelector("button")!.onclick = () => el.remove();
  container.appendChild(el);
  window.setTimeout(() => {
    if (el.isConnected) el.remove();
  }, 4200);
}

export type MenuEntry =
  | { type: "sep" }
  | {
      type?: "item";
      label: string;
      cmd: string;
      ico?: IconName;
      danger?: boolean;
    };

export function showContextMenu(
  el: HTMLElement,
  x: number,
  y: number,
  entries: MenuEntry[],
): void {
  el.innerHTML = entries
    .map((e) =>
      e.type === "sep"
        ? `<div class="ctx-sep"></div>`
        : `<button type="button" data-cmd="${esc(e.cmd)}" class="ctx-item ${e.danger ? "is-danger" : ""}">${e.ico ? icon(e.ico, 15) : ""}<span>${esc(e.label)}</span></button>`,
    )
    .join("");
  el.hidden = false;
  const rect = el.getBoundingClientRect();
  const px = Math.min(x, window.innerWidth - rect.width - 10);
  const py = Math.min(y, window.innerHeight - rect.height - 10);
  el.style.left = `${Math.max(8, px)}px`;
  el.style.top = `${Math.max(8, py)}px`;
}

export function hideContextMenu(el: HTMLElement): void {
  el.hidden = true;
  el.replaceChildren();
}
