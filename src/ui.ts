import "./style.css";
import { loaders, type Pack } from "./settings";
import { icon } from "./ui/icons";
import { ROUTES, routeById, type RouteId } from "./ui/routes";
import {
  AvatarHead,
  Button,
  Dropdown,
  Field,
  LOADER_ICONS,
  PACK_EMBLEMS,
  PackIcon,
  Segmented,
  Tabs,
  Toast,
  esc,
  fmtBytes,
  fmtDate,
  fmtDuration,
  hideContextMenu,
  packIconImageUrl,
  showContextMenu,
} from "./ui/components";
import {
  api,
  currentPack,
  currentUser,
  loaderLabels,
  packCoverUrl,
  store,
  type AppState,
  type ConsoleEntry,
  type ModFileMeta,
  type ProgressPayload,
  type QueueItem,
  type ScreenshotEntry,
} from "./ui/store";
import {
  applyAdaptiveGlow,
  initCursorSpotlight,
  syncSidebarPill,
  syncTabPills,
} from "./ui/motion";
import { renderHome } from "./ui/pages/home";
import { renderPacks } from "./ui/pages/packs";
import { renderCatalog } from "./ui/pages/catalog";
import {
  disposeSkinViewer,
  loadSkinUrlInStudio,
  mountSkinStudio,
  renderSkins,
} from "./ui/pages/skins";
import { renderScreenshots } from "./ui/pages/screenshots";
import { renderAccounts } from "./ui/pages/accounts";
import { renderSettings } from "./ui/pages/settings";
import type { TraySyncPayload } from "./preload";

// Отдельный сверхлёгкий режим для кастомного тёмного меню системного трея
if (location.hash === "#tray") {
  const renderTrayMenu = (info: TraySyncPayload) => {
    document.documentElement.dataset.theme = info.theme || "night";
    if (info.color) document.documentElement.style.setProperty("--a", info.color);
    if (info.glowColor) {
      document.documentElement.style.setProperty("--glow-a", info.glowColor);
    }

    const statusClass = info.status === "ready" ? "is-ready" : "is-busy";
    const packsHtml = info.packs.length
      ? `<div class="tray-label">Быстрый запуск</div>
         ${info.packs
           .map(
             (p) => `<button type="button" class="tray-item ${p.current ? "is-current" : ""}" data-tray="play:${esc(p.id)}" ${info.canPlay ? "" : "disabled"} title="${esc(p.name)} · ${esc(p.mc)}">
               ${icon("Play", 14)}
               <span class="tray-item-name">${esc(p.name)}</span>
               <small class="tray-item-meta">${esc(p.mc)}</small>
             </button>`,
           )
           .join("")}`
      : "";

    const updateBanner = info.updateVersion
      ? `<button type="button" class="tray-update-banner" data-tray="nav:Settings">
           ${icon("Sparkles", 14)}
           <span>Доступно обновление v${esc(info.updateVersion)}</span>
         </button>`
      : "";

    const userPill = info.user
      ? `<span class="tray-user-pill" title="${esc(info.user.name)} (${esc(info.user.kind)})">
           ${info.user.headUrl ? `<img src="${esc(info.user.headUrl)}" alt="">` : ""}
         </span>`
      : "";

    document.body.innerHTML = `<div class="tray-popup">
      <div class="tray-head">
        <img src="./mark.png" alt="">
        <div class="tray-head-info">
          <span class="tray-title">ShdwnCraft</span>
          <small class="tray-ver">v${esc(info.version || "1.0")}</small>
        </div>
        ${userPill}
        <span class="tray-badge ${statusClass}" title="${esc(info.statusText)}">${esc(info.statusText)}</span>
      </div>
      ${updateBanner}
      <div class="tray-scroll" id="tray-scroll">
        <button type="button" class="tray-item" data-tray="open">${icon("House", 15)}<span class="tray-item-name">Открыть ShdwnCraft</span></button>
        ${info.status === "busy" ? `<button type="button" class="tray-item is-warn" data-tray="cancel">${icon("X", 15)}<span class="tray-item-name">Отменить операцию</span></button>` : ""}
        ${packsHtml}
        <div class="tray-sep"></div>
        <button type="button" class="tray-item" data-tray="nav:Camera">${icon("Camera", 15)}<span class="tray-item-name">Скриншоты</span></button>
        <button type="button" class="tray-item" data-tray="nav:Boxes">${icon("Boxes", 15)}<span class="tray-item-name">Мои сборки</span></button>
        <button type="button" class="tray-item" data-tray="nav:Settings">${icon("Settings", 15)}<span class="tray-item-name">Настройки</span></button>
      </div>
      <div class="tray-foot">
        <button type="button" class="tray-item is-danger" data-tray="quit">${icon("Power", 15)}<span class="tray-item-name">Выход</span></button>
      </div>
    </div>`;
    const sc = document.querySelector("#tray-scroll");
    if (sc) sc.scrollTop = 0;
  };

  document.body.className = "tray-mode";
  renderTrayMenu({
    theme: "night",
    color: "#9d7bff",
    glowColor: "#9d7bff",
    version: "1.0.0-rc.1",
    status: "ready",
    statusText: "Готов",
    canPlay: false,
    packs: [],
  });
  api.onTraySync?.((info: TraySyncPayload) => renderTrayMenu(info));
  document.addEventListener("click", (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>("[data-tray]")
      ?.dataset.tray;
    if (act) void api.trayAction(act);
  });
  // В окне трея основной интерфейс не инициализируем
} else {

let authWaiting = false;

const $ = <T extends HTMLElement = HTMLElement>(q: string) =>
  document.querySelector<T>(q)!;
const $$ = <T extends HTMLElement = HTMLElement>(q: string) =>
  [...document.querySelectorAll<T>(q)];
const val = (id: string) => $<HTMLInputElement>("#" + id)?.value ?? "";

const titlebar = $("#titlebar"),
  sidebar = $("#sidebar"),
  content = $("#content"),
  modal = $<HTMLDialogElement>("dialog"),
  popover = $("#popover-layer"),
  downloadDock = $("#download-dock"),
  accountPopover = $("#account-popover"),
  consoleDrawer = $("#console-drawer"),
  lightboxLayer = $("#lightbox-layer"),
  ctxMenu = $("#ctx-menu"),
  cmdPalette = $("#cmd-palette"),
  dropOverlay = $("#drop-overlay"),
  toasts = $("#toasts"),
  splash = $("#splash"),
  bgLayer = $("#bg-layer");

function notify(msg: string, kind: "info" | "success" | "error" = "info") {
  Toast(toasts, msg, kind);
}

async function call(cmd: string, a?: unknown) {
  const r = await api.call(cmd, a);
  if (r.crashReport) {
    showCrashModal(r.crashReport);
    throw new Error(r.error || r.crashReport.title);
  }
  if (r.error) throw new Error(r.error);
  return r.value;
}

function renderTitlebar() {
  if (!store.state) return;
  const u = currentUser();
  const route = routeById(store.page);
  const activeCount = store.queue.filter((x) =>
    ["pending", "running"].includes(x.status),
  ).length;
  const isDownloading =
    (!!store.lastProgress.text && store.lastProgress.stage !== "playing") ||
    activeCount > 0;
  const dlLabel =
    typeof store.lastProgress.percent === "number" && isDownloading
      ? `Загрузка ${Math.round(store.lastProgress.percent)}%`
      : activeCount > 0
        ? `Загрузки (${activeCount})`
        : isDownloading
          ? "Загрузка…"
          : "";

  titlebar.innerHTML = `
    <div class="tb-left">
      <span class="tb-title">${esc(route.label)}</span>
    </div>
    <div class="tb-right">
      <button type="button" data-cmd="openCmd" class="tb-search-hint" title="Быстрый поиск">
        ${icon("Search", 13)}<span>Поиск…</span><kbd>Ctrl+K</kbd>
      </button>
      <button type="button" data-cmd="togglePopover" class="tb-dl ${isDownloading ? "is-active" : ""}" title="Загрузки">
        ${icon("Download", 14)}
        ${dlLabel ? `<span>${esc(dlLabel)}</span>` : ""}
      </button>
      <button type="button" data-cmd="toggleAccountPopover" class="tb-user" title="Быстрое переключение аккаунта">
        ${u ? AvatarHead(u, 20) : `<span class="tb-avatar">?</span>`}
        <span>${esc(u ? u.name : "Войти")}</span>
        ${icon("ChevronDown", 12)}
      </button>
      <div class="tb-win-btns">
        <button type="button" data-win="minimize" class="tb-win-btn" title="Свернуть">${icon("Minus", 14)}</button>
        <button type="button" data-win="maximize" class="tb-win-btn" title="Развернуть">${icon("Square", 12)}</button>
        <button type="button" data-win="close" class="tb-win-btn is-close" title="Закрыть">${icon("X", 14)}</button>
      </div>
    </div>
  `;
}

function renderDownloadDock() {
  const p = store.lastProgress;
  const runningItem = store.queue.find((x) => x.status === "running");
  const pendingCount = store.queue.filter((x) => x.status === "pending").length;
  const hasActiveText = !!p.text && p.stage !== "playing";
  const show = hasActiveText || !!runningItem || pendingCount > 0;
  downloadDock.hidden = !show;
  document.body.classList.toggle("dl-dock-open", show);
  if (!show) {
    downloadDock.replaceChildren();
    return;
  }

  const pct =
    typeof p.percent === "number"
      ? Math.max(0, Math.min(100, Math.round(p.percent)))
      : null;
  const title =
    p.text ||
    (runningItem ? `Загрузка · ${runningItem.name}` : "Подготовка загрузки…");
  const meta = [
    p.speed ? `${fmtBytes(p.speed)}/с` : "",
    typeof p.eta === "number" && p.eta > 0 ? `~${fmtDuration(p.eta)}` : "",
    p.total && !p.speed ? `${p.current || 0} / ${p.total}` : "",
    pendingCount > 0 ? `В очереди: ${pendingCount}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  downloadDock.innerHTML = `
    <div class="dl-dock-head">
      <div class="dl-dock-title" title="${esc(title)}">
        <span class="dl-pulse" aria-hidden="true">${icon("Download", 15)}</span>
        <strong>${esc(title)}</strong>
      </div>
      <span class="dl-dock-pct">${pct !== null ? `${pct}%` : "…"}</span>
    </div>
    <div class="bar ${pct === null ? "indeterminate" : ""}">
      <span style="width:${pct ?? 40}%"></span>
    </div>
    <div class="dl-dock-foot">
      <small class="dl-dock-meta">${esc(meta || "Выполнение операции…")}</small>
      <div class="row" style="gap:6px;flex-shrink:0">
        ${pendingCount > 0 || store.queue.length ? Button({ cmd: "togglePopover", label: "Очередь", variant: "ghost", extraClass: "dl-queue-btn" }) : ""}
        ${Button({ cmd: "cancelOp", label: "Отменить", ico: "X", variant: "danger", extraClass: "dl-cancel-btn" })}
      </div>
    </div>
  `;
}

function renderPopover() {
  const show = store.popoverOpen;
  popover.hidden = !show;
  if (!show) {
    popover.replaceChildren();
    return;
  }
  const p = store.lastProgress;
  const hasText = !!p.text && p.stage !== "playing";
  const pct =
    typeof p.percent === "number" ? Math.max(0, Math.min(100, p.percent)) : null;
  const meta = [
    pct !== null ? `${Math.round(pct)}%` : "",
    p.speed ? `${fmtBytes(p.speed)}/с` : "",
    typeof p.eta === "number" && p.eta > 0 ? `~${fmtDuration(p.eta)}` : "",
    p.total && !p.speed ? `${p.current || 0} / ${p.total}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const cancellable =
    hasText ||
    store.queue.some((x) => x.status === "running" || x.status === "pending");
  const hasClearable = store.queue.some((x) => x.status !== "running");

  const statusText = (q: QueueItem) =>
    q.status === "running"
      ? "Загрузка…"
      : q.status === "pending"
        ? "В очереди"
        : q.status === "done"
          ? "Готово"
          : "Ошибка";

  popover.innerHTML = `
    <div class="dl-pop-head">
      <strong class="dl-pop-title" title="${esc(hasText ? p.text : "Загрузки")}">${esc(hasText ? p.text : "Загрузки")}</strong>
      <div class="row" style="gap:4px;flex-shrink:0">
        ${cancellable ? Button({ cmd: "cancelOp", label: "Отменить всё", ico: "X", variant: "danger", extraClass: "dl-cancel-btn" }) : ""}
        ${hasClearable ? Button({ cmd: "clearQueue", label: "Очистить", variant: "ghost", extraClass: "dl-queue-btn" }) : ""}
      </div>
    </div>
    ${
      hasText
        ? `<div class="bar ${pct === null ? "indeterminate" : ""}"><span style="width:${pct ?? 40}%"></span></div>`
        : ""
    }
    ${hasText && meta ? `<small>${esc(meta)}</small>` : ""}
    ${
      store.queue.length
        ? `<div class="item-list" style="max-height:220px;overflow:auto">${store.queue
            .map(
              (q) => `<div class="item-row dl-queue-row">
                <div class="grow" style="min-width:0">
                  <div style="font-size:12.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(q.name)}</div>
                  <small class="${q.status === "error" ? "danger" : ""}">${esc(q.status === "error" && q.error ? q.error : statusText(q))}</small>
                </div>
                ${q.status === "error" ? Button({ cmd: `retryQueue:${q.id}`, ico: "RefreshCw", variant: "icon", title: "Повторить" }) : ""}
                ${Button({ cmd: `removeQueueItem:${q.id}`, ico: "X", variant: "icon", title: q.status === "running" ? "Отменить загрузку" : "Убрать из очереди" })}
              </div>`,
            )
            .join("")}</div>`
        : !hasText
          ? `<div class="dl-empty">
              <strong>Активных загрузок нет</strong>
              <small>Здесь отображаются скачивание Minecraft, Java, сборок и модов с возможностью отмены.</small>
            </div>`
          : ""
    }
  `;
}

function renderSidebar() {
  const st = store.state;
  if (!st) return;
  const hasErr = store.consoleLines.some((x) => x.level === "error");
  const footHtml = `
    <div class="split">
      <div class="status-row">
        <span class="${st.playing || store.working ? "dot-busy" : "dot-ready"}"></span>
        <span>${st.playing ? "Игра запущена" : !store.online ? "Нет сети" : "Готов к запуску"}</span>
      </div>
      <button type="button" data-cmd="toggleConsole" class="console-toggle-btn ${store.consoleOpen ? "is-active" : ""}" title="Живая консоль запуска (>_)">
        ${icon("Terminal", 13)}<span>Консоль</span>${hasErr ? `<span class="console-dot-err"></span>` : ""}
      </button>
    </div>
    <small>Версия ${esc(st.version)}</small>
  `;

  if (!sidebar.querySelector(".nav-links")) {
    sidebar.innerHTML = `
      <div class="brand">
        <img src="./mark.png" alt="ShdwnCraft">
        <span>ShdwnCraft</span>
      </div>
      <div class="nav-links">
        <span class="nav-pill" aria-hidden="true"></span>
        ${ROUTES.map(
          (r) =>
            `<button type="button" data-cmd="nav:${r.id}" class="nav-item ${r.id === store.page ? "is-active" : ""}" title="${r.shortcut}">
              ${icon(r.icon, 17)}
              <span>${esc(r.label)}</span>
            </button>`,
        ).join("")}
      </div>
      <div class="sidebar-foot">${footHtml}</div>
    `;
  } else {
    for (const btn of sidebar.querySelectorAll<HTMLElement>(".nav-item")) {
      const id = btn.dataset.cmd?.slice(4);
      btn.classList.toggle("is-active", id === store.page);
    }
    const foot = sidebar.querySelector(".sidebar-foot");
    if (foot) foot.innerHTML = footHtml;
  }
  window.requestAnimationFrame(() => syncSidebarPill(sidebar));
}

function renderAccountPopover() {
  const st = store.state;
  const show = !!st && store.accountPopoverOpen;
  accountPopover.hidden = !show;
  if (!show) {
    accountPopover.replaceChildren();
    return;
  }
  const listHtml = st.users.length
    ? st.users
        .map(
          (u) => `<button type="button" data-cmd="switchAccount:${esc(u.id)}" class="ctx-item">
            ${AvatarHead(u, 26)}
            <div class="grow" style="min-width:0">
              <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(u.name)}</div>
              <small>${esc(u.kind)}</small>
            </div>
            ${u.id === st.active ? icon("CheckCircle2", 15) : ""}
          </button>`,
        )
        .join("")
    : `<div style="padding:10px 12px"><small>Пока нет сохранённых профилей</small></div>`;

  accountPopover.innerHTML = `
    <div class="tray-label">Аккаунты</div>
    ${listHtml}
    <div class="ctx-sep"></div>
    <button type="button" data-cmd="nav:Users" class="ctx-item">${icon("UserPlus", 15)}<span>+ Добавить аккаунт</span></button>
  `;
}

function renderConsoleDrawer() {
  consoleDrawer.hidden = !store.consoleOpen;
  document.body.classList.toggle("console-open", store.consoleOpen);
  if (!store.consoleOpen) {
    consoleDrawer.replaceChildren();
    return;
  }
  const q = store.consoleQuery.trim().toLowerCase();
  const visible = store.consoleLines.filter((x) => {
    if (store.consoleFilter === "warn" && x.level !== "warn" && x.level !== "error")
      return false;
    if (store.consoleFilter === "error" && x.level !== "error") return false;
    if (q && !x.text.toLowerCase().includes(q)) return false;
    return true;
  });

  consoleDrawer.innerHTML = `
    <div class="console-head">
      <div class="row" style="gap:8px">
        ${icon("Terminal", 15)}
        <strong style="font-size:13px">Живая консоль Minecraft</strong>
        <div class="row" style="gap:4px">
          ${Button({ cmd: "consoleFilter:all", label: "Все", active: store.consoleFilter === "all" })}
          ${Button({ cmd: "consoleFilter:warn", label: "WARN+", active: store.consoleFilter === "warn" })}
          ${Button({ cmd: "consoleFilter:error", label: "ERROR", active: store.consoleFilter === "error" })}
        </div>
      </div>
      <div class="row" style="gap:6px">
        <input id="console-filter" class="ui-input" style="width:180px;min-height:30px" placeholder="Поиск в логе…" value="${esc(store.consoleQuery)}">
        ${Button({ cmd: "copyConsole", label: "Копировать", ico: "ClipboardCopy" })}
        ${Button({ cmd: "clearConsole", label: "Очистить", ico: "Trash2", variant: "ghost" })}
        ${Button({ cmd: "closeConsole", ico: "X", variant: "icon", title: "Скрыть консоль" })}
      </div>
    </div>
    <div class="console-body" id="console-scroll">
      ${
        visible.length
          ? visible
              .map(
                (l) => `<div class="console-line is-${l.level}"><span class="console-time">${esc(l.time)}</span><span>${esc(l.text)}</span></div>`,
              )
              .join("")
          : `<small>Ожидание вывода запуска Minecraft…</small>`
      }
    </div>
  `;
  const sc = document.querySelector("#console-scroll");
  if (sc) sc.scrollTop = sc.scrollHeight;
}

function getLightboxList(): ScreenshotEntry[] {
  if (store.page === "House") return store.state?.recentScreenshots || [];
  return store.screenshotFilter
    ? store.screenshots.filter((s) => s.packId === store.screenshotFilter)
    : store.screenshots;
}

function renderLightbox() {
  const list = getLightboxList();
  const idx = store.lightboxIndex;
  const item = idx >= 0 && idx < list.length ? list[idx] : null;
  lightboxLayer.hidden = !item;
  if (!item) {
    lightboxLayer.replaceChildren();
    return;
  }
  lightboxLayer.innerHTML = `
    <div class="split">
      <div class="row" style="gap:10px">
        <span class="tag is-accent">${esc(item.packName)}</span>
        <strong style="font-size:14px">${esc(item.file)}</strong>
        <small>${esc(fmtDate(item.mtime))} · ${fmtBytes(item.sizeBytes)}</small>
      </div>
      <div class="row" style="gap:8px">
        ${Button({ cmd: `setShotCover:${idx}`, label: "Сделать обложкой", ico: "ImageIcon" })}
        ${Button({ cmd: `copyShot:${idx}`, label: "Копировать в буфер", ico: "Copy" })}
        ${Button({ cmd: `revealShot:${idx}`, label: "Открыть в проводнике", ico: "FolderOpen" })}
        ${Button({ cmd: `deleteShot:${idx}`, label: "Удалить", ico: "Trash2", variant: "danger" })}
        ${Button({ cmd: "closeLightbox", ico: "X", variant: "icon", title: "Закрыть (Esc)" })}
      </div>
    </div>
    <div class="lightbox-stage">
      ${Button({ cmd: "stepLightbox:-1", ico: "ChevronLeft", variant: "icon", disabled: idx <= 0, title: "Предыдущий (←)" })}
      <img src="${esc(item.url)}" alt="${esc(item.file)}">
      ${Button({ cmd: "stepLightbox:1", ico: "ChevronRight", variant: "icon", disabled: idx >= list.length - 1, title: "Следующий (→)" })}
    </div>
    <div style="text-align:center"><small>${idx + 1} / ${list.length}</small></div>
  `;
}

function renderCommandPalette(query = "") {
  if (!store.cmdOpen) {
    cmdPalette.hidden = true;
    cmdPalette.replaceChildren();
    return;
  }
  const q = query.trim().toLowerCase();
  const entries: { label: string; hint: string; cmd: string }[] = [
    ...ROUTES.map((r) => ({
      label: r.label,
      hint: r.shortcut,
      cmd: `nav:${r.id}`,
    })),
    ...(store.state?.packs || []).map((p) => ({
      label: `${p.icon} ${p.name}`,
      hint: `${p.mc} · ${p.loader}`,
      cmd: `choose:${p.id}`,
    })),
    { label: "Создать новую сборку", hint: "Действие", cmd: "new" },
    { label: "Импортировать или перенести сборку", hint: "Действие", cmd: "openImport" },
    { label: "Открыть живую консоль (>_)", hint: "Отладка", cmd: "toggleConsole" },
    { label: "Проверить обновления ShdwnCraft", hint: "Настройки", cmd: "updateCheck" },
  ].filter(
    (x) =>
      !q ||
      x.label.toLowerCase().includes(q) ||
      x.hint.toLowerCase().includes(q),
  );

  cmdPalette.hidden = false;
  cmdPalette.innerHTML = `<div class="cmd-box">
    <input id="cmd-input" class="ui-input" placeholder="Быстрый переход к сборке, разделу или действию…" value="${esc(query)}">
    <div class="cmd-list">
      ${
        entries.length
          ? entries
              .slice(0, 10)
              .map(
                (e) =>
                  `<button type="button" data-cmd="${esc(e.cmd)}" class="ctx-item"><span class="grow">${esc(e.label)}</span><small>${esc(e.hint)}</small></button>`,
              )
              .join("")
          : `<div style="padding:14px;text-align:center"><small>Ничего не найдено</small></div>`
      }
    </div>
  </div>`;
  const inp = document.querySelector<HTMLInputElement>("#cmd-input");
  inp?.focus();
  inp?.setSelectionRange(query.length, query.length);
}

function showCrashModal(report: {
  title: string;
  explanation: string;
  suggestions: string[];
  conflicts: string[];
  rawTail: string;
}) {
  modal.innerHTML = `<div class="stack">
    <div class="row"><span class="tag is-warn">${icon("AlertTriangle", 14)} Диагностика сбоя</span></div>
    <h2>${esc(report.title)}</h2>
    <p>${esc(report.explanation)}</p>
    ${
      report.conflicts.length
        ? `<div class="row"><small>Возможные моды:</small>${report.conflicts.map((c) => `<span class="tag">${esc(c)}</span>`).join("")}</div>`
        : ""
    }
    <div class="ui-card stack" style="padding:14px">
      <strong>Что можно сделать</strong>
      <ol style="margin:0;padding-left:18px;color:var(--mut);display:grid;gap:6px">
        ${report.suggestions.map((s) => `<li>${esc(s)}</li>`).join("")}
      </ol>
    </div>
    ${
      report.rawTail
        ? `<details><summary style="cursor:pointer;font-size:12.5px;color:var(--mut)">Последние строки журнала</summary><pre class="log-box" style="margin-top:8px">${esc(report.rawTail)}</pre></details>`
        : ""
    }
    <div class="split">
      <div class="row">
        ${Button({ cmd: "copyCrashReport", label: "Скопировать чистый отчёт", ico: "ClipboardCopy" })}
        ${Button({ cmd: "open:logs", label: "Папка logs", ico: "FolderOpen" })}
        ${Button({ cmd: "exportDiagnostics", label: "В файл", ico: "FileText" })}
      </div>
      ${Button({ cmd: "cancel", label: "Закрыть", variant: "primary" })}
    </div>
  </div>`;
  modal.showModal();
}

async function render() {
  disposeSkinViewer();
  store.state = (await call("state")) as AppState;
  const st = store.state;
  const p = currentPack();

  document.documentElement.dataset.theme = st.theme || "night";
  document.documentElement.dataset.density = st.density || "default";
  document.documentElement.dataset.font = st.fontStyle || "sans";
  document.documentElement.style.setProperty("--a", st.color);
  document.documentElement.style.setProperty(
    "--bg-opacity",
    String(st.bgOpacity ?? 0.24),
  );
  document.body.classList.toggle("still", !st.motion);
  document.body.classList.toggle("low-spec", !!st.lowSpec);
  if (st.background) {
    bgLayer.style.backgroundImage = `url("shd-local://bg/${encodeURIComponent(st.background)}")`;
    bgLayer.classList.add("visible");
  } else {
    bgLayer.style.backgroundImage = "";
    bgLayer.classList.remove("visible");
  }

  if (store.page === "Boxes" && p && store.packView === "detail") {
    if (store.packTab === "worlds") {
      store.worlds = await call("worlds");
    } else {
      store.items = await call("files", store.packTab);
      if (store.packTab === "mods") {
        store.modMeta = ((await call("inspectMods")) as Record<string, ModFileMeta>) || {};
        store.hasRollback = await call("hasModRollback");
      } else {
        store.hasRollback = false;
      }
    }
  }

  if (store.page === "Shirt") {
    try {
      store.wardrobe = (await call("wardrobeList")) || [];
    } catch {
      store.wardrobe = [];
    }
  }

  if (store.page === "Compass" && !store.searched && store.online) {
    if (!store.featured.length) {
      try {
        store.featured = await call("featuredModpacks");
      } catch {
        // не блокируем страницу при сбое сети
      }
    }
    try {
      store.results = await call("search", store.filter);
      store.searched = true;
    } catch {
      store.searched = true;
    }
  }

  if (store.page === "Camera") {
    store.screenshots = await call("screenshots", {
      packId: store.screenshotFilter,
    });
  }

  const nextHeroBg = packCoverUrl(p);
  if (store.heroBgUrl !== nextHeroBg) {
    store.heroPrevBgUrl = store.heroBgUrl;
    store.heroBgUrl = nextHeroBg;
  }

  const adaptiveSrc = p
    ? p.cover
      ? nextHeroBg
      : packIconImageUrl(p)
    : "";
  applyAdaptiveGlow(adaptiveSrc, st.color, st.adaptiveGlow !== false);

  renderTitlebar();
  renderSidebar();
  renderPopover();
  renderDownloadDock();
  renderAccountPopover();
  renderConsoleDrawer();

  let html = "";
  if (store.page === "House") html = renderHome();
  else if (store.page === "Boxes") html = renderPacks();
  else if (store.page === "Compass") html = renderCatalog();
  else if (store.page === "Shirt") html = renderSkins();
  else if (store.page === "Camera") html = renderScreenshots();
  else if (store.page === "Users") html = renderAccounts();
  else if (store.page === "Settings") html = renderSettings();

  content.innerHTML = `<div class="page-enter">${html}</div>`;
  syncTabPills(content);
  if (store.page === "House" && store.heroPrevBgUrl) {
    window.setTimeout(() => {
      store.heroPrevBgUrl = "";
      document.querySelector(".home-hero-bg.is-prev")?.remove();
    }, 520);
  }
  if (store.page === "Shirt") {
    const u = currentUser();
    mountSkinStudio(
      (m) => notify(m, "error"),
      u?.skinUrl,
      u?.id,
      store.state?.defaultSteveUrl || "",
      async () => {
        const res = await api.call("defaultSteve");
        const url = String(res?.value || "");
        if (url && store.state) store.state.defaultSteveUrl = url;
        return url;
      },
    );
  }
  if (store.lightboxIndex >= 0) renderLightbox();

  splash.classList.add("hide");
  window.setTimeout(() => (splash.hidden = true), 260);
}

async function run(fn: () => Promise<void>) {
  if (store.working) return;
  store.working = true;
  document.body.classList.add("busy");
  renderSidebar();
  try {
    await fn();
  } catch (e) {
    const msg = (e as Error).message;
    const isCancel = msg === "Операция отменена пользователем";
    const errEl = modal.open ? modal.querySelector("#error") : null;
    if (errEl) errEl.textContent = msg;
    else notify(isCancel ? "Операция отменена" : msg, isCancel ? "info" : "error");
  } finally {
    store.working = false;
    document.body.classList.remove("busy");
    if (!store.queue.some((x) => x.status === "running")) {
      store.lastProgress = { text: "" };
    }
    renderTitlebar();
    renderSidebar();
    renderPopover();
    renderDownloadDock();
    syncHomePlayButton();
  }
}

async function editPackModal(p?: Pack & { recommended?: number; autoIconUrl?: string }) {
  let list: { id: string; type: string }[] = [];
  try {
    list = await call("versions");
  } catch (e) {
    if (!p) throw e;
  }
  if (p && !list.some((i) => i.id === p.mc)) {
    list.unshift({ id: p.mc, type: "release" });
  }
  const channel = list.find((x) => x.id === p?.mc)?.type || "release";
  const curIcon = p?.icon || "auto";
  const curLoader = p?.loader || "vanilla";

  modal.innerHTML = `<div class="stack">
    <h2>${p ? "Настройки сборки" : "Новая сборка"}</h2>

    <div class="row" style="gap:12px;align-items:center">
      <button type="button" id="pack-icon-btn" data-cmd="toggleModalIconPicker" class="pack-icon-trigger" title="Выбрать иконку сборки">
        ${PackIcon({ icon: curIcon, loader: curLoader, autoIconUrl: p?.autoIconUrl }, 64)}
        <span class="pack-icon-edit-badge">${icon("Pencil", 11)}</span>
      </button>
      <div class="stack grow" style="gap:5px">
        <small>Название и иконка сборки</small>
        <input class="ui-input" placeholder="Например, Create Техномагия" id="name" maxlength="60" value="${esc(p?.name)}">
      </div>
      <input type="hidden" id="pack-icon-val" value="${esc(curIcon)}">
    </div>

    <div id="pack-icon-picker" class="icon-picker-panel" hidden>
      <div class="row" style="gap:8px">
        ${Button({ cmd: "pickModalIconPreset:auto", label: "Авто (из модов / загрузчика)", ico: "Sparkles", active: curIcon === "auto" })}
        ${Button({ cmd: "pickModalIconFile", label: "Загрузить свою", ico: "ImageIcon" })}
      </div>
      <div class="emblem-grid">
        ${PACK_EMBLEMS.map(
          (em) => `<button type="button" data-cmd="pickModalIconPreset:emblem:${em.id}" class="emblem-tile ${curIcon === `emblem:${em.id}` ? "is-active" : ""}" style="--ea:${em.a};--eb:${em.b}" title="${esc(em.label)}">
            ${icon(em.ico, 18)}
            <span>${esc(em.label)}</span>
          </button>`,
        ).join("")}
      </div>
    </div>

    <div class="row" style="gap:10px;align-items:flex-end">
      <div class="stack" style="gap:6px">
        <small>Канал версий</small>
        ${Segmented(
          [
            { id: "release", label: "Релизы" },
            { id: "snapshot", label: "Снапшоты" },
          ],
          channel,
          "pickModalChannel",
        )}
        <input type="hidden" id="channel" value="${esc(channel)}">
      </div>
      <div class="grow">${Field("Версия Minecraft", '<select id="mc" class="ui-select"></select>')}</div>
    </div>

    <div class="stack" style="gap:6px">
      <small>Тип модов (загрузчик)</small>
      <div class="loader-pills">
        ${loaders
          .map((l) => {
            const meta = LOADER_ICONS[l] || LOADER_ICONS.vanilla;
            const hintMap: Record<string, string> = {
              vanilla: "Обычная игра",
              fabric: "Лёгкий для модов",
              forge: "Классика для модов",
              neoforge: "Для новых модов",
              quilt: "Совместимый",
            };
            return `<button type="button" data-cmd="pickModalLoader:${l}" class="loader-pill ${curLoader === l ? "is-active" : ""}" style="--lc:${meta.color}">
              ${icon(meta.ico, 16)}
              <span>${esc(meta.label)}</span>
              <small class="loader-pill-hint">${esc(hintMap[l] || "")}</small>
            </button>`;
          })
          .join("")}
      </div>
      <input type="hidden" id="loader" value="${esc(curLoader)}">
    </div>

    <div id="loader-build-row" class="stack" style="gap:6px" ${curLoader === "vanilla" ? "hidden" : ""}>
      <small>Версия загрузчика (пусто — автоматически)</small>
      <div class="row">
        <input id="build" class="ui-input grow" placeholder="Автоматически" value="${esc(p?.build)}">
        ${Button({ cmd: "fetchLoaders", label: "Список", variant: "ghost" })}
      </div>
      <div id="loader-picks" class="row" style="gap:6px"></div>
    </div>

    <details>
      <summary style="cursor:pointer;font-size:12.5px;color:var(--mut)">Дополнительно: аккаунт, управление и серверы, память, Java и окно</summary>
      <div class="stack" style="margin-top:12px">
        ${Field(
          "Аккаунт для запуска",
          Dropdown(
            "packAccount",
            {
              "": "По умолчанию (активный в шапке)",
              ...Object.fromEntries(
                store.state.users.map((u) => [u.id, `${u.name} (${u.kind})`]),
              ),
            },
            p?.accountId || "",
          ),
        )}
        ${
          store.state.packs.filter((x) => x.id !== p?.id).length > 0
            ? `<div class="stack" style="gap:6px">
                <small>Перенос управления и списка серверов (options.txt + servers.dat)</small>
                <div class="row" style="gap:6px">
                  <div class="grow">${Dropdown(
                    "copyPrefsFrom",
                    {
                      "": p ? "Выберите сборку-источник…" : "Не копировать",
                      ...Object.fromEntries(
                        store.state.packs
                          .filter((x) => x.id !== p?.id)
                          .map((x) => [x.id, `${x.name} · ${x.mc}`]),
                      ),
                    },
                    "",
                  )}</div>
                  ${p ? Button({ cmd: `copyPrefsNow:${p.id}`, label: "Скопировать сейчас", ico: "Copy" }) : ""}
                </div>
              </div>`
            : ""
        }
        ${
          p
            ? `<div class="row" style="gap:8px">
                ${Button({ cmd: "pickPackCover", label: p.cover ? "Сменить обложку" : "Выбрать обложку", ico: "Camera" })}
                ${p.cover ? Button({ cmd: "clearPackCover", label: "Сбросить обложку", ico: "ImageOff", variant: "ghost" }) : ""}
              </div>`
            : ""
        }
        ${Field(`Память ОЗУ, МБ (0 = авто ${p ? "· реком. " + p.recommended + " МБ" : ""})`, `<input type="number" class="ui-input" min="0" max="${store.state.mb}" id="ram" value="${p?.ram || 0}">`)}
        <div class="row" style="gap:6px">
          <input id="java" class="ui-input grow" readonly value="${esc(p?.java)}" placeholder="Java подбирается автоматически">
          ${Button({ cmd: "pickJava", label: "Указать" })}
          ${Button({ cmd: "auto", label: "Авто", variant: "ghost" })}
        </div>
        ${Field("Дополнительные параметры запуска", `<input id="jvmArgs" class="ui-input" maxlength="500" placeholder="Обычно не требуется" value="${esc(p?.jvmArgs)}">`)}
        <div class="row">
          ${Field("Ширина окна (0 = авто)", `<input type="number" class="ui-input" min="0" max="7680" id="winW" value="${p?.windowWidth || 0}">`)}
          ${Field("Высота окна (0 = авто)", `<input type="number" class="ui-input" min="0" max="4320" id="winH" value="${p?.windowHeight || 0}">`)}
        </div>
      </div>
    </details>
    <small class="danger" id="error"></small>
    <div class="split">${Button({ cmd: "cancel", label: "Отмена" })}${Button({ cmd: "savePack", label: p ? "Сохранить" : "Создать сборку", ico: "Check", variant: "primary" })}</div>
  </div>`;

  modal.dataset.id = p?.id || "";
  modal.dataset.autoIcon = p?.autoIconUrl || "";
  const fill = () => {
    const mcEl = $("#mc");
    const ch = val("channel") || "release";
    mcEl.innerHTML = list
      .filter((x) => x.type === ch)
      .map(
        (x) =>
          `<option value="${esc(x.id)}" ${x.id === p?.mc ? "selected" : ""}>${esc(x.id)}</option>`,
      )
      .join("");
  };
  fill();
  modal.showModal();
  $("#name").focus();
}

function openExportModal() {
  const p = currentPack();
  if (!p) return;
  modal.innerHTML = `<div class="stack">
    <h2>Экспорт «${esc(p.name)}»</h2>
    <p>Выберите удобный способ поделиться сборкой:</p>
    <div class="export-choices">
      <button type="button" data-cmd="exportMode:light" class="ui-card spotlight export-choice">
        <div class="row" style="gap:10px">
          <span class="pack-badge" style="width:42px;height:42px;color:var(--a);background:var(--tint)">${icon("Sparkles", 18)}</span>
          <div class="grow" style="text-align:left">
            <strong>Лёгкий файл для друзей (~50 КБ — моды скачаются сами)</strong>
            <div class="tag is-ok" style="margin-top:4px">Рекомендуется · .shdwn</div>
          </div>
        </div>
        <small>Сохраняет настройки сборки, папку config/ и ссылки на моды. При импорте у друга моды скачаются автоматически.</small>
      </button>
      <button type="button" data-cmd="exportMode:full" class="ui-card spotlight export-choice">
        <div class="row" style="gap:10px">
          <span class="pack-badge" style="width:42px;height:42px;color:var(--b);background:var(--tint-b)">${icon("Archive", 18)}</span>
          <div class="grow" style="text-align:left">
            <strong>Полный архив со всеми модами (.zip)</strong>
            <div class="tag" style="margin-top:4px">Для игры без интернета</div>
          </div>
        </div>
        <small>Включает все моды, ресурспаки, шейдеры и настройки. Работает даже без подключения к сети.</small>
      </button>
    </div>
    <div class="split">
      <span></span>
      ${Button({ cmd: "cancel", label: "Отмена" })}
    </div>
  </div>`;
  modal.showModal();
}

function openArchivePreviewModal(info: any) {
  modal.innerHTML = `<div class="stack">
    <h2>Предпросмотр импорта</h2>
    <div class="ui-card stack" style="padding:14px">
      <strong>${esc(info.name)}</strong>
      <div class="row">
        <span class="tag">${esc(info.format)}</span>
        <span class="tag">${esc(info.mc)}</span>
        <span class="tag is-accent">${esc(info.loader)}${info.build ? " " + esc(info.build) : ""}</span>
      </div>
      <small>Файлов: ${info.fileCount} · Настроек: ${info.overrideCount}${info.skippedCount ? ` · Пропущено неподдерживаемых: ${info.skippedCount}` : ""}</small>
      ${info.needsCfKey ? '<small class="danger">Для этого архива нужен ключ API CurseForge.</small>' : ""}
    </div>
    <input type="hidden" id="import-path" value="${esc(info.path)}">
    <div class="split">
      ${Button({ cmd: "cancel", label: "Отмена" })}
      ${Button({ cmd: "confirmImport", label: "Импортировать", ico: "Download", variant: "primary" })}
    </div>
  </div>`;
  modal.showModal();
}

function openCloneModal(packId?: string) {
  const target = (packId && store.state.packs.find((x) => x.id === packId)) || currentPack();
  if (!target) return;
  modal.innerHTML = `<div class="stack">
    <h2>Создать копию «${esc(target.name)}»</h2>
    <p>Выберите, что включить в новую копию сборки:</p>
    <div class="stack" style="gap:8px">
      <button type="button" data-cmd="doClone:${esc(target.id)}:no-worlds" class="ui-card spotlight export-choice">
        <strong>Без миров (рекомендуется)</strong>
        <small>Копирует все моды, ресурспаки, шейдеры, управление и настройки серверов.</small>
      </button>
      <button type="button" data-cmd="doClone:${esc(target.id)}:mods-only" class="ui-card spotlight export-choice">
        <strong>Только моды и настройки</strong>
        <small>Чистая копия модов и конфигов без миров, ресурспаков и шейдеров.</small>
      </button>
      <button type="button" data-cmd="doClone:${esc(target.id)}:full" class="ui-card spotlight export-choice">
        <strong>Скопировать всё (включая миры)</strong>
        <small>Полный дубликат всей сборки вместе с сохранениями миров.</small>
      </button>
    </div>
    <div class="split"><span></span>${Button({ cmd: "cancel", label: "Отмена" })}</div>
  </div>`;
  modal.showModal();
}

let cachedExternalPacks: any[] = [];

async function openImportModal(tab: "file" | "launcher" = "file") {
  if (tab === "launcher") {
    cachedExternalPacks = (await call("detectExternalLaunchers")) || [];
  }
  modal.innerHTML = `<div class="stack">
    <h2>Импорт и перенос сборок</h2>
    ${Tabs(
      [
        { id: "file", label: "Из файла (.mrpack / .zip / .shdwn)", ico: "FolderOpen" },
        { id: "launcher", label: "Из другого лаунчера", ico: "Boxes" },
      ],
      tab,
      "importTab",
    )}
    ${
      tab === "file"
        ? `<div class="stack" style="gap:10px;padding-top:4px">
            <p>Выберите файл сборки на компьютере или просто перетащите <code>.mrpack</code> / <code>.shdwn</code> / <code>.zip</code> в окно лаунчера.</p>
            <div class="row">
              ${Button({ cmd: "inspectImport", label: "Выбрать файл сборки…", ico: "FolderOpen", variant: "primary" })}
            </div>
          </div>`
        : `<div class="stack" style="gap:10px;padding-top:4px">
            <div class="split">
              <small>Поиск в Prism Launcher, MultiMC, CurseForge App и .minecraft</small>
              ${Button({ cmd: "importTab:launcher", label: "Обновить", ico: "RefreshCw", variant: "ghost" })}
            </div>
            <label class="row" style="gap:8px;cursor:pointer">
              <input id="import-ext-saves" type="checkbox" class="ui-switch" checked>
              <small>Перенести также миры (saves)</small>
            </label>
            ${
              cachedExternalPacks.length
                ? `<div class="item-list" style="max-height:280px;overflow:auto">
                    ${cachedExternalPacks
                      .map(
                        (x, i) => `<div class="item-row">
                          <div class="grow" style="min-width:0">
                            <strong style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.name)}</strong>
                            <small>${esc(x.launcher)} · ${esc(x.mc)} · ${esc(x.loader)} · Модов: ${x.modCount}${x.hasSaves ? " · Есть миры" : ""}</small>
                          </div>
                          ${Button({ cmd: `importExt:${i}`, label: "Перенести", ico: "Download", variant: "primary" })}
                        </div>`,
                      )
                      .join("")}
                  </div>`
                : `<div class="empty">Готовые сборки других лаунчеров на этом компьютере не найдены.</div>`
            }
          </div>`
    }
    <small id="error" class="danger"></small>
    <div class="split"><span></span>${Button({ cmd: "cancel", label: "Закрыть" })}</div>
  </div>`;
  modal.showModal();
}

async function showProjectInfoModal(item: any, argCmd: string) {
  const src = item.source || store.filter.source;
  const info = await call("projectInfo", {
    source: src,
    type: store.filter.type,
    key: item.key,
  });
  modal.innerHTML = `<div class="stack">
    <h2>${esc(info.title || item.name)}</h2>
    <p>${esc(info.desc || item.desc)}</p>
    <div class="row">
      ${
        info.manualDownload
          ? '<span class="tag is-warn">Только через браузер</span>'
          : info.compatible
            ? '<span class="tag is-ok">Совместим со сборкой</span>'
            : '<span class="tag is-warn">Несовместим</span>'
      }
      ${info.versionNumber ? `<span class="tag">${esc(info.versionNumber)}</span>` : ""}
      ${info.fileName ? `<span class="tag">${esc(info.fileName)}</span>` : ""}
    </div>
    ${info.error ? `<small class="${info.manualDownload ? "" : "danger"}">${esc(info.error)}</small>` : ""}
    ${info.conflict ? `<small class="danger">${esc(info.conflict)}</small>` : ""}
    ${
      info.deps?.length
        ? `<div class="stack" style="gap:6px"><small>Обязательные зависимости:</small><div class="row">${info.deps.map((d: any) => `<span class="tag ${d.installed ? "is-ok" : ""}">${esc(d.name)} ${d.installed ? "✓" : "(будет загружен)"}</span>`).join("")}</div></div>`
        : ""
    }
    <div class="split">
      ${Button({ cmd: "cancel", label: "Закрыть" })}
      <div class="row">
        ${info.url ? Button({ cmd: `openSite:${info.url}`, label: "Открыть на сайте", ico: "ExternalLink" }) : ""}
        ${info.compatible ? Button({ cmd: argCmd, label: "Установить", ico: "Download", variant: "primary" }) : ""}
      </div>
    </div>
  </div>`;
  modal.showModal();
}

function readFilters() {
  if (document.querySelector("#query")) store.filter.query = val("query");
  if (document.querySelector("#source")) store.filter.source = val("source");
  if (document.querySelector("#sort")) store.filter.sort = val("sort");
}

async function saveAutoSettings(showToast = true) {
  const ramEl = document.querySelector<HTMLInputElement>("#set-ram");
  const payload: Record<string, unknown> = {
    color: val("set-color"),
    adaptiveGlow: $<HTMLInputElement>("#set-adaptiveGlow")?.checked ?? true,
    motion: $<HTMLInputElement>("#set-motion")?.checked ?? true,
    lowSpec: $<HTMLInputElement>("#set-lowSpec")?.checked ?? false,
    backupLimit: Number(val("set-backupLimit") || 10),
    discordRpc: $<HTMLInputElement>("#set-discordRpc")?.checked ?? true,
  };
  if (ramEl && store.customRamOpen) {
    payload.defaultRam = Number(ramEl.value || 0);
  }
  await call("saveSettings", payload);
  await render();
  if (showToast) notify("Сохранено", "success");
}

async function act(code: string) {
  const parts = code.split(":");
  const cmd = parts[0];
  const arg = parts.slice(1).join(":");
  let message = "";

  hideContextMenu(ctxMenu);
  if (store.cmdOpen) {
    store.cmdOpen = false;
    renderCommandPalette();
  }

  switch (cmd) {
    case "openCmd":
      store.cmdOpen = true;
      renderCommandPalette();
      return;
    case "togglePopover":
      store.popoverOpen = !store.popoverOpen;
      renderPopover();
      return;
    case "togglePackMenu": {
      const menu = document.querySelector<HTMLElement>("#pack-more-menu");
      if (menu) menu.hidden = !menu.hidden;
      return;
    }
    case "toggleHeroMenu": {
      const menu = document.querySelector<HTMLElement>("#hero-more-menu");
      if (menu) menu.hidden = !menu.hidden;
      return;
    }
    case "toggleGridCardMenu": {
      const targetId = `pack-card-menu-${arg}`;
      document.querySelectorAll<HTMLElement>("[id^='pack-card-menu-']").forEach((m) => {
        if (m.id !== targetId) m.hidden = true;
      });
      const menu = document.getElementById(targetId);
      if (menu) menu.hidden = !menu.hidden;
      return;
    }
    case "toggleSettingsMenu": {
      const menu = document.querySelector<HTMLElement>("#settings-more-menu");
      if (menu) menu.hidden = !menu.hidden;
      return;
    }
    case "toggleModalIconPicker": {
      const pk = document.querySelector<HTMLElement>("#pack-icon-picker");
      if (pk) pk.hidden = !pk.hidden;
      return;
    }
    case "pickModalIconPreset": {
      const hidden = $<HTMLInputElement>("#pack-icon-val");
      hidden.value = arg || "auto";
      const btn = document.querySelector<HTMLElement>("#pack-icon-btn");
      if (btn) {
        btn.innerHTML = `${PackIcon({ icon: hidden.value, loader: val("loader"), autoIconUrl: modal.dataset.autoIcon || "" }, 64)}<span class="pack-icon-edit-badge">${icon("Pencil", 11)}</span>`;
      }
      document.querySelectorAll<HTMLElement>("#pack-icon-picker [data-cmd^='pickModalIconPreset:']").forEach((el) => {
        el.classList.toggle("is-active", el.dataset.cmd === `pickModalIconPreset:${hidden.value}`);
      });
      const pk = document.querySelector<HTMLElement>("#pack-icon-picker");
      if (pk) pk.hidden = true;
      return;
    }
    case "pickModalIconFile": {
      const chosen = await call("pickPackIcon");
      if (!chosen) return;
      const hidden = $<HTMLInputElement>("#pack-icon-val");
      hidden.value = chosen;
      const btn = document.querySelector<HTMLElement>("#pack-icon-btn");
      if (btn) {
        btn.innerHTML = `${PackIcon({ icon: chosen, loader: val("loader"), autoIconUrl: modal.dataset.autoIcon || "" }, 64)}<span class="pack-icon-edit-badge">${icon("Pencil", 11)}</span>`;
      }
      const pk = document.querySelector<HTMLElement>("#pack-icon-picker");
      if (pk) pk.hidden = true;
      return;
    }
    case "pickModalChannel": {
      const chInput = $<HTMLInputElement>("#channel");
      chInput.value = arg || "release";
      document.querySelectorAll<HTMLElement>("[data-cmd^='pickModalChannel:']").forEach((el) => {
        el.classList.toggle("is-active", el.dataset.cmd === `pickModalChannel:${chInput.value}`);
      });
      const versionsList = (await call("versions")) as { id: string; type: string }[];
      $("#mc").innerHTML = versionsList
        .filter((x) => x.type === chInput.value)
        .map((x) => `<option value="${esc(x.id)}">${esc(x.id)}</option>`)
        .join("");
      return;
    }
    case "pickModalLoader": {
      const ldr = $<HTMLInputElement>("#loader");
      ldr.value = arg || "vanilla";
      document.querySelectorAll<HTMLElement>("[data-cmd^='pickModalLoader:']").forEach((el) => {
        el.classList.toggle("is-active", el.dataset.cmd === `pickModalLoader:${ldr.value}`);
      });
      const buildRow = document.querySelector<HTMLElement>("#loader-build-row");
      if (buildRow) buildRow.hidden = ldr.value === "vanilla";
      $<HTMLInputElement>("#build").value = "";
      $("#loader-picks").replaceChildren();
      if (val("pack-icon-val") === "auto") {
        const btn = document.querySelector<HTMLElement>("#pack-icon-btn");
        if (btn) {
          btn.innerHTML = `${PackIcon({ icon: "auto", loader: ldr.value, autoIconUrl: modal.dataset.autoIcon || "" }, 64)}<span class="pack-icon-edit-badge">${icon("Pencil", 11)}</span>`;
        }
      }
      return;
    }
    case "nav":
      store.accountPopoverOpen = false;
      if (arg === "Boxes") {
        store.packView = "grid";
      }
      store.page = arg as RouteId;
      content.scrollTop = 0;
      break;
    case "backToPacksGrid":
      store.packView = "grid";
      store.fileQuery = "";
      break;
    case "openPackDetail":
      await call("select", arg);
      store.fileQuery = "";
      store.packView = "detail";
      store.page = "Boxes";
      break;
    case "switchAccount":
      store.accountPopoverOpen = false;
      await call("account", arg);
      message = "Аккаунт переключён";
      break;
    case "pickPackCover":
      if (modal.open) modal.close();
      message = await call("pickPackCover", arg || undefined);
      break;
    case "clearPackCover":
      if (modal.open) modal.close();
      message = await call("clearPackCover", arg || undefined);
      break;
    case "copyCrashReport":
      message = await call("copyCrashReport");
      notify(message, "success");
      return;
    case "showLastCrash":
      if (store.state.lastCrash?.report) showCrashModal(store.state.lastCrash.report);
      return;
    case "refreshShots":
      store.screenshots = await call("screenshots", {
        packId: store.screenshotFilter,
      });
      break;
    case "copyShot": {
      const s = getLightboxList()[Number(arg)];
      if (s) {
        message = await call("copyScreenshot", { packId: s.packId, file: s.file });
        notify(message, "success");
      }
      return;
    }
    case "revealShot": {
      const s = getLightboxList()[Number(arg)];
      if (s) await call("revealScreenshot", { packId: s.packId, file: s.file });
      return;
    }
    case "deleteShot": {
      const s = getLightboxList()[Number(arg)];
      if (s) {
        message = await call("deleteScreenshot", { packId: s.packId, file: s.file });
        store.lightboxIndex = -1;
        renderLightbox();
      }
      break;
    }
    case "setShotCover": {
      const s = getLightboxList()[Number(arg)];
      if (s) {
        message = await call("setScreenshotAsCover", {
          packId: s.packId,
          file: s.file,
          targetPackId: currentPack()?.id || s.packId,
        });
      }
      break;
    }
    case "choose":
      await call("select", arg);
      store.fileQuery = "";
      if (store.page !== "Compass" && store.page !== "House") {
        store.page = "Boxes";
        store.packView = "detail";
      }
      break;
    case "quickPlay": {
      await call("select", arg);
      const pk = currentPack();
      const hasUser = !!(
        (pk?.accountId && store.state.users.some((u) => u.id === pk.accountId)) ||
        store.state.active
      );
      if (!hasUser) {
        store.page = "Users";
        notify("Сначала выберите или создайте профиль", "info");
        break;
      }
      message = await call("play");
      break;
    }
    case "favPack":
      message = await call("toggleFavoritePack", arg);
      break;
    case "favProj":
      await call("toggleFavoriteProject", arg);
      break;
    case "toggleFavFilter":
      store.filter.favoritesOnly = !store.filter.favoritesOnly;
      break;
    case "featPick":
      store.featuredIndex = Number(arg) || 0;
      break;
    case "featInfo": {
      const item = store.featured[Number(arg)];
      if (item) await showProjectInfoModal(item, `featInstall:${arg}`);
      return;
    }
    case "featInstall": {
      const item = store.featured[Number(arg)];
      if (!item) return;
      message = await call("enqueue", {
        source: "mr",
        type: "modpack",
        key: item.key,
        name: item.name,
        cover: item.gallery || item.image || "",
        icon: item.image || "auto",
      });
      if (modal.open) modal.close();
      store.popoverOpen = true;
      renderPopover();
      if (message) notify(message, "success");
      return;
    }
    case "cat":
      readFilters();
      store.filter.category = arg;
      store.filter.page = 0;
      store.results = await call("search", store.filter);
      store.searched = true;
      break;
    case "edit":
    case "new":
      return editPackModal(cmd === "edit" ? currentPack() : undefined);
    case "editPack": {
      await call("select", arg);
      const p = store.state.packs.find((x) => x.id === arg);
      return editPackModal(p);
    }
    case "clonePackModal":
      openCloneModal(arg);
      return;
    case "clonePack":
      openCloneModal(arg);
      return;
    case "doClone": {
      const [cloneId, cloneMode] = arg.split(":");
      modal.close();
      message = await call("clone", { packId: cloneId, mode: cloneMode || "no-worlds" });
      store.packView = "detail";
      store.page = "Boxes";
      break;
    }
    case "createShortcut":
      message = await call("createShortcut", arg || undefined);
      break;
    case "copyPrefsNow": {
      const fromId = val("copyPrefsFrom");
      if (!fromId) {
        notify("Выберите сборку, из которой нужно скопировать управление", "info");
        return;
      }
      message = await call("copyPackPrefs", { fromPackId: fromId, toPackId: arg });
      notify(message, "success");
      return;
    }
    case "openPackDir":
      await call("select", arg);
      await call("open", "");
      return;
    case "openPackLogs":
      await call("select", arg);
      await call("open", "logs");
      return;
    case "exportModal":
      openExportModal();
      return;
    case "exportPack":
      await call("select", arg);
      openExportModal();
      return;
    case "exportMode":
      modal.close();
      message = await call("export", { mode: arg === "full" ? "full" : "light" });
      break;
    case "deletePackById":
      message = await call("deletePack", arg);
      break;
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
          "<small>Для Vanilla загрузчик не нужен.</small>";
        return;
      }
      const vers: string[] = await call("loaderVersions", {
        mc: val("mc"),
        loader: loaderVal,
      });
      $("#loader-picks").innerHTML = vers.length
        ? vers
            .slice(0, 10)
            .map((v) => Button({ cmd: "pickBuild:" + v, label: v }))
            .join("")
        : loaderVal === "neoforge"
          ? `<small>Для Minecraft ${esc(val("mc"))} ещё нет версий NeoForge. Выберите другую версию игры или Fabric.</small>`
          : "<small>Нет данных о версиях загрузчика.</small>";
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
        icon: val("pack-icon-val") || "auto",
        loader: val("loader"),
        mc: val("mc"),
        build: val("loader") === "vanilla" ? "" : val("build"),
        ram: val("ram"),
        java: val("java"),
        jvmArgs: val("jvmArgs"),
        windowWidth: val("winW"),
        windowHeight: val("winH"),
        accountId: val("packAccount"),
        copyFromPackId: val("copyPrefsFrom"),
      });
      modal.close();
      store.page = "Boxes";
      store.packView = "detail";
      break;
    case "deletePack":
      message = await call("deletePack");
      break;
    case "type":
      readFilters();
      store.filter.type = arg;
      store.filter.category = "";
      store.filter.page = 0;
      store.results = await call("search", store.filter);
      store.searched = true;
      break;
    case "source":
    case "sort":
      readFilters();
      if (cmd === "source") store.filter.category = "";
      store.filter.page = 0;
      store.results = await call("search", store.filter);
      store.searched = true;
      break;
    case "dir":
      store.packTab = arg as typeof store.packTab;
      store.fileQuery = "";
      break;
    case "add":
      store.filter.type = {
        mods: "mod",
        resourcepacks: "resourcepack",
        shaderpacks: "shader",
      }[store.packTab as "mods" | "resourcepacks" | "shaderpacks"];
      store.filter.query = "";
      store.filter.category = "";
      store.page = "Compass";
      store.searched = false;
      store.results = [];
      break;
    case "search":
    case "prev":
    case "next":
      readFilters();
      store.filter.page =
        cmd === "search" ? 0 : store.filter.page + (cmd === "prev" ? -1 : 1);
      store.results = await call("search", store.filter);
      store.searched = true;
      content.scrollTop = 0;
      break;
    case "projInfo": {
      const item = store.results[Number(arg)];
      if (item) await showProjectInfoModal(item, `enqueue:${arg}`);
      return;
    }
    case "openSite":
      await call("openUrl", arg);
      return;
    case "enqueue": {
      const item = store.results[Number(arg)];
      const src = item.source || store.filter.source;
      const p = currentPack();
      message = await call("enqueue", {
        source: src,
        type: store.filter.type,
        key: item.key,
        name: item.name,
        packId: p?.id,
        cover:
          store.filter.type === "modpack"
            ? item.gallery || item.image || ""
            : undefined,
        icon: store.filter.type === "modpack" ? item.image || "auto" : undefined,
      });
      if (modal.open) modal.close();
      if (message) {
        store.popoverOpen = true;
        renderPopover();
        notify(message, "success");
      }
      return;
    }
    case "retryQueue":
      message = await call("retryQueue", arg);
      if (message) notify(message, "success");
      return;
    case "clearQueue":
      await call("clearQueue");
      renderPopover();
      return;
    case "openImport":
      await openImportModal("file");
      return;
    case "importTab":
      await openImportModal(arg === "launcher" ? "launcher" : "file");
      return;
    case "importExt": {
      const item = cachedExternalPacks[Number(arg)];
      if (!item) return;
      const includeSaves = $<HTMLInputElement>("#import-ext-saves")?.checked !== false;
      message = await call("importExternalLauncher", { ...item, includeSaves });
      modal.close();
      store.page = "Boxes";
      store.packView = "detail";
      break;
    }
    case "inspectImport": {
      const info = await call("inspectImport");
      if (!info) return;
      openArchivePreviewModal(info);
      return;
    }
    case "confirmImport":
      message = await call("confirmImport", { path: val("import-path") });
      modal.close();
      store.page = "Boxes";
      store.packView = "detail";
      break;
    case "quickOptFps": {
      const pk = currentPack();
      if (!pk || pk.loader === "vanilla") return;
      const list: any[] = await call("optimizationPreset");
      const preferred =
        pk.loader === "forge"
          ? ["sk9rgfiA", "uXXizFIs", "nmDcB62a"]
          : ["AANobbMI", "gvQqBUqZ", "uXXizFIs", "5ZwdcRci"];
      const keys = list
        .filter((m) => !m.installed && preferred.includes(m.key))
        .map((m) => m.key);
      const finalKeys = keys.length
        ? keys
        : list.filter((m) => !m.installed).slice(0, 3).map((m) => m.key);
      if (!finalKeys.length) {
        notify("Все подходящие моды оптимизации уже установлены", "info");
        return;
      }
      message = await call("installOptimization", finalKeys);
      break;
    }
    case "pickModVersion": {
      const itemName = store.items[Number(arg)];
      const meta = store.modMeta[itemName];
      if (!meta?.managed) return;
      const versions: any[] = await call("modVersions", {
        source: meta.managed.source,
        projectId: meta.managed.projectId,
      });
      modal.innerHTML = `<div class="stack">
        <h2>Версии «${esc(meta.modName || itemName)}»</h2>
        <p>Выберите версию мода для установки или отката:</p>
        ${
          versions.length
            ? `<div class="item-list" style="max-height:300px;overflow:auto">
                ${versions
                  .map((v) => {
                    const isCur = String(v.id) === String(meta.managed?.currentVersion);
                    return `<div class="item-row">
                      <div class="grow" style="min-width:0">
                        <strong>${esc(v.versionNumber)}</strong>
                        <span class="tag ${v.releaseType === "release" ? "is-ok" : ""}" style="margin-left:6px">${esc(v.releaseType)}</span><br>
                        <small style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(v.fileName)}</small>
                      </div>
                      ${
                        isCur
                          ? `<span class="tag is-accent">Установлена</span>`
                          : Button({
                              cmd: `switchModVer:${meta.managed?.source}:${meta.managed?.projectId}:${v.id}`,
                              label: "Выбрать",
                              variant: "primary",
                            })
                      }
                    </div>`;
                  })
                  .join("")}
              </div>`
            : `<div class="empty">Совместимые версии для этой сборки не найдены.</div>`
        }
        <div class="split"><span></span>${Button({ cmd: "cancel", label: "Закрыть" })}</div>
      </div>`;
      modal.showModal();
      return;
    }
    case "switchModVer": {
      const [src, projId, verId] = arg.split(":");
      modal.close();
      message = await call("switchModVersion", {
        source: src,
        projectId: projId,
        versionId: verId,
      });
      break;
    }
    case "optPreset": {
      const list: any[] = await call("optimizationPreset");
      modal.innerHTML = `<div class="stack">
        <h2>Оптимизация FPS (Modrinth)</h2>
        <p>Показаны совместимые моды для текущей версии Minecraft и загрузчика.</p>
        ${
          list.length
            ? `<div class="item-list">${list
                .map(
                  (m) => `<label class="item-row" style="cursor:pointer">
                    <input type="checkbox" class="opt-pick" value="${esc(m.key)}" ${m.installed ? "disabled" : "checked"}>
                    <div class="grow"><strong>${esc(m.name)}</strong> <small>${esc(m.versionNumber)}</small><br><small>${esc(m.desc)}</small></div>
                    ${m.installed ? '<span class="tag is-ok">Установлен</span>' : ""}
                  </label>`,
                )
                .join("")}</div>`
            : '<div class="empty">Нет доступных оптимизационных модов для этой версии.</div>'
        }
        <small id="error" class="danger"></small>
        <div class="split">
          ${Button({ cmd: "cancel", label: "Отмена" })}
          ${list.some((m) => !m.installed) ? Button({ cmd: "installOpt", label: "Установить выбранные", ico: "Zap", variant: "primary" }) : ""}
        </div>
      </div>`;
      modal.showModal();
      return;
    }
    case "installOpt": {
      const keys = $$<HTMLInputElement>(".opt-pick:checked").map((el) => el.value);
      message = await call("installOptimization", keys);
      modal.close();
      break;
    }
    case "checkModUpdates": {
      const updates: any[] = await call("checkUpdates");
      if (!updates.length) {
        notify("Все управляемые моды актуальны", "success");
        return;
      }
      modal.innerHTML = `<div class="stack">
        <h2>Обновления модов (${updates.length})</h2>
        <p>Перед обновлением сохранится снимок для быстрого отката.</p>
        <div class="item-list">
          ${updates
            .map(
              (u, i) => `<label class="item-row" style="cursor:pointer">
                <input type="checkbox" class="upd-pick" value="${i}" checked>
                <div class="grow"><strong>${esc(u.currentFile)}</strong><br><small>→ ${esc(u.latestFile)} (${esc(u.latestVersion)})</small></div>
              </label>`,
            )
            .join("")}
        </div>
        <small id="error" class="danger"></small>
        <div class="split">
          ${Button({ cmd: "cancel", label: "Отмена" })}
          ${Button({ cmd: "applyModUpdates", label: "Обновить выбранные", ico: "RefreshCw", variant: "primary" })}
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
      message = await call(cmd, {
        dir: store.packTab,
        name: store.items[Number(arg)],
      });
      break;
    case "openWorld":
      await call("openWorld", arg);
      return;
    case "playWorld": {
      const pk = currentPack();
      const hasUser = !!(
        (pk?.accountId && store.state.users.some((u) => u.id === pk.accountId)) ||
        store.state.active
      );
      if (!hasUser) {
        store.page = "Users";
        break;
      }
      message = await call("play", { world: arg });
      break;
    }
    case "copyWorldSeed": {
      const seed = await call("worldSeed", arg);
      if (seed) {
        await navigator.clipboard?.writeText(String(seed));
        notify(`Ключ мира скопирован: ${seed}`, "success");
      }
      return;
    }
    case "deleteWorld":
      message = await call("deleteWorld", arg);
      break;
    case "play": {
      const pk = currentPack();
      const hasUser = !!(
        (pk?.accountId && store.state.users.some((u) => u.id === pk.accountId)) ||
        store.state.active
      );
      if (!hasUser) {
        store.page = "Users";
        break;
      }
      message = await call("play");
      break;
    }
    case "offline":
      message = await call("offline", val("nickname"));
      break;
    case "auth": {
      authWaiting = true;
      modal.innerHTML = `<div class="stack">
        <div class="row"><span class="tag is-accent">Авторизация</span></div>
        <h2>Вход через ${esc(arg)}</h2>
        <p>Открыта страница входа в браузере. Завершите вход или нажмите «Отменить вход», если вы закрыли браузер.</p>
        <div class="bar indeterminate"><span></span></div>
        <div class="split">
          <span></span>
          ${Button({ cmd: "cancelOp", label: "Отменить вход", ico: "X", extraClass: "is-danger" })}
        </div>
      </div>`;
      modal.showModal();
      try {
        message = await call("auth", arg);
      } finally {
        authWaiting = false;
        if (modal.open) modal.close();
      }
      break;
    }
    case "account":
    case "forget":
      await call(cmd, store.state.users[Number(arg)].id);
      break;
    case "accent":
      await call("saveSettings", { color: arg });
      message = "Сохранено";
      break;
    case "setTheme":
      await call("saveSettings", { theme: arg });
      message = "Сохранено";
      break;
    case "setDensity":
      await call("saveSettings", { density: arg });
      message = "Сохранено";
      break;
    case "setFont":
      await call("saveSettings", { fontStyle: arg });
      message = "Сохранено";
      break;
    case "setMemoryMode":
      await call("saveSettings", { memoryMode: arg });
      message = "Сохранено";
      break;
    case "setHighPerfGpu":
      message = await call("setHighPerfGpu");
      break;
    case "setCloseAction":
      await call("saveSettings", { closeAction: arg });
      message = "Сохранено";
      break;
    case "setLaunchAction":
      await call("saveSettings", { launchAction: arg });
      message = "Сохранено";
      break;
    case "setRamPreset":
      if (arg === "custom") {
        store.customRamOpen = true;
        break;
      }
      store.customRamOpen = false;
      await call("saveSettings", { defaultRam: Number(arg) || 0 });
      message = "Сохранено";
      break;
    case "reset":
      store.customRamOpen = false;
      await call("saveSettings", {
        theme: "night",
        color: "#9d7bff",
        adaptiveGlow: true,
        density: "default",
        fontStyle: "sans",
        motion: true,
        lowSpec: false,
        bgOpacity: 0.24,
        backupLimit: 10,
      });
      message = "Настройки сброшены";
      break;
    case "pickDefaultJava": {
      const path = await call("pickJava");
      if (path) message = await call("saveSettings", { defaultJava: path });
      break;
    }
    case "clearDefaultJava":
      message = await call("saveSettings", { defaultJava: "" });
      break;
    case "pickBackground":
    case "clearBackground":
      message = await call(cmd);
      break;
    case "storageInfo":
      store.storage = await call("storageInfo");
      break;
    case "cleanCache": {
      const res = await call("cleanCache");
      store.storage = await call("storageInfo");
      message = `Освобождено: ${fmtBytes(res.freedBytes)}`;
      break;
    }
    case "backupCleanup": {
      const prev = await call("backupCleanupPreview");
      if (!prev.toDelete.length) {
        notify("Удалять нечего (лимит не превышен)", "info");
        return;
      }
      message = await call("backupCleanupApply");
      if (modal.open) modal.close();
      break;
    }
    case "manualFile":
      message = await call("manualFile", store.packTab);
      break;
    case "clone":
      openCloneModal();
      return;
    case "saveToWardrobe": {
      const defaultName = `Скин ${(store.wardrobe?.length || 0) + 1}`;
      modal.innerHTML = `<div class="stack">
        <h2>Сохранить в Гардероб</h2>
        <p>Текущий скин из редактора добавится в ваш Гардероб для быстрого переключения.</p>
        ${Field("Название скина", `<input id="wardrobe-name" class="ui-input" maxlength="40" value="${esc(defaultName)}">`)}
        <div class="split">
          ${Button({ cmd: "cancel", label: "Отмена" })}
          ${Button({ cmd: "confirmSaveWardrobe", label: "Сохранить", ico: "Save", variant: "primary" })}
        </div>
      </div>`;
      modal.showModal();
      document.querySelector<HTMLInputElement>("#wardrobe-name")?.select();
      return;
    }
    case "confirmSaveWardrobe": {
      const c = document.querySelector<HTMLCanvasElement>("#paint") as any;
      const dataUrl = c?._exportMerged ? c._exportMerged() : c.toDataURL();
      const slim = c?._isSlim ? !!c._isSlim() : false;
      const skinName = val("wardrobe-name") || "Мой скин";
      modal.close();
      await call("wardrobeSaveCurrent", { name: skinName, dataUrl, slim });
      message = "Скин добавлен в Гардероб";
      break;
    }
    case "addToWardrobeModal": {
      modal.innerHTML = `<div class="stack">
        <h2>Добавить скин в Гардероб</h2>
        <p>Загрузите готовый PNG-файл (64×64) или скачайте скин игрока по его нику.</p>
        <div class="stack" style="gap:8px">
          ${Button({ cmd: "wardrobeAddFileBtn", label: "Выбрать PNG-файл с компьютера…", ico: "FolderOpen" })}
        </div>
        <div class="stack" style="gap:6px;padding-top:6px;border-top:1px solid var(--border)">
          <small>Или загрузить по нику игрока (Minecraft / Ely.by)</small>
          <div class="row" style="gap:6px">
            <input id="wardrobe-nick" class="ui-input grow" maxlength="16" placeholder="Например, Shadownighter">
            ${Button({ cmd: "wardrobeAddNickBtn", label: "Загрузить", ico: "Download", variant: "primary" })}
          </div>
        </div>
        <small id="error" class="danger"></small>
        <div class="split"><span></span>${Button({ cmd: "cancel", label: "Закрыть" })}</div>
      </div>`;
      modal.showModal();
      return;
    }
    case "wardrobeAddFileBtn":
      message = (await call("wardrobeAddFile")) || "";
      if (!message) return;
      modal.close();
      break;
    case "wardrobeAddNickBtn":
      message = await call("wardrobeAddByNick", { nick: val("wardrobe-nick") });
      modal.close();
      break;
    case "wearWardrobe":
      message = await call("wardrobeWear", { id: arg });
      break;
    case "editWardrobe": {
      const w = store.wardrobe.find((x) => x.id === arg);
      if (w) {
        loadSkinUrlInStudio(w.url);
        notify(`Скин «${w.name}» открыт в редакторе`, "info");
      }
      return;
    }
    case "delWardrobe":
      message = await call("wardrobeDelete", { id: arg });
      break;
    case "restoreList": {
      const saved: any[] = await call("restoreList");
      if (!saved.length) {
        notify("Нет резервных копий этой сборки", "info");
        return;
      }
      modal.innerHTML = `<div class="stack">
        <h2>Резервные копии миров (${saved.length})</h2>
        <p>Восстановление создаёт отдельную папку в saves — текущие миры останутся нетронутыми.</p>
        <div class="item-list" style="max-height:300px;overflow:auto">
          ${saved
            .map(
              (b) => `<div class="item-row">
                <div class="grow">
                  <strong>${esc(fmtDate(b.createdAt))}</strong> <span class="tag">${esc(b.reason)}</span><br>
                  <small>Миры: ${esc(b.worlds.join(", ") || "нет")} · ${fmtBytes(b.sizeBytes)}</small>
                </div>
                ${Button({ cmd: `restore:${b.id}`, label: "Восстановить", ico: "RotateCcw", variant: "primary" })}
                ${saved.length > 1 ? Button({ cmd: `delBackup:${b.id}`, ico: "Trash2", variant: "icon", extraClass: "is-danger", title: "Удалить снимок" }) : ""}
              </div>`,
            )
            .join("")}
        </div>
        <small class="danger" id="error"></small>
        <div class="split">
          ${Button({ cmd: "backupCleanup", label: "Применить лимит", ico: "Archive" })}
          ${Button({ cmd: "cancel", label: "Закрыть" })}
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
      message = await call("restore", arg);
      modal.close();
      break;
    case "skin": {
      const c = document.querySelector<HTMLCanvasElement>("#paint") as any;
      const dataUrl = c?._exportMerged ? c._exportMerged() : c.toDataURL();
      message = (await call("skin", dataUrl)) || "";
      if (message) notify(message, "success");
      return;
    }
    case "open":
      await call("open", arg || "");
      return;
    case "updateCheck":
    case "updateDownload": {
      const res = await call(cmd);
      await render();
      notify(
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
  if (message) notify(typeof message === "string" ? message : "Готово", "success");
}

function syncHomePlayButton() {
  if (store.page !== "House") return;
  const playBtn = document.querySelector<HTMLButtonElement>(
    '.home-hero .play-btn[data-cmd="play"]',
  );
  if (!playBtn) return;
  const span = playBtn.querySelector("span");
  const bar = playBtn.querySelector<HTMLElement>(".play-btn-bar");
  const isBusyLaunch =
    store.working &&
    ["install", "java", "loader", "launch", "auth", "playing"].includes(
      store.lastProgress.stage || "",
    );
  if (store.state?.playing) {
    if (span) span.textContent = "Игра запущена";
    playBtn.disabled = true;
    bar?.remove();
    return;
  }
  playBtn.disabled = isBusyLaunch;
  if (store.lastProgress.text) {
    if (span) span.textContent = store.lastProgress.text;
    if (typeof store.lastProgress.percent === "number") {
      const pct = Math.max(0, Math.min(100, store.lastProgress.percent));
      const targetBar =
        bar ||
        (() => {
          const el = document.createElement("span");
          el.className = "play-btn-bar";
          playBtn.appendChild(el);
          return el;
        })();
      targetBar.style.width = `${pct}%`;
    } else {
      bar?.remove();
    }
    return;
  }
  if (span) span.textContent = "Играть";
  bar?.remove();
}

// События от главного процесса
api.progress((payload: ProgressPayload | string) => {
  store.lastProgress = typeof payload === "string" ? { text: payload } : payload;
  renderTitlebar();
  renderPopover();
  renderDownloadDock();
  syncHomePlayButton();
});

const notifiedQueueIds = new Set<string>();

api.queue((itemsList: QueueItem[]) => {
  store.queue = itemsList || [];
  for (const q of store.queue) {
    if (q.status === "done" && q.message && !notifiedQueueIds.has(q.id)) {
      notifiedQueueIds.add(q.id);
      notify(q.message, "success");
    }
  }
  renderTitlebar();
  renderPopover();
  renderDownloadDock();
  if (
    store.queue.length &&
    store.queue.every((x) => x.status === "done" || x.status === "error")
  ) {
    void render();
  }
});

api.onWindowState?.(({ maximized }: { maximized: boolean }) => {
  store.maximized = maximized;
});

api.onPlayingState?.(({ playing }: { playing: boolean }) => {
  if (store.state) store.state.playing = playing;
  renderTitlebar();
  renderSidebar();
  syncHomePlayButton();
});

api.onNavigate?.((page: RouteId) => {
  if (store.working) return;
  store.page = page;
  void run(render);
});

api.onConsoleLine?.((entry: ConsoleEntry) => {
  store.consoleLines.push(entry);
  if (store.consoleLines.length > 1000) {
    store.consoleLines = store.consoleLines.slice(-1000);
  }
  if (store.consoleOpen) renderConsoleDrawer();
  else renderSidebar();
});

api.onSkinsUpdated?.(() => {
  if (!store.working) void run(render);
});

// Автоскрытие сломанных внешних иконок на фоллбэк без inline onerror (строгий CSP)
document.addEventListener(
  "error",
  (e) => {
    const el = e.target as HTMLElement;
    if (el?.tagName === "IMG" && el.classList.contains("fallback-img")) {
      el.style.display = "none";
    }
  },
  true,
);

modal.addEventListener("cancel", () => {
  if (authWaiting) void api.cancel();
});

modal.addEventListener("close", () => {
  if (authWaiting) void api.cancel();
  if (!modal.open) modal.replaceChildren();
});

document.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const winAct = target.closest<HTMLElement>("[data-win]")?.dataset.win;
  if (winAct) {
    void api.winControl(winAct);
    return;
  }
  if (!target.closest(".menu-anchor")) {
    document.querySelectorAll<HTMLElement>(".menu-drop").forEach((m) => {
      m.hidden = true;
    });
  }
  if (!target.closest("#ctx-menu")) hideContextMenu(ctxMenu);
  if (
    store.popoverOpen &&
    !target.closest("#popover-layer") &&
    !target.closest("[data-cmd='togglePopover']")
  ) {
    store.popoverOpen = false;
    renderPopover();
  }
  if (
    store.accountPopoverOpen &&
    !target.closest("#account-popover") &&
    !target.closest("[data-cmd='toggleAccountPopover']")
  ) {
    store.accountPopoverOpen = false;
    renderAccountPopover();
  }
  if (store.cmdOpen && target === cmdPalette) {
    store.cmdOpen = false;
    renderCommandPalette();
    return;
  }
  const cmdId = target.closest<HTMLElement>("[data-cmd]")?.dataset.cmd;
  if (!cmdId) return;
  const [cName, ...cRest] = cmdId.split(":");
  const cArg = cRest.join(":");

  if (cmdId === "cancelOp") {
    if (authWaiting && modal.open) modal.close();
    notify("Отмена загрузки…", "info");
    void api.cancel().then(() => {
      if (!store.queue.some((x) => x.status === "running")) {
        store.lastProgress = { text: "" };
      }
      renderTitlebar();
      renderPopover();
      renderDownloadDock();
      syncHomePlayButton();
    });
    return;
  }
  if (cName === "removeQueueItem") {
    void call("removeQueueItem", cArg).then((m) => {
      if (m) notify(String(m), "info");
    });
    return;
  }
  if (cmdId === "clearQueue") {
    void call("clearQueue").then(() => renderPopover());
    return;
  }
  if (cName === "retryQueue") {
    void call("retryQueue", cArg).then((m) => {
      if (m) notify(String(m), "success");
    });
    return;
  }
  if (cmdId === "togglePopover") {
    store.accountPopoverOpen = false;
    renderAccountPopover();
    store.popoverOpen = !store.popoverOpen;
    renderPopover();
    return;
  }
  if (cmdId === "toggleAccountPopover") {
    store.popoverOpen = false;
    renderPopover();
    store.accountPopoverOpen = !store.accountPopoverOpen;
    renderAccountPopover();
    return;
  }
  if (cmdId === "toggleConsole" || cmdId === "closeConsole") {
    store.consoleOpen = cmdId === "toggleConsole" ? !store.consoleOpen : false;
    if (store.consoleOpen && !store.consoleLines.length) {
      void api.call("consoleBuffer").then((res: any) => {
        if (Array.isArray(res?.value) && !store.consoleLines.length) {
          store.consoleLines = res.value;
        }
        renderConsoleDrawer();
      });
    } else {
      renderConsoleDrawer();
    }
    renderSidebar();
    return;
  }
  if (cName === "consoleFilter") {
    store.consoleFilter = cArg as typeof store.consoleFilter;
    renderConsoleDrawer();
    return;
  }
  if (cmdId === "clearConsole") {
    store.consoleLines = [];
    void api.call("clearConsole");
    renderConsoleDrawer();
    renderSidebar();
    return;
  }
  if (cmdId === "copyConsole") {
    const txt = store.consoleLines.map((l) => `[${l.time}] ${l.text}`).join("\n");
    if (txt) {
      void navigator.clipboard?.writeText(txt);
      notify("Лог консоли скопирован", "success");
    } else {
      notify("Консоль пока пуста", "info");
    }
    return;
  }
  if (cmdId === "copyCrashReport") {
    void call("copyCrashReport").then((m) => notify(m, "success"));
    return;
  }
  if (cName === "openShot" || cName === "openOverviewShot") {
    store.lightboxIndex = Number(cArg) || 0;
    renderLightbox();
    return;
  }
  if (cmdId === "closeLightbox") {
    store.lightboxIndex = -1;
    renderLightbox();
    return;
  }
  if (cName === "stepLightbox") {
    const list = getLightboxList();
    const nextIdx = store.lightboxIndex + Number(cArg || 0);
    if (nextIdx >= 0 && nextIdx < list.length) {
      store.lightboxIndex = nextIdx;
      renderLightbox();
    }
    return;
  }
  if (cmdId === "openCmd") {
    store.cmdOpen = true;
    renderCommandPalette();
    return;
  }
  if (cmdId === "cancel") {
    if (authWaiting) void api.cancel();
    modal.close();
    return;
  }
  void run(() => act(cmdId));
});

// Контекстное меню ПКМ по карточкам сборок
document.addEventListener("contextmenu", (e) => {
  const card = (e.target as HTMLElement).closest<HTMLElement>("[data-pack-id]");
  if (!card) return;
  e.preventDefault();
  const id = card.dataset.packId!;
  showContextMenu(ctxMenu, e.clientX, e.clientY, [
    { label: "Запустить", cmd: `quickPlay:${id}`, ico: "Play" },
    { label: "Открыть в сборках", cmd: `choose:${id}`, ico: "Boxes" },
    { label: "Настроить", cmd: `editPack:${id}`, ico: "SlidersHorizontal" },
    { type: "sep" },
    { label: "Копия сборки", cmd: `clonePack:${id}`, ico: "Copy" },
    { label: "Экспорт сборки…", cmd: `exportPack:${id}`, ico: "ArrowUpFromLine" },
    { label: "Папка сборки", cmd: `openPackDir:${id}`, ico: "FolderOpen" },
    { label: "Логи", cmd: `openPackLogs:${id}`, ico: "FileText" },
    { type: "sep" },
    { label: "Удалить", cmd: `deletePackById:${id}`, ico: "Trash2", danger: true },
  ]);
});

document.addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === "choose" || t.id === "hero-choose")
    void run(() => act("choose:" + t.value));
  if (t.id === "shot-filter") {
    store.screenshotFilter = t.value;
    void run(() => act("refreshShots"));
  }
  if (t.id === "source" || t.id === "sort") void run(() => act(t.id));
  if (t.id === "compat-only-toggle") {
    store.filter.compatibleOnly = t.checked;
    store.filter.page = 0;
    void run(async () => {
      store.results = await call("search", store.filter);
      store.searched = true;
      await render();
    });
  }
  if (t.id === "set-color-hex" && /^#[\da-f]{6}$/i.test(t.value.trim())) {
    const c = t.value.trim().toLowerCase();
    const picker = document.querySelector<HTMLInputElement>("#set-color");
    if (picker) picker.value = c;
    void run(() => saveAutoSettings(true));
  }
  if (t.classList.contains("auto-setting") || t.dataset.change === "auto-setting") {
    void run(() => saveAutoSettings(true));
  }
});

// Глобальный Drag & Drop по всему окну (.mrpack / .shdwn / .zip / .jar / .png)
let globalDragDepth = 0;

function showGlobalDropHint(show: boolean) {
  dropOverlay.hidden = !show;
  if (!show) {
    dropOverlay.replaceChildren();
    document.querySelector(".drop-card")?.classList.remove("is-dragover");
    return;
  }
  const onPackDetail =
    store.page === "Boxes" && store.packView === "detail" && !!currentPack();
  const text =
    store.page === "Shirt"
      ? "Отпустите PNG-скин, чтобы добавить его в Гардероб и открыть в редакторе"
      : onPackDetail && store.packTab !== "worlds"
        ? `Отпустите файлы (${store.packTab === "mods" ? ".jar" : ".zip"}) или архив сборки (.mrpack / .shdwn)`
        : "Отпустите архив сборки (.mrpack, .zip, .shdwn) для импорта";
  dropOverlay.innerHTML = `<div class="drop-overlay-box">
    ${icon("Download", 28)}
    <strong>Перетащите файл сюда</strong>
    <small>${esc(text)}</small>
  </div>`;
  document.querySelector(".drop-card")?.classList.add("is-dragover");
}

window.addEventListener("dragenter", (e) => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  e.preventDefault();
  globalDragDepth++;
  showGlobalDropHint(true);
});

window.addEventListener("dragover", (e) => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
});

window.addEventListener("dragleave", () => {
  if (globalDragDepth <= 0) return;
  globalDragDepth--;
  if (globalDragDepth === 0) showGlobalDropHint(false);
});

window.addEventListener("drop", (e) => {
  if (!e.dataTransfer?.files?.length) return;
  e.preventDefault();
  globalDragDepth = 0;
  showGlobalDropHint(false);

  const dropped = [...e.dataTransfer.files]
    .map((f) => api.getFilePath?.(f) || "")
    .filter(Boolean);
  if (!dropped.length) return;

  const firstLower = dropped[0].toLowerCase();
  // 1) Скины на странице Скины
  if (store.page === "Shirt" && dropped.some((p) => p.toLowerCase().endsWith(".png"))) {
    const pngs = dropped.filter((p) => p.toLowerCase().endsWith(".png"));
    void run(async () => {
      const msg = await call("wardrobeAddFile", { paths: pngs });
      await render();
      const latest = store.wardrobe?.[0];
      if (latest) loadSkinUrlInStudio(latest.url);
      if (msg) notify(String(msg), "success");
    });
    return;
  }

  // 2) Импорт архива сборки (.mrpack / .shdwn, или .zip если не во вкладке ресурспаков/шейдеров)
  const onPackZipTab =
    store.page === "Boxes" &&
    store.packView === "detail" &&
    (store.packTab === "resourcepacks" || store.packTab === "shaderpacks");
  if (
    firstLower.endsWith(".mrpack") ||
    firstLower.endsWith(".shdwn") ||
    (firstLower.endsWith(".zip") && !onPackZipTab)
  ) {
    void run(async () => {
      const info = await call("inspectArchivePath", { path: dropped[0] });
      if (info) openArchivePreviewModal(info);
    });
    return;
  }

  // 3) Файлы в текущую сборку (.jar / .zip)
  if (currentPack() && store.page === "Boxes" && store.packView === "detail") {
    const targetDir = firstLower.endsWith(".jar")
      ? "mods"
      : store.packTab === "shaderpacks"
        ? "shaderpacks"
        : "resourcepacks";
    void run(async () => {
      const msg = await call("dropFiles", { dir: targetDir, paths: dropped });
      await render();
      if (msg) notify(String(msg), "success");
    });
  } else {
    notify("Откройте сборку или перетащите файл .mrpack / .shdwn", "info");
  }
});

document.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === "set-ram") {
    const lbl = document.querySelector("#ram-label");
    const v = Number(t.value);
    if (lbl) lbl.textContent = v ? `${v} МБ` : "Авто";
  }
  if (t.id === "pack-search") {
    store.packSearch = t.value;
    void render().then(() => {
      const el = document.querySelector<HTMLInputElement>("#pack-search");
      if (el) {
        el.focus();
        el.setSelectionRange(store.packSearch.length, store.packSearch.length);
      }
    });
  }
  if (t.id === "cmd-input") {
    renderCommandPalette(t.value);
  }
  if (t.id === "console-filter") {
    store.consoleQuery = t.value;
    renderConsoleDrawer();
    const el = document.querySelector<HTMLInputElement>("#console-filter");
    if (el) {
      el.focus();
      el.setSelectionRange(store.consoleQuery.length, store.consoleQuery.length);
    }
  }
  if (t.id === "file-filter") {
    store.fileQuery = t.value;
    void render().then(() => {
      const el = document.querySelector<HTMLInputElement>("#file-filter");
      if (el) {
        el.focus();
        el.setSelectionRange(store.fileQuery.length, store.fileQuery.length);
      }
    });
  }
});

document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    store.cmdOpen = !store.cmdOpen;
    renderCommandPalette();
    return;
  }
  if (store.lightboxIndex >= 0) {
    if (e.key === "Escape") {
      store.lightboxIndex = -1;
      renderLightbox();
      return;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const list = getLightboxList();
      const nextIdx = store.lightboxIndex + (e.key === "ArrowLeft" ? -1 : 1);
      if (nextIdx >= 0 && nextIdx < list.length) {
        store.lightboxIndex = nextIdx;
        renderLightbox();
      }
      return;
    }
  }
  if (e.key === "Escape") {
    if (store.cmdOpen) {
      store.cmdOpen = false;
      renderCommandPalette();
      return;
    }
    if (store.accountPopoverOpen) {
      store.accountPopoverOpen = false;
      renderAccountPopover();
      return;
    }
    if (!ctxMenu.hidden) {
      hideContextMenu(ctxMenu);
      return;
    }
    if (!modal.open && store.page === "Boxes" && store.packView === "detail") {
      store.packView = "grid";
      void render();
      return;
    }
  }
  if (e.key === "Enter") {
    const id = (e.target as HTMLElement).id;
    if (id === "cmd-input") {
      const first = cmdPalette.querySelector<HTMLElement>("[data-cmd]");
      if (first) void run(() => act(first.dataset.cmd!));
      return;
    }
    if (["query", "nickname", "name"].includes(id)) {
      void run(() =>
        act(id === "query" ? "search" : id === "name" ? "savePack" : "offline"),
      );
    }
  }
  if (e.altKey && /^[1-7]$/.test(e.key)) {
    const route = ROUTES[Number(e.key) - 1];
    if (route) {
      e.preventDefault();
      void run(() => act("nav:" + route.id));
    }
  }
});

window.addEventListener("online", () => {
  store.online = true;
  void render();
});

window.addEventListener("offline", () => {
  store.online = false;
  void render();
});

initCursorSpotlight();
void run(render);

}
