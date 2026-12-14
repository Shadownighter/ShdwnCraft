import {
  Button,
  Card,
  Dropdown,
  PackIcon,
  Tabs,
  esc,
  fmtBytes,
  fmtDate,
  fmtDuration,
} from "../components";
import { icon } from "../icons";
import { currentPack, loaderLabel, store } from "../store";

export function renderPacks(): string {
  const st = store.state;
  const p = currentPack();

  const topBar = `<div class="split">
    <div class="row">
      ${
        p
          ? `<div style="min-width:250px;max-width:340px">${Dropdown(
              "choose",
              Object.fromEntries(
                st.packs.map((x) => [
                  x.id,
                  `${x.favorite ? "★ " : ""}${x.name} · ${x.mc}`,
                ]),
              ),
              p.id,
              "",
              "Активная сборка",
            )}</div>`
          : ""
      }
    </div>
    <div class="row">
      ${Button({ cmd: "new", label: "Новая сборка", ico: "Plus", variant: p ? "default" : "primary" })}
      ${Button({ cmd: "inspectImport", label: "Импорт", ico: "Download" })}
    </div>
  </div>`;

  if (!p) {
    return `${topBar}
      <div class="empty-cards-grid">
        <button type="button" data-cmd="new" class="ui-card spotlight empty-action-card stagger-item" style="--i:0">
          <span class="pack-badge">${icon("Plus", 20)}</span>
          <h3>Создать с нуля</h3>
          <small>Выберите версию Minecraft (релиз или снапшот) и загрузчик Fabric, Forge, NeoForge или Quilt.</small>
        </button>
        <button type="button" data-cmd="nav:Compass" class="ui-card spotlight empty-action-card stagger-item" style="--i:1">
          <span class="pack-badge">${icon("Compass", 20)}</span>
          <h3>Выбрать в каталоге</h3>
          <small>Готовые популярные сборки из Modrinth и CurseForge с установкой в 1 клик.</small>
        </button>
        <button type="button" data-cmd="inspectImport" class="ui-card spotlight empty-action-card stagger-item" style="--i:2">
          <span class="pack-badge">${icon("Download", 20)}</span>
          <h3>Импортировать архив</h3>
          <small>Поддерживаются форматы .mrpack (Modrinth), CurseForge .zip и .shdwn.</small>
        </button>
      </div>`;
  }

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
            <span class="tag">${p.ram || st.defaultRam || p.recommended} МБ RAM</span>
            ${p.playTime ? `<span class="tag">${icon("Clock", 12)} ${fmtDuration(p.playTime)}</span>` : ""}
            ${boundUser ? `<span class="tag is-ok">${icon("Users", 12)} ${esc(boundUser.name)}</span>` : ""}
          </div>
        </div>
      </div>

      <div class="row" style="gap:8px">
        ${Button({ cmd: "open", ico: "FolderOpen", variant: "icon", title: "Открыть папку сборки" })}
        ${Button({ cmd: "open:logs", ico: "FileText", variant: "icon", title: "Открыть папку logs" })}
        <div class="menu-anchor">
          ${Button({ cmd: "togglePackMenu", ico: "MoreHorizontal", variant: "icon", title: "Ещё действия" })}
          <div id="pack-more-menu" class="menu-drop" hidden>
            <button type="button" data-cmd="repair" class="ctx-item">${icon("RefreshCw", 15)}<span>Установить / проверить</span></button>
            ${p.loader !== "vanilla" ? `<button type="button" data-cmd="optPreset" class="ctx-item">${icon("Zap", 15)}<span>Оптимизация FPS</span></button>` : ""}
            <button type="button" data-cmd="pickPackCover" class="ctx-item">${icon("Camera", 15)}<span>Сменить обложку Hero</span></button>
            ${p.cover ? `<button type="button" data-cmd="clearPackCover" class="ctx-item">${icon("ImageOff", 15)}<span>Сбросить обложку</span></button>` : ""}
            <button type="button" data-cmd="clone" class="ctx-item">${icon("Copy", 15)}<span>Копия сборки</span></button>
            <button type="button" data-cmd="exportModal" class="ctx-item">${icon("ArrowUpFromLine", 15)}<span>Экспорт сборки…</span></button>
            <div class="ctx-sep"></div>
            <button type="button" data-cmd="backup" class="ctx-item">${icon("Archive", 15)}<span>Сделать бэкап миров</span></button>
            <button type="button" data-cmd="restoreList" class="ctx-item">${icon("RotateCcw", 15)}<span>Восстановить миры</span></button>
            <div class="ctx-sep"></div>
            <button type="button" data-cmd="deletePack" class="ctx-item is-danger">${icon("Trash2", 15)}<span>Удалить сборку</span></button>
          </div>
        </div>
        ${Button({ cmd: "edit", label: "Настроить", ico: "SlidersHorizontal" })}
        ${Button({ cmd: "play", label: "Играть", ico: "Play", variant: "primary" })}
      </div>
    </div>
  `,
    "stagger-item",
    'style="--i:0"',
  );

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
          : Button({ cmd: "open:saves", label: "Папка saves", ico: "FolderOpen" })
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
                  (w, wi) => `<div class="item-row stagger-item" style="--i:${wi}">
                    <span class="grow"><strong>${esc(w.name)}</strong><br><small>${fmtBytes(w.sizeBytes)} · ${fmtDate(w.updatedAt)}</small></span>
                    ${Button({ cmd: `openWorld:${w.name}`, ico: "FolderOpen", variant: "icon", title: "Открыть папку мира" })}
                    ${Button({ cmd: `deleteWorld:${w.name}`, ico: "Trash2", variant: "icon", extraClass: "is-danger", title: "Удалить мир (с бэкапом)" })}
                  </div>`,
                )
                .join("")}</div>`
            : `<p>Миров пока нет. Они появятся после первого создания мира в игре.</p>`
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
          <small>Файлов: ${store.items.length}${q ? ` (найдено ${filtered.length})` : ""} · Можно перетащить ${store.packTab === "mods" ? ".jar" : ".zip"} сюда</small>
          <div class="row">
            <input id="file-filter" class="ui-input" style="width:220px" placeholder="Фильтр по названию…" value="${esc(store.fileQuery)}">
            ${Button({ cmd: `open:${store.packTab}`, ico: "FolderOpen", variant: "icon", title: "Открыть папку" })}
          </div>
        </div>
        ${
          store.packTab === "shaderpacks"
            ? `<small>Для работы шейдеров в сборке должен быть установлен Iris или Oculus.</small>`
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
                  return `<div class="item-row ${off ? "is-disabled" : ""} stagger-item" style="--i:${fi}">
                    <div class="grow" style="min-width:0">
                      <div class="row" style="gap:8px">
                        <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.replace(/\.disabled$/, ""))}</span>
                        ${incompat ? `<span class="tag is-warn" title="${esc(meta.reason)}">Несовместим</span>` : ""}
                      </div>
                      ${meta?.modName ? `<small>${esc(meta.modName)}${incompat && meta.reason ? " · " + esc(meta.reason) : ""}</small>` : ""}
                    </div>
                    <input type="checkbox" class="ui-switch" data-cmd="toggle:${idx}" ${off ? "" : "checked"} title="${off ? "Включить" : "Отключить"}">
                    ${Button({ cmd: `trash:${idx}`, ico: "Trash2", variant: "icon", extraClass: "is-danger", title: "Удалить в корзину" })}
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
