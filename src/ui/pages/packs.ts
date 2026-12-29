import { PackIcon, packAccentStyle, packSelect } from "../pack-icons";
import {
  matchesVersionFilter, versionFilterKeys, versionFilterLabels,
  type MinecraftVersion, type VersionChannel, type VersionFilters,
} from "../../minecraft-versions";

import {
  Button,
  Card,
  Segmented,
  Switch,
  Tabs,
  esc,
  fmtBytes,
  fmtDate,
  fmtDuration,
} from "../components";
import { icon } from "../icons";
import { currentPack, loaderLabel, store } from "../store";
import { createCustomSelect } from "../select";

export function packVersionChannels(filters: VersionFilters): { id: VersionChannel; label: string }[] {
  const channels: { id: VersionChannel; label: string }[] = [{ id: "release", label: "Релизы" }];
  if (filters.showSnapshots || filters.showExperimental) channels.push({ id: "snapshot", label: "Снапшоты" });
  if (filters.showBeta || filters.showAlpha) channels.push({ id: "classic", label: "Классика (Beta/Alpha)" });
  return channels;
}

export function renderPackVersionChannels(channel: VersionChannel, filters: VersionFilters) {
  return Segmented(packVersionChannels(filters), channel, "pickModalChannel");
}

export function renderPackVersionSelect(
  versions: MinecraftVersion[], channel: VersionChannel, selected: string, filters: VersionFilters, savedVersion = "",
) {
  const option = (version: MinecraftVersion) => ({
    value: version.id, label: version.id, detail: version.installed ? "Установлена" : undefined,
  });
  const current = selected === savedVersion ? versions.find(version => version.id === selected) : undefined;
  const options = versions.filter(version => matchesVersionFilter(version, channel, filters)).map(option);
  return createCustomSelect("mc", "Версия Minecraft", options, selected, {
    currentOption: current ? option(current) : undefined,
    emptyContent: `<div class="stack version-list-empty">
      <small>${filters.onlyInstalled ? "В этом канале нет установленных версий." : "По этим фильтрам версий нет."}</small>
      ${Button({ cmd: "resetPackVersionFilter", label: "Сбросить фильтр", variant: "ghost" })}
    </div>`,
  });
}

export function renderPackVersionFilter(filters: VersionFilters) {
  return `<div id="pack-version-filter" class="version-filter-popover" popover="auto"
    role="dialog" aria-label="Фильтр версий Minecraft">
    ${versionFilterKeys.filter(key => key !== "showSnapshots").map(key =>
      Switch("pack-version-" + key, versionFilterLabels[key], filters[key], "", "pack-version-filter")).join("")}
  </div>`;
}

const OPT_MOD_HINTS = [
  "sodium",
  "embeddium",
  "rubidium",
  "lithium",
  "ferritecore",
  "modernfix",
  "immediatelyfast",
];

function hasOptimizationMod(): boolean {
  for (const name of store.items) {
    const clean = name.toLowerCase();
    if (clean.endsWith(".disabled")) continue;
    const meta = store.modMeta[name];
    const id = (meta?.modId || "").toLowerCase();
    if (
      OPT_MOD_HINTS.some((h) => clean.includes(h) || id.includes(h))
    ) {
      return true;
    }
  }
  return false;
}

const gridFilters = ["Все", "Избранные", "Forge", "Fabric", "NeoForge", "Vanilla"];
const orders = ["Мой порядок", "Недавние", "По названию"];
export const gridOptions = { filter: 0, order: 0 };

function packPlayState(id: string) {
  const playing = store.state.playing && store.state.playingPackId === id;
  const launching = store.launchingPackId === id;
  return {
    label: playing ? "Игра запущена" : launching ? "Запуск…" : "Играть",
    disabled: playing || launching,
  };
}

function packPlayButton(id: string, cmd: string, primary: boolean) {
  return Button({ cmd, ico: "Play", ...packPlayState(id),
    variant: primary ? "primary" : "default", attrs: `data-pack-launch="${esc(id)}"` });
}

// Обновляем только кнопки, сохраняя прокрутку, выделение и открытое меню.
export function syncPackPlayButtons(root: HTMLElement) {
  for (const button of root.querySelectorAll<HTMLButtonElement>("button[data-pack-launch]")) {
    if (button.classList.contains("is-loading")) continue;
    const {label, disabled} = packPlayState(button.dataset.packLaunch!);
    const caption = button.querySelector("span");
    if (caption && caption.textContent !== label) caption.textContent = label;
    if (button.disabled !== disabled) button.disabled = disabled;
  }
}

function renderPacksGrid(): string {
  const st = store.state;
  const q = store.packSearch.trim().toLowerCase();
  const topBar = `<div class="split">
    <div class="row grow" style="max-width:420px">
      <input id="pack-search" class="ui-input" placeholder="Поиск по сборкам…" value="${esc(store.packSearch)}">
    </div>
    <div class="row">
      ${Button({ cmd: "openImport", label: "Импорт", ico: "Download" })}
      ${Button({ cmd: "new", label: "Новая сборка", ico: "Plus", variant: "primary" })}
    </div>
  </div>`;

  const {filter, order} = gridOptions;
  const chips = (labels: string[], command: string, selected: number) =>
    labels.map((label, i) => `<button type="button" data-cmd="${command}:${i}" aria-pressed="${selected === i}">${label}</button>`).join("");
  const controls = `<div class="grid-controls">
    <div role="group" aria-label="Фильтр сборок">${chips(gridFilters, "gridFilter", filter)}</div>
    <div role="group" aria-label="Сортировка">${chips(orders, "gridOrder", order)}</div>
  </div>`;
  const sorted = st.packs.filter(pack => {
    if (filter === 0) return true;
    if (filter === 1) return pack.favorite;
    return pack.loader === gridFilters[filter].toLowerCase();
  });
  if (order === 1) sorted.sort((a, b) => (b.lastPlayed || "").localeCompare(a.lastPlayed || ""));
  if (order === 2) sorted.sort((a, b) => a.name.localeCompare(b.name, "ru", {numeric:true}));
  const visible = q
    ? sorted.filter(
        (x) =>
          x.name.toLowerCase().includes(q) ||
          x.mc.toLowerCase().includes(q) ||
          x.loader.toLowerCase().includes(q),
      )
    : sorted;

  return `<div data-page-region="packs-search">${topBar}</div><div data-page-region="packs-filters">${controls}</div><div data-page-region="packs-grid">
    ${!visible.length && st.packs.length ? '<small>По этим условиям сборок нет.</small>' : ""}
    <div class="packs-grid">
      ${visible
        .map((x, idx) => {
          const cover = x.cover
            ? x.cover.startsWith("https://")
              ? x.cover
              : `shd-local://cover/${encodeURIComponent(x.cover)}`
            : "";
          const isCurrent = x.id === st.current;
          return `<article draggable="${order === 0}" class="pack-grid-card stagger-item ${isCurrent ? "is-current" : ""}" data-pack-id="${esc(x.id)}" style="--i:${idx};${packAccentStyle(x)}">
            <div class="pack-grid-cover" data-cmd="openPackDetail:${esc(x.id)}">
              ${cover ? `<img draggable="false" loading="lazy" src="${esc(cover)}" alt="${esc(x.name)}">` : ""}
              <div class="pack-grid-icon pack-icon-glow">${PackIcon(x, cover ? 64 : 92)}</div>
              ${isCurrent ? '<span class="selected-pack-tag">Выбрана</span>' : ""}
              <div class="pack-grid-badges">
                <span class="tag is-accent">${esc(loaderLabel(x.loader))}</span>
                <span class="tag">${esc(x.mc)}</span>
              </div>
              <button type="button" data-cmd="favPack:${esc(x.id)}" class="pack-grid-fav ${x.favorite ? "is-fav" : ""}" title="${x.favorite ? "Убрать из избранного" : "В избранное"}">
                ${icon("Star", 14)}
              </button>
            </div>
            <div class="pack-grid-body">
              <div class="pack-grid-head" data-cmd="openPackDetail:${esc(x.id)}">
                <h3 title="${esc(x.name)}">${esc(x.name)}</h3>
                <small>${x.loader !== "vanilla" ? `Модов: ${x.modCount || 0}` : "Обычная игра"}${x.playTime ? ` · ${fmtDuration(x.playTime)}` : ""}</small>
              </div>
              <div class="split">
                ${packPlayButton(x.id, `quickPlay:${x.id}`, isCurrent)}
                ${Button({ cmd: `toggleGridCardMenu:${x.id}`, ico: "MoreHorizontal", variant: "icon", attrs: 'aria-haspopup="true" aria-controls="ctx-menu" aria-expanded="false"', title: "Действия со сборкой" })}
              </div>
            </div>
          </article>`;
        })
        .join("")}
      <article class="pack-create-card" draggable="false">
        ${icon("Plus", 28)}
        <h3>Добавить сборку</h3>
        ${Button({cmd:"new", label:"Создать новую"})}
        ${Button({cmd:"findPacks", label:"Найти в Каталоге", variant:"ghost"})}
      </article>
    </div></div>`;
}

export function renderPacks(loadingFiles = false): string {
  const st = store.state;
  const p = currentPack();

  if (!p || store.packView === "grid") {
    return renderPacksGrid();
  }

  const topBar = `<div class="split">
    <div class="row">
      ${Button({ cmd: "backToPacksGrid", label: "Все сборки", ico: "ArrowLeft" })}
      <div style="min-width:220px;max-width:320px">${packSelect("choose", p.id, "Переключение сборки")}</div>
    </div>
    <div class="row">
      ${Button({ cmd: "new", label: "Новая сборка", ico: "Plus", variant: "ghost" })}
      ${Button({ cmd: "openImport", label: "Импорт", ico: "Download", variant: "ghost" })}
    </div>
  </div>`;

  const boundUser = p.accountId ? st.users.find((u) => u.id === p.accountId) : undefined;

  const headerCard = Card(
    `
    <div class="split">
      <div class="row" style="gap:14px">
        ${PackIcon(p, 52)}
        <div class="stack" style="gap:4px">
          <div class="row" style="gap:8px">
            <h2>${esc(p.name)}</h2>
            ${Button({
              cmd: `favPack:${p.id}`,
              ico: "Star",
              variant: "icon",
              active: !!p.favorite,
              title: p.favorite ? "Убрать из избранного" : "В избранное",
            })}
          </div>
          <div class="row" style="gap:6px">
            <span class="tag">${esc(p.mc)}</span>
            <span class="tag is-accent">${esc(loaderLabel(p.loader))}${p.build ? " " + esc(p.build) : ""}</span>
            <span class="tag">${p.ram || st.defaultRam || p.recommended} МБ ОЗУ</span>
            ${p.playTime ? `<span class="tag">${icon("Clock", 12)} ${fmtDuration(p.playTime)}</span>` : ""}
            ${boundUser ? `<span class="tag is-ok">${icon("Users", 12)} ${esc(boundUser.name)}</span>` : ""}
          </div>
        </div>
      </div>

      <div class="row" style="gap:8px">
        ${packPlayButton(p.id, "play", true)}
        ${Button({ cmd: "edit", label: "Настроить", ico: "SlidersHorizontal" })}
        ${Button({ cmd: "togglePackMenu", ico: "MoreHorizontal", variant: "icon", attrs: 'aria-haspopup="true" aria-controls="ctx-menu" aria-expanded="false"', title: "Ещё действия" })}
      </div>
    </div>
  `,
    "stagger-item",
    'style="--i:0"',
  );

  const showQuickOpt =
    store.packTab === "mods" && p.loader !== "vanilla" && !hasOptimizationMod();

  const tabBar = `<div class="split">
    ${Tabs(
      [
        { id: "mods", label: "Моды", count: store.packTab === "mods" ? store.items.length : undefined },
        { id: "resourcepacks", label: "Ресурспаки", count: store.packTab === "resourcepacks" ? store.items.length : undefined },
        { id: "shaderpacks", label: "Шейдеры", count: store.packTab === "shaderpacks" ? store.items.length : undefined },
        { id: "worlds", label: "Миры", count: store.packTab === "worlds" ? store.worlds.length : undefined },
      ],
      store.packTab,
      "dir",
    )}
    <div class="row">
      ${
        showQuickOpt && store.items.length>0
          ? Button({ cmd: "quickOptFps", label: "Моды для FPS", ico: "Zap" })
          : ""
      }
      ${
        store.packTab === "mods" && p.loader !== "vanilla" && store.items.length>0
          ? Button({ cmd: "checkModUpdates", label: "Обновить моды", ico: "RefreshCw" })
          : ""
      }
      ${
        store.packTab === "mods" && store.hasRollback
          ? Button({ cmd: "rollbackMods", label: "Откат", ico: "Undo2" })
          : ""
      }
      ${
        store.packTab !== "worlds"
          ? Button({ cmd: "manualFile", label: "Из файла", ico: "FolderOpen" }) +
            Button({ cmd: "add", label: "Каталог", ico: "Plus" })
          : Button({ cmd: "open:saves", label: "Папка миров", ico: "FolderOpen" })
      }
    </div>
  </div>`;

  let bodyHtml = "";
  if (store.packTab === "worlds") {
    const q = store.fileQuery.trim().toLowerCase();
    const list = q
      ? store.worlds.filter((w) => w.name.toLowerCase().includes(q))
      : store.worlds;
    bodyHtml = Card(
      `
      <div class="stack">
        <div class="split">
          <small>Миров: ${store.worlds.length}</small>
          <input id="file-filter" class="ui-input" style="max-width:220px" placeholder="Поиск мира…" value="${esc(store.fileQuery)}">
        </div>
        ${
          list.length
            ? `<div class="item-list">${list
                .map(
                  (w, wi) => `<div class="item-row world-row stagger-item" style="--i:${wi}">
                    <span class="world-thumb">
                      ${w.iconUrl ? `<img src="${esc(w.iconUrl)}" alt="">` : icon("Globe", 18)}
                    </span>
                    <span class="grow" style="min-width:0">
                      <strong style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(w.name)}</strong>
                      <small>${fmtBytes(w.sizeBytes)} · ${fmtDate(w.updatedAt)}</small>
                    </span>
                    <div class="row hover-reveal" style="gap:6px;flex-wrap:nowrap">
                      ${Button({ cmd: `playWorld:${w.name}`, label: "Сразу в мир", ico: "Play", disabled: store.launchingPackId === p.id || (st.playing && st.playingPackId === p.id), title: "Запустить игру сразу в это сохранение, минуя главное меню" })}
                      ${Button({ cmd: `copyWorldSeed:${w.name}`, label: "Сид мира", ico: "Copy", title: "Скопировать сид мира" })}
                      ${Button({ cmd: `openWorld:${w.name}`, ico: "FolderOpen", variant: "icon", title: "Открыть папку мира" })}
                      ${Button({ cmd: `deleteWorld:${w.name}`, ico: "Trash2", variant: "icon", extraClass: "is-danger", title: "Удалить мир (с копией)" })}
                    </div>
                  </div>`,
                )
                .join("")}</div>`
            : `<p>Миров пока нет. Они появятся после создания мира в игре.</p>`
        }
      </div>
    `,
      "stagger-item",
      'style="--i:1"',
    );
  } else {
    const q = store.fileQuery.trim().toLowerCase();
    const filtered = q
      ? store.items.filter((x) => x.toLowerCase().includes(q))
      : store.items;
    bodyHtml = Card(
      `
      <div class="stack" id="pack-drop-zone" data-drop-dir="${esc(store.packTab)}">
        <div class="split">
          <small>Файлов: ${store.items.length}${q ? ` (найдено ${filtered.length})` : ""} · Перетащите ${store.packTab === "mods" ? ".jar" : ".zip"} в окно, чтобы добавить</small>
          <div class="row">
            ${store.packTab === "mods" && p.loader !== "vanilla" && store.items.length
              ? '<button class="ui-btn mod-updates-filter" type="button" data-cmd="filterModUpdates" aria-pressed="false">Есть обновления</button>' : ""}
            <input id="file-filter" class="ui-input" style="width:220px" placeholder="Фильтр по названию…" value="${esc(store.fileQuery)}">
            ${Button({ cmd: `open:${store.packTab}`, ico: "FolderOpen", variant: "icon", title: "Открыть папку" })}
          </div>
        </div>
        ${
          store.packTab === "shaderpacks"
            ? `<small>Для работы шейдеров в сборке должен быть установлен мод Iris или Oculus.</small>`
            : ""
        }
        ${
          filtered.length
            ? `<div class="item-list">${filtered
                .map((x, fi) => {
                  const idx = store.items.indexOf(x);
                  const off = x.endsWith(".disabled");
                  const meta = store.packTab === "mods" ? store.modMeta[x] : undefined;
                  const incompat = meta && meta.compatible === false;
                  const dup = !!meta?.duplicate;
                  const managed = meta?.managed;
                  const verText = meta?.modVersion || "";
                  return `<div ${store.packTab==="mods" ? `data-mod-name="${esc(x)}"` : ""} class="item-row ${off ? "is-disabled" : ""} stagger-item" style="--i:${fi}">
                    <div class="grow" style="min-width:0">
                      <div class="row" style="gap:8px">
                        <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.replace(/\.disabled$/, ""))}</span>
                        ${
                          verText && managed
                            ? `<button type="button" data-cmd="pickModVersion:${idx}" class="tag mod-ver-btn" title="Нажмите, чтобы выбрать другую версию мода">${esc(verText)}</button>`
                            : verText
                              ? `<span class="tag">${esc(verText)}</span>`
                              : ""
                        }
                        ${store.packTab === "mods" && p.loader !== "vanilla" ? '<span class="mod-freshness" role="img"></span>' : ""}
                        ${dup ? `<span class="tag is-warn" title="В папке mods найдено несколько версий одного мода">Повтор мода</span>` : ""}
                        ${incompat ? `<span class="tag compatibility-badge">Не подходит</span>` : ""}
                      </div>
                      ${meta?.modName ? `<small>${esc(meta.modName)}</small>` : ""}
                      ${incompat && meta.reason ? `<small class="compatibility-reason" title="${esc(meta.reason)}">${esc(meta.reason)}</small>` : ""}
                    </div>
                    <div class="row" style="gap:6px;flex-wrap:nowrap">
                      <span class="hover-reveal row" style="gap:6px">
                        ${managed ? Button({ cmd: `pickModVersion:${idx}`, label: "Версия", ico: "Layers", variant: "ghost", title: "Сменить версию мода" }) : ""}
                        ${Button({ cmd: `trash:${idx}`, ico: "Trash2", variant: "icon", extraClass: "is-danger", title: "Удалить в корзину" })}
                      </span>
                      <input type="checkbox" class="ui-switch" data-cmd="toggle:${idx}" ${off ? "" : "checked"} title="${off ? "Включить" : "Отключить"}">
                    </div>
                  </div>`;
                })
                .join("")}</div>`
            : q ? "<p>По этому запросу ничего не найдено.</p>"
            : showQuickOpt && !store.items.length ? `<div class="empty-cards-grid">${[
 ["add","Найти моды в Каталоге","Найдите моды для этой сборки"],
 ["quickOptFps","Установить набор для плавной игры (FPS)","Сначала покажем подходящие моды"],
 ["manualFile","Добавить свой файл (.jar)","Выберите скачанный мод на компьютере"]
 ].map(([cmd,label,hint])=>`<button class="ui-card stack" data-cmd="${cmd}"><strong>${label}</strong><small>${hint}</small></button>`).join("")}</div>` : `<p>Здесь пока пусто — добавьте файлы из Каталога, кнопкой «Из файла» или перетащите мышью.</p>`
        }
      </div>
    `,
      "stagger-item drop-card",
      'style="--i:1"',
    );
  }

  return `<div data-page-region="pack-actions">${topBar}</div>
    <div data-page-region="pack-summary">${headerCard}</div>
    <div data-page-region="pack-tabs">${tabBar}</div>
    <div data-page-region="pack-files">${loadingFiles ? '<div class="empty" role="status">Загружаем файлы…</div>' : bodyHtml}</div>`;
}

export function packSelectionBar(count:number) {
  return `<strong>Выбрано: ${count}</strong><small>Ctrl + клик — добавить · Shift + клик — диапазон · Esc — снять</small>
    <button type="button" class="ui-btn" data-cmd="showSelection">Только выбранные</button>
    <button type="button" class="ui-btn" data-cmd="resetSelection">Снять</button>`;
}
