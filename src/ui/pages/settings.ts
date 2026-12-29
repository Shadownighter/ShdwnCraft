import {
  Button,
  Card,
  Segmented,
  Switch,
  esc,
  fmtBytes,
} from "../components";
import { icon } from "../icons";
import { ACCENT_SWATCHES, presets, gradient, matchPreset } from "../palette";
import { store } from "../store";
import { defaults, ramLimit } from "../../settings";
import type { UpdateState } from "../../main";
import { versionFilterKeys, versionFilterLabels } from "../../minecraft-versions";

const THEME_CARDS: {
  id: "night" | "obsidian" | "graphite" | "charcoal";
  label: string;
  bg: string;
  surface: string;
  accent: string;
}[] = [
  { id: "night", label: "Полночь", bg: "#080d15", surface: "#151e2c", accent: defaults.color },
  { id: "obsidian", label: "Обсидиан", bg: "#050509", surface: "#11101d", accent: "#68f0ff" },
  { id: "graphite", label: "Графит", bg: "#121215", surface: "#202025", accent: "#d5d7e6" },
  { id: "charcoal", label: "Уголь", bg: "#0e0e11", surface: "#1d1d22", accent: "#f4be6a" },
];

const RAM_PRESETS = [0, 4096, 6144, 8192];

export function renderUpdatePanel(update: UpdateState): string {
  const downloading = update.status === "downloading";
  const checking = update.status === "checking";
  const percent = Math.round(update.percent || 0);
  const checked = update.checkedAt ? new Date(update.checkedAt).toLocaleString("ru-RU", {
    dateStyle: "short", timeStyle: "short",
  }) : "";
  const action = update.status === "available"
    ? Button({ cmd: "updateDownload", label: "Скачать обновление", ico: "Download", variant: "primary" })
    : update.status === "downloaded"
      ? Button({ cmd: "updateInstall", label: "Перезапустить и обновить", ico: "RefreshCw", variant: "primary" })
      : downloading ? "" : Button({
        cmd: "updateCheck", label: checking ? "Проверяем…" : "Проверить обновления",
        ico: "RefreshCw", disabled: checking || update.status === "not-configured",
        extraClass: checking ? "update-checking" : "",
      });
  const warn = update.status === "error" || update.status === "offline";
  return `<div class="split">
    <div class="stack update-summary">
      <strong data-update-message class="${warn ? "danger" : ""}" role="status">${esc(downloading ? `Загрузка обновления… ${percent}%` : update.message)}</strong>
      ${checked && !downloading ? `<small>Последняя проверка · ${esc(checked)}</small>` : ""}
    </div>
    ${action}
  </div>
  ${downloading ? `<div class="bar ${percent ? "" : "indeterminate"}" role="progressbar" aria-label="Загрузка обновления" ${percent ? `aria-valuenow="${percent}"` : ""}>
    <span style="width:${percent}%"></span>
  </div>` : ""}
  ${update.releaseNotes && (update.status === "available" || update.status === "downloaded")
    ? `<div class="update-notes"><small>Что нового</small><p>${esc(update.releaseNotes)}</p></div>` : ""}`;
}

export function renderSettings(update: UpdateState): string {
  const st = store.state;
  const maxRam = ramLimit(st.mb);
  const curRam = st.defaultRam || 0;
  const isCustomRam =
    store.customRamOpen || (curRam > 0 && !RAM_PRESETS.includes(curRam));
  const ramPresetId = isCustomRam ? "custom" : String(curRam);

  const curTheme = st.theme || "night";
  const curDensity = st.density || "default";
  const curFont = st.fontStyle || "sans";
  const curMemoryMode = st.memoryMode || "auto";

  const appearanceCard = Card(
    `
    <div class="stack">
      <div class="split">
        <h3>Внешний вид</h3>
        <span class="tag">${esc(THEME_CARDS.find((t) => t.id === curTheme)?.label || "Полночь")}</span>
      </div>

      <div class="theme-grid">
        ${THEME_CARDS.map(
          (t) => `<button type="button" data-cmd="setTheme:${t.id}" class="theme-swatch ${curTheme === t.id ? "is-active" : ""}">
            <span class="theme-mini" style="background:${t.bg};--sample-tone:${t.accent}">
              <span class="theme-mini-bar" style="background:${t.surface}"></span>
              <span class="theme-mini-dot" style="background:${t.accent}"></span>
            </span>
            <span class="theme-swatch-name">${esc(t.label)}</span>
            ${curTheme === t.id ? `<span class="theme-check">${icon("Check", 13)}</span>` : ""}
          </button>`,
        ).join("")}
      </div>

      <div class="setting-row accent-settings" id="accent-settings">
        <div class="accent-heading">
          <strong>Свой цвет</strong>
          ${Segmented([
            { id: "gradient", label: "Градиент" },
            { id: "solid", label: "Сплошной" },
            { id: "skin", label: "В тон скина" },
          ], st.accentMode, "setAccentMode")}
        </div>
        <div class="accent-controls">
          <span class="accent-preview" aria-hidden="true"></span>
          ${st.accentMode !== "gradient" ? "" : presets.map(({name, stops}) =>
            `<button type="button" data-cmd="accentPreset:${stops[0]}" data-accent-preset="${stops[0]}"
              title="${name}" aria-label="${name}"
              aria-pressed="${matchPreset(st.color, st.accentEnd)?.stops === stops}"
              style="background:${gradient(stops)}"></button>`).join("")}
          ${st.accentMode === "skin" ? `<small id="accent-skin-hint">Цвет текущего скина. Если скин недоступен, останется выбранный цвет.</small>`
            : st.accentMode === "gradient" ? `
            <label>Начало <input id="set-color" type="color" value="${esc(st.color)}" class="color-picker-btn auto-setting"></label>
            <label>Конец <input id="set-accentEnd" type="color" value="${esc(st.accentEnd)}" class="color-picker-btn auto-setting"></label>` : `
          ${[defaults.color, ...ACCENT_SWATCHES].map(
            (hex) =>
              `<button type="button" data-cmd="accent:${hex}" class="color-dot ${st.color.toLowerCase() === hex ? "is-active" : ""}" style="background:${hex}" title="${hex}"></button>`,
          ).join("")}
          <input id="set-color-hex" class="ui-input hex-input" maxlength="7" value="${esc(st.color)}" aria-label="Свой цвет">
          <input id="set-color" type="color" value="${esc(st.color)}" class="color-picker-btn auto-setting" title="Выбрать свой цвет">`}
        </div>
      </div>

      <div class="setting-row">
        <div class="stack" style="gap:2px">
          <strong style="font-size:13px">Плотность интерфейса</strong>
          <small>Размер карточек и отступов</small>
        </div>
        ${Segmented(
          [
            { id: "default", label: "Стандартная" },
            { id: "compact", label: "Компактная" },
          ],
          curDensity,
          "setDensity",
        )}
      </div>

      <div class="setting-row">
        <div class="stack" style="gap:2px">
          <strong style="font-size:13px">Стиль шрифта</strong>
          <small>Заголовки, версии и счётчики</small>
        </div>
        ${Segmented(
          [
            { id: "sans", label: "Современный" },
            { id: "gaming", label: "Игровой" },
          ],
          curFont,
          "setFont",
        )}
      </div>

      <div class="setting-row scale-setting">
        <div class="stack" style="gap:2px">
          <strong style="font-size:13px">Масштаб интерфейса</strong>
          <small>Авто подстраивается под размер окна. В небольшом окне увеличение ограничено.</small>
        </div>
        ${Segmented([0,100,110,125,150,175,200].map(value => ({
          id:String(value), label:value ? value+"%" : "Авто"
        })), String(st.uiScale || 0), "setScale")}
      </div>

      ${Switch("set-adaptiveGlow", "Подсветка под обложку", st.adaptiveGlow !== false, "Мягко подстраивает цвета лаунчера под картинку выбранной сборки", "auto-setting")}
      ${Switch("set-motion", "Плавные анимации", st.motion, "Плавные переходы между разделами и карточками", "auto-setting")}
      ${Switch("set-lowSpec", "Режим для слабых ПК", !!st.lowSpec, "Отключает размытие и свечение для максимальной скорости", "auto-setting")}

      <div class="card-foot-bar">
        <small>${st.background ? "Установлен собственный фон окна" : "Стандартный тёмный фон"}</small>
        <div class="row" style="gap:6px">
          ${Button({ cmd: "pickBackground", label: st.background ? "Сменить фон" : "Выбрать фон", ico: "ImageIcon", variant: "ghost" })}
          ${st.background ? Button({ cmd: "clearBackground", label: "Убрать", ico: "X", variant: "ghost" }) : ""}
        </div>
      </div>
    </div>
  `,
    "stagger-item",
    'style="--i:0"',
  );

  const perfCard = Card(
    `
    <div class="stack">
      <div class="split">
        <h3>Производительность и Java</h3>
        <span class="tag is-accent" id="ram-label">${curRam ? `${curRam} МБ` : "Авто"}</span>
      </div>

      <div class="stack" style="gap:8px">
        <small>Оперативная память для игры</small>
        ${Segmented(
          [
            { id: "0", label: "Авто" },
            { id: "4096", label: "4 ГБ" },
            { id: "6144", label: "6 ГБ" },
            { id: "8192", label: "8 ГБ" },
            { id: "custom", label: "Свой" },
          ].filter(option => option.id === "custom" || Number(option.id) <= maxRam),
          ramPresetId,
          "setRamPreset",
        )}
        <div class="ram-custom-box" ${isCustomRam ? "" : "hidden"}>
          <input id="set-ram" type="range" class="ram-range auto-setting" min="1024" max="${maxRam}" step="512" value="${curRam || 1024}">
          <div class="split">
            <small>Минимум 1024 МБ</small>
            <small>Всего на компьютере: ${st.mb} МБ</small>
          </div>
        </div>
      </div>

      <div class="stack" style="gap:6px">
        <div class="stack" style="gap:2px">
          <strong style="font-size:13px">Режим работы памяти</strong>
          <small>${
            curMemoryMode === "smooth"
              ? "Плавная очистка памяти без резких фризов (рекомендуется от 16 ГБ ОЗУ)"
              : curMemoryMode === "large"
                ? "Настроен для тяжёлых сборок с сотнями модов"
                : "Оптимальные настройки по умолчанию"
          }</small>
        </div>
        ${Segmented(
          [
            { id: "auto", label: "Авто" },
            { id: "large", label: "Для больших сборок" },
            { id: "smooth", label: "Плавный без фризов" },
          ],
          curMemoryMode,
          "setMemoryMode",
        )}
      </div>

      <div class="setting-row">
        <div class="stack" style="gap:2px;flex:1;min-width:180px">
          <strong style="font-size:13px">Видеокарта для Minecraft</strong>
          <small>Если у вас две видеокарты и Minecraft тормозит, нажмите кнопку. Windows будет отдавать предпочтение более мощной видеокарте. Если видеокарта одна, ничего менять не нужно.</small>
        </div>
        ${Button({ cmd: "setHighPerfGpu", label: "Дать приоритет мощной видеокарте", ico: "Zap" })}
      </div>

      <div class="stack">
       <strong>Папка с игрой и сборками</strong><small style="overflow-wrap:anywhere">${esc(st.dataDir)}</small>
       <div class="row">${Button({cmd:"pickDataDir",label:"Выбрать папку…"})}${Button({cmd:"resetDataDir",label:"По умолчанию"})}</div>
       ${Switch("rememberPlayerDefaults","Запоминать мои настройки игры и серверы",st.rememberPlayerDefaults!==false,"Для новых сборок","player-switch")}
       <div>${Button({cmd:"capturePlayerDefaults",label:"Взять из текущей сборки"})}</div>
      </div>
      <div class="stack" style="gap:6px">
        <div class="split">
          <small>Программа Java для запуска</small>
          <span class="tag ${st.defaultJava ? "is-ok" : ""}">${st.defaultJava ? "Указана вручную" : "Авто"}</span>
        </div>
        <div class="row" style="gap:6px">
          <input id="set-java" class="ui-input grow" readonly value="${esc(st.defaultJava || "")}" placeholder="Автоматически подбирается под версию игры">
          ${Button({ cmd: "pickDefaultJava", label: "Выбрать", ico: "FolderOpen" })}
          ${st.defaultJava ? Button({ cmd: "clearDefaultJava", label: "Сброс", variant: "ghost" }) : ""}
        </div>
      </div>

      <div class="card-foot-bar">
        <small class="grow">${
          store.storage
            ? `Игра: ${fmtBytes(store.storage.gameBytes)} · Сборки: ${fmtBytes(store.storage.packs.reduce((a, b) => a + b.bytes, 0))} · Копии миров: ${fmtBytes(store.storage.backupsBytes)}${store.storage.tempBytes ? ` · Кэш: ${fmtBytes(store.storage.tempBytes)}` : ""}`
            : "Место на диске и временные файлы"
        }</small>
        <div class="row" style="gap:6px;flex-shrink:0">
          ${Button({ cmd: "storageInfo", label: "Проверить", ico: "HardDrive", variant: "ghost" })}
          ${Button({ cmd: "cleanCache", label: "Очистить кэш", ico: "Trash2", variant: "ghost" })}
        </div>
      </div>
    </div>
  `,
    "stagger-item",
    'style="--i:1"',
  );

  const trayCard = Card(
    `
    <div class="stack">
      <h3>Запуск и окно</h3>

      <div class="setting-row">
        <div class="stack" style="gap:2px">
          <strong style="font-size:13px">При нажатии на ×</strong>
          <small>Закрыть программу или свернуть к часам (в трей)</small>
        </div>
        ${Segmented(
          [
            { id: "tray", label: "В трей" },
            { id: "quit", label: "Закрывать" },
          ],
          st.closeAction || "tray",
          "setCloseAction",
        )}
      </div>

      <div class="setting-row">
        <div class="stack" style="gap:2px">
          <strong style="font-size:13px">При запуске игры</strong>
          <small>Что делать с окном лаунчера после старта Minecraft</small>
        </div>
        ${Segmented(
          [
            { id: "tray", label: "В трей" },
            { id: "keep", label: "Открытым" },
            { id: "quit", label: "Закрыть" },
          ],
          st.launchAction || "tray",
          "setLaunchAction",
        )}
      </div>

      ${Switch(
        "set-discordRpc",
        "Статус в Discord",
        st.discordRpc !== false,
        "Показывает статус лаунчера и время игры, когда запущен Discord",
        "auto-setting",
      )}
      ${!st.ms ? "<small>Вход через Microsoft не настроен. Можно использовать локальный профиль.</small>" : ""}

      <div class="setting-row">
        <div class="stack" style="gap:2px">
          <strong style="font-size:13px">Хранить копий миров</strong>
          <small>Сколько автокопий оставлять для одной сборки (0 = все)</small>
        </div>
        <input id="set-backupLimit" type="number" min="0" max="100" class="ui-input auto-setting" style="width:92px;text-align:center" value="${st.backupLimit ?? 10}">
      </div>
    </div>
  `,
    "stagger-item",
    'style="--i:2"',
  );

  const aboutCard = Card(
    `
    <div class="stack">
      <div class="split">
        <div class="row" style="gap:12px">
          <img src="./mark.png" alt="ShdwnCraft" style="width:40px;height:40px;border-radius:10px">
          <div>
            <h3>ShdwnCraft ${esc(st.version)}</h3>
            <small>Создатель: Shadownighter · Windows x64</small>
          </div>
        </div>
      </div>
      <section id="launcher-updates" class="stack" aria-label="Обновления">${renderUpdatePanel(update)}</section>

      <div class="card-foot-bar">
        <small>Проверка сбоев и сброс оформления</small>
        ${Button({ cmd: "toggleSettingsMenu", ico: "MoreHorizontal", variant: "icon", attrs: 'aria-haspopup="true" aria-controls="ctx-menu" aria-expanded="false"', title: "Дополнительные инструменты" })}
      </div>
    </div>
  `,
    "stagger-item",
    'style="--i:3"',
  );

  const versionsCard = Card(`<div class="stack">
    <h3>Список версий Minecraft</h3>
    <div class="version-settings-grid">
      ${versionFilterKeys.map(key =>
        Switch("set-" + key, versionFilterLabels[key], st[key], "", "auto-setting")).join("")}
    </div>
  </div>`);

  return `<div class="settings-grid">
    <div class="settings-col">${appearanceCard}${aboutCard}</div>
    <div class="settings-col">${perfCard}${versionsCard}${trayCard}</div>
  </div>`;
}
