import { icon, type IconName } from "./icons";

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
  return `<div class="ui-card ${cls}" ${attrs}>${body}</div>`;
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
  return `<div class="ui-tabs">${items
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
