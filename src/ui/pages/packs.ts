import {
  Button,
  Card,
  Dropdown,
  LOADER_ICONS,
  PackIcon,
  Tabs,
  esc,
  fmtBytes,
  fmtDate,
  fmtDuration,
} from "../components";
import { icon } from "../icons";
import { currentPack, loaderLabel, store } from "../store";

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

  if (!st.packs.length) {
    return `${topBar}
      <div class="empty-cards-grid">
        <button type="button" data-cmd="new" class="ui-card spotlight empty-action-card stagger-item" style="--i:0">
          <span class="pack-badge">${icon("Plus", 20)}</span>
          <h3>Создать с нуля</h3>
          <small>Выберите версию игры и тип модов (Fabric, Forge, NeoForge или Quilt).</small>
        </button>
        <button type="button" data-cmd="nav:Compass" class="ui-card spotlight empty-action-card stagger-item" style="--i:1">
          <span class="pack-badge">${icon("Compass", 20)}</span>
          <h3>Выбрать в каталоге</h3>
          <small>Готовые популярные сборки из Modrinth и CurseForge с установкой в 1 клик.</small>
        </button>
        <button type="button" data-cmd="openImport" class="ui-card spotlight empty-action-card stagger-item" style="--i:2">
          <span class="pack-badge">${icon("Download", 20)}</span>
          <h3>Импорт или перенос</h3>
          <small>Откройте файл (.mrpack, .zip, .shdwn) или перенесите сборки из другого лаунчера.</small>
        </button>
      </div>`;
  }

  const sorted = [...st.packs].sort((a, b) => {
    if (!!a.favorite !== !!b.favorite) return a.favorite ? -1 : 1;
    if (a.id === st.current) return -1;
    if (b.id === st.current) return 1;
    return (b.lastPlayed || "").localeCompare(a.lastPlayed || "");
  });
  const visible = q
    ? sorted.filter(
        (x) =>
          x.name.toLowerCase().includes(q) ||
          x.mc.toLowerCase().includes(q) ||
          x.loader.toLowerCase().includes(q),
      )
    : sorted;

  if (!visible.length) {
    return `${topBar}<div class="empty">Сборки по запросу «${esc(store.packSearch)}» не найдены.</div>`;
  }

  return `${topBar}
    <div class="packs-grid">
      ${visible
        .map((x, idx) => {
          const ldr = LOADER_ICONS[x.loader] || LOADER_ICONS.vanilla;
          const cover = x.cover
            ? x.cover.startsWith("https://")
              ? x.cover
              : `shd-local://cover/${encodeURIComponent(x.cover)}`
            : "";
          const isCurrent = x.id === st.current;
          return `<article class="pack-grid-card spotlight stagger-item ${isCurrent ? "is-current" : ""}" data-pack-id="${esc(x.id)}" style="--i:${idx}">
            <div class="pack-grid-cover" data-cmd="openPackDetail:${esc(x.id)}" style="--lc:${ldr.color}">
              ${
                cover
                  ? `<img loading="lazy" src="${esc(cover)}" alt="${esc(x.name)}">`
                  : `<div class="pack-grid-placeholder">${PackIcon(x, 54)}</div>`
              }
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
                ${Button({ cmd: `quickPlay:${x.id}`, label: "Играть", ico: "Play", variant: isCurrent ? "primary" : "default" })}
                <div class="menu-anchor">
                  ${Button({ cmd: `toggleGridCardMenu:${x.id}`, ico: "MoreHorizontal", variant: "icon", title: "Действия со сборкой" })}
                  <div id="pack-card-menu-${esc(x.id)}" class="menu-drop menu-drop-up" hidden>
                    <button type="button" data-cmd="openPackDetail:${esc(x.id)}" class="ctx-item">${icon("FolderOpen", 15)}<span>Открыть содержимое</span></button>
                    <button type="button" data-cmd="editPack:${esc(x.id)}" class="ctx-item">${icon("SlidersHorizontal", 15)}<span>Настроить</span></button>
                    <button type="button" data-cmd="clonePackModal:${esc(x.id)}" class="ctx-item">${icon("Copy", 15)}<span>Создать копию</span></button>
                    <button type="button" data-cmd="createShortcut:${esc(x.id)}" class="ctx-item">${icon("ExternalLink", 15)}<span>Ярлык на рабочий стол</span></button>
                    <button type="button" data-cmd="exportPack:${esc(x.id)}" class="ctx-item">${icon("ArrowUpFromLine", 15)}<span>Экспорт…</span></button>
                    <div class="ctx-sep"></div>
                    <button type="button" data-cmd="deletePackById:${esc(x.id)}" class="ctx-item is-danger">${icon("Trash2", 15)}<span>Удалить</span></button>
                  </div>
                </div>
              </div>
            </div>
          </article>`;
        })
        .join("")}
    </div>`;
}

export function renderPacks(): string {
  const st = store.state;
  const p = currentPack();

  if (!p || store.packView === "grid") {
    return renderPacksGrid();
  }

  const topBar = `<div class="split">
    <div class="row">
      ${Button({ cmd: "backToPacksGrid", label: "Все сборки", ico: "ArrowLeft" })}
      <div style="min-width:220px;max-width:320px">${Dropdown(
        "choose",
        Object.fromEntries(
          st.packs.map((x) => [
            x.id,
            `${x.favorite ? "★ " : ""}${x.name} · ${x.mc}`,
          ]),
        ),
        p.id,
        "",
        "Переключение сборки",
      )}</div>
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
        ${Button({ cmd: "play", label: "Играть", ico: "Play", variant: "primary" })}
        ${Button({ cmd: "edit", label: "Настроить", ico: "SlidersHorizontal" })}
        <div class="menu-anchor">
          ${Button({ cmd: "togglePackMenu", ico: "MoreHorizontal", variant: "icon", title: "Ещё действия" })}
          <div id="pack-more-menu" class="menu-drop" hidden>
            <button type="button" data-cmd="open" class="ctx-item">${icon("FolderOpen", 15)}<span>Открыть папку сборки</span></button>
            <button type="button" data-cmd="open:logs" class="ctx-item">${icon("FileText", 15)}<span>Открыть журнал (logs)</span></button>
            <button type="button" data-cmd="repair" class="ctx-item">${icon("RefreshCw", 15)}<span>Проверить и починить файлы</span></button>
            <button type="button" data-cmd="createShortcut:${esc(p.id)}" class="ctx-item">${icon("ExternalLink", 15)}<span>Ярлык на рабочий стол</span></button>
            <div class="ctx-sep"></div>
            <button type="button" data-cmd="pickPackCover" class="ctx-item">${icon("Camera", 15)}<span>Сменить обложку</span></button>
            ${p.cover ? `<button type="button" data-cmd="clearPackCover" class="ctx-item">${icon("ImageOff", 15)}<span>Сбросить обложку</span></button>` : ""}
            <button type="button" data-cmd="clonePackModal:${esc(p.id)}" class="ctx-item">${icon("Copy", 15)}<span>Создать копию</span></button>
            <button type="button" data-cmd="exportModal" class="ctx-item">${icon("ArrowUpFromLine", 15)}<span>Экспорт сборки…</span></button>
            <div class="ctx-sep"></div>
            <button type="button" data-cmd="backup" class="ctx-item">${icon("Archive", 15)}<span>Сделать копию миров</span></button>
            <button type="button" data-cmd="restoreList" class="ctx-item">${icon("RotateCcw", 15)}<span>Восстановить миры</span></button>
            <div class="ctx-sep"></div>
            <button type="button" data-cmd="deletePack" class="ctx-item is-danger">${icon("Trash2", 15)}<span>Удалить сборку</span></button>
          </div>
        </div>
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
        showQuickOpt
          ? Button({ cmd: "quickOptFps", label: "Ускорить игру (FPS)", ico: "Zap" })
          : ""
      }
      ${
        store.packTab === "mods" && p.loader !== "vanilla"
          ? Button({ cmd: "checkModUpdates", label: "Обновления", ico: "RefreshCw" })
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
                      ${Button({ cmd: `playWorld:${w.name}`, label: "Сразу в мир", ico: "Play", title: "Запустить игру сразу в это сохранение, минуя главное меню" })}
                      ${Button({ cmd: `copyWorldSeed:${w.name}`, label: "Ключ мира", ico: "Copy", title: "Скопировать ключ мира (Сид)" })}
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
                  return `<div class="item-row ${off ? "is-disabled" : ""} stagger-item" style="--i:${fi}">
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
                        ${dup ? `<span class="tag is-warn" title="В папке mods найдено несколько версий одного мода">Повтор мода</span>` : ""}
                        ${incompat ? `<span class="tag is-warn" title="${esc(meta.reason)}">Несовместим</span>` : ""}
                      </div>
                      ${meta?.modName ? `<small>${esc(meta.modName)}${incompat && meta.reason ? " · " + esc(meta.reason) : ""}</small>` : ""}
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
            : `<p>Здесь пока пусто — добавьте файлы из Каталога, кнопкой «Из файла» или перетащите мышью.</p>`
        }
      </div>
    `,
      "stagger-item drop-card",
      'style="--i:1"',
    );
  }

  return `${topBar}${headerCard}${tabBar}${bodyHtml}`;
}
