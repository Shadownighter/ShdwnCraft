import {
  Button,
  Card,
  Dropdown,
  Field,
  Switch,
  esc,
  fmtBytes,
} from "../components";
import { ru } from "../../i18n";
import { store } from "../store";

export function renderSettings(): string {
  const st = store.state;
  const uSt = st.updateState;
  const maxRam = Math.max(2048, Math.min(32768, Math.floor((st.mb - 1024) / 512) * 512));
  const curRam = st.defaultRam || 0;

  const appearanceCard = Card(
    `
    <div class="stack">
      <h3>Внешний вид</h3>
      <div class="row">
        ${Field("Тема", Dropdown("set-theme", ru.themes, st.theme || "night", "auto-setting"))}
        ${Field(
          "Акцент",
          `<div class="row" style="gap:6px;flex-wrap:nowrap"><input id="set-color" type="color" value="${st.color}" class="auto-setting" style="width:42px;height:36px;border:0;background:transparent;cursor:pointer;flex-shrink:0">${Button({ cmd: "accent:#9d7bff", label: "Фиол" })}${Button({ cmd: "accent:#44e2ed", label: "Бирюза" })}</div>`,
        )}
      </div>
      ${Switch("set-motion", "Плавные анимации", st.motion, "Пружинные переходы, Sliding Pill и Stagger", "auto-setting")}
      ${Switch("set-lowSpec", "Режим для слабых ПК", !!st.lowSpec, "Отключает blur, свечение и Cursor Spotlight", "auto-setting")}
      <div class="row">
        ${Button({ cmd: "pickBackground", label: st.background ? "Сменить фон" : "Выбрать фон", ico: "ImageIcon" })}
        ${st.background ? Button({ cmd: "clearBackground", label: "Убрать фон", ico: "X", variant: "ghost" }) : ""}
      </div>
    </div>
  `,
    "stagger-item",
    'style="--i:0"',
  );

  const perfCard = Card(
    `
    <div class="stack">
      <h3>Производительность и Java</h3>
      <div class="stack" style="gap:6px">
        <div class="split">
          <small>Память (RAM) по умолчанию</small>
          <span class="tag is-accent" id="ram-label">${curRam ? `${curRam} МБ` : "Авторекомендация"}</span>
        </div>
        <input id="set-ram" type="range" class="ram-range auto-setting" min="0" max="${maxRam}" step="512" value="${curRam}">
        <small>0 = лаунчер подбирает память автоматически под загрузчик и число модов.</small>
      </div>
      <div class="stack" style="gap:6px">
        <small>Java по умолчанию</small>
        <div class="row">
          <input id="set-java" class="ui-input grow" readonly value="${esc(st.defaultJava || "")}" placeholder="Авто (подбор Mojang под версию Minecraft)">
          ${Button({ cmd: "pickDefaultJava", label: "Выбрать", ico: "FolderOpen" })}
          ${st.defaultJava ? Button({ cmd: "clearDefaultJava", label: "Авто", variant: "ghost" }) : ""}
        </div>
      </div>
      <div class="split" style="padding-top:4px">
        <small>${
          store.storage
            ? `Игра: ${fmtBytes(store.storage.gameBytes)} · Сборки: ${fmtBytes(store.storage.packs.reduce((a, b) => a + b.bytes, 0))} · Бэкапы: ${fmtBytes(store.storage.backupsBytes)}`
            : "Проверить место на диске и временный кэш"
        }</small>
        <div class="row" style="gap:6px">
          ${Button({ cmd: "storageInfo", ico: "HardDrive", variant: "icon", title: "Подсчитать место на диске" })}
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
      ${Field(
        "При нажатии на ×",
        Dropdown(
          "set-closeAction",
          {
            tray: "Сворачивать в системный трей",
            quit: "Закрывать приложение",
          },
          st.closeAction || "tray",
          "auto-setting",
        ),
      )}
      ${Field(
        "При запуске Minecraft",
        Dropdown(
          "set-launchAction",
          {
            tray: "Сворачивать в системный трей",
            keep: "Оставлять лаунчер открытым",
            quit: "Закрывать лаунчер",
          },
          st.launchAction || "tray",
          "auto-setting",
        ),
      )}
      ${Switch(
        "set-discordRpc",
        "Discord Rich Presence",
        st.discordRpc !== false,
        st.discordConfigured
          ? "Показывать сборку, версию Minecraft и время в Discord"
          : "Для активации укажите Discord Application ID в подключениях",
        "auto-setting",
      )}
      ${Field(
        "Хранить бэкапов на сборку (0 = без лимита)",
        `<input id="set-backupLimit" type="number" min="0" max="100" class="ui-input auto-setting" value="${st.backupLimit ?? 10}">`,
      )}
    </div>
  `,
    "stagger-item",
    'style="--i:2"',
  );

  const aboutCard = Card(
    `
    <div class="stack">
      <div class="split">
        <div>
          <h3>ShdwnCraft ${esc(st.version)}</h3>
          <small>Автор: Shadownighter · Windows 10/11 x64</small>
        </div>
        <div class="row">
          ${Button({ cmd: "updateCheck", label: "Обновления", ico: "RefreshCw" })}
          ${uSt.status === "available" ? Button({ cmd: "updateDownload", label: "Скачать", ico: "Download", variant: "primary" }) : ""}
          ${uSt.status === "downloaded" ? Button({ cmd: "updateInstall", label: "Установить", ico: "Check", variant: "primary" }) : ""}
        </div>
      </div>
      <div>
        <span class="tag ${uSt.status === "available" || uSt.status === "downloaded" ? "is-ok" : uSt.status === "error" || uSt.status === "offline" ? "is-warn" : ""}">${esc(uSt.message)}</span>
      </div>
      <div class="row">
        ${Button({ cmd: "exportDiagnostics", label: "Отчёт диагностики", ico: "FileText" })}
        ${st.lastCrash ? Button({ cmd: "showLastCrash", label: "Последний сбой", ico: "AlertTriangle" }) : ""}
        ${Button({ cmd: "reset", label: "Сбросить тему", ico: "RotateCcw", variant: "ghost" })}
      </div>
      <details>
        <summary style="cursor:pointer;font-size:12.5px;color:var(--mut)">Расширенные ключи и канал обновлений</summary>
        <div class="stack" style="margin-top:10px;gap:8px">
          <small>Modrinth · без ключа | Ely.by · PKCE | GitHub Releases · ${st.releases ? "подключён" : "нет"} | CurseForge · ${st.cf ? "ключ задан" : "не задан"} | Discord RPC · ${st.discordConfigured ? "ID задан" : "не задан"} | Microsoft · ${st.ms ? "ID задан" : "не задан"}</small>
          <div>${Button({ cmd: "providersDialog", label: "Настроить подключения", ico: "SlidersHorizontal" })}</div>
        </div>
      </details>
    </div>
  `,
    "stagger-item",
    'style="--i:3"',
  );

  return `<div class="settings-grid">${appearanceCard}${perfCard}${trayCard}${aboutCard}</div>`;
}
