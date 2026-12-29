import { chooseFeatures, titleKey } from "./ui/featured";
import { version as appVersion } from "../package.json";
import { canonical, idOf, sources, providers, labels, mergeVersions, rememberPairs } from "./ui/catalog-sources";
import { packSelectionBar } from "./ui/pages/packs";
import { actions, defaults as keyDefaults, bindings, combination, searchTerms } from "./shortcuts";
import { getCompatibilityReason, type CatalogCheck, type CatalogEvidence } from "./catalog-compatibility";
import { humanizeError } from "./messages";
import type { ExternalCopyOptions, ExternalInstance } from "./launchers";
import "./style.css";
import "./ui/shdwncraft.css";
import "./ui/scenes.css";
import { initCoverPreview, coverBinding, matchesCover } from "./ui/cover-preview";
import { animateScene, cancelScenes, captureIcon, flyIcon, syncMist, syncVisualBudget, mayAnimate } from "./ui/scenes";
import { defaults, loaders, normalizePackIconColor, ramLimit, type Pack } from "./settings";
import { matchPreset } from "./ui/palette";
import { applyAccent, resolveAccent } from "./ui/accent";
import {
  minecraftVersion, readVersionFilters, versionFilterDefaults, versionFilterKeys,
  type MinecraftVersion, type VersionChannel,
} from "./minecraft-versions";
import { icon } from "./ui/icons";
import { ROUTES, routeById, type RouteId } from "./ui/routes";
import {
  Button,
  Field,
  LOADER_ICONS,
  Segmented,
  Tabs,
  esc,
  fmtBytes,
  fmtDate,
  fmtDuration,
  AvatarHead,
  hideContextMenu,
  packIconImageUrl,
  showContextMenu,
  type MenuEntry,
} from "./ui/components";
import {
  api,
  currentPack,
  currentUser,
  loaderLabels,
  loaderLabel,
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
  applyAdaptiveGlow, extractDominantColor,
  initCursorSpotlight,
  syncSidebarPill,
  syncTabPills,
} from "./ui/motion";
import { createCustomSelect, installCustomSelects, setCustomSelectDisabled, type CustomSelectOption } from "./ui/select";
import { homePlayState, mountPalette, renderHome } from "./ui/pages/home";
import { hydrateHead3D } from "./ui/head3d";
import { withButtonLoading, type ButtonLoadingOptions } from "./ui/loading";
import {
  renderPacks, syncPackPlayButtons, gridOptions, packVersionChannels, renderPackVersionChannels,
  renderPackVersionFilter, renderPackVersionSelect,
} from "./ui/pages/packs";
import { description, remoteImageUrl } from "./ui/description";
import { catalogPauseButton, renderCatalog, renderCatalogHero, renderCatalogResults } from "./ui/pages/catalog";
import {
  PackIcon, defaultPackAccent, emblems, packAccentRgb, packAccentStyle, packArtIcon,
  packSelectIcon, packOption, packSelect, samplePackAccent, updateSampledPackAccents,
} from "./ui/pack-icons";
import {
  disposeSkinViewer,
  loadSkinUrlInStudio,
  mountSkinStudio,
  renderWardrobeListHtml,
  renderSkins,
} from "./ui/pages/skins";
import { renderScreenshots } from "./ui/pages/screenshots";
import { renderAccounts } from "./ui/pages/accounts";
import { renderSettings, renderUpdatePanel } from "./ui/pages/settings";
import type { UpdateState } from "./main";
import type { TraySyncPayload } from "./preload";

const tooltip = document.querySelector<HTMLElement>("#ui-tooltip")!;

function installTooltips() {
  const selector = "[title], [data-tooltip]";
  const generatedLabels = new WeakSet<Element>();
  let anchor: Element | null = null;
  let timer: number | undefined;

  function moveTitle(el: Element) {
    const title = el.getAttribute("title");
    if (title === null) return;
    el.setAttribute("data-tooltip", title);
    el.removeAttribute("title");
    if (generatedLabels.has(el) ||
        (el.matches("iframe, button, a[href], [role='button']") &&
         !el.hasAttribute("aria-label") && !el.hasAttribute("aria-labelledby") &&
         !el.textContent?.trim() && !el.querySelector("img[alt]:not([alt=''])"))) {
      el.setAttribute("aria-label", title);
      generatedLabels.add(el);
    }
  }

  function findAnchor(target: EventTarget | null) {
    return target instanceof Element ? target.closest(selector) : null;
  }

  function setDescription(el: Element, show: boolean) {
    const ids = (el.getAttribute("aria-describedby") ?? "").split(/\s+/)
      .filter(id => id && id !== tooltip.id);
    if (show) ids.push(tooltip.id);
    if (ids.length) el.setAttribute("aria-describedby", ids.join(" "));
    else el.removeAttribute("aria-describedby");
  }

  function hide() {
    window.clearTimeout(timer);
    timer = undefined;
    if (!anchor) return;
    tooltip.setAttribute("aria-hidden", "true");
    tooltip.hidePopover();
    setDescription(anchor, false);
    anchor = null;
  }

  function show(el: Element) {
    const label = el.getAttribute("data-tooltip")?.trim();
    const rect = el.getBoundingClientRect();
    if (!el.isConnected || !label || !el.getClientRects().length) return hide();

    tooltip.textContent = label;
    tooltip.showPopover();
    const edge = 8;
    const gap = 8;
    const { offsetWidth: width, offsetHeight: height } = tooltip;
    const left = rect.left + (rect.width - width) / 2;
    const above = rect.top - gap - height;
    const top = above >= edge ? above : rect.bottom + gap;
    tooltip.style.left = Math.max(edge, Math.min(left, innerWidth - width - edge)) + "px";
    tooltip.style.top = Math.max(edge, Math.min(top, innerHeight - height - edge)) + "px";
    tooltip.setAttribute("aria-hidden", "false");
    setDescription(el, true);
  }

  function schedule(el: Element | null) {
    if (el === anchor) return;
    hide();
    if (!el) return;
    moveTitle(el);
    if (!el.getAttribute("data-tooltip")?.trim()) return;
    anchor = el;
    timer = window.setTimeout(() => {
      timer = undefined;
      show(el);
    }, 300);
  }

  function scan(el: Element) {
    moveTitle(el);
    el.querySelectorAll("[title]").forEach(moveTitle);
  }

  // Убираем системные подсказки и у элементов, которые добавляются после рендера.
  new MutationObserver(records => {
    let dialogChanged = false;
    for (const record of records) {
      if (record.type === "attributes") {
        if (record.attributeName === "title") moveTitle(record.target as Element);
        else if (record.target instanceof HTMLDialogElement) dialogChanged = true;
      } else {
        for (const node of record.addedNodes) {
          if (node instanceof Element && node !== tooltip) scan(node);
        }
      }
    }

    if (!anchor) return;
    if (dialogChanged || !anchor.isConnected || !anchor.getClientRects().length) hide();
    else if (timer === undefined &&
             anchor.getAttribute("data-tooltip")?.trim() !== tooltip.textContent) show(anchor);
  }).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["title", "data-tooltip", "open", "hidden"],
  });
  scan(document.body);

  document.addEventListener("pointerover", e => {
    if (e.pointerType !== "touch") schedule(findAnchor(e.target));
  }, true);
  document.addEventListener("pointerout", e => {
    if (e.pointerType !== "touch" && findAnchor(e.target) === anchor &&
        findAnchor(e.relatedTarget) !== anchor) hide();
  }, true);
  document.addEventListener("focusin", e => {
    if (e.target instanceof Element && e.target.matches(":focus-visible")) {
      schedule(findAnchor(e.target));
    }
  }, true);
  document.addEventListener("focusout", e => {
    if (findAnchor(e.relatedTarget) !== anchor) hide();
  }, true);
  document.addEventListener("pointerdown", hide, true);
  document.addEventListener("scroll", hide, true);
  document.addEventListener("keydown", e => { if (e.key === "Escape") hide(); }, true);
  window.addEventListener("blur", hide);
  window.addEventListener("resize", hide);
  window.addEventListener("pagehide", hide);
}

installTooltips();

// Отдельный сверхлёгкий режим для кастомного тёмного меню системного трея
if (location.hash === "#tray") {
  const trayRoot = document.createElement("div");
  trayRoot.className = "tray-popup";
  document.body.replaceChildren(trayRoot, tooltip);
  let previousLayout = "";
  let trayPalette = "";
  const renderTrayMenu = (info: TraySyncPayload & {
    updateReady?: boolean; percent?: number; cancellable?: boolean; playingPackId?: string;
  }) => {
    const { percent, statusText, ...layout } = info;
    const key = JSON.stringify(layout);
    function updateHeader() {
      const badge = document.querySelector<HTMLElement>(".tray-badge")!;
      badge.title = badge.textContent = statusText;
      const bar = document.querySelector<HTMLElement>(".tray-progress");
      if (bar) {
        bar.classList.toggle("is-unknown", percent == null);
        bar.style.width = percent == null ? "32%" : percent + "%";
      }
    }
    if (key === previousLayout) return updateHeader();
    previousLayout = key;
    document.documentElement.dataset.theme = info.theme || "night";
    document.body.classList.toggle("still", !!info.still);
    const palette = JSON.stringify([info.color, info.accentEnd, info.accentSkin]);
    if (palette !== trayPalette) {
      trayPalette = palette;
      applyAccent(info.color, info.accentEnd);
      if (info.accentSkin) void extractDominantColor(info.accentSkin).then(tone => {
        if (tone && palette === trayPalette) applyAccent(tone);
      });
    }
    if (info.glowColor) {
      document.documentElement.style.setProperty("--glow-a", info.glowColor);
    }

    const statusClass = "is-" + info.status;
    const packsHtml = info.packs.length
      ? `<div class="tray-label">Быстрый запуск</div>
         ${info.packs
           .map(
             (p) => p.id === info.playingPackId
               ? `<button type="button" class="tray-item tray-running" data-tray="nav:Console" title="${esc(p.name)} · Открыть консоль">
                    ${packSelectIcon(p, 24)}<span class="tray-item-name">${esc(p.name)}</span>
                    <small class="tray-item-meta">${esc(p.mc)}</small><strong>Консоль</strong>
                  </button>`
               : `<button type="button" class="tray-item ${p.current ? "is-current" : ""}" data-tray="play:${esc(p.id)}" ${info.canPlay ? "" : "disabled"} title="${esc(p.name)} · ${esc(p.mc)}">
               ${packSelectIcon(p, 24)}
               <span class="tray-item-name">${esc(p.name)}</span>
               <small class="tray-item-meta">${esc(p.mc)}</small>
               ${icon("Play", 13, "tray-play")}
             </button>`,
           )
           .join("")}`
      : "";

    const updateBanner = info.updateVersion
      ? `<button type="button" class="tray-update-banner" data-tray="nav:Settings:updates">
           ${icon("Sparkles", 14)}
           <span>${info.updateReady ? "Установить обновление" : "Доступно обновление"} v${esc(info.updateVersion)}</span>
         </button>`
      : "";

    const userPill = info.user
      ? `<span class="tray-user-pill" title="${esc(info.user.name)} (${esc(info.user.kind)})">
           ${info.user.headUrl ? `<img src="${esc(info.user.headUrl)}" alt="">` : AvatarHead(info.user, 18)}
         </span>`
      : "";

    trayRoot.innerHTML = `
      <div class="tray-head">
        <img src="./mark.png" alt="">
        <div class="tray-head-info">
          <span class="tray-title">ShdwnCraft</span>
          <small class="tray-ver">v${esc(info.version || appVersion)}</small>
        </div>
        ${userPill}
        <span class="tray-badge ${statusClass}"></span>
        ${info.status === "busy" ? '<i class="tray-progress"></i>' : ""}
      </div>
      ${updateBanner}
      <div class="tray-scroll" id="tray-scroll">
        <button type="button" class="tray-item" data-tray="open">${icon("House", 16)}<span class="tray-item-name">Открыть ShdwnCraft</span>${icon("ChevronRight", 16)}</button>
        ${info.cancellable ? `<button type="button" class="tray-item is-warn" data-tray="cancel">${icon("X", 15)}<span class="tray-item-name">Отменить операцию</span></button>` : ""}
        ${packsHtml}
        <div class="tray-sep"></div>
        <button type="button" class="tray-item" data-tray="nav:Camera">${icon("Camera", 15)}<span class="tray-item-name">Скриншоты</span></button>
        <button type="button" class="tray-item" data-tray="nav:Boxes">${icon("Boxes", 15)}<span class="tray-item-name">Мои сборки</span></button>
        <button type="button" class="tray-item" data-tray="nav:Compass">${icon("Compass", 15)}<span class="tray-item-name">Каталог</span></button>
        <button type="button" class="tray-item" data-tray="nav:Settings">${icon("Settings", 15)}<span class="tray-item-name">Настройки</span></button>
      </div>
      <div class="tray-foot">
        <button type="button" class="tray-item is-danger" data-tray="quit">${icon("Power", 15)}<span class="tray-item-name">Выход</span></button>
      </div>`;
    updateHeader();
  };

  document.body.className = "tray-mode";
  renderTrayMenu({
    theme: "night",
    color: defaults.color,
    glowColor: defaults.color,
    version: appVersion,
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
let activeDeviceAuth: { code: string; url: string } | null = null;

const CMD_LOADING: Record<string, ButtonLoadingOptions> = {
  // Аккаунты
  refreshSkins: { tooltip: "Обновление скинов…", spinIcon: true },
  offline: { text: "Создание…" },
  auth: { text: "Ожидаем вход…" },
  account: { text: "Выбор…" },
  forget: {},
  // Каталог
  search: { text: "Поиск…" },
  cat: {},
  type: {},
  source: {},
  sort: {},
  prev: {},
  next: {},
  install: { text: "Установка…" },
  featInstall: { text: "Установка…" },
  detailInstall: { text: "Установка…" },
  batchInstall: { text: "Установка…" },
  info: { text: "Загрузка…" },
  enqueue: { text: "Установка…" },
  moreChanges: { text: "Загрузка…" },
  batchOpen: { text: "Проверка…" },
  openSite: {},
  fetchLoaders: { text: "Подбор…" },
  pickModalIconFile: { text: "Выбор…" },
  pickModVersion: { text: "Загрузка…" },
  switchModVer: { text: "Замена…" },
  optPreset: { text: "Подбор…" },
  installOpt: { text: "Установка…" },
  updateMods: { text: "Обновление…" },
  restoreList: { text: "Загрузка…" },
  restore: { text: "Восстановление…" },
  delBackup: { text: "Удаление…" },
  copyPrefsNow: { text: "Копирование…" },
  createShortcut: {},
  exportPack: {},
  pickPackCover: { text: "Выбор…" },
  clearPackCover: {},
  pickJava: { text: "Выбор…" },
  deleteWorld: {},
  copyWorldSeed: {},
  backupCleanup: { text: "Проверка…" },
  projInfo: { text: "Загрузка…" },
  inspectImport: { text: "Проверка…" },
  pickExternalLauncherDir: { text: "Поиск…" },
  export: { text: "Экспорт…" },
  openWorld: {},
  toggle: {},
  trash: {},
  accent: {},
  setTheme: {},
  setScale: {},
  setDensity: {},
  setFont: {},
  setMemoryMode: {},
  setCloseAction: {},
  setLaunchAction: {},
  setRamPreset: {},
  reset: {},
  updateInstall: { text: "Установка…" },

  featInfo: { text: "Загрузка…" },
  // Мои сборки
  new: { text: "Загрузка…" },
  edit: { text: "Загрузка…" },
  editPack: { text: "Загрузка…" },
  savePack: { text: "Сохранение…" },
  openImport: { text: "Загрузка…" },
  import: { text: "Импорт…" },
  confirmImport: { text: "Импорт…" },
  manualFile: { text: "Проверка…" },
  deletePack: { text: "Удаление…" },
  deletePackById: { text: "Удаление…" },
  clone: { text: "Копирование…" },
  clonePack: { text: "Копирование…" },
  doClone: { text: "Копирование…" },
  open: {},
  openPackDir: {},
  openPackLogs: {},
  checkModUpdates: { text: "Проверка…" },
  applyModUpdates: { text: "Обновление…" },
  rollbackMods: { text: "Откат…" },
  quickOptFps: { text: "Подбор…" },
  // Скины
  saveToWardrobe: {},
  confirmSaveWardrobe: { text: "Сохранение…" },
  wardrobeAddFileBtn: { text: "Загрузка…" },
  wardrobeAddNickBtn: { text: "Загрузка…" },
  gameSkinAction: { text:"Подготовка…" },
  wearWardrobe: { text: "Применение…" },
  delWardrobe: {},
  skin: { text: "Экспорт…" },
  // Настройки
  pickDefaultJava: { text: "Выбор…" },
  clearDefaultJava: { text: "Сброс…" },
  pickDataDir: { text: "Выбор…" },
  resetDataDir: { text: "Сброс…" },
  capturePlayerDefaults: { text: "Сохранение…" },
  setHighPerfGpu: { text: "Применение…" },
  storageInfo: { text: "Проверка…" },
  cleanCache: { text: "Очистка…" },
  updateCheck: { text: "Проверяем…" },
  updateDownload: { text: "Загрузка…" },
  pickBackground: { text: "Выбор…" },
  clearBackground: { text: "Сброс…" },
  // Главная и Скриншоты
  quickPlay: { text: "Запуск…" },
  playWorld: { text: "Запуск…" },
  refreshShots: { text: "Обновление…", spinIcon: true },
  copyShot: {},
  setShotCover: {},
  revealShot: {},
  deleteShot: {},
};

let catalogRequestId = 0;
let catalogLoading = false;
let catalogError = "";
let featuredKey = "";
let featureRequest = 0;
let featuredRows: any[] = [];
let featuredPaused = localStorage.getItem("featured-pause") === "1";
let hiddenFeatures: string[] = [];
try {
  const saved = JSON.parse(localStorage.getItem("featured-hidden") || "[]");
  if (Array.isArray(saved)) hiddenFeatures = saved.filter(k=>typeof k==="string").slice(-100);
} catch { /* Пропускаем повреждённые настройки витрины. */ }
let stopFeature: (()=>void) | undefined;
let resumeFeature: (()=>void) | undefined;
let featuredLoading = false;
let featureDetailsPending = false;
let catalogNetwork = Promise.resolve();

function syncCatalogFavorites(animate?: string) {
  const favorites = new Set((store.state.favoriteProjects || []).map(canonical));
  for (const button of content.querySelectorAll<HTMLButtonElement>(".proj-heart")) {
    const key = button.dataset.cmd?.slice("favProj:".length) || "";
    const active = favorites.has(canonical(key));
    button.classList.toggle("is-fav", active);
    if (!active || key === animate) button.classList.toggle("heart-pop", active && key === animate);
    button.setAttribute("aria-pressed", String(active));
    button.dataset.tooltip = active ? "Убрать из избранного" : "В избранное";
  }
  const label = content.querySelector("[data-favorite-label]");
  if (label) label.textContent = favorites.size ? `Избранное (${favorites.size})` : "Избранное";
}

async function toggleProjectFavorite(key: string) {
  key = store.state.favoriteProjects?.find(id=>canonical(id) === canonical(key)) || key;
  const active = !store.state.favoriteProjects?.includes(key);
  const setFavorite = (enabled: boolean) => {
    const favorites = new Set(store.state.favoriteProjects || []);
    if (enabled) favorites.add(key);
    else favorites.delete(key);
    store.state.favoriteProjects = [...favorites];
  };
  setFavorite(active);
  syncCatalogFavorites(active ? key : undefined);
  try {
    await call("toggleFavoriteProject", key);
    setFavorite(active);
  } catch (error) {
    setFavorite(!active);
    syncCatalogFavorites();
    throw error;
  }
  if (store.filter.favoritesOnly) updateCatalogGrid();
}

function syncCatalogSelection() {
  const grid = content.querySelector("#catalog-grid");
  const dock = content.querySelector<HTMLElement>("#catalog-batch-dock");
  if (!grid?.isConnected || !dock?.isConnected) return;
  const count = store.catalogSelected.size;
  const active = count > 0 && store.filter.type !== "modpack";
  grid.classList.toggle("is-multi-select", active);
  grid.querySelectorAll<HTMLElement>("[data-project-key]").forEach(card => {
    const selected = store.catalogSelected.has(canonical(card.dataset.projectKey || ""));
    card.classList.toggle("is-selected", selected);
    card.querySelector(".project-select")?.setAttribute("aria-pressed", String(selected));
  });
  if (active) {
    const label = dock.querySelector("[data-selected-count]");
    if (label) label.textContent = `Выбрано: ${count}`;
    const open = dock.querySelector('[data-cmd="batchOpen"] span');
    if (open) open.textContent = `Открыть список (${count})`;
  }
  dock.inert = !active;
  dock.hidden = !active;
}

const selectionBar = document.createElement("div");
selectionBar.id = "pack-selection";
selectionBar.hidden = true;
document.body.append(selectionBar);
const marked = new Set<HTMLElement>();
let markAnchor: HTMLElement | undefined;
function resetSelection() {
  marked.forEach(el=>el.classList.remove("marked"));
  content.querySelectorAll("[data-unmarked]").forEach(row=>row.removeAttribute("data-unmarked"));
  marked.clear();
  markAnchor = undefined;
  selectionBar.hidden = true;
}
function selectLibraryRows(e:MouseEvent,target:Element) {
  const selector = ".pack-grid-card[data-pack-id],[data-mod-name]";
  const row = target.closest<HTMLElement>(selector);
  if (!row || target.closest("button,input,a,label") || !(e.ctrlKey || e.metaKey || e.shiftKey)) return false;
  e.preventDefault();
  if (e.shiftKey && markAnchor?.isConnected) {
    const rows = Array.from(content.querySelectorAll<HTMLElement>(selector));
    const start = rows.indexOf(markAnchor), end = rows.indexOf(row);
    rows.slice(Math.min(start,end), Math.max(start,end)+1).forEach(el=>marked.add(el));
  } else {
    if (marked.has(row)) marked.delete(row);
    else marked.add(row);
    markAnchor = row;
  }
  row.classList.toggle("marked",marked.has(row));
  marked.forEach(el=>el.classList.add("marked"));
  if (content.querySelector("[data-unmarked]")) {
    content.querySelectorAll(".pack-grid-card[data-pack-id],[data-mod-name]").forEach(el=>el.toggleAttribute("data-unmarked",!marked.has(el as HTMLElement)));
  }
  if (!marked.size) resetSelection();
  selectionBar.hidden = !marked.size;
  selectionBar.innerHTML = packSelectionBar(marked.size);
  return true;
}

let catalogAnchor: HTMLElement | undefined;
function clearCatalogSelection() {
  catalogAnchor = undefined;
  store.catalogSelected.clear();
  syncCatalogSelection();
}

function handleCatalogSelection(event: MouseEvent, target: Element) {
  const card = target.closest<HTMLElement>("#catalog-grid [data-project]");
  if (!card) return false;
  const indicator = target.closest(".project-select");
  if (!indicator && (target.closest("button, a, input, select, textarea, label, [role='button'], [data-cmd]") ||
      (!event.ctrlKey && !event.metaKey && !store.catalogSelected.size))) return false;

  if (event.shiftKey && catalogAnchor?.isConnected && catalogAnchor!==card) {
    const rows = Array.from(content.querySelectorAll<HTMLElement>("#catalog-grid [data-project]"));
    const a = rows.indexOf(catalogAnchor), b = rows.indexOf(card);
    rows.slice(Math.min(a,b),Math.max(a,b)+1).forEach(el=>selectProject(el,true));
  } else {
    catalogAnchor = card;
    selectProject(card,false);
  }
  syncCatalogSelection();
  return true;
}
function selectProject(card:HTMLElement,addOnly:boolean) {
  const item = store.results[Number(card.dataset.project)];
  if (!item) return false;
  const source = item.source || store.filter.source;
  const key = source + ":" + item.key;
  if (key !== card.dataset.projectKey) return false;
  rememberProjectEvidence({ ...item, source, type: store.filter.type });
  if (!addOnly && store.catalogSelected.has(canonical(key))) store.catalogSelected.delete(canonical(key));
  else store.catalogSelected.set(canonical(key), {
    alternative:item.alternative,
    key: item.key,
    name: item.name,
    author: item.author,
    image: item.image,
    source,
    type: store.filter.type,
  });
}

function updateCatalogGrid() {
  const root = content.querySelector<HTMLElement>("#catalog-grid");
  if (!root?.isConnected) return;
  for (const button of content.querySelectorAll<HTMLElement>(
    "#catalog-categories [data-cmd], #catalog-controls [data-cmd^='type:'], #catalog-controls [data-cmd='toggleFavFilter']",
  )) {
    const cmd = button.dataset.cmd;
    const active = cmd === "cat:" + store.filter.category || cmd === "type:" + store.filter.type ||
      (cmd === "toggleFavFilter" && store.filter.favoritesOnly);
    button.classList.toggle("is-active", !!active);
    if (button.hasAttribute("aria-selected")) button.setAttribute("aria-selected", String(active));
    else button.setAttribute("aria-pressed", String(!!active));
  }
  const compat = root.parentElement?.querySelector<HTMLElement>("#catalog-compat");
  if (compat) compat.hidden = store.filter.type === "modpack";
  const grid = renderCatalogResults(catalogLoading, catalogError);
  if (renderedMarkup.get(root) !== grid) {
    root.setAttribute("aria-busy", String(catalogLoading));
    root.innerHTML = grid;
    renderedMarkup.set(root, grid);
  }
  syncCatalogSelection();
  syncCatalogFavorites();
  syncTabPills(content);
}

function setFeatures(rows:any[]) {
  featuredRows = rows;
  store.featured = chooseFeatures(rows, hiddenFeatures);
  store.featuredIndex = 0;
  updateCatalogHero();
}

function stepFeature(delta:number) {
  const n = store.featured.length;
  if (n < 2) return;
  store.featuredIndex = (store.featuredIndex + delta + n) % n;
  updateCatalogHero();
}

function updateCatalogHero() {
  const hero = $("#catalog-hero");
  if (!hero?.isConnected || store.page !== "Compass") return;
  const html = renderCatalogHero(featuredLoading, featuredPaused, store.filter.category, hiddenFeatures.length > 0);
  if (renderedMarkup.get(hero) === html) return;
  stopFeature?.();
  const previous = hero.querySelector<HTMLImageElement>("img.cat-hero-bg:not(.leaving)");
  const focus = hero.querySelector<HTMLElement>(":focus-visible")?.dataset.cmd;
  hero.innerHTML = html;
  renderedMarkup.set(hero, html);
  const section = hero.querySelector<HTMLElement>(".cat-hero:not(.catalog-skeleton)");
  if (!section) return;
  if (focus) hero.querySelector<HTMLElement>(`[data-cmd="${CSS.escape(focus)}"]`)?.focus({preventScroll:true});
  const image = section.querySelector<HTMLImageElement>(".cat-hero-bg");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.matches(".still,.low-spec");
  if (image) {
    if (previous?.naturalWidth && previous.src !== image.src && !reduced) {
      previous.classList.add("leaving");
      section.insertBefore(previous,image);
      void image.decode().then(()=>{
        if (!image.isConnected) return;
        const fade = image.animate([{opacity:0},{opacity:image.classList.contains("is-blur") ? .45 : 1}],{duration:550,easing:"ease-out"});
        fade.onfinish = () => previous.remove();
      }).catch(()=>{ previous.remove(); image.remove(); });
    }
    void extractDominantColor(image.src).then(color=>{
      if (color && image.isConnected) section.style.setProperty("--feat-tone",color);
    });
  }
  const bar = section.querySelector<HTMLElement>(".feat-clock");
  if (!bar) return;
  const next = store.featured[(store.featuredIndex+1)%store.featured.length];
  const url = remoteImageUrl(next.gallery) || remoteImageUrl(next.image);
  if (url) {
    const preload = new Image();
    preload.referrerPolicy = "no-referrer";
    preload.src = url;
  }
  const clock = bar.animate([{transform:"scaleX(0)"},{transform:"scaleX(1)"}],8000);
  clock.pause();
  const abort = new AbortController();
  let visible = false;
  const sync = () => {
    const wait = document.body.matches(".game-active") || featureDetailsPending || featuredPaused || !visible || document.hidden || !document.hasFocus() ||
      hero.matches(":hover") || hero.querySelector(":focus-visible") || document.querySelector("dialog[open]");
    section.classList.toggle("stopped",!!wait);
    if (wait) clock.pause();
    else if (clock.playState !== "running") clock.play();
  };
  resumeFeature = sync;
  clock.onfinish = () => { if (bar.isConnected && !featuredPaused) stepFeature(1); };
  const observer = new IntersectionObserver(([entry])=>{if (!abort.signal.aborted) {visible=entry.isIntersecting;sync();}});
  observer.observe(hero);
  const dialogs = new MutationObserver(sync);
  dialogs.observe(document.body,{attributes:true,subtree:true,attributeFilter:["open"]});
  for (const name of ["pointerenter","pointerleave","focusin","focusout"])
    hero.addEventListener(name,sync,{signal:abort.signal});
  document.addEventListener("visibilitychange",sync,{signal:abort.signal});
  document.addEventListener("visual-budget",sync,{signal:abort.signal});
  for (const name of ["focus","blur"])
    window.addEventListener(name,sync,{signal:abort.signal});
  sync();
  stopFeature = () => {
    abort.abort(); observer.disconnect(); dialogs.disconnect();
    clock.onfinish=null; clock.cancel(); resumeFeature=undefined; stopFeature=undefined;
  };
}

function requestFeatures() {
  const {category,source} = store.filter;
  const key = source + ":" + category;
  if (!store.online || featuredKey === key) return;
  const ticket = ++featureRequest;
  featuredKey = key;
  featuredLoading = true;
  setFeatures([]);
  const gridRequest = catalogRequestId;
  const gridSupplies = category && store.filter.type==="modpack" && !store.filter.query && store.filter.page===0;
  catalogNetwork = catalogNetwork.then(async () => {
    if (ticket !== featureRequest) return;
    let rows:any[] = [];
    try {
      if (gridSupplies && gridRequest === catalogRequestId && !catalogError && store.filter.type==="modpack" && !store.filter.query && !store.filter.page)
        rows = store.results;
      else {
        const data = category
          ? await call("search",{category,source,type:"modpack",query:"",sort:"downloads",page:0})
          : await call("featuredModpacks",{source});
        rows = Array.isArray(data) ? data : data?.rows || [];
      }
    } catch { /* Оставляем доступным обычный каталог. */ }
    if (ticket !== featureRequest) return;
    featuredLoading = false;
    if (!rows.length) featuredKey = "";
    setFeatures(rows);
  });
}

const catalogCache = new Map<string,{time:number;data:any}>();
let searchTimer = 0;
async function runCatalogSearch() {
  clearTimeout(searchTimer);
  const requestId = ++catalogRequestId;
  const filters = { ...store.filter };
  store.catalogNotice = "";
  catalogLoading = true;
  catalogError = "";
  updateCatalogGrid();
  const pending = Promise.resolve().then(async () => {
    if (requestId !== catalogRequestId) return;
    try {
      const target = currentPack();
      const key = JSON.stringify([filters,target?.mc,target?.loader]);
      const cached = catalogCache.get(key);
      const data = cached && Date.now()-cached.time < 180000 ? cached.data : await call("search", filters);
      if (requestId !== catalogRequestId) return;
      if (!data.failed?.length) {
        if (catalogCache.size >= 32) catalogCache.delete(catalogCache.keys().next().value!);
        catalogCache.set(key,{time:Date.now(),data});
      }
      store.results = Array.isArray(data) ? data : data.rows;
      store.catalogMore = data.more ?? store.results.length >= 18;
      store.catalogNotice = data.failed?.length ? data.failed[0]+" временно недоступен. Показаны результаты второй площадки." : "";
      rememberPairs(store.results);
      for (const [id,item] of store.catalogSelected) {
        if (id !== canonical(id)) {
          store.catalogSelected.delete(id);
          if (!store.catalogSelected.has(canonical(id))) store.catalogSelected.set(canonical(id),item);
        }
      }
    } catch (error) {
      if (requestId !== catalogRequestId) return;
      store.results = [];
      catalogError = humanizeError(error, "catalog", "Не удалось загрузить каталог — повторите поиск чуть позже.");
    } finally {
      if (requestId === catalogRequestId) {
        catalogLoading = false;
        store.searched = true;
        updateCatalogGrid();
      }
    }
  });
  catalogNetwork = pending.catch(() => {});
  requestFeatures();
  await pending;
}

function loadCatalog() {
  updateCatalogHero();
  updateCatalogGrid();
  if (!store.online) {
    if (!store.searched && !catalogLoading) {
      catalogError = "Каталог недоступен без подключения к интернету.";
      updateCatalogGrid();
    }
    return;
  }
  if (!store.searched && !catalogLoading) void runCatalogSearch();
  requestFeatures();
}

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

const titlebarHome = titlebar.parentElement!;
const windowDialogs: HTMLDialogElement[] = [];

function syncDialogTitlebar() {
  const openDialogs = windowDialogs.filter(dialog => dialog.open && dialog.isConnected);
  const top = openDialogs[openDialogs.length - 1];
  const host = top ?? titlebarHome;
  if (titlebar.parentElement === host && (!top || titlebar.matches(":popover-open"))) return;

  if (titlebar.matches(":popover-open")) titlebar.hidePopover();
  titlebar.removeAttribute("popover");
  if (!top) {
    titlebarHome.prepend(titlebar);
    syncTitlebarActions();
    return;
  }
  // Вне открытого dialog Chromium блокирует ввод независимо от z-index.
  top.append(titlebar);
  titlebar.setAttribute("popover", "manual");
  titlebar.showPopover();
  syncTitlebarActions();
}

function showWindowDialog(dialog: HTMLDialogElement) {
  if (dialog.open) {
    syncDialogTitlebar();
    return;
  }
  closeMenus();
  dialog.showModal();
  const oldIndex = windowDialogs.indexOf(dialog);
  if (oldIndex >= 0) windowDialogs.splice(oldIndex, 1);
  windowDialogs.push(dialog);
  syncMist();
  refreshActions();
  syncDialogTitlebar();
}

document.addEventListener("close", event => {
  const dialog = event.target;
  if (!(dialog instanceof HTMLDialogElement) || dialog.open) return;
  if (dialog === modal && updatingMods) renderDownloadDock();
  const index = windowDialogs.indexOf(dialog);
  if (index >= 0) windowDialogs.splice(index, 1);
  syncMist();
  refreshActions();
  syncDialogTitlebar();
}, true);

document.addEventListener("click", event => {
  const dialog = event.target;
  if (!(dialog instanceof HTMLDialogElement) || !dialog.open || dialog.classList.contains("detail-lightbox")) return;
  const rect = dialog.getBoundingClientRect();
  if (event.clientX >= rect.left && event.clientX <= rect.right &&
      event.clientY >= rect.top && event.clientY <= rect.bottom) return;
  if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) dialog.close();
});

type NoticeAction = {
  key: string;
  label: string;
  available: () => boolean;
  execute: () => void | Promise<void>;
};
const notices = new Map<string,{sync:()=>void; dismiss:(immediate?: boolean)=>void}>();
const pendingActions = new Set<string>();
function refreshActions() {
  for (const notice of notices.values()) notice.sync();
}
function atPack(id:string) {
  return store.page === "Boxes" && store.packView === "detail" && currentPack()?.id === id;
}
function notify(msg: string, kind: "info" | "success" | "error" = "info", action?: NoticeAction) {
  if (kind === "error") msg = humanizeError(msg);
  const key = action?.key ?? kind + ":" + msg;
  if (notices.has(key)) return;
  const toast = document.createElement("div");
  toast.className = "ui-toast is-" + kind;
  toast.innerHTML = `${icon(kind === "success" ? "Check" : kind === "error" ? "X" : "Info", 16)}
    <span class="grow">${esc(msg)}</span>
    <button type="button" aria-label="Закрыть уведомление">${icon("X", 14)}</button>`;
  let remaining = kind === "error" ? 6500 : 4200;
  let timer = 0, started = 0;
  const dismiss = (immediate = false) => {
    if (!toast.isConnected || toast.classList.contains("is-leaving")) return;
    window.clearTimeout(timer);
    notices.delete(key);
    if (immediate) return toast.remove();
    toast.classList.add("is-leaving");
    window.setTimeout(() => toast.remove(), 180);
  };
  const close = toast.querySelector("button")!;
  close.onclick = () => dismiss();
  const control = document.createElement("button");
  if (action) {
    control.type = "button";
    control.className = "toast-action";
    control.textContent = action.label;
    close.before(control);
    control.onclick = async () => {
      if (control.disabled || pendingActions.has(key) || !action.available() || store.working) return;
      pendingActions.add(key);
      control.disabled = true;
      dismiss();
      try { await action.execute(); }
      catch (error) { if (!(error instanceof ShownCrashError)) notify(humanizeError(error),"error"); }
      finally { pendingActions.delete(key); refreshActions(); }
    };
  }
  const sync = () => {
    if (!action) return;
    control.hidden = !action.available();
    control.disabled = store.working || pendingActions.has(key);
  };
  const pause = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = 0;
    remaining -= performance.now()-started;
  };
  const resume = () => {
    if (timer || toast.classList.contains("is-leaving") || !notices.has(key) || toast.matches(":hover,:focus-within") || document.hidden || windowDialogs.length) return;
    started = performance.now();
    timer = window.setTimeout(dismiss,Math.max(0,remaining));
  };
  toast.onpointerenter = pause;
  toast.addEventListener("focusin",pause);
  toast.onpointerleave = resume;
  toast.addEventListener("focusout",()=>queueMicrotask(resume));
  while (notices.size >= 3) notices.values().next().value!.dismiss(true);
  notices.set(key,{dismiss,sync:()=>{
    sync();
    if (document.hidden || windowDialogs.length) pause(); else resume();
  }});
  toasts.append(toast);
  notices.get(key)!.sync();
}

class ShownCrashError extends Error {}

async function call(cmd: string, a?: unknown) {
  const r = await api.call(cmd, a);
  if (r.crashReport) {
    if (modal.open || document.hidden) {
      notify("Minecraft завершился с ошибкой","error",{
        key:"crash",label:"Диагностика",available:()=>!modal.open,
        execute:()=>showCrashModal(r.crashReport),
      });
    } else showCrashModal(r.crashReport);
    throw new ShownCrashError(humanizeError(r.error || r.crashReport.title, cmd));
  }
  if (r.error) throw new Error(humanizeError(r.error, cmd));
  return r.value;
}

type LiveProgress = ProgressPayload & { unit?: "bytes" | "files"; updateState?: UpdateState };
let latestUpdateState: UpdateState | undefined;
let updaterProgress: LiveProgress = { text: "" };
let archiveImporting = false;
let openUpdatesFromTray = false;

type CatalogJob = QueueItem & Pick<import("./main").QueueItem, "canPause" | "isPaused" | "pauseCurrent" | "pauseTotal">;
function activeCatalogJob(): CatalogJob | undefined {
  return store.queue.find((item: CatalogJob) => item.status === "running" && item.canPause);
}

function syncPauseButton(host: HTMLElement) {
  const button = host.querySelector<HTMLButtonElement>(".dl-pause-btn");
  if (!button) return;
  const job = activeCatalogJob();
  const paused = !!job?.isPaused;
  host.classList.toggle("is-paused", paused);
  button.hidden = !job;
  if (!job) return;
  button.dataset.job = job.id;
  if (button.getAttribute("aria-pressed") === String(paused)) return;
  const label = paused ? "Продолжить" : "Пауза";
  button.setAttribute("aria-pressed",String(paused));
  button.setAttribute("aria-label",label);
  button.title = label;
}

function visibleProgress(): LiveProgress {
  const job = activeCatalogJob();
  if (job?.isPaused) {
    const current = job.pauseCurrent ?? 0;
    const total = job.pauseTotal ?? 0;
    const percent = total ? Math.round(100 * current / total) : 0;
    return {text:total ? `На паузе · ${current} из ${total} · ${percent}%` : "На паузе",
      stage:"catalog-paused", unit:"files", current, total, percent};
  }
  const current = store.lastProgress;
  return current.text && current.stage !== "playing" ? current : updaterProgress;
}

function progressPercent(p: LiveProgress) {
  if (p.stage === "catalog-paused") return p.percent ?? 0;
  return typeof p.percent === "number" && Number.isFinite(p.percent) && (p.percent > 0 || (!!p.launchPackId && p.percent === 0))
    ? Math.min(100, p.percent)
    : null;
}

function progressMetrics(p: LiveProgress) {
  if (p.stage === "catalog-paused") return "";
  const current = p.current ?? 0;
  const total = p.total ?? 0;
  const percent = progressPercent(p);
  if (current <= 0) return "";
  if (p.unit === "bytes" || p.stage === "download" || p.stage === "update") {
    return total > 0 ? `${fmtBytes(current)} / ${fmtBytes(total)}` : `Загружено ${fmtBytes(current)}`;
  }
  if (total <= 0) return "";
  return `${current} из ${total}${percent !== null ? ` · ${Math.round(percent)}%` : ""}`;
}

function updateTitlebarProgress() {
  const button = titlebar.querySelector(".tb-dl");
  if (!button) return;
  const p = visibleProgress();
  const count = store.queue.filter(item => item.status === "pending" || item.status === "running").length;
  const percent = progressPercent(p);
  button.classList.toggle("is-active", !!p.text || count > 0);
  const label = button.querySelector("span")!;
  label.textContent = p.stage === "catalog-paused" ? "На паузе" : percent !== null ? `Загрузка ${Math.round(percent)}%`
    : count ? `Загрузки (${count})` : p.text ? "Загрузка…" : "";
  label.hidden = !label.textContent;
}

function renderTitlebar() {
  if (!store.state) return;
  const u = currentUser();
  const route = routeById(store.page);
  titlebar.innerHTML = `
    <div class="tb-left">
      <span class="tb-title">${esc(route.label)}</span>
    </div>
    <div class="tb-right">
      <button type="button" data-cmd="openCmd" class="tb-search-hint" title="Быстрый поиск">
        ${icon("Search", 13)}<span>Поиск…</span><kbd>${esc(keys.search)}</kbd>
      </button>
      <button type="button" data-cmd="togglePopover" class="tb-dl" title="Загрузки" aria-controls="popover-layer" aria-expanded="${!!store.popoverOpen}">
        ${icon("Download", 14)}
        <span hidden></span>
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
  syncTitlebarActions();
  updateTitlebarProgress();
}

function syncTitlebarActions() {
  const modalOpen = titlebar.hasAttribute("popover");
  titlebar.querySelectorAll<HTMLButtonElement>("[data-cmd]").forEach(button => button.disabled = modalOpen);
}

function syncDownloadControls(host: HTMLElement, p: LiveProgress) {
  syncPauseButton(host);
  const percent = progressPercent(p);
  const bar = host.querySelector<HTMLElement>(".bar")!;
  const queued = store.queue.some(item => item.status === "pending" || item.status === "running");
  bar.hidden = !p.text && !queued;
  bar.classList.toggle("indeterminate", percent === null);
  bar.querySelector<HTMLElement>("span")!.style.width = `${percent ?? 0}%`;
  if (percent === null) bar.removeAttribute("aria-valuenow");
  else bar.setAttribute("aria-valuenow", String(Math.round(percent)));
  host.querySelector<HTMLElement>(".dl-cancel-btn")!.hidden =
    updatingMods || (!queued && (!p.text || p.stage === "update" || p.stage === "external-import"));
  return percent;
}

let updatingMods = false;
function showModProgress(p: LiveProgress) {
  const block = modal.querySelector<HTMLElement>("#mod-progress");
  if (!updatingMods || !modal.open || !block) return;
  block.hidden = false;
  if (p.stage === "mod-update" && p.current && p.total)
    block.querySelector("strong")!.textContent = `Мод ${p.current} из ${p.total}`;
  block.querySelector(".mod-file")!.textContent = p.text;
  const percent = progressPercent(p);
  const bar = block.querySelector<HTMLElement>(".bar")!;
  bar.classList.toggle("indeterminate", percent === null);
  bar.querySelector("span")!.style.width = (percent ?? 0) + "%";
  if (percent === null) bar.removeAttribute("aria-valuenow");
  else bar.setAttribute("aria-valuenow", String(Math.round(percent)));
  block.querySelector("small")!.textContent = [
    percent !== null ? Math.round(percent) + "%" : "",
    p.unit === "bytes" ? progressMetrics(p) : "",
    p.speed ? fmtBytes(p.speed) + "/с" : "",
  ].filter(Boolean).join(" · ");
}

function renderDownloadDock() {
  const p = visibleProgress();
  const running = store.queue.find(item => item.status === "running");
  const pending = store.queue.filter(item => item.status === "pending").length;
  const show = !(updatingMods && modal.open) && !store.popoverOpen && (!!p.text || !!running || pending > 0) && p.stage !== "external-import";
  downloadDock.hidden = !show;
  document.body.classList.toggle("dl-dock-open", show);
  if (!show) return;

  if (!downloadDock.firstElementChild) {
    downloadDock.innerHTML = `
      <div class="dl-dock-head">
        <div class="dl-dock-title">
          <span class="dl-pulse" aria-hidden="true">${icon("Download", 15)}</span>
          <strong></strong>
        </div>
        <span class="dl-dock-pct"></span>
      </div>
      <div class="bar" role="progressbar" aria-label="Ход загрузки"><span></span></div>
      <div class="dl-dock-foot">
        <small class="dl-dock-meta"></small>
        <div class="row">
          ${Button({ cmd: "togglePopover", label: "Очередь", variant: "ghost", extraClass: "dl-queue-btn" })}
          ${catalogPauseButton()}
          ${Button({ cmd: "cancelOp", label: "Отменить", ico: "X", variant: "danger", extraClass: "dl-cancel-btn" })}
        </div>
      </div>`;
  }
  const percent = syncDownloadControls(downloadDock, p);
  const get = <T extends HTMLElement>(selector: string) => downloadDock.querySelector<T>(selector)!;
  const title = p.text || (running ? `Подготовка · ${running.name}` : "Подготовка загрузки…");
  const meta = [
    progressMetrics(p),
    p.speed ? `${fmtBytes(p.speed)}/с` : "",
    p.eta && p.eta > 0 ? `~${fmtDuration(p.eta)}` : "",
    pending ? `В очереди: ${pending}` : "",
  ].filter(Boolean).join(" · ");
  get(".dl-dock-title").title = title;
  get(".dl-dock-title strong").textContent = title;
  get(".dl-dock-pct").textContent = percent === null ? "…" : `${Math.round(percent)}%`;
  get(".dl-dock-pct").hidden = p.stage === "catalog-paused";
  get(".dl-dock-meta").textContent = meta;
  get(".dl-dock-meta").title = meta;
  get(".dl-queue-btn").hidden = !store.queue.length;
}

function renderPopover() {
  refreshActions();
  const show = store.popoverOpen;
  popover.hidden = !show;
  renderDownloadDock();
  titlebar.querySelector(".tb-dl")?.setAttribute("aria-expanded",String(show));
  if (!show) {
    popover.replaceChildren();
    return;
  }
  const hasClearable = store.queue.some((x) => x.status !== "running");

  const statusText = (q: CatalogJob) =>
    q.status === "running"
      ? q.isPaused ? "На паузе" : "Загрузка…"
      : q.status === "pending"
        ? "В очереди"
        : q.status === "done"
          ? "Готово"
          : "Ошибка";

  popover.innerHTML = `
    <div class="dl-pop-head">
      <strong class="dl-pop-title">Загрузки</strong>
      <div class="row" style="gap:4px;flex-shrink:0">
        ${catalogPauseButton()}
        ${Button({ cmd: "cancelOp", label: "Отменить всё", ico: "X", variant: "danger", extraClass: "dl-cancel-btn" })}
        ${hasClearable ? Button({ cmd: "clearQueue", label: "Очистить", variant: "ghost", extraClass: "dl-queue-btn" }) : ""}
      </div>
    </div>
    <div class="bar" role="progressbar" aria-label="Ход загрузки" hidden><span></span></div>
    <small class="dl-pop-meta" hidden></small>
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
        : `<div class="dl-empty" hidden><strong>Активных загрузок нет</strong></div>`
    }
  `;
  syncPopoverProgress();
}

function syncVisibleDownloadProgress() {
  if (store.popoverOpen) syncPopoverProgress();
  else renderDownloadDock();
}

function syncPopoverProgress() {
  if (!store.popoverOpen) return;
  const title = popover.querySelector<HTMLElement>(".dl-pop-title");
  if (!title) return;
  const p = visibleProgress();
  const percent = syncDownloadControls(popover, p);
  title.textContent = p.text || "Загрузки";
  title.title = title.textContent;
  const meta = popover.querySelector<HTMLElement>(".dl-pop-meta")!;
  meta.textContent = [
    percent !== null && p.stage !== "catalog-paused" && (p.unit === "bytes" || !p.total || !p.current)
      ? `${Math.round(percent)}%` : "",
    progressMetrics(p),
    p.speed ? `${fmtBytes(p.speed)}/с` : "",
  ].filter(Boolean).join(" · ");
  meta.hidden = !meta.textContent;
  const empty = popover.querySelector<HTMLElement>(".dl-empty");
  if (empty) empty.hidden = !!p.text;
}

function renderSidebar() {
  const st = store.state;
  if (!st) return;
  const hasErr = store.consoleLines.some((x) => x.level === "error");
  const footHtml = `
    <div class="split">
      <div class="status-row">
        <span class="${st.playing || store.working ? "dot-busy" : "dot-ready"}"></span>
        <span>${st.playing ? "В игре" : "Готов к запуску"}</span>
      </div>
    </div>
    <div class="side-buttons">
      <button type="button" data-cmd="toggleConsole" class="console-toggle-btn ${store.consoleOpen ? "is-active" : ""}" title="Консоль · ${esc(keys.console)}">
        ${icon("Terminal", 15)}<span>Консоль</span>${hasErr ? `<span class="console-dot-err"></span>` : ""}
      </button>
      <button type="button" class="console-toggle-btn" data-cmd="hotkeys" title="${esc(keys.help)}">⌨ Клавиши</button>
    </div>
    <small class="sidebar-version">Версия ${esc(st.version)}</small>
  `;

  if (!sidebar.querySelector(".nav-links")) {
    sidebar.innerHTML = `
      <div class="brand">
        <span class="brand-mark"><img src="./mark.png" alt=""></span>
        <span>ShdwnCraft</span>
      </div>
      <div class="nav-links">
        <span class="nav-pill" aria-hidden="true"></span>
        ${ROUTES.map(
          (r) =>
            `<button type="button" data-cmd="nav:${r.id}" class="nav-item ${r.id === store.page ? "is-active" : ""}"
              ${r.id === store.page ? 'aria-current="page"' : ""} title="${esc(keys[r.id])}">
              ${icon(r.icon, 17)}
              <span>${esc(r.label)}</span>
              ${r.id === "Settings" ? '<span class="nav-update-dot" hidden></span>' : ""}
            </button>`,
        ).join("")}
      </div>
      <div class="sidebar-foot">${footHtml}</div>
    `;
    const nav = sidebar.querySelector(".nav-links");
    if (nav) new ResizeObserver(() => syncSidebarPill(sidebar)).observe(nav);
  } else {
    for (const btn of sidebar.querySelectorAll<HTMLElement>(".nav-item")) {
      const id = btn.dataset.cmd?.slice(4);
      if (id) { btn.removeAttribute("title"); btn.dataset.tooltip = keys[id]; }
      const active = id === store.page;
      btn.classList.toggle("is-active", active);
      if (active) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    }
    const foot = sidebar.querySelector(".sidebar-foot");
    if (foot) foot.innerHTML = footHtml;
  }
  syncUpdateIndicator();
  window.requestAnimationFrame(() => syncSidebarPill(sidebar));
}

function syncUpdateIndicator() {
  const dot = sidebar.querySelector<HTMLElement>(".nav-update-dot");
  if (!dot) return;
  const status = (latestUpdateState || store.state?.updateState)?.status;
  dot.hidden = status !== "available" && status !== "downloaded";
  dot.title = status === "downloaded" ? "Обновление готово к установке" : "Доступно обновление";
}
const pickerViewportMargin = 16;
let accountPickerAnchor: HTMLElement | undefined;

function placePicker(menu: HTMLElement, trigger: HTMLElement, alignRight = false) {
  const rect = trigger.getBoundingClientRect();
  const above = Math.max(0, rect.top - pickerViewportMargin);
  const below = Math.max(0, window.innerHeight - rect.bottom - pickerViewportMargin);
  const opensUp = below < 180 && above > below;
  const width = menu.offsetWidth;
  const left = alignRight ? rect.right - width : rect.left;
  menu.style.left = Math.max(8, Math.min(left, window.innerWidth - width - 8)) + "px";
  menu.style.top = opensUp ? "auto" : (rect.bottom + 6) + "px";
  menu.style.bottom = opensUp ? (window.innerHeight - rect.top + 6) + "px" : "auto";
  menu.style.maxHeight = Math.min(320, opensUp ? above : below) + "px";
}

function revealPickerSelection(scroller: HTMLElement, selector: string) {
  const selected = scroller.querySelector<HTMLElement>(selector);
  if (!selected?.isConnected) return;
  const bounds = scroller.getBoundingClientRect();
  const row = selected.getBoundingClientRect();
  // Прокручиваем только список, даже если его триггер расположен внутри модального окна.
  const top = bounds.top + scroller.clientTop;
  const bottom = top + scroller.clientHeight;
  if (row.top < top) scroller.scrollTop += row.top - top;
  else if (row.bottom > bottom) scroller.scrollTop += row.bottom - bottom;
}

document.addEventListener("toggle", event => {
  const menu = event.target;
  if (menu instanceof HTMLElement && menu.id === "pack-version-filter") {
    const trigger = modal.querySelector<HTMLElement>('[popovertarget="pack-version-filter"]');
    const open = menu.matches(":popover-open");
    trigger?.setAttribute("aria-expanded", String(open));
    if (open && trigger?.isConnected) placePicker(menu, trigger, true);
    return;
  }
  if (!(menu instanceof HTMLElement) || !menu.matches(".pack-select-menu:popover-open")) return;
  const trigger = menu.closest("[data-pack-select]")?.querySelector<HTMLElement>(".pack-select-trigger");
  if (!trigger?.isConnected) return;
  // К этому моменту компонент уже выставил ширину, а список можно измерить.
  placePicker(menu, trigger);
  revealPickerSelection(menu, '[aria-selected="true"]');
}, true);

document.addEventListener("scroll", event => {
  if (accountPopover.hidden || !(event.target instanceof Node) || accountPopover.contains(event.target)) return;
  if (accountPickerAnchor?.isConnected && event.target.contains(accountPickerAnchor)) {
    store.accountPopoverOpen = false;
    renderAccountPopover();
  }
}, true);

window.addEventListener("resize", () => {
  if (!store.accountPopoverOpen) return;
  if (accountPickerAnchor?.isConnected) placePicker(accountPopover, accountPickerAnchor, !!accountPickerAnchor.closest("#titlebar"));
  else {
    store.accountPopoverOpen = false;
    renderAccountPopover();
  }
});

function renderAccountPopover() {
  const st = store.state;
  if (store.accountPopoverOpen && !accountPickerAnchor?.isConnected) {
    store.accountPopoverOpen = false;
  }
  const show = !!st && store.accountPopoverOpen;
  accountPopover.hidden = !show;
  accountPickerAnchor?.setAttribute("aria-expanded", String(show));
  if (!show) {
    accountPopover.replaceChildren();
    accountPickerAnchor = undefined;
    return;
  }
  const listHtml = st.users.length
    ? st.users
        .map(
          (u) => `<button type="button" data-cmd="switchAccount:${esc(u.id)}" class="ctx-item"
              aria-current="${u.id === st.active}">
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
    <div class="account-picker-list">${listHtml}</div>
    <div class="ctx-sep"></div>
    <button type="button" data-cmd="nav:Users" class="ctx-item">${icon("UserPlus", 15)}<span>+ Добавить аккаунт</span></button>
  `;
  if (!accountPickerAnchor) return;
  placePicker(accountPopover, accountPickerAnchor, !!accountPickerAnchor.closest("#titlebar"));
  const list = accountPopover.querySelector<HTMLElement>(".account-picker-list");
  if (list) revealPickerSelection(list, '[aria-current="true"]');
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
    <div class="console-body" id="console-scroll"></div>
  `;
  const sc = consoleDrawer.querySelector("#console-scroll");
  if (!sc) return;
  const fragment = document.createDocumentFragment();
  for (const line of visible) {
    const row = document.createElement("div");
    const level = line.level === "warn" || line.level === "error" ? line.level : "info";
    row.className = "console-line is-" + level;
    const time = document.createElement("span");
    time.className = "console-time";
    time.textContent = line.time;
    const body = document.createElement("span");
    body.textContent = line.text;
    row.append(time, body);
    fragment.append(row);
  }
  if (!visible.length) {
    const empty = document.createElement("small");
    empty.textContent = "Ожидание вывода запуска Minecraft…";
    fragment.append(empty);
  }
  sc.append(fragment);
  sc.scrollTop = sc.scrollHeight;
}

function getLightboxList(): ScreenshotEntry[] {
  if (store.page === "House") return store.state?.recentScreenshots || [];
  return store.screenshotFilter
    ? store.screenshots.filter((s) => s.packId === store.screenshotFilter)
    : store.screenshots;
}

const stopPreview = initCoverPreview(content);
function renderLightbox() {
  stopPreview();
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
        ${Button({ cmd: `setShotCover:${idx}`, attrs: coverBinding(item), label: "Сделать обложкой", ico: "ImageIcon" })}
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

async function savePreferences(patch: Pick<import("./settings").State,"shortcuts"|"profileTheme">) {
  try {
    await call("saveSettings",patch);
    Object.assign(store.state,patch);
    return true;
  } catch (error) {
    notify(humanizeError(error),"error");
    return false;
  }
}
let keys = {...keyDefaults};
let draftKeys = {...keys};
let recording = "";
const keyboard = document.createElement("dialog");
keyboard.id = "hotkeys";
document.body.append(keyboard);
const keyboardBody = document.createElement("div");
keyboard.append(keyboardBody);
const mouseTips = [["Выбор нескольких модов / сборок","Ctrl + клик"],["Выбор диапазона","Shift + клик"],["Снять выделение","Esc"]];

function drawKeys(message = "") {
  keyboardBody.innerHTML = `<header class="split"><h2>⌨ Горячие клавиши и подсказки</h2>
    <button class="ui-btn" data-key-reset>↺ Сбросить по умолчанию</button>
    <button class="ui-btn is-icon" data-key-close aria-label="Закрыть">×</button></header>
    <div class="key-list">${actions.map((a,i) => `${i===0 ? "<h4>Навигация (переключение страниц)</h4>" :
      i===ROUTES.length ? "<h4>Общее</h4>" : ""}
      <div class="key-row"><span class="grow">${esc(a.label)}</span>
      ${draftKeys[a.id]!==a.key ? `<button data-restore="${a.id}" title="Вернуть ${esc(a.key)}">↺</button>` : ""}
      <button data-record="${a.id}" aria-pressed="${a.id===recording}">${a.id===recording ? "Нажмите клавиши…" : esc(draftKeys[a.id].split("+").join(" + "))}</button></div>`).join("")}
      <h4>Действия мышью (подсказки)</h4>
      ${mouseTips.map(([label,hint])=>`<div class="key-row">${label}<kbd>${hint}</kbd></div>`).join("")}</div>
    <footer class="split"><small role="status">${esc(message || (recording ? "Нажмите комбинацию или Esc для отмены" : "Кликните по клавише, чтобы переназначить"))}</small>
      <button class="ui-btn is-primary" data-key-save ${recording ? "disabled":""}>Сохранить</button>
      <button class="ui-btn" data-key-close>Закрыть</button></footer>`;
}
function redrawKeys(message = "") {
  const offset = keyboardBody.querySelector(".key-list")?.scrollTop || 0;
  drawKeys(message);
  keyboardBody.querySelector(".key-list")!.scrollTop = offset;
}
function assignKey(id:string,key:string) {
  const conflict = actions.find(a=>a.id!==id && draftKeys[a.id]===key);
  if (conflict) return redrawKeys(`Уже занято — «${conflict.label}»`);
  draftKeys[id] = key;
  recording = "";
  redrawKeys();
}
function openKeys() {
  recording = "";
  draftKeys = {...keys};
  drawKeys();
  showWindowDialog(keyboard);
}
keyboardBody.onclick = async e => {
  const b = (e.target as Element).closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.record) { recording=d.record; redrawKeys(); }
  if (d.restore) assignKey(d.restore,keyDefaults[d.restore]);
  if ("keyReset" in d) { draftKeys={...keyDefaults}; recording=""; redrawKeys(); }
  if ("keyClose" in d) keyboard.close();
  if ("keySave" in d) {
    const shortcuts = {...draftKeys};
    if (await savePreferences({shortcuts})) {
      keys = shortcuts;
      keyboard.close();
      renderTitlebar();
      renderSidebar();
    }
  }
};
window.addEventListener("keydown",e=>{
  if (!keyboard.open || !recording) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.key==="Escape") {recording=""; redrawKeys(); return;}
  if (e.repeat || ["Control","Alt","Shift","Meta"].includes(e.key)) return;
  const key = combination(e);
  if (!key) return redrawKeys("Нажмите Ctrl или Alt с клавишей либо F1–F12");
  assignKey(recording,key);
},true);

type SearchEntry = { label:string; hint:string; cmd:string; image?:string; keywords?:string };
const settingsLinks: Record<string,string> = {ram:"#set-ram",color:"#accent-settings",glow:"#set-adaptiveGlow",versions:".version-settings-grid"};
const modFiles = new Map<string,string[]>();
function renderCommandPalette(query = "") {
  if (!store.cmdOpen) {
    cmdPalette.hidden = true;
    cmdPalette.replaceChildren();
    return;
  }
  const q = query.trim();
  const terms = searchTerms(q);
  const matches = (s:string) => terms.some(t=>s.toLowerCase().includes(t));
  const group = (label:string, rows:SearchEntry[]) => {
    const hits = rows.filter(r=>matches([r.label,r.hint,r.keywords].join(" ")));
    return hits.length ? `<h4>${label}</h4>${hits.map(r=>`<button type="button" class="ctx-item" data-cmd="${esc(r.cmd)}">${r.image || ""}<span class="grow picker-copy">${esc(r.label)}</span><small>${esc(r.hint)}</small></button>`).join("")}` : "";
  };
  const packs: SearchEntry[] = [];
  const mods: SearchEntry[] = [];
  for (const p of store.state.packs) {
    packs.push({label:p.name,image:packSelectIcon(p,20),hint:`Сборка · ${p.mc} · Запустить`,cmd:"quickPlay:"+p.id,keywords:loaderLabel(p.loader)});
    if (q) for (const file of modFiles.get(p.id)||[]) {
      if (matches(file+" моды")) mods.push({label:file,hint:"Мод в "+p.name,cmd:"jumpMod:"+p.id+":"+file,keywords:"моды"});
    }
  }
  if (cmdPalette.hidden || !cmdPalette.querySelector("#cmd-input")) {
    cmdPalette.hidden = false;
    cmdPalette.innerHTML = `<div class="cmd-box"><input id="cmd-input" class="ui-input" placeholder="Поиск разделов, сборок, модов и настроек…">
      <div class="cmd-list"></div><small>↑↓ выбор · Enter открыть · Esc закрыть</small></div>`;
    cmdPalette.querySelector<HTMLInputElement>("input")!.focus();
  }
  const list = cmdPalette.querySelector<HTMLElement>(".cmd-list")!;
  list.innerHTML = group("Разделы",ROUTES.map(r=>({label:r.label,hint:"Раздел · "+keys[r.id],cmd:"nav:"+r.id,keywords:r.id==="Compass" ? "моды "+r.description : r.description})))+
    group("Сборки и моды",[...packs,...mods.slice(0,100),
      {label:"Создать новую сборку",hint:"Действие",cmd:"new"},
      {label:"Импортировать или перенести сборку",hint:"Действие",cmd:"openImport"}])+
    group("Настройки",[
      {label:"Память ОЗУ и Java",hint:"Производительность",cmd:"jump:ram"},
      {label:"Горячие клавиши",hint:keys.help,cmd:"hotkeys"},
      {label:"Свой цвет",hint:"Оформление",cmd:"jump:color"},
      {label:"Подсветка под обложку",hint:"Оформление",cmd:"jump:glow"},
      {label:"Список версий",hint:"Minecraft",cmd:"jump:versions"},
      {label:"Открыть живую консоль",hint:keys.console,cmd:"toggleConsole"},
      {label:"Проверить обновления ShdwnCraft",hint:"Настройки",cmd:"updateCheck"}])+
    (q ? `<button class="ctx-item" data-cmd="jumpCatalog">${icon("Search",15)}<span class="picker-copy">Найти «${esc(q)}» в Каталоге →</span></button>` : "");
  list.scrollTop = 0;
  list.querySelector("button")?.classList.add("is-current");
}

function showCrashModal(report: {
  title: string;
  explanation: string;
  suggestions: string[];
  conflicts: string[];
  rawTail: string;
}) {
  const explanation = humanizeError(report.rawTail, "play",
    humanizeError(report.explanation, "play", "Игра неожиданно закрылась — подробности в консоли."));
  modal.innerHTML = `<div class="stack">
    <h2>Игра закрылась</h2>
    <p class="compatibility-reason">${esc(explanation)}</p>
    <div class="split">
      <div class="row">
        ${Button({ cmd: "crashConsole", label: "Консоль", ico: "Terminal" })}
        ${Button({ cmd: "copyCrashReport", label: "Скопировать отчёт", ico: "ClipboardCopy" })}
        ${Button({ cmd: "exportDiagnostics", label: "Сохранить отчёт", ico: "FileText" })}
      </div>
      ${Button({ cmd: "cancel", label: "Закрыть", variant: "primary" })}
    </div>
  </div>`;
  showWindowDialog(modal);
}

let defaultSkin: Promise<string> | undefined;

type ModStatus = "current" | "update" | "unknown" | "failed" | "checking";
const modHints: Record<ModStatus,string> = {
  current:"Актуально для этой сборки", update:"Доступно обновление",
  unknown:"Не проверено — мод не распознан или есть дубликаты",
  failed:"Не удалось проверить. Повторите позже.", checking:"Проверяем обновления…",
};
let modCheckRevision = 0;
let checkedPack = "";
let modStatuses: Record<string, ModStatus> | undefined;
let updatesOnly = false;

function displayModStatuses() {
  const filter = content.querySelector<HTMLButtonElement>(".mod-updates-filter");
  if (!filter) return;
  const ready = checkedPack === currentPack()?.id && modStatuses;
  const count = ready ? Object.values(ready).filter(s => s === "update").length : 0;
  filter.textContent = ready ? `Есть обновления (${count})` : "Проверяем моды…";
  filter.disabled = !ready;
  filter.setAttribute("aria-pressed", String(updatesOnly));
  let visible = 0;
  const rows = content.querySelectorAll<HTMLElement>("[data-mod-name]");
  for (const row of rows) {
    const badge = row.querySelector<HTMLElement>(".mod-freshness");
    if (!badge) continue;
    const name = row.dataset.modName!;
    let status: ModStatus = ready ? ready[name] ?? "unknown" : "checking";
    if (status === "current" && store.modMeta[name]?.compatible === false) status = "unknown";
    badge.dataset.status = status;
    badge.dataset.tooltip = modHints[status];
    badge.setAttribute("aria-label", modHints[status]);
    badge.textContent = status === "update" ? "Доступно обновление" : "";
    row.hidden = updatesOnly && !!ready && status !== "update";
    if (!row.hidden) visible++;
  }
  const list = content.querySelector("#pack-drop-zone .item-list");
  if (list) {
    const empty = list.querySelector<HTMLElement>(".mod-filter-empty") || document.createElement("small");
    empty.className = "mod-filter-empty";
    empty.textContent = "Обновлений по этому фильтру нет.";
    empty.hidden = visible > 0 || !updatesOnly;
    if (!empty.isConnected) list.append(empty);
  }
  refreshActions();
}

async function refreshModStatuses(packId: string) {
  const revision = ++modCheckRevision;
  try {
    const result = await call("checkUpdates", {automatic:true, packId});
    if (revision !== modCheckRevision || checkedPack !== packId) return;
    modStatuses = result.statuses;
  } catch {
    if (revision !== modCheckRevision || checkedPack !== packId) return;
    modStatuses = Object.fromEntries(store.items.map(name => [name, "failed"]));
  }
  if (store.page === "Boxes" && currentPack()?.id === packId) displayModStatuses();
}

let renderRevision = 0;
let heroFadeTimer = 0;
let screenshotRequest = 0;

async function refreshScreenshots() {
  const request = ++screenshotRequest;
  const view = content.firstElementChild;
  const shots = await call("screenshots", { packId: store.screenshotFilter });
  if (request !== screenshotRequest || !view?.isConnected || store.page !== "Camera") return;
  store.screenshots = shots;
  paintPage();
}
let loadedPackTab = "";
const renderedMarkup = new WeakMap<HTMLElement, string>();

async function render(refreshState = true, onPaint?: () => void) {
  const revision = ++renderRevision;
  if (refreshState || !store.state) {
    let state: AppState;
    let settingsAtRequest: number;
    do {
      settingsAtRequest = settingsRevision;
      state = await call("state");
      if (revision !== renderRevision) return;
    } while (settingsAtRequest !== settingsRevision);
    store.state = state;
    keys = bindings((state as {shortcuts?: unknown}).shortcuts);
    modFiles.clear();
    for (const pack of state.packs) modFiles.set(pack.id,(pack as {modFiles?:string[]}).modFiles || []);
  }
  const page = store.page;
  const tab = store.packTab;
  const pack = currentPack();
  const packTabKey = page === "Boxes" && pack && store.packView === "detail" ? pack.id + ":" + tab : "";
  const loadingPackTab = !!packTabKey && packTabKey !== loadedPackTab;
  if (!packTabKey || tab !== "mods" || checkedPack !== pack?.id) {
    modCheckRevision++;
    checkedPack = "";
    modStatuses = undefined;
    updatesOnly = false;
  }
  if (loadingPackTab) {
    store.items = [];
    store.worlds = [];
    store.modMeta = {};
    store.hasRollback = false;
  }
  paintPage(loadingPackTab);
  onPaint?.();
  if (page === "Compass") return;

  if (page === "Boxes" && pack && store.packView === "detail") {
    if (tab === "worlds") {
      const worlds = await call("worlds");
      if (revision !== renderRevision) return;
      store.worlds = worlds;
    } else {
      const items = await call("files", tab);
      if (revision !== renderRevision) return;
      store.items = items;
      if (tab === "mods") modFiles.set(pack.id,items);
      if (tab === "mods") {
        const meta = await call("inspectMods");
        if (revision !== renderRevision) return;
        const rollback = await call("hasModRollback");
        if (revision !== renderRevision) return;
        store.modMeta = (meta as Record<string, ModFileMeta>) || {};
        store.hasRollback = rollback;
        if (pack.loader !== "vanilla" && items.length) {
          checkedPack = pack.id;
          void refreshModStatuses(pack.id);
        }
      }
    }
    loadedPackTab = packTabKey;
  } else if (page === "Shirt") {
    const wardrobe = await call("wardrobeList").catch(() => []);
    if (revision !== renderRevision) return;
    store.wardrobe = wardrobe || [];
    const list = $("#wardrobe-drop-zone");
    if (list?.isConnected) list.innerHTML = renderWardrobeListHtml();
    const count = $("#wardrobe-count");
    if (count) count.textContent = String(store.wardrobe.length);
    return;
  } else if (page === "Camera") {
    return refreshScreenshots();
  } else return;
  paintPage();
}

function patchRegions(target: HTMLElement, source: HTMLElement) {
  const oldRegions = Array.from(target.children) as HTMLElement[];
  const newRegions = Array.from(source.children) as HTMLElement[];
  if (oldRegions.length !== newRegions.length ||
      oldRegions.some((node, i) => !node.dataset.pageRegion ||
        node.dataset.pageRegion !== newRegions[i].dataset.pageRegion)) {
    target.replaceChildren(...newRegions);
    for (const node of newRegions) rememberRegions(node);
    return;
  }
  newRegions.forEach((next, i) => {
    const node = oldRegions[i];
    const markup = next.innerHTML;
    if (renderedMarkup.get(node) === markup) return;
    if (next.firstElementChild?.hasAttribute("data-page-region")) patchRegions(node, next);
    else node.replaceChildren(...next.childNodes);
    renderedMarkup.set(node, markup);
  });
}

function rememberRegions(node: HTMLElement) {
  renderedMarkup.set(node, node.innerHTML);
  node.querySelectorAll<HTMLElement>("[data-page-region]").forEach(region =>
    renderedMarkup.set(region, region.innerHTML));
}

function paintPage(loadingPackTab = false) {
  stopPreview();
  const st = store.state;
  if (!st.defaultSteveUrl && (!st.users.length || st.users.some(user => !user.skinUrl))) {
    defaultSkin ??= api.call("defaultSteve").then((res: {value?: string}) => String(res?.value || "")).catch(() => "");
    void defaultSkin?.then(url => {
      if (!url) defaultSkin = undefined;
      if (store.state !== st || !url) return;
      st.defaultSteveUrl = url;
      if (store.page === "House" || store.page === "Users") paintPage();
    });
  }
  const p = currentPack();

  document.documentElement.dataset.theme = st.theme || "night";
  document.documentElement.dataset.density = st.density || "default";
  document.documentElement.dataset.font = st.fontStyle || "sans";
  syncAccent();
  document.documentElement.style.setProperty(
    "--bg-opacity",
    String(st.bgOpacity ?? 0.24),
  );
  document.body.classList.toggle("still", !st.motion);
  document.body.classList.toggle("low-spec", !!st.lowSpec);
  syncVisualBudget(st.playing);
  if (st.background) {
    bgLayer.style.backgroundImage = `url("shd-local://bg/${encodeURIComponent(st.background)}")`;
    bgLayer.classList.add("visible");
  } else {
    bgLayer.style.backgroundImage = "";
    bgLayer.classList.remove("visible");
  }

  const nextHeroBg = packCoverUrl(p);
  const changeCover = store.page === "House" && !!store.heroBgUrl &&
    store.heroBgUrl !== nextHeroBg && !!content.querySelector(".home-hero");
  if (store.heroBgUrl !== nextHeroBg) {
    store.heroPrevBgUrl = store.heroBgUrl;
    store.heroBgUrl = nextHeroBg;
  }

  syncCoverGlow();

  renderTitlebar();
  renderSidebar();
  renderPopover();
  renderAccountPopover();
  renderConsoleDrawer();

  let html = "";
  const nick = content.querySelector<HTMLInputElement>("#nickname");
  if (store.page === "House") html = renderHome();
  else if (store.page === "Boxes") html = renderPacks(loadingPackTab);
  else if (store.page === "Compass" && !content.querySelector("#catalog-grid")) html = renderCatalog();
  else if (store.page === "Shirt") html = renderSkins();
  else if (store.page === "Camera") html = renderScreenshots();
  else if (store.page === "Users") html = renderAccounts();
  else if (store.page === "Settings") html = renderSettings(latestUpdateState || (st.updateState as UpdateState));

  closeMenus();
  let root = content.firstElementChild as HTMLElement | null;
  const entering = root?.dataset.page !== store.page;
  const useRegions = ["House", "Boxes", "Users"].includes(store.page);
  if (entering || !root) {
    cancelScenes();
    disposeSkinViewer();
    root = document.createElement("div");
    root.className = "page-enter";
    if (st.motion && !st.lowSpec && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const enteringPage = root;
      enteringPage.classList.add("arriving");
      window.setTimeout(() => enteringPage.classList.remove("arriving"), 430);
    }
    root.dataset.page = store.page;
    root.innerHTML = html;
    if (useRegions) rememberRegions(root);
    content.replaceChildren(root);
    content.scrollTop = 0;
  } else if (useRegions) {
    const source = document.createElement("div");
    source.innerHTML = html;
    patchRegions(root, source);
  } else if (store.page !== "Compass") {
    if (store.page === "Shirt") disposeSkinViewer();
    root.innerHTML = html;
  }
  refreshActions();
  if (store.page === "Boxes" && store.packTab === "mods") displayModStatuses();
  if (markAnchor && (!markAnchor.isConnected || [...marked].some(row=>!row.isConnected))) resetSelection();
  if (store.page === "Compass") loadCatalog();
  else stopFeature?.();
  if (store.page === "House" || store.page === "Boxes") updateSampledPackAccents(content);
  if (store.page === "House") {
    if (changeCover && mayAnimate()) {
      const art = root.querySelector<HTMLImageElement>(".home-hero-bg:not(.is-prev)");
      void art?.decode().then(() => {
        if (!art.isConnected || !mayAnimate()) return;
        const light = document.createElement("i");
        light.className = "valley-light";
        art.after(light);
        const a = animateScene(light,[
          {opacity:0,transform:"translateX(8%)"},{opacity:.48,offset:.4},
          {opacity:0,transform:"translateX(-7%)"}
        ],790)!;
        a.finished.then(()=>light.remove(),()=>light.remove());
      }).catch(()=>{ /* Для недоступной обложки остаётся штатный фон. */ });
    }
    mountPalette(profileTheme=>savePreferences({profileTheme}));
    if (!entering && nick && !nick.isConnected) {
      const next = content.querySelector("#nickname");
      next?.replaceWith(nick);
    }
  }
  if (store.page === "House" || store.page === "Users") hydrateHead3D(content);
  syncTabPills(content);
  if (store.page === "Settings" && openUpdatesFromTray) {
    openUpdatesFromTray = false;
    $("#launcher-updates")?.scrollIntoView({ block: "center" });
  }
  if (store.page === "House" && store.heroPrevBgUrl) {
    const prior = root.querySelector(".home-hero-bg.is-prev");
    const url = store.heroPrevBgUrl;
    window.clearTimeout(heroFadeTimer);
    heroFadeTimer = window.setTimeout(() => {
      if (store.heroPrevBgUrl === url) store.heroPrevBgUrl = "";
      if (prior?.isConnected) prior.remove();
    }, 200);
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

  if (!splash.classList.contains("hide")) {
    splash.classList.add("hide");
    window.setTimeout(() => (splash.hidden = true), 260);
  }
}

async function run(fn: () => Promise<void>) {
  if (store.working) return;
  store.working = true;
  refreshActions();
  document.body.classList.add("busy");
  renderSidebar();
  try {
    await fn();
  } catch (e) {
    if (e instanceof ShownCrashError) return;
    const msg = humanizeError(e);
    const isCancel = msg === "Операция отменена пользователем";
    const errEl = modal.open ? modal.querySelector("#error") : null;
    if (errEl) errEl.textContent = msg;
    else notify(isCancel ? "Операция отменена" : msg, isCancel ? "info" : "error");
  } finally {
    store.working = false;
    refreshActions();
    document.body.classList.remove("busy");
    if (!archiveImporting && !store.launchingPackId && !store.queue.some((x) => x.status === "running")) {
      store.lastProgress = { text: "" };
    }
    renderTitlebar();
    renderSidebar();
    renderPopover();
    if (store.page === "Boxes") syncPackPlayButtons(content);
    syncHomePlayButton();
    if (openUpdatesFromTray) {
      store.page = "Settings";
      void render(false).catch(error => notify(error.message, "error"));
    }
  }
}

function launchGame(packId: string | undefined, world?: string) {
  if (!packId || store.launchingPackId === packId) return;
  if (store.launchingPackId || store.state.playing) {
    notify("Дождитесь завершения текущего запуска или закройте Minecraft", "info");
    return;
  }
  store.launchingPackId = packId;
  store.lastProgress = store.launchProgress = { text: "Запуск…", stage: "launch", launchPackId: packId };
  syncHomePlayButton();
  void (async () => {
    try {
      const message = await call("play", {packId, world});
      if (message) notify(String(message), "success");
    } catch (error) {
      if (!(error instanceof ShownCrashError)) notify(humanizeError(error), "error");
    } finally {
      store.launchProgress = { text: "" };
      store.launchingPackId = "";
      if (!store.queue.some(q => q.status === "running")) store.lastProgress = {text:""};
      if (!store.working) await run(render);
      if (store.page === "Boxes") syncPackPlayButtons(content);
      syncHomePlayButton();
    }
  })();
}

let packVersions: MinecraftVersion[] = [];
let packVersionFilters = { ...versionFilterDefaults };

function versionChannel(version?: MinecraftVersion): VersionChannel {
  if (version?.type === "old_beta" || version?.type === "old_alpha") return "classic";
  return version?.type === "snapshot" ? "snapshot" : "release";
}

function packVersionFilterActive() {
  return versionFilterKeys.some(key => packVersionFilters[key] !== versionFilterDefaults[key]);
}

function clearPackLoaderVersion() {
  modal.querySelector("#loader-picks")?.replaceChildren();
  const build = modal.querySelector<HTMLInputElement>("#build");
  if (build) build.value = "";
}

function refreshPackVersionFields(requested?: VersionChannel) {
  const channel = modal.querySelector<HTMLInputElement>("#channel");
  const channels = modal.querySelector<HTMLElement>("#pack-version-channels");
  const field = modal.querySelector<HTMLElement>("#pack-minecraft-field");
  if (!modal.open || !channel?.isConnected || !channels?.isConnected || !field?.isConnected) return;
  const previous = val("mc");
  const current = packVersions.find(version => version.id === previous);
  const candidate = requested || channel.value;
  const next = packVersionChannels(packVersionFilters).find(option => option.id === candidate)?.id || "release";
  const hadChannelFocus = channels.contains(document.activeElement);
  channel.value = next;
  channels.innerHTML = renderPackVersionChannels(next, packVersionFilters);
  if (hadChannelFocus) channels.querySelector<HTMLElement>(".is-active")?.focus({ preventScroll: true });
  field.innerHTML = renderPackVersionSelect(packVersions, next,
    requested && versionChannel(current) !== next ? "" : previous, packVersionFilters, modal.dataset.savedMc);
  if (previous !== val("mc")) clearPackLoaderVersion();

  const trigger = modal.querySelector<HTMLElement>('[popovertarget="pack-version-filter"]');
  trigger?.classList.toggle("has-version-filter", packVersionFilterActive());
  for (const key of versionFilterKeys) {
    const input = modal.querySelector<HTMLInputElement>("#pack-version-" + key);
    if (input) input.checked = packVersionFilters[key];
  }
  const popover = modal.querySelector<HTMLElement>("#pack-version-filter:popover-open");
  if (trigger && popover) placePicker(popover, trigger, true);
}

function modalRequestIsCurrent() {
  const view = content.firstElementChild;
  const body = modal.firstElementChild;
  const open = modal.open;
  const page = store.page;
  const packId = currentPack()?.id;
  return () => view?.isConnected && store.page === page && currentPack()?.id === packId &&
    modal.isConnected && modal.open === open && modal.firstElementChild === body;
}

const packAccentPalette = [
  ["#00f0ff", "Бирюзовый"],
  ["#10b981", "Изумрудный"],
  ["#f59e0b", "Янтарный"],
  ["#ef4444", "Красный"],
  ["#a855f7", "Фиолетовый"],
  ["#3b82f6", "Синий"],
  ["neutral", "Нейтральный"],
];

function refreshPackAccent() {
  const field = modal.querySelector<HTMLInputElement>("#pack-icon-color");
  if (!field?.isConnected || !field.dataset.optimal) return;
  const optimal = field.dataset.optimal;
  const current = field.value || optimal;
  const rgb = packAccentRgb(current);
  modal.querySelector<HTMLElement>("#pack-icon-btn")?.style.setProperty("--pack-accent", rgb);
  modal.querySelector<HTMLElement>(".pack-accent-toggle")?.style.setProperty("--swatch", rgb);
  modal.querySelectorAll<HTMLButtonElement>("[data-pack-color]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.packColor === current));
  });
  const custom = modal.querySelector<HTMLInputElement>("#pack-accent-custom");
  if (custom) custom.value = current === "neutral" ? "#8e8e8e" : current;
  const hex = modal.querySelector<HTMLElement>("#pack-accent-hex");
  if (hex) hex.textContent = current === "neutral" ? "Нейтральный" : current.toUpperCase();
  const label = custom?.closest<HTMLElement>(".pack-accent-custom");
  label?.style.setProperty("--swatch", rgb);
  label?.classList.toggle("is-current", !packAccentPalette.some(([value]) => value === current));
  const reset = modal.querySelector<HTMLButtonElement>("#pack-accent-reset");
  if (reset) reset.hidden = !field.value || field.value === optimal;
}

function choosePackAccent(value: unknown) {
  const field = modal.querySelector<HTMLInputElement>("#pack-icon-color");
  if (!field?.isConnected) return;
  const color = normalizePackIconColor(value);
  field.value = color === field.dataset.optimal ? "" : color || "";
  refreshPackAccent();
}

function updatePackIconPreview() {
  const field = modal.querySelector<HTMLInputElement>("#pack-icon-color");
  const preview = modal.querySelector<HTMLElement>("#pack-icon-btn .pack-icon-image");
  if (!field?.isConnected || !preview?.isConnected) return;
  const pack = {
    icon: val("pack-icon-val") || "auto",
    loader: val("loader") || "vanilla",
    autoIconUrl: modal.dataset.autoIcon || "",
  };
  preview.innerHTML = PackIcon(pack, 64);
  field.dataset.optimal = defaultPackAccent(pack);
  refreshPackAccent();
  modal.querySelectorAll<HTMLElement>("[data-cmd^='pickModalIconPreset:']").forEach(element => {
    const selected = element.dataset.cmd === `pickModalIconPreset:${pack.icon}`;
    element.classList.toggle("is-active", selected);
    element.setAttribute("aria-pressed", String(selected));
  });
  void samplePackAccent(pack)?.then(color => {
    if (!color || !field.isConnected || !modal.open || val("pack-icon-val") !== pack.icon) return;
    field.dataset.optimal = color;
    refreshPackAccent();
  });
}

function selectPackIcon(value: string) {
  const field = modal.querySelector<HTMLInputElement>("#pack-icon-val");
  const color = modal.querySelector<HTMLInputElement>("#pack-icon-color");
  if (!field?.isConnected || !color?.isConnected) return;
  field.value = value;
  color.value = "";
  updatePackIconPreview();
}

async function editPackModal(p?: Pack & { recommended?: number; autoIconUrl?: string }) {
  const isCurrent = modalRequestIsCurrent();
  let list: MinecraftVersion[] = [];
  try {
    list = await call("versions");
  } catch (e) {
    if (!p) throw e;
  }
  if (!isCurrent()) return;
  if (p && !list.some((i) => i.id === p.mc)) {
    list.unshift(minecraftVersion(p.mc, "release", false));
  }
  packVersions = list;
  packVersionFilters = readVersionFilters(store.state);
  const startingChannel = versionChannel(list.find(version => version.id === p?.mc));
  const channel = packVersionChannels(packVersionFilters).find(option => option.id === startingChannel)?.id || "release";
  const curIcon = p?.icon || "auto";
  const curLoader = p?.loader || "vanilla";
  const appearance = { icon: curIcon, loader: curLoader, iconColor: p?.iconColor, autoIconUrl: p?.autoIconUrl };
  const sourcePacks = store.state.packs.filter(pack => pack.id !== p?.id);
  const copyLabel = "Перенос управления и списка серверов";
  const accountOptions = [
    { value: "", label: "По умолчанию (активный в шапке)" },
    ...store.state.users.map(user => ({
      value: user.id,
      label: user.name,
      detail: user.kind,
      image: `<span class="picker-icon" aria-hidden="true">${AvatarHead(user, 20)}</span>`,
    })),
  ];

  modal.innerHTML = `<div class="stack pack-edit-form">
    <h2>${p ? "Настройки сборки" : "Новая сборка"}</h2>

    <div class="stack pack-edit-body">
    <div>
      <div class="row pack-icon-heading">
        <button type="button" id="pack-icon-btn" data-cmd="toggleModalIconPicker" class="pack-icon-trigger pack-accent-preview"
          aria-expanded="false" aria-controls="pack-icon-picker" style="${packAccentStyle(appearance)}"
          aria-label="Выбрать иконку сборки" title="Выбрать иконку сборки">
          <span class="pack-icon-image">${PackIcon(appearance, 64)}</span>
          <span class="pack-icon-edit-badge" aria-hidden="true">${icon("Pencil", 11)}</span>
        </button>
        <div class="stack grow" style="gap:5px">
          <small>Название и иконка сборки</small>
          <input class="ui-input" placeholder="Например, Create Техномагия" id="name" maxlength="60" value="${esc(p?.name)}">
        </div>
        <input type="hidden" id="pack-icon-val" value="${esc(curIcon)}">
        <input type="hidden" id="pack-icon-color" value="${normalizePackIconColor(p?.iconColor) || ""}">
      </div>
      <div id="pack-icon-picker" class="pack-icon-picker" inert>
        <div class="pack-icon-picker-clip">
          <div class="icon-picker-panel">
            <div class="row pack-icon-actions">
              ${Button({ cmd: "pickModalIconPreset:auto", label: "Авто (из модов / загрузчика)", ico: "Sparkles", active: curIcon === "auto" })}
              ${Button({ cmd: "pickModalIconFile", label: "Загрузить свою", ico: "ImageIcon" })}
              <button type="button" class="ui-btn pack-accent-toggle" data-cmd="togglePackAccent" aria-expanded="false" aria-controls="pack-accent-panel">
                <span class="pack-accent-dot" aria-hidden="true"></span>Подсветка карточки ${icon("ChevronDown", 14)}
              </button>
            </div>
            <div id="pack-accent-panel" class="pack-accent-panel" inert>
              <div class="pack-accent-clip">
                <div class="row pack-accent-controls">
                  <div class="row pack-accent-palette" role="group" aria-label="Пресеты подсветки">
                    ${packAccentPalette.map(([color, label]) => `<button type="button" class="pack-accent-swatch" data-pack-color="${color}" data-cmd="choosePackAccent:${color}" style="--swatch:${packAccentRgb(color)}" aria-label="${label}" title="${label}" aria-pressed="false"></button>`).join("")}
                  </div>
                  <label class="ui-btn pack-accent-custom">
                    Свой цвет… <small id="pack-accent-hex"></small>
                    <input type="color" id="pack-accent-custom" aria-label="Свой цвет подсветки">
                  </label>
                  <button type="button" class="ui-btn" id="pack-accent-reset" data-cmd="choosePackAccent" hidden>Сбросить</button>
                </div>
              </div>
            </div>
            <div class="emblem-grid">
              ${emblems.map(
                (em) => `<button type="button" data-cmd="pickModalIconPreset:emblem:${em.id}" class="emblem-tile" style="--pack-accent:${packAccentRgb(em.color)}" title="${esc(em.label)}">
                  ${packArtIcon(em.url, 36)}
                  <span>${esc(em.label)}</span>
                </button>`,
              ).join("")}
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="row pack-version-row">
      <div class="stack pack-version-channel">
        <small>Канал версий</small>
        <div id="pack-version-channels">${renderPackVersionChannels(channel, packVersionFilters)}</div>
        <input type="hidden" id="channel" value="${esc(channel)}">
      </div>
      <div class="row pack-version-field">
        <div class="grow" id="pack-minecraft-field">${renderPackVersionSelect(list, channel, p?.mc || "", packVersionFilters, p?.mc)}</div>
        ${Button({
          ico: "SlidersHorizontal", variant: "icon", title: "Фильтр версий Minecraft",
          extraClass: "version-filter-trigger" + (packVersionFilterActive() ? " has-version-filter" : ""),
          attrs: 'popovertarget="pack-version-filter" aria-controls="pack-version-filter" aria-haspopup="dialog" aria-expanded="false"',
        })}
        ${renderPackVersionFilter(packVersionFilters)}
      </div>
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

    <div class="pack-advanced">
      <button type="button" class="pack-advanced-toggle" aria-expanded="false" aria-controls="pack-advanced-body">
        <span aria-hidden="true">▸</span> Дополнительно
      </button>
      <div id="pack-advanced-body" class="pack-advanced-body" inert>
        <div class="pack-advanced-clip"><div class="stack pack-advanced-fields">
        ${createCustomSelect("packAccount", "Аккаунт для запуска", accountOptions, p?.accountId || "")}
        ${sourcePacks.length ? `<div class="row pack-copy-row">
          ${createCustomSelect("copyPrefsFrom", copyLabel, [
            { value: "", label: "Не копировать" },
            ...sourcePacks.map(pack => ({ ...packOption(pack), detail: pack.mc })),
          ], "")}
          ${p ? Button({ cmd: `copyPrefsNow:${p.id}`, label: "Скопировать сейчас", ico: "Copy" }) : ""}
        </div>` : ""}
        ${
          p
            ? `<div class="row" style="gap:8px">
                ${Button({ cmd: "pickPackCover", label: p.cover ? "Сменить обложку" : "Выбрать обложку", ico: "Camera" })}
                ${p.cover ? Button({ cmd: "clearPackCover", label: "Сбросить обложку", ico: "ImageOff", variant: "ghost" }) : ""}
              </div>`
            : ""
        }
        ${Field(`Память ОЗУ, МБ (0 — ${store.state.defaultRam ? "из настроек" : "авто"})`, `<input type="number" class="ui-input" min="0" max="${ramLimit(store.state.mb)}" id="ram" value="${Math.min(p?.ram || 0, ramLimit(store.state.mb))}">`)}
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
        </div></div>
      </div>
    </div>
    </div>
    <footer class="split pack-edit-footer">
      <small class="danger" id="error" role="status"></small>
      <div class="row">
        ${Button({ cmd: "cancel", label: "Отмена" })}
        ${Button({ cmd: "savePack", label: p ? "Сохранить" : "Создать сборку", ico: "Check", variant: "primary" })}
      </div>
    </footer>
  </div>`;

  modal.dataset.id = p?.id || "";
  modal.dataset.savedMc = p?.mc || "";
  modal.dataset.autoIcon = p?.autoIconUrl || "";
  const advanced = modal.querySelector<HTMLButtonElement>(".pack-advanced-toggle");
  const advancedBody = modal.querySelector<HTMLElement>("#pack-advanced-body");
  if (advanced && advancedBody) {
    advanced.onclick = () => {
      const expanded = advanced.getAttribute("aria-expanded") !== "true";
      advanced.setAttribute("aria-expanded", String(expanded));
      advancedBody.inert = !expanded;
    };
  }
  showWindowDialog(modal);
  updatePackIconPreview();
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
  showWindowDialog(modal);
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
    </div>
    <input type="hidden" id="import-path" value="${esc(info.path)}">
    <div class="split">
      ${Button({ cmd: "cancel", label: "Отмена" })}
      ${Button({ cmd: "confirmImport", label: "Импортировать", ico: "Download", variant: "primary" })}
    </div>
  </div>`;
  showWindowDialog(modal);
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
  showWindowDialog(modal);
}

type LauncherScan = { checked: number; instances: ExternalInstance[] };
let cachedExternalPacks: ExternalInstance[] = [];
let scanRequest: Promise<LauncherScan> | undefined;
let launcherScan: LauncherScan | undefined;
let transferringExternalPack = false;
let includeExternalWorlds = true;

const importSpinner = '<span class="import-spinner" aria-hidden="true"></span>';

function renderImportModal(tab: "file" | "launcher", scanning = false, error = "") {
  modal.innerHTML = `<div class="stack">
    <h2>Импорт и перенос сборок</h2>
    ${Tabs([
      { id: "file", label: "Из файла", ico: "FolderOpen" },
      { id: "launcher", label: "Из другого лаунчера", ico: "Boxes" },
    ], tab, "importTab")}
    ${tab === "file" ? `<div class="stack">
      <p>Выберите или перетащите сюда файл .mrpack, .zip или архив ShdwnCraft.</p>
      <div class="row">${Button({ cmd: "inspectImport", label: "Выбрать файл сборки…", ico: "FolderOpen", variant: "primary" })}</div>
    </div>` : `<div class="stack">
      ${scanning ? `<div class="import-status" role="status">${importSpinner}Ищем сборки в других лаунчерах…</div>`
        : launcherScan ? `<small>Проверено лаунчеров: ${launcherScan.checked} · Найдено сборок: ${cachedExternalPacks.length}</small>` : ""}
      <div class="split">
        ${Button({ cmd: "pickExternalLauncherDir", label: "Выбрать папку вручную…", disabled: scanning })}
        ${Button({ cmd: "importTab:launcher", label: "Обновить", ico: "RefreshCw", variant: "ghost",
          disabled: scanning, extraClass: scanning ? "import-refreshing" : "" })}
      </div>
      ${!scanning && cachedExternalPacks.some(item => !item.isSharedRoot) ? `
        <label class="row"><input id="import-ext-saves" type="checkbox" class="ui-switch" ${includeExternalWorlds ? "checked" : ""}>
        <small>Перенести также миры</small></label>` : ""}
      ${scanning ? `<div class="import-skeletons" aria-hidden="true">${'<div class="import-skeleton"><i></i><i></i></div>'.repeat(3)}</div>`
        : error ? "" : cachedExternalPacks.length ? `<div class="item-list external-import-list">
          ${cachedExternalPacks.map((item, i) => `<div class="item-row">
            <div class="grow external-import-name">
              <strong title="${esc(item.name)}">${esc(item.name)}</strong>
              <small>${esc(item.launcher)} · ${item.isSharedRoot
                ? `Общая папка · Версий: ${item.availableVersions.length} · Модов: ${item.modsCount} · Миров: ${item.worldsCount}`
                : `${esc(item.mc)} · ${esc(loaderLabel(item.loader))} · Модов: ${item.modCount}${item.hasSaves ? " · Есть миры" : ""}`}
              </small>
            </div>
            ${Button({ cmd: `importExt:${i}`, label: "Перенести", ico: "Download", variant: "primary" })}
          </div>`).join("")}
        </div>` : '<div class="empty">Готовые сборки других лаунчеров на этом компьютере не найдены.</div>'}
    </div>`}
    <small id="error" class="danger" role="alert">${esc(error)}</small>
    <div class="split"><span></span>${Button({ cmd: "cancel", label: "Закрыть" })}</div>
  </div>`;
  showWindowDialog(modal);
  syncTabPills(modal);
}

function openImportModal(tab: "file" | "launcher" = "file") {
  if (transferringExternalPack) return;
  if (tab === "file") {
    renderImportModal(tab);
    return;
  }
  renderImportModal(tab, true);
  const view = modal.firstElementChild;
  scanRequest ||= call("detectExternalLaunchers").finally(() => { scanRequest = undefined; });
  void scanRequest.then(result => {
    if (!modal.open || modal.firstElementChild !== view) return;
    launcherScan = result;
    cachedExternalPacks = result.instances;
    renderImportModal(tab);
  }, error => {
    if (!modal.open || modal.firstElementChild !== view) return;
    launcherScan = undefined;
    cachedExternalPacks = [];
    renderImportModal(tab, false, "Не удалось завершить поиск. " + error.message);
  });
}

function showSharedImport(item: ExternalInstance & { isSharedRoot: true }, index: number) {
  const defaultName = `${item.launcher.replace(" / TL Legacy", "")} ${item.mc}`.slice(0, 60);
  const choices: { key: keyof ExternalCopyOptions; label: string; bytes?: number }[] = [
    { key: "copyMods", label: "Моды и настройки", bytes: item.modsBytes },
    { key: "copyWorlds", label: "Миры", bytes: item.worldsBytes },
    { key: "copyPacks", label: "Ресурспаки и шейдеры", bytes: item.packsBytes },
    { key: "copySettings", label: "Управление и список серверов", bytes: item.settingsBytes },
  ];
  modal.innerHTML = `<div class="stack external-import-options">
    <h2>Перенос общей папки</h2>
    <label class="stack">Название новой сборки
      <input class="ui-input" id="external-import-name" maxlength="60" value="${esc(defaultName)}">
    </label>
    ${createCustomSelect("external-import-version", "Версия игры и загрузчик",
      item.availableVersions.map((version, i) => ({
        value: String(i),
        label: `${version.mc} · ${loaderLabel(version.loader)}${version.build ? " " + version.build : ""}`,
      })), "0")}
    ${item.detectedModsVersion ? `<small>По модам определили Minecraft ${esc(item.mc)} · ${esc(loaderLabel(item.loader))}.</small>` : ""}
    <fieldset class="external-import-choices">
      <legend>Что перенести</legend>
      ${choices.map(({ key, label, bytes }) => `<label class="external-import-choice">
        <input id="${key}" type="checkbox" ${item[key] ? "checked" : "disabled"}>
        <span>${label}${key === "copyPacks" && item.copyPacks ? '<small>Включая скриншоты</small>' : ""}</span>
        <small>${item[key] ? fmtBytes(bytes || 0) : "Пусто"}</small>
      </label>`).join("")}
    </fieldset>
    <small id="error" class="danger" role="alert"></small>
    <div class="split">
      ${Button({ cmd: "externalImportBack", label: "Отмена" })}
      ${Button({ cmd: `confirmExternalImport:${index}`, label: "Начать перенос", ico: "Download", variant: "primary" })}
    </div>
  </div>`;
}

async function transferExternalPack(item: ExternalInstance, button: HTMLButtonElement, options: object) {
  if (transferringExternalPack) return;
  transferringExternalPack = true;
  const previousLabel = button.innerHTML;
  const controls = [...modal.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
    "button:enabled, input:enabled",
  )];
  controls.forEach(el => el.disabled = true);
  button.innerHTML = importSpinner + '<span>Переносим…</span>';
  modal.querySelector("#error")?.replaceChildren();
  const panel = document.createElement("section");
  panel.className = "external-import-progress stack";
  panel.innerHTML = `<div class="split"><span role="status">Определяем версию игры и загрузчик…</span><small>0%</small></div>
    <div class="bar" role="progressbar" aria-label="Перенос сборки" aria-valuenow="0"><span></span></div>`;
  modal.firstElementChild?.append(panel);
  try {
    const message = await call("importExternalLauncher", { ...item, ...options });
    await new Promise(resolve => setTimeout(resolve, 450));
    notify(message, "success");
    modal.close();
    store.page = "Boxes";
    store.packView = "detail";
    await render();
  } finally {
    transferringExternalPack = false;
    panel.remove();
    controls.forEach(el => { if (el.isConnected) el.disabled = false; });
    if (button.isConnected) button.innerHTML = previousLabel;
  }
}

let project: any;
async function combinedDetails(item:any,payload:any) {
  const responses = await Promise.allSettled(sources(item).map(async row => ({
    item:row, info:await call("getCatalogProjectDetails",{...payload,source:row.source,key:row.key})
  })));
  const entries = responses.flatMap(r=>r.status==="fulfilled"?[r.value]:[]);
  if (!entries.length) throw (responses[0] as PromiseRejectedResult).reason;
  const primary = entries.find(e=>e.item.source===payload.source) || entries[0];
  const versions = mergeVersions(entries);
  const installedEntry = entries.find(e=>e.info.installed);
  const local = installedEntry?.info.versions.find((v:any)=>v.id===installedEntry.info.installedVersion);
  const newer = local && mergeVersions([installedEntry]).find((v:any)=>v.recommended &&
    Date.parse(v.datePublished)>Date.parse(local.datePublished));
  return {...primary.info, versions, entries, newer, installed:entries.some(e=>e.info.installed),
    compatibilityConfirmed:entries.length===responses.length && entries.every(e=>e.info.compatibilityConfirmed)};
}
function pickRelease(info:any) {
  const version = info.versions.find((v:any)=>v.recommended);
  return version && {source:version.source,key:version.key,versionId:version.id};
}

async function showProjectInfoModal(
  item: any,
  argCmd: string,
  packId = currentPack()?.id || "",
) {
  const source = item.source || store.filter.source,
    type = argCmd.startsWith("featInstall") ? "modpack" : store.filter.type;
  const payload = {
    source,
    type,
    packId,
    key: item.key,
    name: item.name,
    cover: item.gallery || item.image,
    icon: item.image,
  };
  const view = content.firstElementChild;
  const previousModalContent = modal.firstElementChild;
  const wasOpen = modal.open;
  const info = await combinedDetails(item,payload);
  if (!info.entries.some((entry:any)=>entry.item.source===payload.source)) {
    payload.source=info.entries[0].item.source;
    payload.key=info.entries[0].item.key;
  }
  if (!view?.isConnected || view !== content.firstElementChild || !modal.isConnected ||
      modal.open !== wasOpen || modal.firstElementChild !== previousModalContent) return;
  const previousTab = modal.open && modal.id === "catalog-detail-modal" ? project.tab : "about";
  rememberProjectEvidence({ ...info, ...payload });
  project = { info, item, argCmd, payload, limit: 5, onlyForMyPack: type !== "modpack" && !!packId };
  const links = info.links || {};
  const actions = [
    ["Открыть на " + providers[payload.source], info.url],
    ["Исходный код", links.source_url || links.sourceUrl],
    ["Discord", links.discord_url || links.discordUrl],
    ["Wiki", links.wiki_url || links.wikiUrl],
  ];
  const recentVersions = [...info.versions]
    .sort((a, b) => Date.parse(b.datePublished) - Date.parse(a.datePublished))
    .flatMap(version => version.gameVersions || []);
  const gameVersions = [...new Set<string>([...recentVersions, ...(info.gameVersions || [])])];
  const visibleVersions = gameVersions.slice(0, 7).map(esc).join(", ");
  const moreVersions = gameVersions.length > 7
    ? `<details class="project-versions">
         <summary>+ ещё ${gameVersions.length - 7}</summary>
         ${gameVersions.slice(7).map(esc).join(", ")}
       </details>`
    : "";
  const license = info.license?.name || info.license?.id || (typeof info.license === "string" && info.license);
  const metadata = [
    ["Загрузки", Number(info.downloads || 0).toLocaleString("ru")],
    ["Обновлено", releaseDate(info.updated || info.versions[0]?.datePublished)],
    ["Загрузчики", (info.loaders || []).map(loaderLabel).join(", ")],
    ["Версии игры", visibleVersions],
    ["Лицензия", license],
    ["Обязательные зависимости", info.dependencies?.join(", ") || "Не указаны"],
  ];
  modal.id = "catalog-detail-modal";
  modal.innerHTML = `<div class="project-layout">
    <section class="project-main">
      <header class="project-header">
        ${catalogIcon(info.icon_url || item.image)}
        <div class="grow"><h2 id="project-title"></h2><small id="project-author"></small></div>
        ${type === "modpack" ? "" : packSelect("detail-target", packId)}
        ${Button({cmd:"detailInstall",label:"Установить",variant:"primary",disabled:type !== "modpack" && !packId})}
      </header>
      <div id="detail-tabs"></div>
      <div id="detail-body"></div>
    </section>
    <aside class="project-aside">
      <div class="project-aside-head"><strong>О проекте</strong>${Button({cmd:"cancel",variant:"icon",ico:"X",title:"Закрыть"})}</div>
      <div class="provider-line">${info.entries.map(({item:row}:any,i:number)=>info.entries.length===1 ? labels({...row,alternative:undefined}) :
        Button({cmd:"detailSource:"+i,label:providers[row.source],variant:row.source===payload.source?"primary":"ghost"})).join("")}</div>
      <dl>${metadata.map(([label, value]) => `<dt>${label}</dt>
        <dd>${label === "Версии игры" ? (visibleVersions || "Нет данных") + moreVersions : esc(value || "Нет данных")}</dd>`
      ).join("")}</dl>
      ${actions.filter(([,url]) => /^https:\/\//i.test(url || "")).map(([label,url]) =>
        Button({cmd:"openSite:"+url,label,ico:"ExternalLink",variant:"ghost"})).join("")}
    </aside>
  </div>`;
  modal.querySelector("#project-title")!.textContent = String(info.title || item.name || "");
  modal.querySelector("#project-author")!.textContent = String(item.author || "");
  showWindowDialog(modal);
  syncProjectInstallButtons();
  await detailTab(previousTab);
}

function catalogIcon(url?: string) {
  const src = remoteImageUrl(url);
  return src ? `<img class="catalog-icon" referrerpolicy="no-referrer" src="${esc(src)}" alt="">`
    : `<span class="catalog-icon">${icon("Boxes",24)}</span>`;
}

function releaseDate(date?: string) {
  return date && Number.isFinite(Date.parse(date))
    ? new Date(date).toLocaleDateString("ru", {day:"numeric",month:"short",year:"numeric"}) : "Дата не указана";
}

const releaseTypes: Record<string,string> = {release:"Релиз",beta:"Бета",alpha:"Альфа"};

function releaseMeta(v: any) {
  const type = releaseTypes[v.releaseType] ? v.releaseType : "release";
  return `<small class="release-meta"><i class="release-dot ${type}"></i>${releaseTypes[type]} · ${releaseDate(v.datePublished)}${v.size ? " · " + fmtBytes(v.size) : ""}</small>`;
}

async function loadChanges(versions: any[]) {
  const pending = versions.filter(v => v.changelog == null && v.source === "cf");
  if (!pending.length) return;
  const changes = await call("catalogChanges", {key:pending[0].key,ids:pending.map(v => v.id)});
  pending.forEach((v,i) => v.changelog = changes[i]);
}

function showChanges(el: HTMLElement, v: any) {
  el.replaceChildren(description(v.changelog ?? "Не удалось получить список изменений.", v.source === "mr"));
  if (v.changelog === "") el.textContent = "Автор не добавил описание изменений.";
}

async function releaseFeed() {
  const target = modal.querySelector("#detail-body");
  if (!target?.isConnected || !modal.open) return;
  const current = project;
  const {info,limit} = current;
  const visible = info.versions.slice(0,limit);
  await loadChanges(visible.slice(-5));
  if (!target.isConnected || !modal.open || project !== current || project.tab !== "changes" || project.limit !== limit) return;
  target.innerHTML = visible.map((v:any) => `<article class="release-card">
    <div class="split"><strong>${esc(v.versionNumber || v.fileName)}</strong>${releaseMeta(v)}</div>
    <small>Minecraft ${esc(v.gameVersions.join(", "))}</small>
    <div class="release-copy"></div></article>`).join("") || "Пока нет выпусков.";
  target.querySelectorAll<HTMLElement>(".release-copy").forEach((el,i) => showChanges(el,visible[i]));
  if (limit < info.versions.length) target.insertAdjacentHTML("beforeend",Button({cmd:"moreChanges",label:"Показать ещё"}));
}

function versionFilter(id: string, label: string, options: string[], format = (s:string)=>s) {
  return createCustomSelect(id, label, [
    { value: "", label },
    ...[...new Set(options)].map(value => ({ value, label: format(value) })),
  ], "", { showLabel: false });
}

function versionRows() {
  const list = modal.querySelector("#version-list");
  const check = modal.querySelector<HTMLInputElement>("#version-compatible");
  if (!list?.isConnected || !check?.isConnected) return;
  const compatible = project.onlyForMyPack && !!project.payload.packId;
  const search = val("version-search").trim().toLowerCase();
  list.innerHTML = project.info.versions.map((v:any,i:number) => {
    if ((val("version-provider") && !v.both && v.source !== val("version-provider")) || (compatible && !v.compatible) ||
        (val("version-game") && !v.gameVersions.includes(val("version-game"))) ||
        (val("version-loader") && !v.loaders.includes(val("version-loader"))) ||
        (val("version-type") && v.releaseType !== val("version-type")) ||
        ![v.versionNumber,v.fileName,...v.gameVersions,...v.loaders].join(" ").toLowerCase().includes(search)) return "";
    return `<article class="version-row ${v.compatible ? "" : "unavailable"}" data-version-row="${i}">
      <details data-version="${i}"><summary><strong>${esc(v.versionNumber || v.fileName)}</strong>
        <small>${v.both?"Modrinth · CurseForge":providers[v.source]}${v.recommended?" · Рекомендуется":""}</small>
        ${releaseMeta(v)}<small>${esc([...v.loaders.map(loaderLabel), ...v.gameVersions].join(" · "))}</small>
      </summary><div class="release-copy">Загружаем изменения…</div></details>
      ${!v.available && v.source==="cf" ? Button({cmd:"openSite:https://www.curseforge.com/projects/"+v.key+"/files/"+v.id,label:"На сайте",ico:"ExternalLink"}) :
        Button({cmd:"detailInstall:"+i,label:"Установить",disabled:!v.compatible || !!project.targetPending})}
    </article>`;
  }).join("");
  if (!list.childElementCount) {
    const hasCompatible = project.info.versions.some((version: any) => version.compatible);
    const target = store.state.packs.find(pack => pack.id === project.payload.packId);
    const result = getCompatibilityReason({
      ...project.info, type: project.payload.type,
      compatible: hasCompatible || (project.info.compatibilityConfirmed ? false : null),
    }, target);
    const reason = hasCompatible ? "По выбранным фильтрам версий нет." : result.text || result.badge;
    list.innerHTML = compatible
      ? `<div class="version-empty">
          <span class="compatibility-reason" title="${esc(reason)}">${esc(reason)}</span>
          <button type="button" class="compatibility-link" data-cmd="showAllProjectVersions">Показать все версии</button>
        </div>`
      : '<p class="compatibility-reason">По выбранным фильтрам версий нет.</p>';
  }
  list.querySelectorAll<HTMLDetailsElement>("details").forEach(el => {
    el.ontoggle = () => {
      if (!el.open) return;
      const v = project.info.versions[Number(el.dataset.version)];
      void run(async () => {
        await loadChanges([v]);
        const copy = el.querySelector<HTMLElement>(".release-copy");
        if (copy?.isConnected && el.open && modal.open) showChanges(copy, v);
      });
    };
  });
}

async function detailTab(tab: string) {
  const tabs = modal.querySelector("#detail-tabs");
  const el = modal.querySelector<HTMLElement>("#detail-body");
  if (!tabs?.isConnected || !el?.isConnected || !project || !modal.open) return;
  const { info, payload, item } = project;
  project.tab = tab;
  if (!tabs.childElementCount) tabs.innerHTML = Tabs([
    {id:"about",label:"Описание"}, {id:"media",label:"Галерея"},
    {id:"changes",label:"Список изменений"}, {id:"versions",label:"Версии"},
  ], tab, "detailTab");
  tabs.querySelectorAll<HTMLElement>('[data-cmd^="detailTab:"]').forEach(button => {
    const selected = button.dataset.cmd === "detailTab:" + tab;
    button.classList.toggle("is-active", selected);
    if (button.hasAttribute("aria-selected")) button.setAttribute("aria-selected", String(selected));
  });
  syncTabPills(modal);
  el.scrollTop = 0;
  if (tab === "about") {
    el.replaceChildren(description(info.body || item.desc || "Описание пока не добавлено.",payload.source === "mr"));
  } else if (tab === "media") {
    const videos = info.videos.filter((v: { id?: string } | null) =>
      typeof v?.id === "string" && /^[\w-]{11}$/.test(v.id)).map(({ id }: { id: string }) => `
        <iframe loading="lazy" sandbox="allow-scripts allow-same-origin allow-presentation"
          referrerpolicy="strict-origin-when-cross-origin" title="Видео проекта"
          src="https://www.youtube.com/embed/${id}"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowfullscreen></iframe>
        <div class="row">${Button({
          cmd: `openSite:https://www.youtube.com/watch?v=${id}`,
          label: "Открыть на YouTube",
          ico: "ExternalLink",
          variant: "ghost",
        })}</div>`).join("");
    const photos = info.gallery.map((url: string, i: number) => {
      const src = remoteImageUrl(url);
      return src ? `<button class="gallery-photo" data-cmd="detailShot:${i}"><img loading="lazy" referrerpolicy="no-referrer" src="${esc(src)}" alt=""><span>${esc(info.captions?.[i] || "Снимок " + (i+1))}</span></button>` : "";
    }).join("");
    el.innerHTML = videos || photos ? videos + `<div class="photo-grid">${photos}</div>` : "У проекта пока нет фото и видео.";
  } else if (tab === "changes") {
    el.textContent = "Загружаем изменения…";
    project.limit = 5;
    await releaseFeed();
  } else {
    const selected = payload.type !== "modpack" && payload.packId;
    el.innerHTML = `<div class="version-filters">
      <label class="row"><input type="checkbox" class="ui-switch" id="version-compatible" ${selected && project.onlyForMyPack ? "checked" : ""} ${selected ? "" : "disabled"}>Только для моей сборки</label>
      <input class="ui-input" id="version-search" placeholder="Найти версию">
      ${info.entries.length>1 ? versionFilter("version-provider","Все источники",["mr","cf"],s=>providers[s]) : ""}
      ${versionFilter("version-game","Версия игры",info.versions.flatMap((v:any)=>v.gameVersions))}
      ${versionFilter("version-loader","Загрузчик",info.versions.flatMap((v:any)=>v.loaders),loaderLabel)}
      ${versionFilter("version-type","Тип выпуска",Object.keys(releaseTypes),s=>releaseTypes[s])}
    </div><div id="version-list"></div>`;
    el.querySelector<HTMLElement>(".version-filters")!.oninput = event => {
      const input = event.target;
      if (input instanceof HTMLInputElement && input.id === "version-compatible") {
        project.onlyForMyPack = input.checked;
      }
      versionRows();
    };
    versionRows();
  }
}

const selectedModal = document.createElement("dialog");
selectedModal.id = "catalog-selected-modal";
document.body.append(selectedModal);
installCustomSelects();
const selectedItems = () => [...store.catalogSelected.values()];
type SelectedCatalogItem = ReturnType<typeof selectedItems>[number];
type CatalogProjectRef = { source: string; type: string; key: string; alternative?: unknown };
const projectEvidence = new Map<string, CatalogEvidence>();
const batchChecks = new Map<string, CatalogCheck>();
const evidenceKey = (item: CatalogProjectRef) => JSON.stringify([item.source, item.type, item.key]);
const batchCheckKey = (item: CatalogProjectRef, pack: Pack) =>
  JSON.stringify([pack.id, pack.mc, pack.loader, evidenceKey(item)]);

function rememberProjectEvidence(item: CatalogProjectRef & CatalogEvidence) {
  if (projectEvidence.size >= 150) projectEvidence.delete(projectEvidence.keys().next().value!);
  const key = evidenceKey(item);
  const previous = projectEvidence.get(key);
  projectEvidence.set(key, {
    type: item.type,
    loaders: item.loaders?.length ? item.loaders : previous?.loaders,
    gameVersions: item.gameVersions?.length ? item.gameVersions : previous?.gameVersions,
    versions: item.versions || previous?.versions,
  });
}

function reasonForProject(item: CatalogProjectRef, pack?: Pack, check?: CatalogCheck) {
  const evidence = projectEvidence.get(evidenceKey(item));
  const checked = check?.evidence;
  return getCompatibilityReason({
    type: item.type,
    loaders: [...(evidence?.loaders || []), ...(checked?.loaders || [])],
    gameVersions: [...(evidence?.gameVersions || []), ...(checked?.gameVersions || [])],
    versions: checked?.versions || evidence?.versions,
    installed: check?.installed,
    compatible: check?.compatible,
    checking: !check,
  }, pack);
}

async function checkCatalogProjects(pack: Pack, items: CatalogProjectRef[], automatic=true) {
  const results: CatalogCheck[] = [];
  for (const recommend of [false,true]) {
    const group = items.map((item,i)=>({item,i})).filter(({item})=>!!item.alternative===recommend);
    for (let offset=0; offset<group.length; offset+=50) {
      const chunk=group.slice(offset,offset+50);
      const checks=await call("catalogCompatibility",{packId:pack.id,recommend:automatic,
        items:chunk.flatMap(({item})=>sources(item).map(({source,key})=>({source,key,type:item.type})))});
      chunk.forEach(({i},n)=>{
        if (!recommend) { results[i]=checks[n]; return; }
        const pair=checks.slice(n*2,n*2+2);
        results[i]=pair.find((x:CatalogCheck)=>x.installed) ||
          pair.filter((x:CatalogCheck)=>x.choice).sort((a:any,b:any)=>
            Date.parse(b.choice.date)-Date.parse(a.choice.date))[0] ||
          pair.find((x:CatalogCheck)=>x.compatible===null) || pair[0];
      });
    }
  }
  return results;
}

function selectedProjectReason(item: SelectedCatalogItem, pack?: Pack) {
  return reasonForProject(item, pack, pack ? batchChecks.get(batchCheckKey(item, pack)) : undefined);
}
function batchTarget() {
  return store.state.packs.find(p=>p.id === store.batchTarget) || currentPack() || store.state.packs[0];
}

function selectedRows() {
  const query = val("selected-search").trim().toLowerCase();
  const type = val("selected-filter");
  const rows = selectedItems();
  const list = selectedModal.querySelector("#selected-list");
  const submit = selectedModal.querySelector("#selected-submit");
  if (!list?.isConnected || !submit?.isConnected) return;
  const pack = batchTarget();
  const reasons = rows.map(item => selectedProjectReason(item, pack));
  list.innerHTML = rows.map((item, i) => {
    const result = reasons[i];
    if ((type === "ok" ? result.status !== "ok" :
      type === "bad" ? result.status !== "incompatible" : type && type !== item.type) ||
      ![item.name,item.author].join(" ").toLowerCase().includes(query)) return "";
    return `<div class="selected-row">${catalogIcon(item.image)}
      <div class="grow"><strong>${esc(item.name)}</strong> ${labels(item)}
        ${item.author ? `<small>${esc(item.author)}</small>` : ""}
        ${pack && batchChecks.get(batchCheckKey(item,pack))?.choice ? `<small>Установка из ${providers[batchChecks.get(batchCheckKey(item,pack))!.choice!.source]}</small>` : ""}
        ${result.text ? `<small class="compatibility-reason" title="${esc(result.text)}">${esc(result.text)}</small>` : ""}
      </div>
      <span class="tag compatibility-badge ${result.status === "ok" ? "is-ok" : ""}">${esc(result.badge)}</span>
      ${Button({cmd:"batchRemove:"+i,label:"Убрать",variant:"ghost"})}</div>`;
  }).join("") || '<p class="compatibility-reason">По этим условиям ничего не найдено.</p>';
  const count = reasons.filter(result => result.status === "ok").length;
  const pending = reasons.some(result => result.status === "pending");
  const label = pending ? "Проверяем совместимость…" :
    !count ? "Нет подходящих для этой сборки" :
    count === rows.length ? `Установить выбранные (${count})` :
    `Установить подходящие (${count} из ${rows.length})`;
  submit.innerHTML = Button({cmd:"batchInstall",label,variant:"primary",disabled: pending || !count});
}

async function checkSelected() {
  const info = selectedModal.querySelector("#selected-target-info");
  const target = selectedModal.querySelector<HTMLInputElement>("#batch-target");
  if (!info?.isConnected || !target?.isConnected || !selectedModal.open) return;
  const pack = batchTarget();
  const rows = selectedItems();
  info.textContent = pack ? `Minecraft ${pack.mc} · ${loaderLabel(pack.loader)}` : "Сначала создайте сборку";
  selectedRows();
  if (!pack || !rows.length) return;
  setCustomSelectDisabled(target, true);
  try {
    const results = await checkCatalogProjects(pack, rows);
    if (target.isConnected && selectedModal.open) rows.forEach((item, index) =>
      batchChecks.set(batchCheckKey(item, pack), results[index]));
  } catch {
    if (target.isConnected && selectedModal.open) rows.forEach(item =>
      batchChecks.set(batchCheckKey(item, pack), { compatible: null, installed: false }));
  } finally {
    if (target.isConnected) {
      setCustomSelectDisabled(target, false);
      if (selectedModal.open) selectedRows();
    }
  }
}

async function openSelected() {
  batchChecks.clear();
  selectedModal.innerHTML = `<header class="split"><h2>Выбранные для установки</h2>
    ${Button({cmd:"batchClose",variant:"icon",ico:"X",title:"Закрыть"})}</header>
    <div class="row">
      ${packSelect("batch-target",batchTarget()?.id || "", "Установить в сборку", true)}<small id="selected-target-info"></small></div>
    <div class="row"><input id="selected-search" class="ui-input grow" placeholder="Название или автор">
      ${createCustomSelect("selected-filter", "Фильтр списка", {
        "": "Все", mod: "Моды", resourcepack: "Ресурспаки", shader: "Шейдеры", ok: "Подходящие", bad: "Не подходят",
      }, "", {showLabel: false})}</div>
    <div id="selected-list"></div>
    <small>Нужные библиотеки установим автоматически, без повторов.</small>
    <footer class="split">${Button({cmd:"batchClear",label:"Очистить список",variant:"ghost"})}<div id="selected-submit"></div></footer>`;
  $("#selected-search").oninput = selectedRows;
  $("#selected-filter").onchange = selectedRows;
  showWindowDialog(selectedModal);
  await checkSelected();
}

function syncProjectInstallButtons() {
  const main = modal.querySelector<HTMLButtonElement>('[data-cmd="detailInstall"]');
  if (main) {
    main.disabled = (project.info.installed && !project.info.newer) || !!project.targetPending || (project.payload.type !== "modpack" && !project.payload.packId);
    const label=main.querySelector("span");
    if (label) label.textContent=project.info.newer ? "Обновить" : project.info.installed ? "Установлено" : "Установить";
  }
  modal.querySelectorAll<HTMLElement>("[data-version-row]").forEach(row => {
    const version = project.info.versions[Number(row.dataset.versionRow)];
    const button = row.querySelector<HTMLButtonElement>("button");
    row.classList.toggle("unavailable", !version?.compatible);
    if (button?.dataset.cmd?.startsWith("detailInstall:")) button.disabled = !!project.targetPending || !version?.compatible;
  });
}

async function changeProjectTarget(input: HTMLInputElement) {
  const current = project;
  if (!current || !modal.open || current.targetPending) return;
  const payload = { ...current.payload, packId: input.value };
  current.targetPending = true;
  setCustomSelectDisabled(input, true);
  syncProjectInstallButtons();
  try {
    const info = await combinedDetails(current.item,payload);
    if (!input.isConnected || !modal.open || project !== current) return;
    current.info.versions = info.versions;
    current.info.entries = info.entries;
    current.payload = payload;
    current.info.installed = info.installed;
    current.info.newer = info.newer;
    current.info.compatibilityConfirmed = info.compatibilityConfirmed;

    rememberProjectEvidence({ ...info, ...payload });
    const check = modal.querySelector<HTMLInputElement>("#version-compatible");
    if (check) check.disabled = !payload.packId;
    if (current.tab === "versions") versionRows();
  } catch (error) {
    if (input.isConnected && modal.open && project === current) {
      const select = input.closest("[data-pack-select]");
      if (select) select.outerHTML = packSelect("detail-target", current.payload.packId);
      notify((error as Error).message, "error");
    }
  } finally {
    current.targetPending = false;
    if (input.isConnected) setCustomSelectDisabled(input, false);
    if (project === current && modal.open) syncProjectInstallButtons();
  }
}

document.addEventListener("change", e => {
  const t = e.target as HTMLInputElement;
  if (t.id === "version-provider" && project?.tab === "versions") versionRows();
  if (t.id === "detail-target")
    void changeProjectTarget(t);
  if (t.id === "batch-target") {
    store.batchTarget = t.value;
    void run(checkSelected);
  }
});
function readFilters() {
  if (document.querySelector("#query")) store.filter.query = val("query");
  if (document.querySelector("#source")) store.filter.source = val("source");
  if (document.querySelector("#sort")) store.filter.sort = val("sort");
}

function syncCoverGlow() {
  const p = currentPack();
  const src = p ? (p.cover ? packCoverUrl(p) : packIconImageUrl(p)) : "";
  applyAdaptiveGlow(src, document.documentElement.style.getPropertyValue("--accent") || store.state.color, store.state.adaptiveGlow !== false);
}

let sampledSkin = "";
let sampledColor: string | null = null;
let accentRequest = 0;

function syncAccent() {
  const st = store.state;
  const url = st.accentMode === "skin" ? currentUser()?.skinUrl || "" : "";
  const request = ++accentRequest;
  const { color, end } = resolveAccent(st, url && url === sampledSkin ? sampledColor : null);
  applyAccent(color, end);
  if (!url || (url === sampledSkin && sampledColor)) return;
  void extractDominantColor(url).then(tone => {
    if (request !== accentRequest || store.state.accentMode !== "skin" || currentUser()?.skinUrl !== url) return;
    sampledSkin = url;
    sampledColor = tone;
    applyAccent(tone || store.state.color);
    syncCoverGlow();
  });
}

function markAccentPreset(color: string, end: string) {
  const selected = matchPreset(color, store.state.accentMode === "gradient" ? end : undefined);
  content.querySelectorAll<HTMLElement>("[data-accent-preset]").forEach(button =>
    button.setAttribute("aria-pressed", String(button.dataset.accentPreset === selected?.stops[0])));
}

function previewColor(color: string) {
  markAccentPreset(color, store.state.accentEnd);
  applyAccent(color, store.state.accentMode === "gradient" ? store.state.accentEnd : color);
  const picker = document.querySelector<HTMLInputElement>("#set-color");
  const hex = document.querySelector<HTMLInputElement>("#set-color-hex");
  if (picker && picker.value !== color) picker.value = color;
  if (hex && hex !== document.activeElement) hex.value = color;
  content.querySelectorAll<HTMLElement>(".color-dot").forEach(dot =>
    dot.classList.toggle("is-active",dot.dataset.cmd === "accent:" + color));
}

// Сохраняем только изменённые поля. Ввод в соседнем поле остаётся нетронутым.
let settingsRevision = 0;
async function updateSettings(patch: Record<string, unknown>, repaint = false) {
  settingsRevision++;
  const saved = call("saveSettings",patch);
  Object.assign(store.state, patch);
  if (typeof patch.color === "string") previewColor(patch.color);
  if (patch.accentMode !== undefined || patch.accentEnd !== undefined) syncAccent();
  if (typeof patch.motion === "boolean") document.body.classList.toggle("still", !patch.motion);
  if (typeof patch.lowSpec === "boolean") document.body.classList.toggle("low-spec", patch.lowSpec);
  if (patch.adaptiveGlow !== undefined || patch.color !== undefined || patch.accentMode !== undefined) syncCoverGlow();
  if (repaint && store.page === "Settings") paintPage();
  try {
    await saved;
  } catch (error) {
    notify(humanizeError(error),"error");
    await render().catch(err=>notify(humanizeError(err),"error"));
  }
}

function saveSetting(input: HTMLInputElement) {
  const field = input.id.slice(4);
  if (field === "accentEnd") return void updateSettings({accentEnd: input.value});
  if (field === "color" || field === "color-hex") {
    const color = input.value.trim().toLowerCase();
    if (!/^#[a-f0-9]{6}$/.test(color)) {
      input.value = store.state.color;
      previewColor(store.state.color);
      return;
    }
    return void updateSettings({color});
  }
  if (field === "ram") {
    const value = Math.max(1024, Math.min(ramLimit(store.state.mb), input.valueAsNumber || 1024));
    store.customRamOpen = true;
    return void updateSettings({defaultRam:value});
  }
  if (field === "backupLimit") {
    const backupLimit = Math.min(100, Math.max(0, Math.round(input.valueAsNumber || 0)));
    input.value = String(backupLimit);
    return void updateSettings({backupLimit});
  }
  if (["adaptiveGlow","motion","lowSpec","discordRpc",...versionFilterKeys].includes(field)) {
    void updateSettings({[field]:input.checked});
  }
}

const choiceRevision = {select:0,account:0};
async function chooseCurrent(command: "select" | "account", id: string) {
  const revision = ++choiceRevision[command];
  const page = store.page;
  const selection = await call(command,id);
  if (revision !== choiceRevision[command]) return;
  if (command === "account") {
    store.state.active = id;
    store.accountPopoverOpen = false;
  } else {
    store.state.current = id;
    store.state.catalogInstalled = Array.isArray(selection) ? selection : [];
    syncCoverGlow();
    if (page === "Compass" && store.page === page) {
      if (store.filter.compatibleOnly) {
        store.filter.page = 0;
        return runCatalogSearch();
      }
      return updateCatalogGrid();
    }
    if (store.page === page) {
      store.fileQuery = "";
      if (page !== "House") {
        store.page = "Boxes";
        store.packView = "detail";
      }
    }
  }
  await render(false);
}

async function saveProfilePosition(id: string, destination: number) {
  const ids = store.state.users.map(user => user.id);
  const source = ids.indexOf(id);
  if (source < 0 || destination < 0 || destination >= ids.length || destination === source) return;
  ids.splice(source, 1);
  ids.splice(destination, 0, id);
  await call("reorderProfiles", ids);
  await render();
}

async function addToQueue(payload: {key:string;[key:string]:unknown}, origin: HTMLElement | null) {
  const source = captureIcon(origin);
  const page = store.page;
  const receipt = await call("enqueue",{...payload,withReceipt:true});
  // Событие очереди может прийти после ответа на команду установки.
  if (!receipt?.queued) return receipt;
  if (source) requestAnimationFrame(() => {
    if (store.page !== page) return;
    const target = document.querySelector<HTMLElement>(
      "#download-dock:not([hidden]) .dl-pulse, #popover-layer:not([hidden]) .dl-pop-title"
    );
    flyIcon(source, target || document.querySelector(".tb-dl"), "queue");
  });
  return receipt.message;
}

async function act(code: string) {
  const parts = code.split(":");
  const cmd = parts[0];
  const arg = parts.slice(1).join(":");
  let message = "";

  closeMenus();
  if (store.cmdOpen) {
    store.cmdOpen = false;
    renderCommandPalette();
  }

  switch (cmd) {
    case "resetSelection": return resetSelection();
    case "showSelection": {
      const rows = content.querySelectorAll<HTMLElement>(".pack-grid-card[data-pack-id],[data-mod-name]");
      rows.forEach(row=>row.toggleAttribute("data-unmarked",!marked.has(row)));
      selectionBar.querySelector("[data-cmd=showSelection]")?.setAttribute("disabled","");
      return;
    }
    case "hotkeys": return openKeys();
    case "jump": {
      await act("nav:Settings");
      const target = content.querySelector(settingsLinks[arg])?.closest<HTMLElement>(".ui-card") || content.querySelector<HTMLElement>(settingsLinks[arg]);
      target?.scrollIntoView({block:"center",behavior:store.state.motion ? "smooth":"instant"});
      target?.classList.add("search-highlight");
      setTimeout(()=>target?.classList.remove("search-highlight"),1600);
      return;
    }
    case "jumpMod": {
      await call("select",parts[1]);
      updatesOnly = false;
      store.fileQuery = parts.slice(2).join(":");
      store.packTab = "mods";
      store.packView = "detail";
      store.page = "Boxes";
      break;
    }
    case "jumpCatalog":
      store.filter.query = arg;
      store.filter.category = "";
      store.filter.favoritesOnly = false;
      store.filter.page = 0;
      catalogRequestId++;
      catalogLoading = store.searched = false;
      store.results = [];
      store.page = "Compass";
      if (content.querySelector("#query")) $<HTMLInputElement>("#query").value = arg;
      return render(false);
    case "pickExternalLauncherDir":{
      const view = modal.firstElementChild;
      const rows = await call(cmd);
      if (rows && modal.open && modal.firstElementChild === view) {
        cachedExternalPacks = rows;
        launcherScan = undefined;
        renderImportModal("launcher");
      }
      return;
    }
    case "pickDataDir":{const dir=await call(cmd);if(dir)message=await call("setDataDir",dir);break}
    case "resetDataDir":case "capturePlayerDefaults":message=await call(cmd);break;
    case "openCmd":
      store.cmdOpen = true;
      renderCommandPalette();
      return;
    case "togglePopover":
      store.popoverOpen = !store.popoverOpen;
      renderPopover();
      return;
    case "toggleModalIconPicker": {
      const picker = modal.querySelector<HTMLElement>("#pack-icon-picker");
      const trigger = modal.querySelector<HTMLButtonElement>("#pack-icon-btn");
      if (picker && trigger) {
        const expanded = picker.inert;
        picker.inert = !expanded;
        trigger.setAttribute("aria-expanded", String(expanded));
      }
      return;
    }
    case "togglePackAccent": {
      const toggle = modal.querySelector<HTMLButtonElement>(".pack-accent-toggle");
      const panel = modal.querySelector<HTMLElement>("#pack-accent-panel");
      if (!toggle || !panel) return;
      const expanded = panel.inert;
      toggle.setAttribute("aria-expanded", String(expanded));
      panel.inert = !expanded;
      panel.classList.toggle("is-open", expanded);
      return;
    }
    case "choosePackAccent":
      choosePackAccent(arg);
      return;
    case "pickModalIconPreset":
      selectPackIcon(arg || "auto");
      return;
    case "pickModalIconFile": {
      const hidden = modal.querySelector<HTMLInputElement>("#pack-icon-val");
      const chosen = await call("pickPackIcon");
      if (!chosen || !hidden?.isConnected || !modal.open) return;
      selectPackIcon(chosen);
      return;
    }
    case "pickModalChannel":
      if (arg !== val("channel") && (arg === "release" || arg === "snapshot" || arg === "classic"))
        refreshPackVersionFields(arg);
      return;
    case "resetPackVersionFilter":
      packVersionFilters = { ...versionFilterDefaults };
      refreshPackVersionFields();
      modal.querySelector<HTMLElement>("#pack-minecraft-field .pack-select-trigger")?.focus({ preventScroll: true });
      return;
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
      updatePackIconPreview();
      return;
    }
    case "nav": {
      const origin = arg === "Boxes" && store.page === "House"
        ? captureIcon(content.querySelector(".home-hero-identity > :first-child:not(.stack)")) : undefined;
      store.accountPopoverOpen = false;
      if (arg === "Boxes") {
        store.packView = "grid";
      }
      store.page = arg as RouteId;
      return render(false, () => flyIcon(origin,content.querySelector(".pack-grid-card.is-current .pack-grid-icon > :first-child"),"focus"));
    }
    case "gridOrder":
      gridOptions.order = Number(arg);
      return paintPage();
    case "gridFilter":
      gridOptions.filter = Number(arg);
      return paintPage();
    case "findPacks":
      store.filter.type = "modpack";
      store.filter.category = "";
      store.filter.query = "";
      store.filter.page = 0;
      catalogRequestId++;
      catalogLoading = false;
      store.searched = false;
      store.results = [];
      store.page = "Compass";
      return render(false);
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
      return chooseCurrent("account",arg);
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
    case "crashConsole":
      modal.close();
      store.consoleOpen = true;
      renderConsoleDrawer();
      return;
    case "showLastCrash":
      if (store.state.lastCrash?.report) showCrashModal(store.state.lastCrash.report);
      return;
    case "refreshShots":
      return refreshScreenshots();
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
      return chooseCurrent("select",arg);
    case "quickPlay": {
      if (store.launchingPackId || store.state.playing) return;
      await call("select", arg);
      const pk = store.state.packs.find(pack => pack.id === arg);
      const hasUser = !!(
        (pk?.accountId && store.state.users.some((u) => u.id === pk.accountId)) ||
        store.state.active
      );
      if (!hasUser) {
        store.page = "Users";
        notify("Сначала выберите или создайте профиль", "info");
        break;
      }
      launchGame(pk?.id);
      break;
    }
    case "favPack":
      message = await call("toggleFavoritePack", arg);
      break;
    case "favProj":
      return toggleProjectFavorite(arg);
    case "toggleFavFilter":
      store.filter.favoritesOnly = !store.filter.favoritesOnly;
      return updateCatalogGrid();
    case "featPause": {
      featuredPaused = !featuredPaused;
      localStorage.setItem("featured-pause",featuredPaused ? "1":"0");
      const button = document.querySelector<HTMLButtonElement>('[data-cmd="featPause"]');
      if (button) {
        button.innerHTML = icon(featuredPaused ? "Play":"Pause",16);
        button.setAttribute("aria-pressed",String(featuredPaused));
        button.removeAttribute("title");
        button.dataset.tooltip = featuredPaused ? "Продолжить автосмену":"Приостановить автосмену";
        button.setAttribute("aria-label",button.dataset.tooltip);
      }
      resumeFeature?.();
      return;
    }
    case "featStep": return stepFeature(Number(arg));
    case "featHide":
    case "featRestore": {
      const item = store.featured[store.featuredIndex];
      if (!item && cmd === "featHide") return;
      hiddenFeatures = cmd === "featRestore" ? [] : [...hiddenFeatures,titleKey(item.name)].slice(-100);
      localStorage.setItem("featured-hidden",JSON.stringify(hiddenFeatures));
      setFeatures(featuredRows);
      return;
    }
    case "featPick":
      store.featuredIndex = Number(arg) || 0;
      return updateCatalogHero();
    case "featInfo": {
      const item = store.featured[Number(arg)];
      if (!item) return;
      featureDetailsPending = true;
      resumeFeature?.();
      try { await showProjectInfoModal(item, `featInstall:${arg}`); }
      finally { featureDetailsPending = false; resumeFeature?.(); }
      return;
    }
    case "featInstall": {
      const item = store.featured[Number(arg)];
      if (!item) return;
      message = await addToQueue({
        source: item.source,
        type: "modpack",
        key: item.key,
        name: item.name,
        cover: item.gallery || item.image || "",
        icon: item.image || "auto",
      }, content.querySelector(".cat-thumb-btn.is-active img"));
      if (modal.open) modal.close();
      if (message) notify(message, "success");
      return;
    }
    case "cat":
      readFilters();
      store.filter.category = arg;
      store.filter.page = 0;
      return runCatalogSearch();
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
      const picks = modal.querySelector("#loader-picks");
      if (!picks?.isConnected) return;
      const loaderVal = val("loader");
      const mc = val("mc");
      if (!mc) {
        picks.textContent = "Сначала выберите версию Minecraft.";
        return;
      }
      if (loaderVal === "vanilla") {
        picks.innerHTML =
          "<small>Для Vanilla загрузчик не нужен.</small>";
        return;
      }
      const vers: string[] = await call("loaderVersions", {
        mc,
        loader: loaderVal,
      });
      if (!picks.isConnected || !modal.open || mc !== val("mc") || loaderVal !== val("loader")) return;
      picks.innerHTML = vers.length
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
      const j = modal.querySelector<HTMLInputElement>("#java");
      if (!j?.isConnected) return;
      const path = cmd === "auto" ? "" : (await call("pickJava")) || j.value;
      if (j.isConnected && modal.open) j.value = path;
      return;
    }
    case "savePack": {
      const creating = !modal.dataset.id;
      if (!val("mc")) throw new Error("Выберите версию Minecraft.");
      message = await call("pack", {
        id: modal.dataset.id,
        name: val("name") || "Minecraft " + val("mc"),
        icon: val("pack-icon-val") || "auto",
        iconColor: normalizePackIconColor(val("pack-icon-color")),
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
      const source = creating && modal.open ? captureIcon(modal.querySelector(".pack-icon-image > :first-child")) : undefined;
      modal.close();
      store.page = "Boxes";
      store.packView = "detail";
      await render(true, () => {
        if (!source) return;
        content.scrollTop = 0;
        flyIcon(source,content.querySelector('[data-page-region="pack-summary"] .split > .row > :first-child'),"created");
      });
      if (message) notify(message,"success");
      return;
    }
    case "deletePack":
      message = await call("deletePack");
      break;
    case "type":
      readFilters();
      store.filter.type = arg;
      store.filter.category = "";
      store.filter.page = 0;
      return runCatalogSearch();
    case "source":
    case "sort":
      readFilters();
      if (cmd === "source") localStorage.setItem("catalog-source", store.filter.source);
      store.filter.page = 0;
      return runCatalogSearch();
    case "dir":
      if (store.packTab === arg) return;
      store.packTab = arg as typeof store.packTab;
      store.fileQuery = "";
      return render(false);
    case "add":
      store.filter.type = {
        mods: "mod",
        resourcepacks: "resourcepack",
        shaderpacks: "shader",
      }[store.packTab as "mods" | "resourcepacks" | "shaderpacks"];
      store.filter.query = "";
      store.filter.category = "";
      store.page = "Compass";
      catalogRequestId++;
      catalogLoading = false;
      store.searched = false;
      store.results = [];
      return render(false);
    case "search":
    case "prev":
    case "next":
      readFilters();
      store.filter.page =
        cmd === "search" ? 0 : store.filter.page + (cmd === "prev" ? -1 : 1);
      return runCatalogSearch();
    case "showAllProjectVersions":
      project.onlyForMyPack = false;
      await detailTab("versions");
      return;
    case "detailSource": {
      const prev = project;
      const row = prev.info.entries[Number(arg)]?.item;
      if (!row) return;
      await showProjectInfoModal({...row,alternative:prev.info.entries.find((e:any)=>e.item.source!==row.source)?.item},prev.argCmd,prev.payload.packId);
      if (project !== prev) {
        project.manualSource = row.source;
        project.onlyForMyPack = prev.onlyForMyPack;
        if (project.tab === "versions") await detailTab("versions");
      }
      return;
    }
    case "detailTab": await detailTab(arg); return;
    case "moreChanges":
      if (!modal.open || !project || project.tab !== "changes") return;
      project.limit += 5;
      await releaseFeed();
      return;
    case "detailShot":{
     const box=document.createElement("dialog");
     box.className="detail-lightbox";
     const src = remoteImageUrl(project?.info.gallery[Number(arg)]);
     if (!src) return;
     const photo = document.createElement("img");
     photo.referrerPolicy = "no-referrer";
     photo.src = src;
     photo.alt = "Нажмите, чтобы закрыть";
     box.append(photo);
     box.onclick = event => {
       if (event.target instanceof Element && !event.target.closest("#titlebar")) box.close();
     };
     box.onclose = () => window.setTimeout(() => box.remove(), 180);
     document.body.append(box);
     showWindowDialog(box);
     return;
    }
    case "detailInstall":{
     if (!project || project.targetPending) return;
     const current = project;
     const before = current.payload;
     const row = arg ? current.info.versions[Number(arg)] : current.info.newer;
     const preferred = val("version-provider") || current.manualSource;
     const version = row?.variants?.find((v:any)=>v.source===preferred && v.compatible) || row;
     if (version && !version.compatible) return;
     if (current.info.installed && !version) return notify("Уже установлено","info");
     const manual = current.info.entries.find((entry:any)=>entry.item.source===current.manualSource);
     const chosen = version ? {source:version.source,key:version.key,versionId:version.id} :
       manual ? pickRelease({versions:mergeVersions([manual])}) : pickRelease(current.info);
     const payload = {...before,...chosen};
     const versionId = chosen?.versionId;
     if (!chosen && current.info.versions.length) {
       await detailTab("versions");
       notify("Выберите версию для установки.","info"); return;
     }
     if (payload.type !== "modpack") {
       const target = store.state.packs.find(pack => pack.id === payload.packId);
       if (!target) { notify("Сначала выберите сборку для установки.", "info"); return; }
       const [check] = await checkCatalogProjects(target, [payload],false);
       const reason = reasonForProject(payload, target, check);
       if (reason.status !== "ok" && !(version && check.installed)) { notify(reason.text || reason.badge, "info"); return; }
       if (project !== current || !modal.open || current.payload !== before) return;
     }
     message = await addToQueue({ ...payload, versionId }, modal.querySelector(".project-header .catalog-icon"));
     if(message)modal.close();else return;
     break;
    }
    case "batchOpen": await openSelected(); return;
    case "batchRemove": {
      const item = selectedItems()[Number(arg)];
      if (!item) return;
      store.catalogSelected.delete(canonical(idOf(item)));
      syncCatalogSelection();
      if (store.catalogSelected.size) selectedRows();
      else selectedModal.close();
      return;
    }
    case "batchInstall": {
      const target = batchTarget();
      if (!target) {
        notify("Сначала создайте сборку", "info");
        return;
      }
      const rows = selectedItems();
      const checks = selectedModal.open ? undefined : await checkCatalogProjects(target, rows);
      const reasons = rows.map((item, i) => checks
        ? reasonForProject(item, target, checks[i]) : selectedProjectReason(item, target));
      const available = rows.flatMap((item,i) => reasons[i].status === "ok" ?
        [{...item,...(checks?.[i] || batchChecks.get(batchCheckKey(item,target)))?.choice}] : []);
      if (!available.length) {
        if (reasons.length === 1) notify(reasons[0].text || reasons[0].badge, "info");
        else notify("Для выбранной сборки подходящих файлов нет. Откройте список, чтобы увидеть причины.", "info");
        return;
      }
      message = await call("enqueueBatch", {
        packId: target.id,
        items: available.map(({source,key,type,name,versionId})=>({source,key,type,name,versionId})),
      });
      if (!message) return;
      if (selectedModal.open) selectedModal.close();
      for (const item of available) store.catalogSelected.delete(canonical(idOf(item)));
      syncCatalogSelection();
      notify(String(message), "success");
      return;
    }
    case "batchClear":
      if (selectedModal.open) selectedModal.close();
      clearCatalogSelection();
      return;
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
      if (!item) return;
      const src = item.source || store.filter.source;
      const type = store.filter.type;
      const p = currentPack();
      let choice;
      if (item.alternative && (type==="modpack" || p)) {
        const info = await combinedDetails(item,{type,source:src,packId:p?.id});
        if (info.installed) return notify("Уже установлено","info");
        choice = pickRelease(info);
        if (!choice) return showProjectInfoModal(item,"enqueue:"+arg,p?.id);
      }
      if (type !== "modpack" && !choice) {
        if (!p) { notify("Сначала создайте сборку для установки.", "info"); return; }
        const ref = { source: src, type, key: item.key };
        rememberProjectEvidence({ ...item, ...ref });
        const [check] = await checkCatalogProjects(p, [ref]);
        const reason = reasonForProject(ref, p, check);
        if (reason.status !== "ok") {
          if (reason.status === "incompatible" && p.loader !== "vanilla")
            return showProjectInfoModal(item,"enqueue:"+arg,p.id);
          notify(reason.text || reason.badge, "info");
          return;
        }
        choice=check.choice;
      }
      message = await addToQueue({
        source: src,
        type,
        key: item.key,
        ...choice,
        name: item.name,
        packId: p?.id,
        cover:
          type === "modpack"
            ? item.gallery || item.image || ""
            : undefined,
        icon: type === "modpack" ? item.image || "auto" : undefined,
      }, content.querySelector(`[data-cmd="enqueue:${Number(arg)}"]`)?.closest(".proj-card")?.querySelector(".proj-icon img") ?? null);
      if (modal.open) modal.close();
      if (message) notify(message, "success");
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
    case "externalImportBack":
      renderImportModal("launcher");
      return;
    case "importExt":
    case "confirmExternalImport": {
      const item = cachedExternalPacks[Number(arg)];
      if (!item || transferringExternalPack) return;
      if (item.isSharedRoot && cmd === "importExt") {
        showSharedImport(item, Number(arg));
        return;
      }
      const button = modal.querySelector<HTMLButtonElement>(`button[data-cmd="${cmd}:${Number(arg)}"]`);
      if (!button) return;
      if (item.isSharedRoot) {
        const version = item.availableVersions[Number(val("external-import-version"))];
        if (!version) throw new Error("Выберите версию игры и загрузчик.");
        const checked = (id: keyof ExternalCopyOptions) =>
          $<HTMLInputElement>("#" + id).checked;
        await transferExternalPack(item, button, {
          customName: val("external-import-name").trim(),
          overrideMcVersion: version.mc,
          overrideLoader: version.loader,
          build: version.build,
          copyMods: checked("copyMods"), copyWorlds: checked("copyWorlds"),
          copyPacks: checked("copyPacks"), copySettings: checked("copySettings"),
        });
      } else {
        await transferExternalPack(item, button, { copyWorlds: includeExternalWorlds });
      }
      return;
    }
    case "inspectImport": {
      const isCurrent = modalRequestIsCurrent();
      const info = await call("inspectImport");
      if (!info || !isCurrent()) return;
      openArchivePreviewModal(info);
      return;
    }
    case "confirmImport": {
      if (archiveImporting) return;
      const path = val("import-path");
      const page = store.page;
      archiveImporting = true;
      modal.close();
      void (async () => {
        try {
          const {message,packId} = await call("confirmImport", { path, withTarget:true });
          if (store.page === page) {
            store.page = "Boxes";
            store.packView = "detail";
          }
          if (!store.working) await run(render);
          notify(message,"success",{
            key:"import:"+packId, label:"Открыть",
            available:()=>!atPack(packId) && store.state.packs.some(p=>p.id === packId),
            execute:()=>run(()=>act("openPackDetail:"+packId))
          });
        } catch (error) {
          const message = (error as Error).message;
          notify(message, message === "Операция отменена пользователем" ? "info" : "error");
        } finally {
          archiveImporting = false;
        }
      })();
      return;
    }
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
      const isCurrent = modalRequestIsCurrent();
      const versions: any[] = await call("modVersions", {
        source: meta.managed.source,
        projectId: meta.managed.projectId,
      });
      if (!isCurrent()) return;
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
      showWindowDialog(modal);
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
      const isCurrent = modalRequestIsCurrent();
      const list: any[] = await call("optimizationPreset");
      if (!isCurrent()) return;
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
      showWindowDialog(modal);
      return;
    }
    case "installOpt": {
      const keys = $$<HTMLInputElement>(".opt-pick:checked").map((el) => el.value);
      message = await call("installOptimization", keys);
      modal.close();
      break;
    }
    case "checkModUpdates": {
      const isCurrent = modalRequestIsCurrent();
      const result = await call("checkUpdates", {packId:currentPack()?.id});
      if (!isCurrent()) return;
      modCheckRevision++;
      modStatuses = result.statuses;
      displayModStatuses();
      const updates: any[] = result.updates;
      const summary = [
        "Проверено модов: " + result.checked + " из " + result.total,
        result.total > result.checked + result.failed ? "Не распознано: " + (result.total - result.checked - result.failed) : "",
        result.failed ? "Не удалось проверить: " + result.failed + ". Повторите позже." : "",
      ].filter(Boolean).join(" · ");
      if (!updates.length) {
        if (!result.total) return notify("В папке mods нет модов.", "info");
        notify(summary + (result.checked ? " Обновлений для проверенных модов нет." : ""),
               result.total === result.checked ? "success" : "info");
        return;
      }
      modal.innerHTML = `<div class="stack">
        <h2>Обновления модов (${updates.length})</h2>
        <section id="mod-progress" hidden>
          <strong></strong><span class="mod-file"></span>
          <div class="bar" role="progressbar" aria-label="Загрузка файла"><span></span></div>
          <small></small>
        </section>
        <small>${esc(summary)}</small>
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
      showWindowDialog(modal);
      return;
    }
    case "applyModUpdates": {
      if (store.state.playing) return notify("Закройте Minecraft перед обновлением модов.", "info");
      const all = (modal as any)._updates || [];
      const selected = $$<HTMLInputElement>(".upd-pick:checked").map(
        (el) => all[Number(el.value)],
      );
      if (!selected.length) throw new Error("Выберите моды для обновления");
      const panel = modal.querySelector<HTMLElement>("#mod-progress")!;
      const closeLabel = modal.querySelector<HTMLElement>('[data-cmd="cancel"] span')!;
      const picks = $$<HTMLInputElement>(".upd-pick");
      const list = modal.querySelector<HTMLElement>(".item-list")!;
      const error = modal.querySelector<HTMLElement>("#error")!;
      error.textContent = "";
      updatingMods = true;
      try {
        list.hidden = true;
        closeLabel.textContent = "Скрыть";
        picks.forEach(el => el.disabled = true);
        showModProgress({text:"Подготовка обновления…"});
        message = await call("updateMods", selected);
        if (message && panel.isConnected && modal.open) modal.close();
      } finally {
        updatingMods = false;
        panel.hidden = true;
        panel.querySelector("strong")!.textContent = "";
        list.hidden = false;
        closeLabel.textContent = "Отмена";
        picks.forEach(el => el.disabled = false);
        store.lastProgress = {text:""};
        syncVisibleDownloadProgress();
      }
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
      launchGame(pk?.id, arg);
      break;
    }
    case "copyWorldSeed": {
      const seed = await call("worldSeed", {world:arg, copy:true});
      notify(`Сид мира скопирован: ${seed}`, "success");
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
      launchGame(pk?.id);
      break;
    }
    case "offline":
      message = await call("offline", val("nickname"));
      break;
    case "auth": {
      authWaiting = true;
      activeDeviceAuth = null;
      if (arg === "Microsoft") {
        modal.innerHTML = `<div class="stack">
          <div class="row"><span class="tag is-accent">Microsoft</span></div>
          <h2>Вход через Microsoft</h2>
          <p>Подготавливаем одноразовый код для авторизации…</p>
          <div class="auth-waiting-row">
            <span class="ui-spinner" aria-hidden="true"></span>
            <span>Получаем код входа Microsoft…</span>
          </div>
          <div class="split">
            <span></span>
            ${Button({ cmd: "cancelOp", label: "Отмена", ico: "X", extraClass: "is-danger" })}
          </div>
        </div>`;
      } else {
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
      }
      showWindowDialog(modal);
      try {
        message = await call("auth", arg);
      } finally {
        activeDeviceAuth = null;
        authWaiting = false;
        if (modal.open) modal.close();
      }
      break;
    }
    case "refreshSkins": {
      content.classList.add("is-skins-refreshing");
      try {
        message = await call("refreshSkins");
      } finally {
        content.classList.remove("is-skins-refreshing");
      }
      break;
    }
    case "moveProfile": {
      const [direction, ...parts] = arg.split(":");
      const id = parts.join(":");
      const index = store.state.users.findIndex(user => user.id === id);
      if (index >= 0) await saveProfilePosition(id, index + (direction === "up" ? -1 : 1));
      return;
    }
    case "account":
    case "forget": {
      const user = store.state.users[Number(arg)];
      if (!user) return;
      if (cmd === "account") return chooseCurrent("account",user.id);
      await call(cmd,user.id);
      break;
    }
    case "accentPreset": {
      const preset = matchPreset(arg);
      if (!preset || store.state.accentMode === "skin") return;
      const color = preset.stops[0];
      if (store.state.accentMode === "solid") return updateSettings({color});
      const accentEnd = preset.stops[preset.stops.length - 1];
      const picker = document.querySelector<HTMLInputElement>("#set-accentEnd");
      if (picker) picker.value = accentEnd;
      return updateSettings({color, accentEnd});
    }
    case "setAccentMode": return updateSettings({accentMode:arg}, true);
    case "accent": return updateSettings({color:arg});
    case "setTheme": return updateSettings({theme:arg},true);
    case "setScale": return updateSettings({uiScale:Number(arg)},true);
    case "setDensity": return updateSettings({density:arg},true);
    case "setFont": return updateSettings({fontStyle:arg},true);
    case "setMemoryMode": return updateSettings({memoryMode:arg},true);
    case "setHighPerfGpu":
      message = await call("setHighPerfGpu");
      break;
    case "setCloseAction": return updateSettings({closeAction:arg},true);
    case "setLaunchAction": return updateSettings({launchAction:arg},true);
    case "setRamPreset":
      store.customRamOpen = arg === "custom";
      if (store.customRamOpen && store.state.defaultRam) return paintPage();
      return updateSettings({defaultRam:store.customRamOpen
        ? Math.min(ramLimit(store.state.mb), currentPack()?.recommended || 2048)
        : Number(arg)},true);
    case "reset":
      return updateSettings({
        theme: "night", color: defaults.color, accentMode: defaults.accentMode, accentEnd: defaults.accentEnd, adaptiveGlow:true, density:"default",
        fontStyle:"sans", uiScale:0, motion:true, lowSpec:false, bgOpacity:0.24, backupLimit:10,
      },true);
    case "pickDefaultJava": {
      const path = await call("pickJava");
      if (path) await updateSettings({defaultJava:path},true);
      return;
    }
    case "clearDefaultJava": return updateSettings({defaultJava:""},true);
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
    case "manualFile": {
      const res = await call("manualFile", store.packTab);
      if (res && typeof res === "object" && "added" in res) {
        handleModInstallResult(res);
      } else if (res) {
        message = String(res);
      }
      break;
    }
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
      showWindowDialog(modal);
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
            <input id="wardrobe-nick" class="ui-input grow" maxlength="16" placeholder="Введите ник игрока" aria-label="Ник игрока для загрузки скина">
            ${Button({ cmd: "wardrobeAddNickBtn", label: "Загрузить", ico: "Download", variant: "primary" })}
          </div>
        </div>
        <small id="error" class="danger"></small>
        <div class="split"><span></span>${Button({ cmd: "cancel", label: "Закрыть" })}</div>
      </div>`;
      showWindowDialog(modal);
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
    case "gameSkinDialog": {
      const user = currentUser();
      if (!user) throw new Error("Сначала выберите профиль в разделе «Аккаунты».");
      const target = currentPack() || store.state.packs[0];
      modal.innerHTML = `<div class="stack">
        <h2>Скины в игре</h2>
        <small>Для локальных профилей и Ely.by. На обоих компьютерах нужна сборка с CustomSkinLoader. Лаунчер предложит установить мод.</small>
        ${target ? packSelect("game-skin-target",target.id,"Сборка",true) : "<small>Создайте сборку с загрузчиком модов.</small>"}
        ${target ? Button({cmd:"gameSkinAction:enable",label:"Включить в сборке",variant:"primary"}) : ""}
        <h3>Мой скин · ${esc(user.name)}</h3>
        <small>Наденьте скин из гардероба. При запуске игры используется профиль выбранной сборки. Чтобы друг видел этот скин, передайте ему PNG и свой ник.</small>
        ${Button({cmd:"gameSkinAction:share",label:"Сохранить PNG для друга",ico:"Download"})}
        ${target ? `<h3>Скин друга</h3>
        <small>Введите игровой ник друга и выберите его PNG или загрузите публичный скин с Ely.by. Скин сохранится в этой сборке.</small>
        <input class="ui-input" id="game-skin-nick" placeholder="Игровой ник друга" maxlength="16" aria-label="Ник друга">
        <div class="row">${Button({cmd:"gameSkinAction:friend",label:"Выбрать PNG"})}
        ${Button({cmd:"gameSkinAction:ely",label:"Загрузить с Ely.by"})}</div>` : ""}
        <small id="error" class="danger"></small>
        ${Button({cmd:"cancel",label:"Закрыть"})}
      </div>`;
      showWindowDialog(modal);
      return;
    }
    case "gameSkinAction": {
      const panel = modal.firstElementChild;
      modal.querySelector("#error")?.replaceChildren();
      message = await call("gameSkin", {mode:arg,packId:val("game-skin-target"),nick:val("game-skin-nick")});
      if (!message) return;
      if (modal.firstElementChild === panel) modal.close();
      notify(message,"success");
      return;
    }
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
      const isCurrent = modalRequestIsCurrent();
      const saved: any[] = await call("restoreList");
      if (!isCurrent()) return;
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
      showWindowDialog(modal);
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
    case "updateDownload":
      void call(cmd).catch(error => notify(error.message, "error"));
      return;
    default:
      message = await call(cmd);
  }
  await render();
  if (message) notify(typeof message === "string" ? message : "Готово", "success");
}

function syncHomePlayButton() {
  if (store.page !== "House" || !store.state) return;
  const button = content.querySelector<HTMLButtonElement>('.home-hero [data-cmd="play"]');
  if (!button) return;
  const {busy, locked, label, pct} = homePlayState();
  const fill = button.querySelector<HTMLElement>(".launch-fill");
  if (fill) {
    const transform = `scaleX(${(pct ?? 0)/100})`;
    if (fill.style.transform !== transform) fill.style.transform = transform;
  }
  const cancel = content.querySelector<HTMLButtonElement>(".hero-cancel-btn");
  if (cancel && cancel.hidden === busy) cancel.hidden = !busy;
  const status = content.querySelector<HTMLElement>(".home-hero-top > span.hero-glass-pill");
  if (status) {
    const caption = busy ? store.launchProgress.text || label :
      store.state.playing ? "Игра запущена" : store.online ? "Готов к запуску" : "Автономный режим";
    if (status.lastElementChild && status.lastElementChild.textContent !== caption)
      status.lastElementChild.textContent = caption;
    const dot = busy || store.state.playing ? "dot-busy" : "dot-ready";
    if (status.firstElementChild && status.firstElementChild.className !== dot) status.firstElementChild.className = dot;
  }
  const text = button.querySelector(".play-label");
  const spinner = button.querySelector<HTMLElement>(".ui-spinner");
  if (text && text.textContent !== label) text.textContent = label;
  if (spinner && spinner.hidden === busy) spinner.hidden = !busy;
  if (button.disabled !== locked) button.disabled = locked;
  for (const quick of content.querySelectorAll<HTMLButtonElement>('.recent-card [data-cmd^="quickPlay:"]')) {
    if (quick.disabled !== locked && !quick.classList.contains("is-loading")) quick.disabled = locked;
  }
  if (button.classList.contains("is-loading") !== busy) {
    button.classList.toggle("is-loading",busy);
    button.setAttribute("aria-busy",String(busy));
  }
}

// События от главного процесса
api.progress((payload: LiveProgress | string) => {
  if (typeof payload !== "string" && payload.updateState) {
    latestUpdateState = payload.updateState;
    updaterProgress = latestUpdateState.status === "downloading"
      ? { stage: "update", text: "Загрузка обновления…" } : { text: "" };
    const panel = $("#launcher-updates");
    if (panel?.isConnected) panel.innerHTML = renderUpdatePanel(latestUpdateState);
    syncUpdateIndicator();
    updateTitlebarProgress();
    syncVisibleDownloadProgress();
    return;
  }
  if (typeof payload !== "string" && payload.stage === "update") {
    updaterProgress = payload;
    const percent = progressPercent(payload);
    if (latestUpdateState) latestUpdateState.percent = percent || 0;
    const panel = $("#launcher-updates");
    if (panel) {
      const message = panel.querySelector("[data-update-message]");
      if (message) message.textContent = `Загрузка обновления… ${Math.round(percent || 0)}%`;
      const bar = panel.querySelector<HTMLElement>(".bar");
      if (bar) {
        bar.classList.toggle("indeterminate", percent === null);
        if (percent === null) bar.removeAttribute("aria-valuenow");
        else bar.setAttribute("aria-valuenow", String(Math.round(percent)));
        bar.querySelector<HTMLElement>("span")!.style.width = `${percent || 0}%`;
      }
    }
    updateTitlebarProgress();
    syncVisibleDownloadProgress();
    return;
  }
  if (typeof payload !== "string" && payload.stage === "external-import") {
    const panel = modal.querySelector(".external-import-progress");
    if (transferringExternalPack && panel && payload.text) {
      const percent = Math.round(payload.percent ?? 0);
      panel.querySelector('[role="status"]')!.textContent = payload.text;
      panel.querySelector("small")!.textContent =
        payload.total ? `${payload.current} из ${payload.total} · ${percent}%` : `${percent}%`;
      panel.querySelector(".bar")!.setAttribute("aria-valuenow", String(percent));
      panel.querySelector<HTMLElement>(".bar > span")!.style.width = `${percent}%`;
    }
    return;
  }
  store.lastProgress = typeof payload === "string" ? { text: payload } : payload;
  const launch = store.lastProgress;
  if (launch.launchPackId && !store.state?.playing) {
    const previous = store.launchingPackId;
    if (launch.text) store.launchingPackId = launch.launchPackId;
    else if (launch.launchPackId === store.launchingPackId) store.launchingPackId = "";
    store.launchProgress = launch;
    if (store.page === "Boxes" && previous !== store.launchingPackId) syncPackPlayButtons(content);
  }
  if (updatingMods) showModProgress(store.lastProgress);
  updateTitlebarProgress();
  syncVisibleDownloadProgress();
  syncHomePlayButton();
});

const notifiedQueueIds = new Set<string>();

api.queue((itemsList: QueueItem[]) => {
  store.queue = itemsList || [];
  const ids = new Set(store.queue.map(q=>q.id));
  for (const id of notifiedQueueIds) if (!ids.has(id)) notifiedQueueIds.delete(id);
  for (const q of store.queue) {
    if (q.status === "running") {
      notifiedQueueIds.delete(q.id);
      notices.get("retry:"+q.id)?.dismiss();
    }
    if (q.status === "error" && q.error && !notifiedQueueIds.has(q.id)) {
      notifiedQueueIds.add(q.id);
      const retryable = /сеть|сетев|соединен|временно|долго не отвечает|тайм.?аут|интернет|timeout|HTTP 5\d\d/i.test(q.error);
      notify(q.error, "error", retryable ? {
        key:"retry:"+q.id, label:"Повторить",
        available:()=>!store.popoverOpen && store.queue.some(job=>job.id===q.id && job.status==="error") &&
          (!q.packId || !!store.state?.packs.some(p=>p.id===q.packId)) &&
          !store.queue.some(job=>job.id!==q.id && job.key===q.key && job.source===q.source && job.packId===q.packId),
        execute:()=>run(()=>act("retryQueue:"+q.id)),
      } : undefined);
    }
    if (q.status === "done" && q.message && !notifiedQueueIds.has(q.id)) {
      notifiedQueueIds.add(q.id);
      const {packId,installedFile} = q;
      const showMod = q.type==="mod" && packId && installedFile;
      notify(showMod ? q.name + " · " + q.message : q.message, "success", q.type==="mod" && packId && installedFile ? {
        key:"mod:"+packId+":"+installedFile, label:"Показать мод",
        available:()=>!!store.state?.packs.some(p=>p.id===packId) &&
          !(atPack(packId) && store.packTab==="mods" && ((!store.fileQuery && !updatesOnly) ||
            content.querySelector(`[data-mod-name="${CSS.escape(installedFile)}"]:not([hidden])`))),
        execute:()=>run(()=>act("jumpMod:"+packId+":"+installedFile)),
      } : undefined);
    }
  }
  renderTitlebar();
  renderPopover();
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

api.onPlayingState?.(({ playing, packId, userId, lastPlayedAt }: {
  playing: boolean; packId?: string; userId?: string; lastPlayedAt?: string;
}) => {
  store.launchingPackId = "";
  store.launchProgress = { text: "" };
  if (store.lastProgress.launchPackId) store.lastProgress = {text:""};
  syncVisualBudget(playing);
  if (store.state) {
    if (playing && userId && lastPlayedAt) {
      const player = store.state.users.find(user => user.id === userId);
      if (player) player.lastPlayedAt = lastPlayedAt;
    }
    store.state.playing = playing;
    store.state.playingPackId = playing ? packId : undefined;
  }
  if (store.page === "House" && store.state) {
    paintPage();
    syncHomePlayButton();
  }
  else {
    if (store.page === "Boxes" && store.state) syncPackPlayButtons(content);
    renderTitlebar();
    renderSidebar();
  }
});

api.onNavigate?.((page: RouteId | "Settings:updates" | "Console") => {
  if (page === "Console") {
    if (!store.consoleOpen) document.querySelector<HTMLButtonElement>('[data-cmd="toggleConsole"]')?.click();
    return;
  }
  if (page === "Settings:updates") openUpdatesFromTray = true;
  store.page = page === "Settings:updates" ? "Settings" : page;
  void render(false).catch(error => notify(error.message, "error"));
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

api.onAuthDevice?.((info: { code: string; url: string; expiresIn?: number }) => {
  activeDeviceAuth = info;
  if (!authWaiting || !modal.open) return;
  modal.innerHTML = `<div class="stack">
    <div class="row"><span class="tag is-accent">Microsoft</span></div>
    <h2>Вход через Microsoft</h2>
    <p>Нажмите кнопку ниже — код скопируется в буфер обмена, а в браузере откроется страница входа Microsoft.</p>
    <div class="auth-device-box">
      <small>Одноразовый код подтверждения</small>
      <div class="auth-device-code">${esc(info.code)}</div>
      <div class="auth-waiting-row">
        <span class="ui-spinner" aria-hidden="true"></span>
        <span>Ожидаем подтверждения входа…</span>
      </div>
    </div>
    <div class="split">
      ${Button({ cmd: "cancelOp", label: "Отмена", ico: "X", extraClass: "is-danger" })}
      ${Button({ cmd: "copyAndOpenAuth", label: "Скопировать код и открыть сайт", ico: "ExternalLink", variant: "primary" })}
    </div>
  </div>`;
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

modal.addEventListener("cancel", event => {
  if (transferringExternalPack) event.preventDefault();
  if (authWaiting) void api.cancel();
});

modal.addEventListener("close", () => {
  if (authWaiting) void api.cancel();
  const body = modal.firstElementChild;
  window.setTimeout(() => {
    if (!modal.open && modal.firstElementChild === body) {
      modal.removeAttribute("id");
      modal.replaceChildren();
    }
  }, 180);
});

document.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const trigger = target.closest<HTMLButtonElement>('button[aria-controls="ctx-menu"]');
  if (trigger) {
    const wasOpen = trigger === menuTrigger && !ctxMenu.hidden;
    closeMenus();
    const [menu, id] = (trigger.dataset.cmd || "").split(":");
    const entries = menuEntries(menu, id);
    if (!wasOpen && entries.length) {
      menuTrigger = trigger;
      trigger.setAttribute("aria-expanded", "true");
      showContextMenu(ctxMenu, 0, 0, entries, trigger);
      if (e.detail === 0) ctxMenu.querySelector("button")?.focus();
    }
    return;
  }
  if (!target.closest("#ctx-menu")) closeMenus();
  if (titlebar.matches(":popover-open") && target.closest("#titlebar [data-cmd]")) return;
  const winAct = target.closest<HTMLElement>("[data-win]")?.dataset.win;
  if (winAct) {
    void api.winControl(winAct);
    return;
  }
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
  if (selectLibraryRows(e,target) || handleCatalogSelection(e, target)) return;
  const clickedBtn = target.closest<HTMLElement>("[data-cmd]");
  let cmdId = clickedBtn?.dataset.cmd;
  if (cmdId && store.cmdOpen && clickedBtn?.closest("#cmd-palette")) {
    if (cmdId==="jumpCatalog") cmdId += ":"+val("cmd-input").trim();
    store.cmdOpen=false;
    renderCommandPalette();
  }
  if (cmdId?.startsWith("setShotCover:") && clickedBtn) {
    const shot = getLightboxList()[Number(cmdId.split(":")[1])];
    if (!shot || !matchesCover(clickedBtn,shot)) {
      notify("Снимок или сборка изменились. Выберите обложку заново.");
      renderLightbox();
      return;
    }
    stopPreview();
  }
  if (cmdId==="hotkeys") {
    if (store.cmdOpen) { store.cmdOpen=false; renderCommandPalette(); }
    return openKeys();
  }
  if (!cmdId) return;
  if (target.closest("#ctx-menu")) closeMenus();
  const [cName, ...cRest] = cmdId.split(":");
  const cArg = cRest.join(":");

  if (cmdId === "copyAndOpenAuth") {
    if (!activeDeviceAuth) return;
    void withButtonLoading(
      clickedBtn,
      async () => {
        const msg = await call("copyAndOpenAuth", activeDeviceAuth);
        if (msg) notify(String(msg), "success");
      },
      { text: "Открытие…" },
    ).catch((err) => notify((err as Error).message, "error"));
    return;
  }
  if (cmdId === "updateCheck" || cmdId === "updateDownload") {
    void withButtonLoading(
      clickedBtn,
      () => call(cmdId),
      CMD_LOADING[cmdId],
    ).catch((error) => notify((error as Error).message, "error"));
    return;
  }

  if (cmdId === "catalogPause") {
    const job = activeCatalogJob();
    if (!job || job.id !== clickedBtn?.dataset.job) return;
    void call(job.isPaused ? "catalog:resume-download" : "catalog:pause-download", job.id)
      .catch(error => notify(humanizeError(error),"error"));
    return;
  }
  if (cmdId === "filterModUpdates") {
    updatesOnly = !updatesOnly;
    displayModStatuses();
    return;
  }
  if (cmdId === "cancelOp") {
    if (authWaiting && modal.open) modal.close();
    notify("Отмена загрузки…", "info");
    void api.cancel().then(() => {
      if (!archiveImporting && !store.launchingPackId && !store.queue.some((x) => x.status === "running")) {
        store.lastProgress = { text: "" };
      }
      renderTitlebar();
      renderPopover();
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
    const wasOpen = store.accountPopoverOpen && accountPickerAnchor === clickedBtn;
    if (!wasOpen) {
      accountPickerAnchor?.setAttribute("aria-expanded", "false");
      accountPickerAnchor = clickedBtn ?? undefined;
      clickedBtn?.setAttribute("aria-controls", "account-popover");
    }
    store.accountPopoverOpen = !wasOpen;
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
  if (cmdId === "batchClose") { selectedModal.close(); return; }
  if (cmdId === "cancel") {
    if (transferringExternalPack) return;
    if (authWaiting) void api.cancel();
    modal.close();
    return;
  }
  if (cName === "search") {
    void withButtonLoading(clickedBtn, () => act(cmdId), CMD_LOADING.search)
      .catch(error => notify(error.message, "error"));
    return;
  }
  if (["nav", "dir", "cat", "type", "prev", "next", "toggleFavFilter", "featPick", "featStep", "featPause", "featHide", "featRestore",
    "accent","setTheme","setScale","setDensity","setFont","setMemoryMode","setCloseAction","setLaunchAction",
    "setRamPreset","reset","account","switchAccount","choose"].includes(cName)) {
    void act(cmdId).catch(error => notify(error.message, "error"));
    return;
  }
  const loadOpts = CMD_LOADING[cName];
  if (loadOpts) {
    void run(() => withButtonLoading(clickedBtn, () => act(cmdId), loadOpts));
  } else {
    void run(() => act(cmdId));
  }
});

// Контекстное меню ПКМ по карточкам сборок
document.addEventListener("contextmenu", (e) => {
  const card = (e.target as HTMLElement).closest<HTMLElement>("[data-pack-id]");
  if (!card) return;
  e.preventDefault();
  const id = card.dataset.packId!;
  closeMenus();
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
  if (t.dataset.change === "pack-version-filter") {
    const key = versionFilterKeys.find(option => t.id === "pack-version-" + option);
    if (key && modal.open && modal.contains(t)) {
      packVersionFilters[key] = t.checked;
      refreshPackVersionFields();
    }
    return;
  }
  if (t.id === "mc" && modal.open && modal.contains(t)) clearPackLoaderVersion();
  if (t.id === "pack-accent-custom") {
    choosePackAccent(t.value);
    return;
  }
  if (t.id === "choose" || t.id === "hero-choose")
    void act("choose:" + t.value).catch(error => notify(humanizeError(error),"error"));
  if (t.id === "shot-filter") {
    store.screenshotFilter = t.value;
    void refreshScreenshots().catch(error => notify(error.message, "error"));
  }
  if (t.id === "source" || t.id === "sort") void act(t.id);
  if (t.id === "import-ext-saves") includeExternalWorlds = t.checked;
  if (t.id === "compat-only-toggle") {
    readFilters();
    store.filter.compatibleOnly = t.checked;
    store.filter.page = 0;
    void runCatalogSearch();
  }
  if (t.id === "rememberPlayerDefaults") void updateSettings({rememberPlayerDefaults:t.checked});
  if (t.id === "set-color-hex" || t.classList.contains("auto-setting") || t.dataset.change === "auto-setting") saveSetting(t);
});

// Глобальный Drag & Drop по всему окну (.mrpack / .shdwn / .zip / .jar / .png)
let globalDragDepth = 0;

function hasDraggedFiles(dt: DataTransfer | null): boolean {
  if (!dt) return false;
  if (Array.from(dt.types || []).includes("Files")) return true;
  return (dt.files?.length ?? 0) > 0;
}

function extractDroppedPaths(dt: DataTransfer | null): string[] {
  if (!dt) return [];
  const files: File[] = [];
  if (dt.files && dt.files.length > 0) {
    files.push(...Array.from(dt.files));
  } else if (dt.items && dt.items.length > 0) {
    for (const item of Array.from(dt.items)) {
      if (item.kind === "file") {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
  }
  if (!files.length) return [];
  const out: string[] = [];
  for (const file of files) {
    let p = "";
    try {
      p = api.getFilePath?.(file) || "";
    } catch {
      p = "";
    }
    if (!p) {
      const legacy = (file as File & { path?: string }).path;
      if (typeof legacy === "string") p = legacy;
    }
    if (p) out.push(p);
  }
  if (out.length) return out;
  try {
    return api.getDroppedPaths?.(files) || [];
  } catch {
    return [];
  }
}

function handleModInstallResult(res: unknown) {
  if (res && typeof res === "object" && "added" in res) {
    const r = res as {
      added?: string[];
      rejected?: { name: string; reason: string }[];
    };
    const added = r.added || [];
    const rejected = r.rejected || [];
    if (added.length > 0) {
      notify(
        added.length === 1
          ? "Мод установлен"
          : `Установлено модов: ${added.length}`,
        "success",
      );
    }
    if (rejected.length > 0) {
      notify(
        rejected.length === 1
          ? rejected[0].reason
          : `Отклонено (${rejected.length}): ${rejected.map((x) => x.reason).join(" · ")}`,
        "error",
      );
    }
    return;
  }
  if (res) notify(String(res), "success");
}

function showGlobalDropHint(show: boolean) {
  dropOverlay.hidden = !show;
  if (!show) {
    dropOverlay.replaceChildren();
    document.querySelector(".drop-card")?.classList.remove("is-dragover");
    return;
  }
  const cp = currentPack();
  const onPackDetail =
    store.page === "Boxes" && store.packView === "detail" && !!cp;
  const text =
    store.page === "Shirt"
      ? "Отпустите PNG-скин, чтобы добавить его в Гардероб и открыть в редакторе"
      : onPackDetail && store.packTab === "mods"
        ? cp.loader === "vanilla"
          ? "На сборку Vanilla нельзя установить моды — смените загрузчик в настройках"
          : "Отпустите .jar файлы модов — проверим совместимость и установим"
        : onPackDetail && store.packTab !== "worlds"
          ? "Отпустите файлы .zip или архив сборки"
          : "Отпустите архив сборки для импорта";
  dropOverlay.innerHTML = `<div class="drop-overlay-box">
    ${icon("Download", 28)}
    <strong>Перетащите файл сюда</strong>
    <small>${esc(text)}</small>
  </div>`;
  document.querySelector(".drop-card")?.classList.add("is-dragover");
}

window.addEventListener("dragenter", (e) => {
  if (!hasDraggedFiles(e.dataTransfer)) return;
  e.preventDefault();
  globalDragDepth++;
  showGlobalDropHint(true);
});

window.addEventListener("dragover", (e) => {
  if (!hasDraggedFiles(e.dataTransfer)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  if (dropOverlay.hidden) showGlobalDropHint(true);
});

window.addEventListener("dragleave", () => {
  if (globalDragDepth <= 0) return;
  globalDragDepth--;
  if (globalDragDepth === 0) showGlobalDropHint(false);
});

window.addEventListener("drop", (e) => {
  if (!hasDraggedFiles(e.dataTransfer)) return;
  e.preventDefault();
  globalDragDepth = 0;
  showGlobalDropHint(false);

  const dropped = extractDroppedPaths(e.dataTransfer);
  if (!dropped.length) {
    notify("Не удалось прочитать путь к перетащенному файлу", "error");
    return;
  }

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
      const isCurrent = modalRequestIsCurrent();
      const info = await call("inspectArchivePath", { path: dropped[0] });
      if (info && isCurrent()) openArchivePreviewModal(info);
    });
    return;
  }

  // 3) Файлы в текущую сборку (.jar / .zip)
  if (currentPack() && store.page === "Boxes" && store.packView === "detail") {
    const hasJar = dropped.some((p) => p.toLowerCase().endsWith(".jar"));
    const targetDir =
      store.packTab === "mods" || hasJar
        ? "mods"
        : store.packTab === "shaderpacks"
          ? "shaderpacks"
          : "resourcepacks";
    void run(async () => {
      const res = await call("dropFiles", { dir: targetDir, paths: dropped });
      await render();
      handleModInstallResult(res);
    });
  } else {
    notify("Откройте сборку или перетащите архив Modrinth или ShdwnCraft", "info");
  }
});

document.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === "query") {
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(()=>{ if (t.isConnected && store.page === "Compass") void act("search"); },300);
  }
  if (t.id === "set-accentEnd") {
    applyAccent(store.state.color, t.value);
    markAccentPreset(store.state.color, t.value);
  }
  if ((t.id === "set-color" || t.id === "set-color-hex") && /^#[a-f0-9]{6}$/i.test(t.value.trim())) {
    previewColor(t.value.trim().toLowerCase());
  }
  if (t.id === "set-ram") {
    const lbl = document.querySelector("#ram-label");
    const v = Number(t.value);
    if (lbl) lbl.textContent = v ? `${v} МБ` : "Авто";
  }
  if (t.id === "pack-search") {
    const cursor = t.selectionStart;
    store.packSearch = t.value;
    paintPage();
    {
      const el = document.querySelector<HTMLInputElement>("#pack-search");
      if (el) {
        el.focus();
        el.setSelectionRange(cursor, cursor);
      }
    }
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
    const cursor = t.selectionStart;
    paintPage();
    {
      const el = document.querySelector<HTMLInputElement>("#file-filter");
      if (el) {
        el.focus();
        el.setSelectionRange(cursor, cursor);
      }
    }
  }
});

document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || (e.key === "Escape" &&
      document.querySelector(".pack-select-menu:popover-open, #pack-version-filter:popover-open, #profile-palette:popover-open"))) return;
  const combo = combination(e);
  const shortcut = combo && actions.find(a=>keys[a.id]===combo);
  if (store.state && shortcut && !windowDialogs.some(dialog=>dialog.open) && store.lightboxIndex<0) {
    e.preventDefault();
    if (e.repeat) return;
    if (store.cmdOpen) {
      store.cmdOpen=false;
      renderCommandPalette();
      if (shortcut.id==="search") return;
    }
    document.querySelector<HTMLElement>("#profile-palette:popover-open")?.hidePopover();
    if (shortcut.id==="console") sidebar.querySelector<HTMLButtonElement>('[data-cmd="toggleConsole"]')?.click();
    else void act(shortcut.cmd).catch(error=>notify(error.message,"error"));
    return;
  }
  if (store.cmdOpen && ["ArrowUp","ArrowDown","Enter"].includes(e.key)) {
    e.preventDefault();
    const rows = Array.from(cmdPalette.querySelectorAll<HTMLButtonElement>(".cmd-list button"));
    if (!rows.length) return;
    const i = rows.findIndex(b=>b.classList.contains("is-current"));
    if (e.key==="Enter") return rows[Math.max(0,i)].click();
    rows[i]?.classList.remove("is-current");
    const next = rows[(i+(e.key==="ArrowDown"?1:-1)+rows.length)%rows.length];
    next.classList.add("is-current");
    next.scrollIntoView({block:"nearest"});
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
    if (store.popoverOpen) {
      store.popoverOpen = false;
      renderPopover();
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
    if (marked.size && !document.querySelector("dialog[open]")) return resetSelection();
    if (!windowDialogs.some(dialog => dialog.open) && store.page === "Boxes" && store.packView === "detail") {
      store.packView = "grid";
      void render();
      return;
    }
  }
  if (e.key === "Enter") {
    const id = (e.target as HTMLElement).id;
    if (id === "query") {
      void act("search");
      return;
    }
    if (["nickname", "name"].includes(id)) {
      void run(() =>
        act(id === "name" ? "savePack" : "offline"),
      );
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

const visibility = () => { syncVisualBudget(!!store.state?.playing); refreshActions(); };
document.addEventListener("visibilitychange", visibility);
window.addEventListener("blur", visibility);
window.addEventListener("focus", visibility);
initCursorSpotlight();
void run(render);

let menuTrigger: HTMLButtonElement | undefined;
function menuEntries(menu: string, packId?: string): MenuEntry[] {
  const p = currentPack();
  const id = packId || p?.id || "";
  switch (menu) {
    case "toggleGridCardMenu": return [
      {cmd:`openPackDetail:${id}`,ico:"FolderOpen",label:"Открыть содержимое"},
      {cmd:`editPack:${id}`,ico:"SlidersHorizontal",label:"Настроить"},
      {cmd:`clonePackModal:${id}`,ico:"Copy",label:"Создать копию"},
      {cmd:`createShortcut:${id}`,ico:"ExternalLink",label:"Ярлык на рабочий стол"},
      {cmd:`exportPack:${id}`,ico:"ArrowUpFromLine",label:"Экспорт…"},
      {type:"sep"},
      {cmd:`deletePackById:${id}`,ico:"Trash2",label:"Удалить",danger:true}
    ];
    case "togglePackMenu": return [
      {cmd:`open`,ico:"FolderOpen",label:"Открыть папку сборки"},
      {cmd:`open:logs`,ico:"FileText",label:"Открыть журнал (logs)"},
      {cmd:`repair`,ico:"RefreshCw",label:"Проверить и починить файлы"},
      {cmd:`createShortcut:${id}`,ico:"ExternalLink",label:"Ярлык на рабочий стол"},
      {type:"sep"},
      {cmd:`pickPackCover`,ico:"Camera",label:"Сменить обложку"},
      ...(p?.cover ? [{cmd:`clearPackCover`,ico:"ImageOff",label:"Сбросить обложку"} as const] : []),
      {cmd:`clonePackModal:${id}`,ico:"Copy",label:"Создать копию"},
      {cmd:`exportModal`,ico:"ArrowUpFromLine",label:"Экспорт сборки…"},
      {type:"sep"},
      {cmd:`backup`,ico:"Archive",label:"Сделать копию миров"},
      {cmd:`restoreList`,ico:"RotateCcw",label:"Восстановить миры"},
      {type:"sep"},
      {cmd:`deletePack`,ico:"Trash2",label:"Удалить сборку",danger:true}
    ];
    case "toggleHeroMenu": return [
      {cmd:`pickPackCover`,ico:"Camera",label:"Сменить обложку"},
      ...(p?.cover ? [{cmd:`clearPackCover`,ico:"ImageOff",label:"Сбросить обложку"} as const] : []),
      {cmd:`open`,ico:"FolderOpen",label:"Открыть папку"},
      {cmd:`createShortcut:${id}`,ico:"ExternalLink",label:"Ярлык на рабочий стол"}
    ];
    case "toggleSettingsMenu": return [
      {cmd:`exportDiagnostics`,ico:"FileText",label:"Сохранить отчёт о проблеме"},
      ...(store.state.lastCrash ? [{cmd:`showLastCrash`,ico:"AlertTriangle",label:"Последний сбой игры"} as const] : []),
      {type:"sep"},
      {cmd:`reset`,ico:"RotateCcw",label:"Сбросить тему"}
    ];
    default: return [];
  }
}
function closeMenus() {
  if (ctxMenu.hidden) return;
  menuTrigger?.setAttribute("aria-expanded", "false");
  menuTrigger = undefined;
  hideContextMenu(ctxMenu);
}
window.addEventListener("resize", closeMenus);
content.addEventListener("scroll", closeMenus, true);
new MutationObserver((changes) => {
  if (store.accountPopoverOpen && !accountPickerAnchor?.isConnected) {
    store.accountPopoverOpen = false;
    renderAccountPopover();
  }
  if (changes.some(change => change.target instanceof HTMLDialogElement)
    || document.querySelector("dialog[open]")) {
    closeMenus();
    syncDialogTitlebar();
  }
}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
const confirmation =
  document.querySelector<HTMLDialogElement>("#confirm-dialog")!;
function confirmAction({
  title,
  message,
  confirmText = "Продолжить",
  cancelText = "Отмена",
  danger = false,
}: {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}) {
  closeMenus();
  if (confirmation.open) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    confirmation.innerHTML = `<div class="stack"><h2>${esc(title)}</h2><p style="white-space:pre-line;overflow-wrap:anywhere">${esc(message)}</p><div class="row" style="justify-content:flex-end"><button class="ui-btn">${esc(cancelText)}</button><button autofocus class="ui-btn ${danger ? "is-danger" : "is-primary"}">${esc(confirmText)}</button></div></div>`;
    const [no, yes] = confirmation.querySelectorAll("button");
    confirmation.returnValue = "";
    no.onclick = () => confirmation.close();
    yes.onclick = () => confirmation.close("yes");
    confirmation.onclose = () => resolve(confirmation.returnValue === "yes");
    showWindowDialog(confirmation);
  });
}
api.onConfirm(confirmAction);
window.addEventListener(
  "keydown",
  (e) => {
    if (e.key === "Escape" &&
        document.querySelector(".pack-select-menu:popover-open, #pack-version-filter:popover-open, #profile-palette:popover-open")) return;
    if (e.key === "Escape" && !ctxMenu.hidden) {
      const trigger = menuTrigger;
      closeMenus();
      trigger?.focus();
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (
      e.key === "Escape" &&
      !store.cmdOpen && store.page === "Compass" &&
      store.catalogSelected.size &&
      !document.querySelector("dialog[open]")
    ) {
      clearCatalogSelection();
      e.stopImmediatePropagation();
      return;
    }

  },
  true,
);
let draggedProfile: HTMLElement | null = null;
let profileTarget: HTMLElement | null = null;
let profileAfter = false;

function clearProfileDrag() {
  draggedProfile?.classList.remove("is-profile-dragged");
  profileTarget?.classList.remove("profile-insert-before", "profile-insert-after");
  draggedProfile = profileTarget = null;
}

function profileRow(e: Event) {
  return e.target instanceof Element ? e.target.closest<HTMLElement>("[data-profile-id]") : null;
}

content.addEventListener("dragstart", e => {
  if (!(e.target instanceof Element) || !e.target.closest(".profile-grip") || !e.dataTransfer) return;
  draggedProfile = profileRow(e);
  if (!draggedProfile) return;
  draggedProfile.classList.add("is-profile-dragged");
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", draggedProfile.dataset.profileId!);
});
content.addEventListener("dragover", e => {
  if (!draggedProfile?.isConnected) return;
  const row = profileRow(e);
  profileTarget?.classList.remove("profile-insert-before", "profile-insert-after");
  profileTarget = row === draggedProfile ? null : row;
  if (!profileTarget) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
  const rect = profileTarget.getBoundingClientRect();
  profileAfter = e.clientY >= rect.top + rect.height / 2;
  profileTarget.classList.add(profileAfter ? "profile-insert-after" : "profile-insert-before");
});
content.addEventListener("drop", e => {
  if (!draggedProfile?.isConnected || !profileTarget?.isConnected || profileRow(e) !== profileTarget) return;
  e.preventDefault();
  const id = draggedProfile.dataset.profileId!;
  const ids = store.state.users.map(user => user.id);
  const from = ids.indexOf(id);
  const target = ids.indexOf(profileTarget.dataset.profileId!);
  const destination = target + Number(profileAfter) - Number(from < target);
  clearProfileDrag();
  if (from >= 0 && target >= 0) void run(() => saveProfilePosition(id, destination));
});
window.addEventListener("dragend", clearProfileDrag);
window.addEventListener("blur", clearProfileDrag);

let dragged = "";
function card(e: DragEvent) {
  return (e.target as Element)?.closest?.<HTMLElement>(".pack-grid-card");
}
function clearDrag() {
  globalDragDepth = 0;
  showGlobalDropHint(false);
  dragged = "";
  document.querySelector(".insert-pack")?.classList.remove("insert-pack");
}
window.addEventListener("dragstart", (e) => {
  if (e.dataTransfer?.types.includes("Files")) return;
  const source = card(e);
  if (source?.getAttribute("draggable") === "false") {
    e.preventDefault();
    return;
  }
  dragged = source?.dataset.packId || "";
  if (dragged) e.dataTransfer?.setData("text/plain", dragged);
});
window.addEventListener("dragover", (e) => {
  if (!dragged || e.dataTransfer?.types.includes("Files")) return;
  e.preventDefault();
  document.querySelector(".insert-pack")?.classList.remove("insert-pack");
  card(e)?.classList.add("insert-pack");
});
window.addEventListener("drop", (e) => {
  if (!dragged || e.dataTransfer?.types.includes("Files")) return;
  e.preventDefault();
  const ids = store.state.packs.map((x) => x.id),
    i = ids.indexOf(dragged),
    j = ids.indexOf(card(e)?.dataset.packId || "");
  clearDrag();
  if (i >= 0 && j >= 0 && i !== j) {
    ids.splice(j, 0, ...ids.splice(i, 1));
    void run(async () => {
      await call("reorderPacks", ids);
      await render();
    });
  }
});
window.addEventListener("dragend", clearDrag);
window.addEventListener("blur", clearDrag);
}
