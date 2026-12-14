import {
  Button,
  Card,
  Segmented,
  Switch,
  esc,
  fmtBytes,
} from "../components";
import { icon } from "../icons";
import { store } from "../store";

const THEME_CARDS: {
  id: "night" | "obsidian" | "graphite" | "charcoal";
  label: string;
  bg: string;
  surface: string;
  accent: string;
}[] = [
  { id: "night", label: "Полночь", bg: "#090b12", surface: "#141826", accent: "#9d7bff" },
  { id: "obsidian", label: "Обсидиан", bg: "#050509", surface: "#11101d", accent: "#68f0ff" },
  { id: "graphite", label: "Графит", bg: "#121215", surface: "#202025", accent: "#d5d7e6" },
  { id: "charcoal", label: "Уголь", bg: "#0e0e11", surface: "#1d1d22", accent: "#f4be6a" },
];

const ACCENT_SWATCHES = [
  "#9d7bff",
  "#44e2ed",
  "#5be0a8",
  "#f4be6a",
  "#f472b6",
  "#60a5fa",
];

const RAM_PRESETS = [0, 4096, 6144, 8192];

export function renderSettings(): string {
  const st = store.state;
  const uSt = st.updateState;
  const maxRam = Math.max(2048, Math.min(32768, Math.floor((st.mb - 1024) / 512) * 512));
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
            <span class="theme-mini" style="background:${t.bg}">
              <span class="theme-mini-bar" style="background:${t.surface}"></span>
              <span class="theme-mini-dot" style="background:${t.accent}"></span>
            </span>
            <span class="theme-swatch-name">${esc(t.label)}</span>
            ${curTheme === t.id ? `<span class="theme-check">${icon("Check", 13)}</span>` : ""}
          </button>`,
        ).join("")}
      </div>

      <div class="setting-row">
        <div class="stack" style="gap:2px">
          <strong style="font-size:13px">Свой цвет</strong>
          <small>Основной цвет кнопок и подсветки</small>
        </div>
        <div class="row" style="gap:6px">
          ${ACCENT_SWATCHES.map(
            (hex) =>
              `<button type="button" data-cmd="accent:${hex}" class="color-dot ${st.color.toLowerCase() === hex ? "is-active" : ""}" style="background:${hex}" title="${hex}"></button>`,
          ).join("")}
          <input id="set-color-hex" class="ui-input hex-input" maxlength="7" value="${esc(st.color)}" aria-label="Свой цвет">
          <input id="set-color" type="color" value="${esc(st.color)}" class="color-picker-btn auto-setting" title="Выбрать свой цвет">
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
          ],
          ramPresetId,
          "setRamPreset",
        )}
        <div class="ram-custom-box" ${isCustomRam ? "" : "hidden"}>
          <input id="set-ram" type="range" class="ram-range auto-setting" min="0" max="${maxRam}" step="512" value="${curRam}">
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
          <strong style="font-size:13px">Графика для игры</strong>
          <small>Помогает на ноутбуках, если игра запускается на слабой встроенной графике</small>
        </div>
        ${Button({ cmd: "setHighPerfGpu", label: "Использовать мощную видеокарту", ico: "Zap" })}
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
          ${Button({ cmd: "cleanCache", label: "Очистить", ico: "Trash2", variant: "ghost" })}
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
        "Показывать друзьям в Discord, во что вы сейчас играете",
        "auto-setting",
      )}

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
        <div class="row" style="gap:6px">
          ${
            uSt.status === "available"
              ? Button({ cmd: "updateDownload", label: "Скачать", ico: "Download", variant: "primary" })
              : uSt.status === "downloaded"
                ? Button({ cmd: "updateInstall", label: "Установить", ico: "Check", variant: "primary" })
                : Button({ cmd: "updateCheck", label: "Проверить обновления", ico: "RefreshCw" })
          }
        </div>
      </div>

      <div class="row">
        <span class="tag ${uSt.status === "available" || uSt.status === "downloaded" ? "is-ok" : uSt.status === "error" || uSt.status === "offline" ? "is-warn" : ""}">${esc(uSt.message)}</span>
      </div>

      <div class="card-foot-bar">
        <small>Проверка сбоев и сброс оформления</small>
        <div class="menu-anchor">
          ${Button({ cmd: "toggleSettingsMenu", ico: "MoreHorizontal", variant: "icon", title: "Дополнительные инструменты" })}
          <div id="settings-more-menu" class="menu-drop" hidden>
            <button type="button" data-cmd="exportDiagnostics" class="ctx-item">${icon("FileText", 15)}<span>Сохранить отчёт о проблеме</span></button>
            ${st.lastCrash ? `<button type="button" data-cmd="showLastCrash" class="ctx-item">${icon("AlertTriangle", 15)}<span>Последний сбой игры</span></button>` : ""}
            <div class="ctx-sep"></div>
            <button type="button" data-cmd="reset" class="ctx-item">${icon("RotateCcw", 15)}<span>Сбросить тему</span></button>
          </div>
        </div>
      </div>
    </div>
  `,
    "stagger-item",
    'style="--i:3"',
  );

  return `<div class="settings-grid">
    <div class="settings-col">${appearanceCard}${aboutCard}</div>
    <div class="settings-col">${perfCard}${trayCard}</div>
  </div>`;
}
