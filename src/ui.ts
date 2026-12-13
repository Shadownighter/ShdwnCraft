import "./style.css";
import {
  createElement,
  House,
  Boxes,
  Compass,
  Shirt,
  Users,
  Settings,
  FolderOpen,
  Play,
  Plus,
  Download,
  ArrowUpFromLine,
  SlidersHorizontal,
  Search,
  Check,
  Trash2,
  ChevronRight,
  RotateCcw,
  Archive,
  RefreshCw,
  PackageOpen,
  Save,
  Pencil,
  Eraser,
  Undo2,
  Redo2,
  Star,
  Zap,
  PaintBucket,
  Pipette,
  X,
  AlertTriangle,
  FileText,
  Clock,
  HardDrive,
  Info,
  Image as ImageIcon,
} from "lucide";
import {
  loaders,
  symbol,
  themes,
  type State,
  type Pack,
  type LaunchRecord,
} from "./settings";
import { ru } from "./i18n";
import { SkinViewer, WalkingAnimation } from "skinview3d";

const icons = {
  House,
  Boxes,
  Compass,
  Shirt,
  Users,
  Settings,
  FolderOpen,
  Play,
  Plus,
  Download,
  ArrowUpFromLine,
  SlidersHorizontal,
  Search,
  Check,
  Trash2,
  ChevronRight,
  RotateCcw,
  Archive,
  RefreshCw,
  PackageOpen,
  Save,
  Pencil,
  Eraser,
  Undo2,
  Redo2,
  Star,
  Zap,
  PaintBucket,
  Pipette,
  X,
  AlertTriangle,
  FileText,
  Clock,
  HardDrive,
  Info,
  ImageIcon,
};

const nav = ru.nav;
const types = ru.contentTypes;
const dirs = ru.contentDirs;
const labels = ["Обычная игра", "Fabric", "Forge", "NeoForge", "Quilt"];
const loader = (x: string) => labels[loaders.findIndex((i) => i === x)] || x;

const $ = <T extends HTMLElement = HTMLElement>(q: string) =>
  document.querySelector<T>(q)!;
const $$ = <T extends HTMLElement = HTMLElement>(q: string) =>
  [...document.querySelectorAll<T>(q)];
const val = (id: string) => ($<HTMLInputElement>("#" + id)?.value ?? "");

const main = $("main"),
  aside = $("aside"),
  modal = $<HTMLDialogElement>("dialog"),
  dock = $("#dock"),
  toasts = $("#toasts"),
  splash = $("#splash"),
  bgLayer = $("#bg-layer");

const api = (window as any).shd;

type ProgressPayload = {
  text: string;
  stage?: string;
  current?: number;
  total?: number;
  percent?: number;
  speed?: number;
  eta?: number;
};

type QueueItem = {
  id: string;
  name: string;
  type: string;
  source: string;
  key: string;
  packId?: string;
  status: "pending" | "running" | "done" | "error";
  error?: string;
};

type BackupEntry = {
  id: string;
  createdAt: string;
  reason: string;
  worlds: string[];
  sizeBytes: number;
};

type StorageInfo = {
  gameBytes: number;
  backupsBytes: number;
  tempBytes: number;
  packs: { id: string; name: string; bytes: number }[];
};

let state: Omit<State, "packs"> & {
    packs: (Pack & { recommended: number })[];
    mb: number;
    version: string;
    ms: boolean;
    ely: boolean;
    cf: boolean;
    releases: boolean;
    playing: boolean;
    updateState: {
      status: string;
      version?: string;
      releaseDate?: string;
      size?: number;
      sha512Verified?: boolean;
      message: string;
    };
    lastCrash?: { pack: Pack; report: any; time: string } | null;
  },
  page: keyof typeof nav = "House",
  section: keyof typeof dirs = "mods",
  items: string[] = [],
  fileQuery = "",
  hasRollback = false,
  storage: StorageInfo | null = null,
  results: any[] = [],
  searched = false,
  working = false,
  online = navigator.onLine,
  lastProgress: ProgressPayload = { text: "" },
  queueItems: QueueItem[] = [];

let filter = {
  source: "mr",
  query: "",
  type: "modpack",
  category: "",
  sort: "relevance",
  favoritesOnly: false,
  page: 0,
};

let viewer: SkinViewer | undefined;

function esc(x: unknown) {
  return String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("'", "&#39;");
}

function icon(k: keyof typeof icons) {
  return createElement(icons[k], { width: 17, height: 17, "stroke-width": 1.8 })
    .outerHTML;
}

function btn(
  id: string,
  s: string,
  k?: keyof typeof icons,
  cls = "",
  title = "",
) {
  return `<button type="button" data-cmd="${esc(id)}" class="${cls}" ${title ? `title="${esc(title)}"` : ""}>${k ? icon(k) : ""}${s ? `<span>${esc(s)}</span>` : ""}</button>`;
}

function options(entries: Record<string, string>, v: string) {
  return Object.entries(entries)
    .map(
      ([k, text]) =>
        `<option value="${esc(k)}" ${k === v ? "selected" : ""}>${esc(text)}</option>`,
    )
    .join("");
}

function field(name: string, html: string) {
  return `<label>${name}${html}</label>`;
}

function fmtBytes(bytes: number) {
  if (!bytes || bytes < 1024) return `${bytes || 0} Б`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} КБ`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} МБ`;
  return `${(bytes / 1073741824).toFixed(2)} ГБ`;
}

function fmtDuration(sec?: number) {
  const s = Math.max(0, Math.floor(sec || 0));
  if (s < 60) return `${s} с`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60);
  return `${h} ч ${m % 60} м`;
}

function fmtDate(iso?: string) {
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

function toast(msg: string, kind: "info" | "success" | "error" = "info") {
  if (!msg) return;
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.innerHTML = `<span class="grow">${esc(msg)}</span><button type="button" aria-label="Закрыть">${icon("X")}</button>`;
  el.querySelector("button")!.onclick = () => el.remove();
  toasts.appendChild(el);
  window.setTimeout(() => {
    if (el.isConnected) el.remove();
  }, 5500);
}

function renderDock() {
  const activeQueue = queueItems.filter((x) =>
    ["pending", "running", "error"].includes(x.status),
  );
  const show = !!lastProgress.text || activeQueue.length > 0;
  dock.hidden = !show;
  if (!show) {
    dock.replaceChildren();
    return;
  }
  const pct =
    typeof lastProgress.percent === "number"
      ? Math.max(0, Math.min(100, lastProgress.percent))
      : null;
  const speedStr = lastProgress.speed
    ? `${fmtBytes(lastProgress.speed)}/с`
    : "";
  const etaStr =
    typeof lastProgress.eta === "number" && lastProgress.eta > 0
      ? `~${fmtDuration(lastProgress.eta)}`
      : "";
  const meta = [
    pct !== null ? `${pct}%` : "",
    speedStr,
    etaStr,
    lastProgress.total && !speedStr
      ? `${lastProgress.current || 0} / ${lastProgress.total}`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const cancellable =
    lastProgress.stage !== "playing" &&
    (!!lastProgress.text ||
      queueItems.some((x) => x.status === "running" || x.status === "pending"));
  dock.innerHTML = `
    <div class="split">
      <strong style="font-size:13.5px">${esc(lastProgress.text || "Очередь загрузок")}</strong>
      <div class="row">
        ${cancellable ? btn("cancelOp", "Отмена", "X", "flat") : ""}
        ${!lastProgress.text && activeQueue.length ? btn("clearQueue", "Очистить", undefined, "flat") : ""}
      </div>
    </div>
    ${
      lastProgress.text
        ? `<div class="bar ${pct === null ? "indeterminate" : ""}"><span style="width:${pct ?? 40}%"></span></div>`
        : ""
    }
    ${meta ? `<small>${esc(meta)}</small>` : ""}
    ${
      activeQueue.length
        ? `<div class="queue-list">${activeQueue
            .map(
              (q) =>
                `<div class="queue-item"><span class="grow">${esc(q.name)}</span><small>${q.status === "running" ? "Загрузка…" : q.status === "pending" ? "В очереди" : "Ошибка"}</small>${q.status === "error" ? btn("retryQueue:" + q.id, "Повтор", "RefreshCw", "flat") : ""}</div>`,
            )
            .join("")}</div>`
        : ""
    }
  `;
}

api.progress((payload: ProgressPayload | string) => {
  lastProgress = typeof payload === "string" ? { text: payload } : payload;
  renderDock();
});

api.queue((itemsList: QueueItem[]) => {
  queueItems = itemsList || [];
  renderDock();
  if (
    queueItems.length &&
    queueItems.every((x) => x.status === "done" || x.status === "error")
  ) {
    void render();
  }
});

async function call(cmd: string, a?: unknown) {
  const r = await api.call(cmd, a);
  if (r.crashReport) {
    showCrashModal(r.crashReport);
    throw new Error(r.error || r.crashReport.title);
  }
  if (r.error) throw new Error(r.error);
  return r.value;
}

async function run(fn: () => Promise<void>) {
  if (working) return;
  working = true;
  document.body.classList.add("busy");
  try {
    await fn();
  } catch (e) {
    const msg = (e as Error).message;
    const errEl = modal.open ? modal.querySelector("#error") : null;
    if (errEl) errEl.textContent = msg;
    else toast(msg, "error");
  } finally {
    working = false;
    document.body.classList.remove("busy");
    if (!queueItems.some((x) => x.status === "running")) {
      lastProgress = { text: "" };
      renderDock();
    }
  }
}

function current() {
  return state.packs.find((p) => p.id === state.current);
}

function tile(p: Pack & { recommended: number }) {
  return `<div class="tile ${p.id === state.current ? "active" : ""}">
    <div class="split">
      <button type="button" data-cmd="choose:${p.id}" class="flat" style="padding:0;min-height:auto;flex:1">
        <span class="badge">${p.icon}</span>
        <div style="text-align:left;min-width:0;flex:1">
          <h3>${esc(p.name)}</h3>
          <small>${esc(p.mc)} · ${loader(p.loader)}${p.playTime ? ` · ${fmtDuration(p.playTime)}` : ""}</small>
        </div>
      </button>
      <div class="row" style="gap:4px">
        <button type="button" data-cmd="favPack:${p.id}" class="icon-btn ${p.favorite ? "fav-on" : "flat"}" title="В избранное">${icon("Star")}</button>
        <button type="button" data-cmd="quickPlay:${p.id}" class="icon-btn flat" title="Быстрый запуск">${icon("Play")}</button>
      </div>
    </div>
  </div>`;
}

function showCrashModal(report: {
  title: string;
  explanation: string;
  suggestions: string[];
  conflicts: string[];
  rawTail: string;
}) {
  modal.innerHTML = `<div class="stack">
    <div class="row"><span class="tag tag-warn">${icon("AlertTriangle")} Диагностика сбоя</span></div>
    <h2>${esc(report.title)}</h2>
    <p>${esc(report.explanation)}</p>
    ${
      report.conflicts.length
        ? `<div class="row"><small>Возможные моды:</small>${report.conflicts.map((c) => `<span class="tag">${esc(c)}</span>`).join("")}</div>`
        : ""
    }
    <div class="card stack" style="padding:14px">
      <strong>Что рекомендуется сделать</strong>
      <ul style="margin:0;padding-left:18px;color:var(--mut);display:grid;gap:6px">
        ${report.suggestions.map((s) => `<li>${esc(s)}</li>`).join("")}
      </ul>
    </div>
    ${
      report.rawTail
        ? `<details><summary>Последние строки журнала</summary><pre class="log-box" style="margin-top:10px">${esc(report.rawTail)}</pre></details>`
        : ""
    }
    <div class="split">
      <div class="row">
        ${btn("open:logs", "Папка logs", "FolderOpen")}
        ${btn("exportDiagnostics", "Экспорт отчёта", "FileText")}
      </div>
      ${btn("cancel", "Закрыть", undefined, "primary")}
    </div>
  </div>`;
  modal.showModal();
}

async function render() {
  viewer?.dispose();
  viewer = undefined;
  state = await call("state");
  const p = current(),
    u = state.users.find((x) => x.id === state.active);

  document.documentElement.dataset.theme = state.theme || "night";
  document.documentElement.style.setProperty("--a", state.color);
  document.documentElement.style.setProperty(
    "--bg-opacity",
    String(state.bgOpacity ?? 0.28),
  );
  document.body.classList.toggle("still", !state.motion);
  document.body.classList.toggle("low-spec", !!state.lowSpec);
  if (state.background) {
    bgLayer.style.backgroundImage = `url("shd-local://bg/${encodeURIComponent(state.background)}")`;
    bgLayer.classList.add("visible");
  } else {
    bgLayer.style.backgroundImage = "";
    bgLayer.classList.remove("visible");
  }

  const navOrder = Object.keys(nav) as (keyof typeof nav)[];
  aside.innerHTML = `<div class="brand"><img src="./mark.png" alt="ShdwnCraft"><span>ShdwnCraft</span></div>
    ${navOrder
      .map(
        (k, idx) =>
          `<button type="button" data-cmd="nav:${k}" class="${k === page ? "active" : ""}" title="Alt+${idx + 1}">${icon(k)}<span>${esc(nav[k])}</span>${k === "Boxes" && state.packs.length ? `<span class="nav-count">${state.packs.length}</span>` : ""}</button>`,
      )
      .join("")}
    <div class="grow"></div>
    <div class="sidebar-foot">
      <div class="status-pill">
        <span class="${state.playing || working ? "dot-busy" : "dot-live"}"></span>
        <span>${state.playing ? "В игре" : !online ? "Офлайн" : "Готов"}</span>
      </div>
      <div class="split" style="padding:2px 4px">
        <small>${esc(ru.author)} · ${esc(state.version)}</small>
        <button type="button" data-cmd="nav:Settings" class="flat" style="padding:2px 6px;min-height:24px" title="Обновления и настройки">${icon("RefreshCw")}</button>
      </div>
    </div>`;

  const header = `<header>
    <div>
      <div class="crumb">SHDWNCRAFT / ${esc(nav[page].toUpperCase())}</div>
      <h1>${esc(nav[page])}</h1>
    </div>
    <div class="row">
      ${!online ? `<span class="tag tag-warn">Нет сети</span>` : ""}
      ${btn("nav:Users", u ? u.name + " · " + u.kind : "Добавить аккаунт", "Users", "account")}
    </div>
  </header>`;

  const tools = `<div class="row">${btn("new", "Новая сборка", "Plus", "primary")}${btn("inspectImport", "Импорт", "Download")}</div>`;
  let text = "";

  if (page === "House") {
    const totalPlayTime = state.packs.reduce((s, x) => s + (x.playTime || 0), 0);
    const sortedPacks = [...state.packs].sort((a, b) => {
      if (!!a.favorite !== !!b.favorite) return a.favorite ? -1 : 1;
      return (b.lastPlayed || "").localeCompare(a.lastPlayed || "");
    });
    text = `<div class="hero">
      <img src="./art.webp" alt="Эмблема ShdwnCraft">
      <div class="hero-body">
        <span class="over">${esc(ru.subtitle)}</span>
        <h2>${esc(p?.name || ru.hero.emptyTitle)}</h2>
        <p>${p ? `${esc(p.mc)} · ${loader(p.loader)}${p.build ? " " + esc(p.build) : ""} · ${p.ram || p.recommended} МБ RAM` : ru.hero.emptyDesc}</p>
        ${
          p
            ? `<div class="row" style="max-width:440px">
                 <select id="hero-choose" aria-label="Активная сборка">${options(Object.fromEntries(state.packs.map((x) => [x.id, `${x.icon} ${x.name} (${x.mc})`])), p.id)}</select>
               </div>`
            : ""
        }
        <div class="hero-actions">
          ${p ? (u ? btn("play", ru.hero.play, "Play", "primary") : btn("nav:Users", ru.hero.selectProfile, "Users", "primary")) : btn("new", ru.hero.createPack, "Plus", "primary")}
          ${p ? btn("nav:Boxes", "Открыть сборку", "SlidersHorizontal") : btn("inspectImport", "Импорт архива", "Download")}
        </div>
      </div>
    </div>
    <div class="grid-4">
      <div class="stat-card"><small>Сборок в библиотеке</small><strong>${state.packs.length}</strong></div>
      <div class="stat-card"><small>Профилей</small><strong>${state.users.length}</strong></div>
      <div class="stat-card"><small>Общее время игры</small><strong>${fmtDuration(totalPlayTime)}</strong></div>
      <div class="stat-card"><small>Обновления</small><strong>${state.updateState.status === "available" ? `Доступно ${esc(state.updateState.version)}` : state.releases ? "Канал подключён" : "Ручная проверка"}</strong></div>
    </div>
    <div class="split section"><h2>Мои сборки <small>/ ${state.packs.length}</small></h2>${tools}</div>
    <div class="grid">
      ${sortedPacks.slice(0, 5).map(tile).join("")}
      <button type="button" data-cmd="nav:Compass" class="tile">
        <div class="row">
          <span class="badge">${icon("Compass")}</span>
          <div><h3>Открыть каталог</h3><small>Сборки, моды и шейдеры</small></div>
        </div>
      </button>
    </div>`;
  }

  if (page === "Boxes") {
    if (p) {
      items = await call("files", section);
      hasRollback =
        section === "mods" ? await call("hasModRollback") : false;
    } else {
      items = [];
      hasRollback = false;
    }
    const filteredItems = fileQuery.trim()
      ? items.filter((x) =>
          x.toLowerCase().includes(fileQuery.trim().toLowerCase()),
        )
      : items;
    text = `<div class="split">${p ? `<select id="choose" style="max-width:340px" aria-label="Выбор сборки">${options(Object.fromEntries(state.packs.map((x) => [x.id, `${x.favorite ? "★ " : ""}${x.icon} ${x.name}`])), p.id)}</select>` : ""}${tools}</div>`;
    text += !p
      ? '<div class="empty">Пока нет сборок. Создайте первую сборку или импортируйте `.mrpack`, `.zip` либо `.shdwn`.</div>'
      : `<div class="card stack">
          <div class="split">
            <div class="stack" style="gap:6px">
              <div class="row">
                <h2>${p.icon} ${esc(p.name)}</h2>
                <button type="button" data-cmd="favPack:${p.id}" class="icon-btn ${p.favorite ? "fav-on" : "flat"}" title="Избранное">${icon("Star")}</button>
              </div>
              <div class="row" style="gap:8px">
                <span class="tag">${esc(p.mc)}</span>
                <span class="tag tag-b">${loader(p.loader)}${p.build ? " " + esc(p.build) : ""}</span>
                <span class="tag">${p.ram || p.recommended} МБ RAM</span>
                <span class="tag">Java ${p.java ? "вручную" : "авто"}</span>
                ${p.playTime ? `<span class="tag">${icon("Clock")} ${fmtDuration(p.playTime)}</span>` : ""}
              </div>
              <small>Последний запуск: ${fmtDate(p.lastPlayed)}</small>
            </div>
            <div class="row">
              ${btn("edit", "Настроить", "SlidersHorizontal")}
              ${btn("deletePack", "Удалить", "Trash2", "danger")}
              ${btn("play", "Играть", "Play", "primary")}
            </div>
          </div>
          <div class="row">
            ${btn("repair", "Установить / проверить", "RefreshCw")}
            ${p.loader !== "vanilla" ? btn("optPreset", "Оптимизация FPS", "Zap") : ""}
            ${btn("clone", "Копия сборки", "Boxes")}
            ${btn("export", "Экспорт", "ArrowUpFromLine")}
            ${btn("open", "Папка", "FolderOpen")}
            ${btn("open:logs", "Логи", "FileText")}
            ${btn("backup", "Копия миров", "Archive")}
            ${btn("restoreList", "Восстановить", "RotateCcw")}
            ${btn("open:backups", "Копии", "FolderOpen")}
          </div>
        </div>
        <div class="split">
          <div class="row">${Object.entries(dirs)
            .map(([k, v]) =>
              btn("dir:" + k, v, undefined, section === k ? "active" : "flat"),
            )
            .join("")}</div>
          <div class="row">
            ${section === "mods" && p.loader !== "vanilla" ? btn("checkModUpdates", "Проверить обновления", "RefreshCw") : ""}
            ${section === "mods" && hasRollback ? btn("rollbackMods", "Откатить обновление", "Undo2") : ""}
            ${btn("manualFile", "Из файла", "FolderOpen")}
            ${btn("add", "Каталог", "Plus")}
          </div>
        </div>
        <div class="card stack">
          <div class="split">
            <small>Файлов: ${items.length}${fileQuery ? ` (показано ${filteredItems.length})` : ""} · Включённые файлы доступны игре при запуске.</small>
            <div class="row">
              <input id="file-filter" placeholder="Фильтр по названию…" value="${esc(fileQuery)}" style="width:220px;min-height:34px;padding:5px 10px">
              ${btn("open:" + section, "Папка", "FolderOpen", "flat")}
            </div>
          </div>
          ${section !== "mods" ? "<p>Для применения выбери набор в настройках игры. Для шейдеров нужен совместимый мод рендеринга (Iris / Oculus).</p>" : ""}
          ${
            filteredItems.length
              ? filteredItems
                  .map((x) => {
                    const idx = items.indexOf(x);
                    const off = x.endsWith(".disabled");
                    return `<div class="file-row ${off ? "is-disabled" : ""}">
                      <span class="grow">${esc(x.replace(/\.disabled$/, ""))}</span>
                      <span class="tag ${off ? "" : "tag-ok"}">${off ? "Отключён" : "Включён"}</span>
                      ${btn("toggle:" + idx, off ? "Включить" : "Отключить")}
                      ${btn("trash:" + idx, "Удалить", "Trash2", "danger")}
                    </div>`;
                  })
                  .join("")
              : "<p>Здесь пока пусто.</p>"
          }
        </div>`;
  }

  if (page === "Compass") {
    const cats: Record<string, string> =
      filter.type === "modpack"
        ? {
            "": "Все жанры",
            adventure: "Приключения",
            technology: "Технологии",
            magic: "Магия",
            optimization: "Оптимизация",
            multiplayer: "Мультиплеер",
          }
        : filter.type === "mod"
          ? {
              "": "Все категории",
              optimization: "Оптимизация",
              utility: "Инструменты",
              worldgen: "Генерация",
              library: "Библиотеки",
              magic: "Магия",
              technology: "Технологии",
              decoration: "Декорации",
            }
          : { "": "Все категории" };
    const favSet = new Set(state.favoriteProjects || []);
    const visibleResults = filter.favoritesOnly
      ? results.filter((x) => favSet.has(`${x.source || filter.source}:${x.key}`))
      : results;
    text = `<div class="split">
      <div class="row">${Object.entries(types)
        .map(([k, v]) =>
          btn("type:" + k, v, undefined, k === filter.type ? "active" : "flat"),
        )
        .join("")}</div>
      <button type="button" data-cmd="toggleFavFilter" class="chip ${filter.favoritesOnly ? "active" : ""}">${icon("Star")} Избранное (${favSet.size})</button>
    </div>
    <div class="card stack">
      <div class="row">
        <input id="query" class="grow" placeholder="Название или ключевые слова" value="${esc(filter.query)}">
        ${btn("search", "Найти", "Search", "primary")}
      </div>
      <div class="row">
        ${field("Источник", `<select id="source">${options({ mr: "Modrinth", cf: "CurseForge" }, filter.source)}</select>`)}
        ${field("Сортировка", `<select id="sort">${options({ relevance: "Релевантность", downloads: "Загрузки", updated: "Недавно обновлены", newest: "Новые" }, filter.sort)}</select>`)}
        ${filter.type === "modpack" ? '<span class="tag">Установится в новую сборку</span>' : field("Установить в", `<select id="choose">${options(Object.fromEntries(state.packs.map((x) => [x.id, x.name + " · " + x.mc])), p?.id || "")}</select>`)}
      </div>
      ${
        filter.source === "mr" && Object.keys(cats).length > 1
          ? `<div class="chips">${Object.entries(cats)
              .map(
                ([k, label]) =>
                  `<button type="button" data-cmd="cat:${k}" class="chip ${filter.category === k ? "active" : ""}">${esc(label)}</button>`,
              )
              .join("")}</div>`
          : ""
      }
    </div>
    <div class="grid">
      ${visibleResults
        .map((x) => {
          const idx = results.indexOf(x);
          const src = x.source || filter.source;
          const isFav = favSet.has(`${src}:${x.key}`);
          return `<div class="card stack">
            <div class="row">
              ${/^https:\/\/(cdn\.modrinth\.com|media\.forgecdn\.net)\//.test(x.image) ? `<img loading="lazy" alt="" class="thumb" src="${esc(x.image)}">` : icon("PackageOpen")}
              <div class="grow" style="min-width:0">
                <h3 style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.name)}</h3>
                ${x.author ? `<small>от ${esc(x.author)}</small>` : ""}
              </div>
              <button type="button" data-cmd="favProj:${src}:${esc(x.key)}" class="icon-btn ${isFav ? "fav-on" : "flat"}" title="В избранное">${icon("Star")}</button>
            </div>
            <p class="cut grow">${esc(x.desc)}</p>
            <div class="split">
              <small>↓ ${Intl.NumberFormat("ru", { notation: "compact" }).format(x.count || 0)}</small>
              <div class="row" style="gap:6px">
                ${btn("projInfo:" + idx, "", "Info", "icon-btn", "Совместимость и зависимости")}
                ${btn("enqueue:" + idx, "Установить", "Download", "primary")}
              </div>
            </div>
          </div>`;
        })
        .join("")}
    </div>
    ${
      searched
        ? `<div class="split">${filter.page ? btn("prev", "Назад") : ""}<small>${visibleResults.length ? "Страница " + (filter.page + 1) : "Ничего не найдено"}</small>${results.length === 18 ? btn("next", "Дальше", "ChevronRight") : ""}</div>`
        : '<div class="empty">Нажмите «Найти» без запроса, чтобы увидеть популярные проекты.</div>'
    }`;
  }

  if (page === "Users") {
    text = `<div class="card stack">
      <h2>Добавить профиль</h2>
      <div class="row">
        <input maxlength="16" class="grow" id="nickname" placeholder="Локальный ник (3–16 символов)">
        ${btn("offline", "Создать", "Plus", "primary")}
      </div>
      <p>Локальный профиль предназначен для одиночной игры и LAN с собственной копией Minecraft. Не заменяет официальную лицензию.</p>
      <div class="row">
        ${btn("auth:Microsoft", "Войти через Microsoft")}
        ${btn("auth:Ely.by", "Войти через Ely.by")}
        ${btn("nav:Settings", "Настроить ключи OAuth", "SlidersHorizontal", "flat")}
      </div>
      <small>OAuth выполняется в системном браузере (${state.ms ? "Microsoft ID указан" : "Microsoft не настроен"} · ${state.ely ? "Ely.by указан" : "Ely.by не настроен"}). Ely.by сейчас даёт профиль только для локальной игры без серверной авторизации и синхронизации скинов.</small>
    </div>
    ${
      state.users.length
        ? state.users
            .map(
              (x, i) => `<div class="card row">
          <span class="badge">${esc(x.name[0])}</span>
          <div class="grow">
            <h3>${esc(x.name)}</h3>
            <small>${esc(x.kind)} · ${x.id === state.active ? "Активный профиль" : "Сохранён локально"}</small>
          </div>
          ${btn("account:" + i, x.id === state.active ? "Выбран" : "Выбрать", x.id === state.active ? "Check" : undefined, x.id === state.active ? "active" : "")}
          ${btn("forget:" + i, "Убрать", "Trash2", "danger")}
        </div>`,
            )
            .join("")
        : '<div class="empty">Нет сохранённых профилей. Создайте локальный профиль или войдите через Microsoft.</div>'
    }`;
  }

  if (page === "Settings") {
    const uSt = state.updateState;
    const hist = (state.history || []) as LaunchRecord[];
    text = `<div class="card stack">
      <h2>Оформление и производительность</h2>
      <div class="row">
        ${field("Тема", `<select id="theme">${options(ru.themes, state.theme || "night")}</select>`)}
        ${field("Цвет акцента", `<div class="row"><input aria-label="Цвет акцента" id="color" type="color" value="${state.color}">${btn("accent:#ae8bff", "Фиол", undefined, "chip")}${btn("accent:#59e5ed", "Бирюза", undefined, "chip")}${btn("accent:#74f2b8", "Мята", undefined, "chip")}</div>`)}
      </div>
      <div class="row">
        <div class="grow stack" style="gap:6px">
          <small>Фоновое изображение (${state.background ? "выбрано: " + esc(state.background) : "не задано"})</small>
          <div class="row">
            ${btn("pickBackground", "Выбрать фон", "ImageIcon")}
            ${state.background ? btn("clearBackground", "Убрать фон", "X") : ""}
          </div>
        </div>
        ${field(`Прозрачность фона (${Math.round((state.bgOpacity ?? 0.28) * 100)}%)`, `<input id="bgOpacity" type="range" min="10" max="65" value="${Math.round((state.bgOpacity ?? 0.28) * 100)}">`)}
      </div>
      <div class="split">
        <label class="inline-check"><input id="motion" type="checkbox" ${state.motion ? "checked" : ""}> Плавные переходы и анимации</label>
        <label class="inline-check"><input id="lowSpec" type="checkbox" ${state.lowSpec ? "checked" : ""}> Режим для слабых ПК (без blur и свечения)</label>
      </div>
      <div class="row">${btn("theme", "Сохранить оформление", "Check", "primary")}${btn("reset", "Сбросить по умолчанию", "RotateCcw")}</div>
    </div>

    <div class="card stack">
      <div class="split">
        <div>
          <h2>ShdwnCraft ${esc(state.version)}</h2>
          <small>Автор: ${esc(ru.author)} · Windows x64 · Данные хранятся локально без облака</small>
        </div>
        <div class="row">
          ${btn("updateCheck", "Проверить обновления", "RefreshCw")}
          ${uSt.status === "available" ? btn("updateDownload", "Скачать обновление", "Download", "primary") : ""}
          ${uSt.status === "downloaded" ? btn("updateInstall", "Установить", "Check", "primary") : ""}
        </div>
      </div>
      <div class="row">
        <span class="tag ${uSt.status === "available" || uSt.status === "downloaded" ? "tag-ok" : uSt.status === "error" || uSt.status === "offline" ? "tag-warn" : ""}">${esc(uSt.message)}</span>
        ${uSt.sha512Verified ? '<span class="tag tag-b">SHA-512 проверен</span>' : ""}
      </div>
      <small>Независимое приложение для легальной копии Minecraft Java Edition. Не является официальным продуктом Mojang или Microsoft.</small>
    </div>

    <details class="card stack">
      <summary style="cursor:pointer;font-weight:600">Расширенные параметры подключений (для владельца)</summary>
      <div class="stack" style="margin-top:12px">
        <div class="split"><small>По умолчанию уже работают: Modrinth, Ely.by (PKCE) и канал обновлений Shadownighter/ShdwnCraft.</small>${btn("providersDialog", "Изменить ключи", "SlidersHorizontal")}</div>
        <p>Modrinth · без ключа<br>
        GitHub Releases · ${state.releases ? "подключён" : "не настроен"}<br>
        Ely.by · ${state.ely ? "подключён" : "нужна регистрация клиента"}<br>
        Microsoft · ${state.ms ? "ID указан" : "нужен свой Client ID"}<br>
        CurseForge · ${state.cf ? "ключ задан" : "нужен личный ключ API"}</p>
        <small>Личные секреты шифруются локально через Windows DPAPI (safeStorage) в integrations.dat и не попадают в исходный код.</small>
      </div>
    </details>

    <div class="card stack">
      <div class="split">
        <h2>Хранилище и резервные копии</h2>
        <div class="row">
          ${btn("storageInfo", "Подсчитать место", "HardDrive")}
          ${btn("cleanCache", "Очистить кэш", "Trash2")}
        </div>
      </div>
      ${
        storage
          ? `<div class="grid-4">
              <div class="stat-card"><small>Игра и Java</small><strong>${fmtBytes(storage.gameBytes)}</strong></div>
              <div class="stat-card"><small>Сборки (${storage.packs.length})</small><strong>${fmtBytes(storage.packs.reduce((s, x) => s + x.bytes, 0))}</strong></div>
              <div class="stat-card"><small>Резервные копии</small><strong>${fmtBytes(storage.backupsBytes)}</strong></div>
              <div class="stat-card"><small>Временные файлы</small><strong>${fmtBytes(storage.tempBytes)}</strong></div>
            </div>`
          : "<small>Нажмите «Подсчитать место», чтобы увидеть распределение на диске.</small>"
      }
      <div class="row">
        ${field("Лимит снимков миров на сборку (0 = без лимита)", `<input id="backupLimit" type="number" min="0" max="100" value="${state.backupLimit ?? 10}">`)}
        ${p ? btn("backupCleanup", "Проверить очистку для текущей сборки", "Archive") : ""}
      </div>
      <small>Автоматическая очистка никогда не удаляет единственную копию миров сборки.</small>
    </div>

    <div class="card stack">
      <div class="split">
        <h2>История запусков</h2>
        ${btn("exportDiagnostics", "Экспорт отчёта диагностики", "FileText")}
      </div>
      ${
        hist.length
          ? hist
              .slice(0, 10)
              .map(
                (h) => `<div class="history-row">
                  <div><strong>${esc(h.packName)}</strong><br><small>${esc(h.mc)} · ${loader(h.loader)} · ${esc(h.user)} · ${fmtDate(h.startedAt)}</small></div>
                  <span class="tag">${fmtDuration(h.durationSec)}</span>
                  <span class="tag ${h.exitCode === 0 ? "tag-ok" : "tag-warn"}">${esc(h.summary || (h.exitCode === 0 ? "OK" : "Сбой"))}</span>
                </div>`,
              )
              .join("")
          : "<small>Запусков пока не было.</small>"
      }
    </div>`;
  }

  if (page === "Shirt") {
    text = `<div class="skin-studio">
      <div class="card stack">
        <h2>Инструменты</h2>
        <div class="row">
          ${btn("brush", "Кисть", "Pencil", "active")}
          ${btn("erase", "Ластик", "Eraser")}
          ${btn("fill", "Заливка", "PaintBucket")}
          ${btn("dropper", "Пипетка", "Pipette")}
        </div>
        <div class="row">
          ${btn("undo", "Назад", "Undo2")}
          ${btn("redo", "Вперёд", "Redo2")}
        </div>
        <div class="row">
          ${field("Размер", `<select id="brush-size">${options({ "1": "1 px", "2": "2 px", "3": "3 px" }, "1")}</select>`)}
          <label class="inline-check"><input id="sym-x" type="checkbox"> Симметрия</label>
        </div>
        <div class="split">
          <span>Цвет</span>
          <input id="ink" aria-label="Краска" type="color" value="#ae8bff">
        </div>
        <div class="swatches">
          ${[
            "#ae8bff",
            "#59e5ed",
            "#382661",
            "#f4f4ff",
            "#151521",
            "#000000",
            "#f3c6a5",
            "#d9a07e",
            "#8d5524",
            "#4a2c18",
            "#e05263",
            "#52d681",
          ]
            .map(
              (c) =>
                `<button type="button" data-cmd="swatch:${c}" class="swatch" style="background:${c}" title="${c}"></button>`,
            )
            .join("")}
        </div>
        <div class="row">
          <label class="inline-check"><input id="grid-toggle" type="checkbox"> Сетка</label>
          ${field("Зона", `<select id="zone">${options({ all: "Вся развёртка", head: "Голова", body: "Тело", arms: "Руки", legs: "Ноги" }, "all")}</select>`)}
        </div>
      </div>

      <div class="card stack">
        <div class="split">
          <h2>Развёртка</h2>
          <div class="row">
            <span class="tag" id="coords">64 × 64</span>
            ${btn("importSkinBtn", "Импорт PNG", "FolderOpen")}
            <input id="png" type="file" accept="image/png" hidden>
          </div>
        </div>
        <div class="canvas-wrap">
          <canvas id="paint" width="64" height="64"></canvas>
        </div>
        <small>ЛКМ — рисовать, ПКМ — пипетка. Редактор работает локально и не загружает скин на сервер.</small>
      </div>

      <div class="card stack">
        <h2>3D-предпросмотр</h2>
        <canvas id="model"></canvas>
        <div class="row">
          ${btn("cam:front", "Спереди")}
          ${btn("cam:side", "Сбоку")}
          ${btn("cam:back", "Сзади")}
          ${btn("cam:reset", "Сброс")}
        </div>
        <div class="row">
          <label class="inline-check"><input id="walk-toggle" type="checkbox"> Ходьба</label>
          <label class="inline-check"><input id="slim-toggle" type="checkbox"> Тонкие руки</label>
        </div>
        <small id="hint">Потяните мышью для вращения модели.</small>
        ${btn("skin", "Сохранить PNG", "Save", "primary")}
      </div>
    </div>`;
  }

  main.innerHTML = header + `<section class="stack">${text}</section>`;
  if (page === "Shirt") skin();
  splash.classList.add("hide");
  window.setTimeout(() => (splash.hidden = true), 300);
}

let skinData: ImageData | undefined,
  history: ImageData[] = [],
  redoStack: ImageData[] = [],
  toolMode: "brush" | "erase" | "fill" | "dropper" = "brush";

function skin() {
  const c = $<HTMLCanvasElement>("#paint"),
    ctx = c.getContext("2d", { willReadFrequently: true })!;
  toolMode = "brush";
  if (skinData) ctx.putImageData(skinData, 0, 0);
  else {
    for (const [x, y, w, h, color] of [
      [0, 0, 32, 16, "#382661"],
      [0, 16, 56, 16, "#302b50"],
      [16, 48, 32, 16, "#302b50"],
      [8, 9, 8, 7, "#d9b2a1"],
      [9, 11, 2, 1, "#52f4fe"],
      [13, 11, 2, 1, "#52f4fe"],
      [20, 21, 8, 2, "#ae8bff"],
      [22, 23, 2, 3, "#67deed"],
    ] as const) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    }
  }
  try {
    viewer = new SkinViewer({
      canvas: $<HTMLCanvasElement>("#model"),
      width: 280,
      height: 300,
      skin: c,
    });
    viewer.controls.enableZoom = true;
    viewer.playerObject.rotation.y = -0.35;
  } catch {
    $("#hint").textContent = "Для 3D-превью требуется WebGL. Экспорт доступен.";
  }

  function update() {
    skinData = ctx.getImageData(0, 0, 64, 64);
    viewer?.loadSkin(c, {
      model: $<HTMLInputElement>("#slim-toggle").checked ? "slim" : "default",
    });
  }

  function push() {
    history.push(ctx.getImageData(0, 0, 64, 64));
    if (history.length > 32) history.shift();
    redoStack = [];
  }

  function hexToRgba(hex: string): [number, number, number, number] {
    const clean = hex.replace("#", "");
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
      255,
    ];
  }

  function floodFill(sx: number, sy: number, fillHex: string) {
    const img = ctx.getImageData(0, 0, 64, 64);
    const d = img.data;
    const idx0 = (sy * 64 + sx) * 4;
    const target = [d[idx0], d[idx0 + 1], d[idx0 + 2], d[idx0 + 3]];
    const next = hexToRgba(fillHex);
    if (target.every((v, i) => v === next[i])) return;
    const stack = [[sx, sy]];
    const seen = new Uint8Array(64 * 64);
    while (stack.length) {
      const [x, y] = stack.pop()!;
      if (x < 0 || x >= 64 || y < 0 || y >= 64) continue;
      const pos = y * 64 + x;
      if (seen[pos]) continue;
      const p = pos * 4;
      if (
        d[p] !== target[0] ||
        d[p + 1] !== target[1] ||
        d[p + 2] !== target[2] ||
        d[p + 3] !== target[3]
      )
        continue;
      seen[pos] = 1;
      d[p] = next[0];
      d[p + 1] = next[1];
      d[p + 2] = next[2];
      d[p + 3] = next[3];
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    ctx.putImageData(img, 0, 0);
  }

  function applyPixel(x: number, y: number) {
    const sz = Number(val("brush-size") || 1);
    const sym = $<HTMLInputElement>("#sym-x").checked;
    const drawAt = (px: number, py: number) => {
      if (px < 0 || py < 0 || px >= 64 || py >= 64) return;
      if (toolMode === "erase") ctx.clearRect(px, py, sz, sz);
      else {
        ctx.fillStyle = val("ink");
        ctx.fillRect(px, py, sz, sz);
      }
    };
    drawAt(x, y);
    if (sym) drawAt(63 - x - (sz - 1), y);
  }

  function paint(e: PointerEvent, click = false) {
    const b = c.getBoundingClientRect(),
      x = Math.max(0, Math.min(63, Math.floor(((e.clientX - b.left) * 64) / b.width))),
      y = Math.max(0, Math.min(63, Math.floor(((e.clientY - b.top) * 64) / b.height)));
    $("#coords").textContent = `${x}, ${y}`;
    if (e.buttons === 2 || (toolMode === "dropper" && e.buttons === 1)) {
      $<HTMLInputElement>("#ink").value =
        "#" +
        [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)]
          .map((i) => i.toString(16).padStart(2, "0"))
          .join("");
      return;
    }
    if (e.buttons !== 1) return;
    if (toolMode === "fill") {
      if (click) {
        floodFill(x, y, val("ink"));
        update();
      }
      return;
    }
    applyPixel(x, y);
    update();
  }

  c.oncontextmenu = (e) => e.preventDefault();
  c.onpointerdown = (e) => {
    if (e.buttons === 1 && toolMode !== "dropper") push();
    c.setPointerCapture(e.pointerId);
    paint(e, true);
  };
  c.onpointermove = (e) => paint(e, false);

  $("[data-cmd=importSkinBtn]").onclick = () => $("#png").click();

  $("#png").onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      if (file.size > 1e6 || file.type !== "image/png") throw Error();
      const img = await createImageBitmap(file);
      if (img.width !== 64 || img.height !== 64) throw Error();
      push();
      ctx.clearRect(0, 0, 64, 64);
      ctx.drawImage(img, 0, 0);
      img.close();
      update();
    } catch {
      toast("Выбери PNG размером 64 × 64 пикселя.", "error");
    }
  };

  for (const id of ["brush", "erase", "fill", "dropper"]) {
    $(`[data-cmd=${id}]`).onclick = (e) => {
      e.stopPropagation();
      toolMode = id as typeof toolMode;
      for (const k of ["brush", "erase", "fill", "dropper"]) {
        $(`[data-cmd=${k}]`).classList.toggle("active", k === toolMode);
      }
    };
  }

  $("[data-cmd=undo]").onclick = (e) => {
    e.stopPropagation();
    const img = history.pop();
    if (img) {
      redoStack.push(ctx.getImageData(0, 0, 64, 64));
      ctx.putImageData(img, 0, 0);
      update();
    }
  };

  $("[data-cmd=redo]").onclick = (e) => {
    e.stopPropagation();
    const img = redoStack.pop();
    if (img) {
      history.push(ctx.getImageData(0, 0, 64, 64));
      ctx.putImageData(img, 0, 0);
      update();
    }
  };

  for (const sw of $$("[data-cmd^='swatch:']")) {
    sw.onclick = (e) => {
      e.stopPropagation();
      $<HTMLInputElement>("#ink").value = sw.dataset.cmd!.split(":")[1];
      if (toolMode === "erase" || toolMode === "dropper") {
        $("[data-cmd=brush]").click();
      }
    };
  }

  $("#grid-toggle").onchange = () => {
    c.classList.toggle("show-grid", $<HTMLInputElement>("#grid-toggle").checked);
  };

  $("#walk-toggle").onchange = () => {
    if (!viewer) return;
    viewer.animation = $<HTMLInputElement>("#walk-toggle").checked
      ? new WalkingAnimation()
      : null;
  };

  $("#slim-toggle").onchange = () => update();

  $("#zone").onchange = () => {
    const z = val("zone");
    const zones: Record<string, string> = {
      all: "64 × 64",
      head: "Голова: x 0–31, y 0–15",
      body: "Тело: x 16–39, y 16–31",
      arms: "Руки: x 40–55, y 16–31",
      legs: "Ноги: x 0–15, y 16–31",
    };
    $("#coords").textContent = zones[z] || "64 × 64";
  };

  for (const cam of ["front", "side", "back", "reset"]) {
    $(`[data-cmd="cam:${cam}"]`).onclick = (e) => {
      e.stopPropagation();
      if (!viewer) return;
      if (cam === "front") viewer.playerObject.rotation.y = 0;
      if (cam === "side") viewer.playerObject.rotation.y = Math.PI / 2;
      if (cam === "back") viewer.playerObject.rotation.y = Math.PI;
      if (cam === "reset") viewer.playerObject.rotation.y = -0.35;
    };
  }
}

async function edit(p?: Pack & { recommended?: number }) {
  let list: { id: string; type: string }[] = [];
  try {
    list = await call("versions");
  } catch (e) {
    if (!p) throw e;
  }
  if (p && !list.some((i) => i.id === p.mc))
    list.unshift({ id: p.mc, type: "release" });
  const channel = list.find((x) => x.id === p?.mc)?.type || "release";
  modal.innerHTML = `<div class="stack">
    <h2>${p ? "Настройки сборки" : "Новая сборка"}</h2>
    <div class="row">
      <select id="badge" aria-label="Значок" style="width:80px">${options(Object.fromEntries(symbol.map((s) => [s, s])), p?.icon || symbol[0])}</select>
      <input class="grow" placeholder="Название" id="name" maxlength="60" value="${esc(p?.name)}">
    </div>
    <div class="row">
      ${field("Канал", `<select id="channel">${options({ release: "Релизы", snapshot: "Снапшоты" }, channel)}</select>`)}
      ${field("Minecraft", '<select id="mc"></select>')}
    </div>
    <div class="row">
      ${field("Загрузчик", `<select id="loader">${options(Object.fromEntries(loaders.map((l, i) => [l, labels[i]])), p?.loader || "vanilla")}</select>`)}
      ${field("Версия загрузчика", `<div class="row"><input id="build" class="grow" placeholder="Автоматически" value="${esc(p?.build)}">${btn("fetchLoaders", "Список", undefined, "flat")}</div>`)}
    </div>
    <div id="loader-picks" class="chips"></div>
    <details>
      <summary>Java, память и параметры окна</summary>
      <div class="stack" style="margin-top:12px">
        ${field(`RAM, МБ · 0 = авто ${p ? "(" + p.recommended + " МБ)" : ""}`, `<input type="number" min="0" max="${state.mb}" id="ram" value="${p?.ram || 0}">`)}
        <input id="java" readonly value="${esc(p?.java)}" placeholder="Java автоматически (подбор Mojang)">
        <div class="row">${btn("pickJava", "Указать java.exe")}${btn("auto", "Авто")}</div>
        ${field("Доп. аргументы JVM (необязательно)", `<input id="jvmArgs" maxlength="500" placeholder="-XX:+UseG1GC" value="${esc(p?.jvmArgs)}">`)}
        <div class="row">
          ${field("Ширина окна (0 = авто)", `<input type="number" min="0" max="7680" id="winW" value="${p?.windowWidth || 0}">`)}
          ${field("Высота окна (0 = авто)", `<input type="number" min="0" max="4320" id="winH" value="${p?.windowHeight || 0}">`)}
        </div>
      </div>
    </details>
    <small class="danger" id="error"></small>
    <div class="split">${btn("cancel", "Отмена")}${btn("savePack", p ? "Сохранить" : "Создать", "Check", "primary")}</div>
  </div>`;
  modal.dataset.id = p?.id || "";
  const fill = () => {
    $("#mc").innerHTML = options(
      Object.fromEntries(
        list.filter((x) => x.type === val("channel")).map((x) => [x.id, x.id]),
      ),
      p?.mc || "",
    );
  };
  fill();
  $("#channel").onchange = fill;
  $("#loader").onchange = () => {
    $<HTMLInputElement>("#build").value = "";
    $("#loader-picks").replaceChildren();
  };
  modal.showModal();
  $("#name").focus();
}

function readFilters() {
  filter.query = val("query");
  filter.source = val("source");
  filter.sort = document.querySelector("#sort") ? val("sort") : "relevance";
}

async function act(code: string) {
  const parts = code.split(":");
  const cmd = parts[0];
  const arg = parts.slice(1).join(":");
  let message = "";
  const user = () => state.users[Number(arg)].id;

  switch (cmd) {
    case "nav":
      page = arg as keyof typeof nav;
      main.scrollTop = 0;
      break;
    case "choose":
      await call("select", arg);
      results = [];
      searched = false;
      fileQuery = "";
      if (page !== "Compass" && page !== "House") page = "Boxes";
      break;
    case "quickPlay":
      await call("select", arg);
      if (!state.active) {
        page = "Users";
        toast("Сначала выберите или создайте профиль", "info");
        break;
      }
      message = await call("play");
      break;
    case "favPack":
      message = await call("toggleFavoritePack", arg);
      break;
    case "favProj":
      await call("toggleFavoriteProject", arg);
      break;
    case "toggleFavFilter":
      filter.favoritesOnly = !filter.favoritesOnly;
      break;
    case "cat":
      readFilters();
      filter.category = arg;
      filter.page = 0;
      results = await call("search", filter);
      searched = true;
      break;
    case "edit":
    case "new":
      return edit(cmd === "edit" ? current() : undefined);
    case "cancel":
      modal.close();
      return;
    case "cancelOp":
      await api.cancel();
      return;
    case "fetchLoaders": {
      const loaderVal = val("loader");
      if (loaderVal === "vanilla") {
        $("#loader-picks").innerHTML =
          "<small>Для обычной игры загрузчик не требуется.</small>";
        return;
      }
      const vers: string[] = await call("loaderVersions", {
        mc: val("mc"),
        loader: loaderVal,
      });
      $("#loader-picks").innerHTML = vers.length
        ? vers
            .slice(0, 10)
            .map((v) => btn("pickBuild:" + v, v, undefined, "chip"))
            .join("")
        : "<small>Нет данных о совместимых версиях загрузчика.</small>";
      return;
    }
    case "pickBuild":
      $<HTMLInputElement>("#build").value = arg;
      return;
    case "pickJava":
    case "auto": {
      const j = $<HTMLInputElement>("#java");
      j.value = cmd === "auto" ? "" : (await call("pickJava")) || j.value;
      return;
    }
    case "savePack":
      message = await call("pack", {
        id: modal.dataset.id,
        name: val("name") || "Minecraft " + val("mc"),
        icon: val("badge"),
        loader: val("loader"),
        mc: val("mc"),
        build: val("loader") === "vanilla" ? "" : val("build"),
        ram: val("ram"),
        java: val("java"),
        jvmArgs: val("jvmArgs"),
        windowWidth: val("winW"),
        windowHeight: val("winH"),
      });
      modal.close();
      page = "Boxes";
      results = [];
      searched = false;
      break;
    case "deletePack":
      message = await call("deletePack");
      break;
    case "type":
      readFilters();
      filter.type = arg;
      filter.category = "";
      searched = false;
      results = [];
      break;
    case "source":
    case "sort":
      readFilters();
      if (cmd === "source") filter.category = "";
      if (searched) {
        filter.page = 0;
        results = await call("search", filter);
      }
      break;
    case "dir":
      section = arg as keyof typeof dirs;
      fileQuery = "";
      break;
    case "add":
      filter.type = {
        mods: "mod",
        resourcepacks: "resourcepack",
        shaderpacks: "shader",
      }[section];
      filter.query = "";
      filter.category = "";
      page = "Compass";
      searched = false;
      results = [];
      break;
    case "search":
    case "prev":
    case "next":
      readFilters();
      filter.page =
        cmd === "search" ? 0 : filter.page + (cmd === "prev" ? -1 : 1);
      results = await call("search", filter);
      searched = true;
      main.scrollTop = 0;
      break;
    case "projInfo": {
      const item = results[Number(arg)];
      const src = item.source || filter.source;
      const info = await call("projectInfo", {
        source: src,
        type: filter.type,
        key: item.key,
      });
      modal.innerHTML = `<div class="stack">
        <h2>${esc(info.title || item.name)}</h2>
        <p>${esc(info.desc || item.desc)}</p>
        <div class="row">
          ${
            info.manualDownload
              ? '<span class="tag tag-warn">Только через браузер</span>'
              : info.compatible
                ? '<span class="tag tag-ok">Совместим со сборкой</span>'
                : '<span class="tag tag-warn">Несовместим</span>'
          }
          ${info.versionNumber ? `<span class="tag">${esc(info.versionNumber)}</span>` : ""}
          ${info.fileName ? `<span class="tag">${esc(info.fileName)}</span>` : ""}
        </div>
        ${info.error ? `<small class="${info.manualDownload ? "" : "danger"}">${esc(info.error)}</small>` : ""}
        ${info.conflict ? `<small class="danger">${esc(info.conflict)}</small>` : ""}
        ${
          info.deps?.length
            ? `<div class="stack" style="gap:6px"><small>Обязательные зависимости:</small><div class="row">${info.deps.map((d: any) => `<span class="tag ${d.installed ? "tag-ok" : ""}">${esc(d.name)} ${d.installed ? "✓" : "(будет загружен)"}</span>`).join("")}</div></div>`
            : ""
        }
        <div class="split">
          ${btn("cancel", "Закрыть")}
          <div class="row">
            ${info.url ? btn("openSite:" + info.url, "Открыть на сайте", "Compass") : ""}
            ${info.compatible ? btn("enqueue:" + arg, "Установить", "Download", "primary") : ""}
          </div>
        </div>
      </div>`;
      modal.showModal();
      return;
    }
    case "openSite":
      await call("openUrl", arg);
      return;
    case "enqueue": {
      const item = results[Number(arg)];
      const src = item.source || filter.source;
      const p = current();
      message = await call("enqueue", {
        source: src,
        type: filter.type,
        key: item.key,
        name: item.name,
        packId: p?.id,
      });
      if (modal.open) modal.close();
      if (message) toast(message, "success");
      return;
    }
    case "retryQueue":
      message = await call("retryQueue", arg);
      if (message) toast(message, "success");
      return;
    case "clearQueue":
      await call("clearQueue");
      return;
    case "inspectImport": {
      const info = await call("inspectImport");
      if (!info) return;
      modal.innerHTML = `<div class="stack">
        <h2>Предпросмотр импорта</h2>
        <div class="card stack" style="padding:14px">
          <strong>${esc(info.name)}</strong>
          <div class="row">
            <span class="tag">${esc(info.format)}</span>
            <span class="tag">${esc(info.mc)}</span>
            <span class="tag tag-b">${loader(info.loader)}${info.build ? " " + esc(info.build) : ""}</span>
          </div>
          <small>Управляемых файлов: ${info.fileCount} · Конфигов/overrides: ${info.overrideCount}${info.skippedCount ? ` · Пропущено неподдерживаемых: ${info.skippedCount}` : ""}</small>
          ${info.needsCfKey ? '<small class="danger">Для этого архива требуется ключ API CurseForge в Настройках → Подключения.</small>' : ""}
        </div>
        <input type="hidden" id="import-path" value="${esc(info.path)}">
        <div class="split">
          ${btn("cancel", "Отмена")}
          ${btn("confirmImport", "Импортировать в новую папку", "Download", "primary")}
        </div>
      </div>`;
      modal.showModal();
      return;
    }
    case "confirmImport":
      message = await call("confirmImport", { path: val("import-path") });
      modal.close();
      page = "Boxes";
      results = [];
      searched = false;
      break;
    case "optPreset": {
      const list: any[] = await call("optimizationPreset");
      modal.innerHTML = `<div class="stack">
        <h2>Оптимизация FPS (Modrinth)</h2>
        <p>Показаны только моды, совместимые с текущей версией Minecraft и загрузчиком.</p>
        ${
          list.length
            ? `<div class="stack" style="gap:8px">${list
                .map(
                  (m) => `<label class="file-row" style="display:flex;cursor:pointer">
                    <input type="checkbox" class="opt-pick" value="${esc(m.key)}" ${m.installed ? "disabled" : "checked"}>
                    <div class="grow"><strong>${esc(m.name)}</strong> <small>${esc(m.versionNumber)}</small><br><small>${esc(m.desc)}</small></div>
                    ${m.installed ? '<span class="tag tag-ok">Уже установлен</span>' : ""}
                  </label>`,
                )
                .join("")}</div>`
            : '<div class="empty">Нет доступных оптимизационных модов для этой версии.</div>'
        }
        <small id="error" class="danger"></small>
        <div class="split">
          ${btn("cancel", "Отмена")}
          ${list.some((m) => !m.installed) ? btn("installOpt", "Установить выбранные", "Zap", "primary") : ""}
        </div>
      </div>`;
      modal.showModal();
      return;
    }
    case "installOpt": {
      const keys = $$<HTMLInputElement>(".opt-pick:checked").map(
        (el) => el.value,
      );
      message = await call("installOptimization", keys);
      modal.close();
      break;
    }
    case "checkModUpdates": {
      const updates: any[] = await call("checkUpdates");
      if (!updates.length) {
        toast("Все управляемые моды актуальны", "success");
        return;
      }
      modal.innerHTML = `<div class="stack">
        <h2>Доступны обновления модов (${updates.length})</h2>
        <p>Перед обновлением будет создан снимок текущего набора модов и резервная копия миров.</p>
        <div class="stack" style="gap:8px">
          ${updates
            .map(
              (u, i) => `<label class="file-row" style="display:flex;cursor:pointer">
                <input type="checkbox" class="upd-pick" value="${i}" checked>
                <div class="grow"><strong>${esc(u.currentFile)}</strong><br><small>→ ${esc(u.latestFile)} (${esc(u.latestVersion)})</small></div>
              </label>`,
            )
            .join("")}
        </div>
        <small id="error" class="danger"></small>
        <div class="split">
          ${btn("cancel", "Отмена")}
          ${btn("applyModUpdates", "Обновить выбранные", "RefreshCw", "primary")}
        </div>
      </div>`;
      (modal as any)._updates = updates;
      modal.showModal();
      return;
    }
    case "applyModUpdates": {
      const all = (modal as any)._updates || [];
      const selected = $$<HTMLInputElement>(".upd-pick:checked").map(
        (el) => all[Number(el.value)],
      );
      message = await call("updateMods", selected);
      modal.close();
      break;
    }
    case "trash":
    case "toggle":
      message = await call(cmd, { dir: section, name: items[Number(arg)] });
      break;
    case "play":
      if (!state.active) {
        page = "Users";
        break;
      }
      message = await call(cmd);
      break;
    case "offline":
      message = await call(cmd, val("nickname"));
      break;
    case "auth":
      message = await call(cmd, arg);
      break;
    case "account":
    case "forget":
      await call(cmd, user());
      break;
    case "accent":
      $<HTMLInputElement>("#color").value = arg;
      return;
    case "theme":
    case "reset":
      await call(
        "theme",
        cmd === "theme"
          ? {
              theme: val("theme"),
              color: val("color"),
              motion: $<HTMLInputElement>("#motion").checked,
              lowSpec: $<HTMLInputElement>("#lowSpec").checked,
              bgOpacity: Number(val("bgOpacity")) / 100,
              backupLimit: Number(val("backupLimit")),
            }
          : {
              theme: "night",
              color: "#ae8bff",
              motion: true,
              lowSpec: false,
              bgOpacity: 0.28,
              backupLimit: 10,
            },
      );
      message = "Настройки сохранены";
      break;
    case "pickBackground":
    case "clearBackground":
      message = await call(cmd);
      break;
    case "storageInfo":
      storage = await call("storageInfo");
      break;
    case "cleanCache": {
      const res = await call("cleanCache");
      storage = await call("storageInfo");
      message = `Освобождено: ${fmtBytes(res.freedBytes)}`;
      break;
    }
    case "backupCleanup": {
      const prev = await call("backupCleanupPreview");
      if (!prev.toDelete.length) {
        toast("Удалять нечего (лимит не превышен или копия единственная)", "info");
        return;
      }
      message = await call("backupCleanupApply");
      if (modal.open) modal.close();
      break;
    }
    case "providersDialog": {
      const blank = (name: string, secret = false) =>
        `<input type="${secret ? "password" : "text"}" id="${name}" placeholder="Не менять" autocomplete="off" spellcheck="false" maxlength="2048">`;
      modal.innerHTML = `<div class="stack"><h2>Подключения</h2><small>Для личных регистраций. Пустое поле сохраняет текущее значение. Пароль аккаунта вводить здесь не нужно. Адрес возврата OAuth: http://localhost:38643/</small>
      ${field("Microsoft · ID приложения (Client ID)", blank("SHD_MSA_ID"))}
      <div class="row">${field("Ely.by · ID клиента", blank("SHD_ELY_ID"))}${field("Ely.by · секрет (только для веб-клиента)", blank("SHD_ELY_SECRET", true))}</div>
      ${field("CurseForge · ключ API", blank("SHD_CF_KEY", true))}
      ${field("GitHub Releases · владелец/репозиторий", blank("SHD_RELEASES"))}
      <small id="error" class="danger"></small><div class="split">${btn("clearProviders", "Сбросить", undefined, "danger")}${btn("cancel", "Отмена")}${btn("providers", "Сохранить", "Save", "primary")}</div></div>`;
      modal.showModal();
      return;
    }
    case "providers": {
      const values = Object.fromEntries(
        [...modal.querySelectorAll("input")].map((x) => [x.id, x.value]),
      );
      message = await call(cmd, values);
      modal.close();
      break;
    }
    case "clearProviders":
      message = await call(cmd);
      modal.close();
      break;
    case "manualFile":
      message = await call(cmd, section);
      break;
    case "clone":
      message = await call(cmd);
      results = [];
      searched = false;
      break;
    case "restoreList": {
      const saved: BackupEntry[] = await call(cmd);
      if (!saved.length) {
        toast("Нет резервных копий этой сборки", "info");
        return;
      }
      modal.innerHTML = `<div class="stack">
        <h2>Резервные копии миров (${saved.length})</h2>
        <p>Восстановление создаёт отдельную папку в saves — исходные миры не перезаписываются.</p>
        <div class="stack" style="gap:8px;max-height:320px;overflow:auto">
          ${saved
            .map(
              (b) => `<div class="file-row">
                <div class="grow">
                  <strong>${esc(fmtDate(b.createdAt))}</strong> · <span class="tag">${esc(b.reason)}</span><br>
                  <small>Миры: ${esc(b.worlds.join(", ") || "нет")} · ${fmtBytes(b.sizeBytes)}</small>
                </div>
                ${btn("restore:" + b.id, "Восстановить", "RotateCcw", "primary")}
                ${saved.length > 1 ? btn("delBackup:" + b.id, "", "Trash2", "icon-btn danger", "Удалить снимок") : ""}
              </div>`,
            )
            .join("")}
        </div>
        <small class="danger" id="error"></small>
        <div class="split">
          ${btn("backupCleanup", "Применить лимит хранения", "Archive")}
          ${btn("cancel", "Закрыть")}
        </div>
      </div>`;
      modal.showModal();
      return;
    }
    case "delBackup":
      message = await call("deleteBackup", arg);
      modal.close();
      break;
    case "restore":
      message = await call(cmd, arg);
      modal.close();
      break;
    case "skin":
      message =
        (await call("skin", $<HTMLCanvasElement>("#paint").toDataURL())) || "";
      if (message) toast(message, "success");
      return;
    case "open":
      await call(cmd, arg || "");
      return;
    case "updateCheck":
    case "updateDownload": {
      const res = await call(cmd);
      await render();
      toast(
        res?.message || "Готово",
        res?.status === "error" || res?.status === "offline"
          ? "error"
          : res?.status === "available" || res?.status === "downloaded"
            ? "success"
            : "info",
      );
      return;
    }
    default:
      message = await call(cmd);
  }
  await render();
  if (message) toast(typeof message === "string" ? message : "Готово", "success");
}

modal.addEventListener("close", () => {
  if (!modal.open) modal.replaceChildren();
});

document.addEventListener("click", (e) => {
  const id = (e.target as Element).closest("button")?.dataset.cmd;
  if (id) void run(() => act(id));
});

document.addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === "choose" || t.id === "hero-choose")
    void run(() => act("choose:" + t.value));
  if (t.id === "source" || t.id === "sort") void run(() => act(t.id));
});

document.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === "file-filter") {
    fileQuery = t.value;
    void render().then(() => {
      const el = document.querySelector<HTMLInputElement>("#file-filter");
      if (el) {
        el.focus();
        el.setSelectionRange(fileQuery.length, fileQuery.length);
      }
    });
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    const id = (e.target as HTMLElement).id;
    if (["query", "nickname", "name"].includes(id))
      void run(() =>
        act(id === "query" ? "search" : id === "name" ? "savePack" : "offline"),
      );
  }
  if (e.altKey && /^[1-6]$/.test(e.key)) {
    const keys = Object.keys(nav) as (keyof typeof nav)[];
    const target = keys[Number(e.key) - 1];
    if (target) {
      e.preventDefault();
      void run(() => act("nav:" + target));
    }
  }
});

window.addEventListener("online", () => {
  online = true;
  void render();
});

window.addEventListener("offline", () => {
  online = false;
  void render();
});

void run(render);
