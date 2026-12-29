import { coverBinding } from "../cover-preview";
import { Button, esc, fmtBytes, fmtDate } from "../components";
import { createCustomSelect } from "../select";
import { packOption } from "../pack-icons";
import { icon } from "../icons";
import { store } from "../store";

export function renderScreenshots(): string {
  const st = store.state;
  const packOptions = [
    { value: "", label: "Все сборки" },
    ...st.packs.map(pack => packOption(pack)),
  ];

  const list = store.screenshotFilter
    ? store.screenshots.filter((s) => s.packId === store.screenshotFilter)
    : store.screenshots;

  const topBar = `<div class="split">
    <div class="row">
      <div style="min-width:220px">${createCustomSelect(
        "shot-filter",
        "Фильтр по сборке",
        packOptions,
        store.screenshotFilter,
        { showLabel: false },
      )}</div>
      <span class="tag">Найдено: ${list.length}</span>
    </div>
    <div class="row">
      ${Button({ cmd: "refreshShots", label: "Обновить", ico: "RefreshCw" })}
    </div>
  </div>`;

  if (!list.length) {
    return `${topBar}<div class="empty">
      <div class="stack" style="align-items:center;gap:10px">
        <span class="pack-badge" style="width:50px;height:50px">${icon("Camera", 22)}</span>
        <h3>Скриншотов пока нет</h3>
        <small>Нажмите <strong>F2</strong> во время игры в Minecraft — снимки появятся здесь автоматически.</small>
      </div>
    </div>`;
  }

  return `${topBar}
    <div class="shots-grid">
      ${list
        .map(
          (s, idx) => `<article class="ui-card spotlight shot-card stagger-item" style="--i:${idx}">
            <button type="button" data-cmd="openShot:${idx}" class="shot-thumb" title="Открыть на весь экран">
              <img loading="lazy" src="${esc(s.url)}" alt="${esc(s.file)}">
            </button>
            <div class="shot-foot">
              <div class="grow" style="min-width:0">
                <div style="font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.packName)}</div>
                <small style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(fmtDate(s.mtime))} · ${fmtBytes(s.sizeBytes)}</small>
              </div>
              <div class="row hover-reveal" style="gap:4px;flex-wrap:nowrap">
                ${Button({ cmd: `setShotCover:${idx}`, attrs: coverBinding(s) + ' aria-label="Сделать обложкой сборки"', ico: "ImageIcon", variant: "icon" })}
                ${Button({ cmd: `copyShot:${idx}`, ico: "Copy", variant: "icon", title: "Копировать в буфер" })}
                ${Button({ cmd: `revealShot:${idx}`, ico: "FolderOpen", variant: "icon", title: "Открыть в проводнике" })}
                ${Button({ cmd: `deleteShot:${idx}`, ico: "Trash2", variant: "icon", extraClass: "is-danger", title: "Удалить в корзину" })}
              </div>
            </div>
          </article>`,
        )
        .join("")}
    </div>`;
}
