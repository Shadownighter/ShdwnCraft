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
} from "lucide";
import { loaders, symbol, type State, type Pack } from "./settings";
import { SkinViewer } from "skinview3d";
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
};
const nav = {
  House: "Главная",
  Boxes: "Мои сборки",
  Compass: "Каталог",
  Shirt: "Скины",
  Users: "Аккаунты",
  Settings: "Настройки",
};
const types = {
  modpack: "Сборки",
  mod: "Моды",
  resourcepack: "Ресурспаки",
  shader: "Шейдеры",
};
const dirs = {
  mods: "Моды",
  resourcepacks: "Ресурспаки",
  shaderpacks: "Шейдеры",
};
const labels = ["Обычная игра", "Fabric", "Forge", "NeoForge", "Quilt"];
const loader = (x: string) => labels[loaders.findIndex((i) => i === x)] || x;
const $ = <T extends HTMLElement = HTMLElement>(q: string) =>
  document.querySelector<T>(q)!;
const val = (id: string) => $<HTMLInputElement>("#" + id).value;
const main = $("main"),
  aside = $("aside"),
  modal = $<HTMLDialogElement>("dialog"),
  note = $("#notice");
const api = (window as any).shd;
let state: Omit<State, "packs"> & {
    packs: (Pack & { recommended: number })[];
    mb: number;
    version: string;
    ms: boolean;
    ely: boolean;
    cf: boolean;
    theme?: string;
    releases: boolean;
  },
  page: keyof typeof nav = "House",
  section: keyof typeof dirs = "mods",
  items: string[] = [],
  results: any[] = [],
  searched = false,
  working = false,
  timer = 0;
let filter = {
  source: "mr",
  query: "",
  type: "modpack",
  category: "",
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
  return createElement(icons[k], { width: 18, height: 18, "stroke-width": 1.8 })
    .outerHTML;
}
function btn(id: string, s: string, k?: keyof typeof icons, cls = "") {
  return `<button type="button" data-cmd="${esc(id)}" class="${cls}">${k ? icon(k) : ""}${esc(s)}</button>`;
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
function notify(msg: string, keep = false) {
  clearTimeout(timer);
  note.textContent = msg;
  if (!keep) timer = window.setTimeout(() => (note.textContent = ""), 5500);
}
api.progress((s: string) => notify(s, true));
async function call(cmd: string, a?: unknown) {
  const r = await api.call(cmd, a);
  if (r.error) throw new Error(r.error);
  return r.value;
}
async function run(fn: () => Promise<void>) {
  if (working) return;
  working = true;
  document.body.classList.add("busy");
  notify("Подготовка…", true);
  try {
    await fn();
    if (!timerDone) notify("");
  } catch (e) {
    if (modal.open) $("#error").textContent = (e as Error).message;
    else notify((e as Error).message);
    if (modal.open) notify("");
  } finally {
    working = false;
    document.body.classList.remove("busy");
    timerDone = false;
  }
}
let timerDone = false;
function done(s: string) {
  timerDone = true;
  notify(s);
}
function current() {
  return state.packs.find((p) => p.id === state.current);
}
function tile(p: Pack) {
  return `<button data-cmd="choose:${p.id}" class="card tile ${p.id === state.current ? "active" : ""}"><div class="split"><span class="badge">${p.icon}</span>${p.id === state.current ? '<span class="tag">Выбрана</span>' : icon("ChevronRight")}</div><div><h3>${esc(p.name)}</h3><small>${esc(p.mc)} · ${loader(p.loader)}</small></div></button>`;
}
async function render() {
  viewer?.dispose();
  viewer = undefined;
  state = await call("state");
  const p = current(),
    u = state.users.find((x) => x.id === state.active);
  document.documentElement.dataset.theme = state.theme || "night";
  document.documentElement.style.setProperty("--a", state.color);
  document.body.classList.toggle("still", !state.motion);
  aside.innerHTML = `<div class="brand"><img src="./mark.png" alt="">ShdwnCraft</div>${Object.entries(
    nav,
  )
    .map(([k, n]) =>
      btn("nav:" + k, n, k as keyof typeof nav, k === page ? "active" : ""),
    )
    .join(
      "",
    )}<div class="grow"></div><div style="padding:12px"><span class="over">Shadownighter</span><br><small>Версия ${esc(state.version)}</small></div>`;
  const header = `<header><h1>${nav[page]}</h1>${btn("nav:Users", u ? u.name + " · " + u.kind : "Добавить аккаунт", "Users", "account")}</header>`;
  const tools = `<div class="row">${btn("new", "Новая сборка", "Plus", "primary")}${btn("import", "Импорт", "Download")}</div>`;
  let text = "";
  if (page === "House")
    text = `<div class="hero"><img src="./art.webp" alt="Эмблема ShdwnCraft"><div><span class="over">Minecraft &nbsp; / &nbsp; Java Edition</span><h2>${esc(p?.name || "Твоя первая сборка")}</h2><p>${p ? `${esc(p.mc)} · ${loader(p.loader)} · ${p.ram || p.recommended} МБ` : "Выбери версию игры и загрузчик или найди готовую сборку в каталоге."}</p>${p ? (u ? btn("play", "Играть", "Play", "primary") : btn("nav:Users", "Выбрать профиль", "Users", "primary")) : btn("new", "Создать сборку", "Plus", "primary")}</div></div>
 <div class="split section"><h2>Моя библиотека <small> / ${state.packs.length}</small></h2>${p ? tools : btn("import", "Импорт из файла", "Download")}</div><div class="grid">${state.packs.slice(-5).reverse().map(tile).join("")}<button data-cmd="nav:Compass" class="tile card"><span class="badge">${icon("Compass")}</span><div><h3>Открыть каталог</h3><small>Сборки, моды и оформление</small></div></button></div>`;
  if (page === "Boxes") {
    if (p) items = await call("files", section);
    text = `<div class="split">${p ? `<select id="choose" style="max-width:300px">${options(Object.fromEntries(state.packs.map((x) => [x.id, x.icon + "  " + x.name])), p.id)}</select>` : ""}${tools}</div>`;
    text += !p
      ? '<div class="empty">Пока нет сборок. Для каждой будет своя папка с мирами и настройками.</div>'
      : `<div class="card stack"><div class="split"><div><h2>${p.icon} ${esc(p.name)}</h2><p>${esc(p.mc)} · ${loader(p.loader)} ${esc(p.build)} · ${p.ram || p.recommended} МБ · Java ${p.java ? "вручную" : "авто"}</p></div><div class="row">${btn("edit", "Настроить", "SlidersHorizontal")}${btn("play", "Играть", "Play", "primary")}</div></div>
 <div class="row">${btn("open", "Папка", "FolderOpen")}${btn("clone", "Копия сборки", "Boxes")}${btn("repair", "Установить / проверить", "RefreshCw")}${btn("export", "Экспорт", "ArrowUpFromLine")}${btn("backup", "Копия миров", "Archive")}${btn("restoreList", "Восстановить", "RotateCcw")}${btn("open:backups", "Копии", "FolderOpen")}</div></div>
 <div class="split"><div class="row">${Object.entries(dirs)
   .map(([k, v]) =>
     btn("dir:" + k, v, undefined, section === k ? "active" : "flat"),
   )
   .join(
     "",
   )}</div><div class="row">${btn("manualFile", "Из файла", "FolderOpen")}${btn("add", "Каталог", "Plus")}</div></div>
 <div class="card stack"><div class="split"><small>Файлов: ${items.length} · Включённые файлы доступны игре при запуске.</small>${btn("open:" + section, "Папка", "FolderOpen", "flat")}</div>${section !== "mods" ? "<p>Для применения выбери набор в настройках игры. Для шейдеров нужен совместимый мод, например Iris.</p>" : ""}${items.map((x, i) => `<div class="row"><span class="grow">${esc(x.replace(/\.disabled$/, ""))}</span>${btn("toggle:" + i, x.endsWith(".disabled") ? "Включить" : "Отключить")}${btn("trash:" + i, "Удалить", "Trash2", "danger")}</div>`).join("") || "<p>Здесь пока пусто.</p>"}</div>`;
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
            }
          : { "": "Все категории" };
    text = `<div class="row">${Object.entries(types)
      .map(([k, v]) =>
        btn("type:" + k, v, undefined, k === filter.type ? "active" : "flat"),
      )
      .join(
        "",
      )}</div><div class="card stack"><div class="row"><input id="query" class="grow" placeholder="Название или ключевые слова" value="${esc(filter.query)}">${btn("search", "Найти", "Search", "primary")}</div><div class="row">${field("Источник", `<select id="source">${options({ mr: "Modrinth", cf: "CurseForge" }, filter.source)}</select>`)}${filter.source === "mr" && Object.keys(cats).length > 1 ? field("Категория", `<select id="category">${options(cats as Record<string, string>, filter.category)}</select>`) : ""}${filter.type === "modpack" ? '<span class="tag">В новую папку</span>' : field("Установить в", `<select id="choose">${options(Object.fromEntries(state.packs.map((x) => [x.id, x.name + " · " + x.mc])), p?.id || "")}</select>`)}</div></div>
 <div class="grid">${results.map((x, i) => `<div class="card stack"><div class="row">${/^https:\/\/(cdn\.modrinth\.com|media\.forgecdn\.net)\//.test(x.image) ? `<img loading="lazy" alt="" class="thumb" src="${esc(x.image)}">` : icon("PackageOpen")}<h3 class="grow">${esc(x.name)}</h3></div><p class="cut grow">${esc(x.desc)}</p><div class="split"><small>↓ ${Intl.NumberFormat("ru", { notation: "compact" }).format(x.count)}</small>${btn("install:" + i, "Установить", "Download")}</div></div>`).join("")}</div>${searched ? `<div class="split">${filter.page ? btn("prev", "Назад") : ""}<small>${results.length ? "Страница " + (filter.page + 1) : "Ничего не найдено"}</small>${results.length === 18 ? btn("next", "Дальше", "ChevronRight") : ""}</div>` : '<div class="empty">Нажми «Найти» без запроса, чтобы увидеть популярные проекты.</div>'}`;
  }
  if (page === "Users")
    text = `<div class="card stack"><h2>Добавить профиль</h2><div class="row"><input maxlength="16" class="grow" id="nickname" placeholder="Локальный ник">${btn("offline", "Создать", "Plus", "primary")}</div><p>Локальный профиль для одиночной игры с собственной копией Minecraft. Не заменяет лицензию.</p><div class="row">${btn("auth:Microsoft", "Microsoft")}${btn("auth:Ely.by", "Ely.by")}</div><small>OAuth в браузере. Для входа нужна регистрация приложения у провайдера. Ely.by — пока только локальная игра без сетевой авторизации и синхронизации скинов.</small></div>${state.users.map((x, i) => `<div class="card row"><span class="badge">${esc(x.name[0])}</span><div class="grow"><h3>${esc(x.name)}</h3><small>${x.kind}</small></div>${btn("account:" + i, x.id === state.active ? "Выбран" : "Выбрать", x.id === state.active ? "Check" : undefined, x.id === state.active ? "active" : "")}${btn("forget:" + i, "Убрать", "Trash2", "danger")}</div>`).join("")}`;
  if (page === "Settings")
    text = `<div class="card stack"><h2>Оформление</h2>${field("Тема", `<select id="theme">${options({ night: "Полночь", lagoon: "Лагуна", graphite: "Графит" }, state.theme || "night")}</select>`)}<div class="split"><span>Цвет акцента</span><input aria-label="Цвет акцента" id="color" type="color" value="${state.color}"></div><div class="split">Плавные переходы<input aria-label="Плавные переходы" id="motion" type="checkbox" ${state.motion ? "checked" : ""}></div><div class="row">${btn("theme", "Сохранить", "Check", "primary")}${btn("reset", "Сбросить", "RotateCcw")}</div></div><div class="card stack"><div class="split"><h2>ShdwnCraft ${esc(state.version)}</h2>${btn("update", "Проверить обновления", "RefreshCw")}</div><p>Автор · Shadownighter<br>Windows x64 · Данные хранятся только на этом компьютере.</p><small>Независимый проект, не связан с Mojang или Microsoft.</small></div><div class="card stack"><div class="split"><h2>Подключения</h2>${btn("providersDialog", "Настроить", "SlidersHorizontal")}</div><p>Modrinth · без ключа<br>GitHub Releases · ${state.releases ? "канал задан" : "обновление вручную"}<br>Microsoft · ${state.ms ? "ID указан" : "нужен ID приложения"}<br>Ely.by · ${state.ely ? "параметры указаны" : "нужна регистрация клиента"}<br>CurseForge · ${state.cf ? "ключ задан" : "доступен импорт отдельных файлов"}</p><small>Параметры хранятся на этом ПК. Указанные значения ещё не означают, что провайдер одобрил доступ.</small></div>`;
  if (page === "Shirt")
    text = `<div class="skin"><div class="card stack"><div class="split"><h2>Пиксельный редактор</h2><span class="tag">64 × 64</span></div><canvas id="paint" width="64" height="64"></canvas><div class="row"><input id="ink" aria-label="Краска" type="color" value="#ae8bff">${btn("brush", "Кисть", "Pencil", "active")}${btn("erase", "Ластик", "Eraser")}${btn("undo", "Назад", "Undo2")}</div></div><div class="card stack"><h2>Предпросмотр</h2><canvas id="model"></canvas><small id="hint">Потяни мышью, чтобы повернуть модель.</small><input id="png" type="file" accept="image/png">${btn("skin", "Сохранить PNG", "Save", "primary")}<p>Правой кнопкой можно взять цвет. Редактор сохраняет файл локально, не меняя скин аккаунта.</p></div></div>`;
  main.innerHTML = header + `<section class="stack">${text}</section>`;
  if (page === "Shirt") skin();
}
let skinData: ImageData | undefined,
  history: ImageData[] = [],
  erase = false;
function skin() {
  const c = $<HTMLCanvasElement>("#paint"),
    ctx = c.getContext("2d", { willReadFrequently: true })!;
  erase = false;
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
      width: 300,
      height: 320,
      skin: c,
    });
    viewer.controls.enableZoom = true;
    viewer.playerObject.rotation.y = -0.35;
  } catch {
    $("#hint").textContent = "Для 3D-превью требуется WebGL. Экспорт доступен.";
  }
  function update() {
    skinData = ctx.getImageData(0, 0, 64, 64);
    viewer?.loadSkin(c);
  }
  function push() {
    history.push(ctx.getImageData(0, 0, 64, 64));
    if (history.length > 32) history.shift();
  }
  function paint(e: PointerEvent) {
    const b = c.getBoundingClientRect(),
      x = Math.floor(((e.clientX - b.left) * 64) / b.width),
      y = Math.floor(((e.clientY - b.top) * 64) / b.height);
    if (e.buttons === 2) {
      $<HTMLInputElement>("#ink").value =
        "#" +
        [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)]
          .map((i) => i.toString(16).padStart(2, "0"))
          .join("");
      return;
    }
    if (e.buttons !== 1) return;
    ctx.fillStyle = val("ink");
    if (erase) ctx.clearRect(x, y, 1, 1);
    else ctx.fillRect(x, y, 1, 1);
    update();
  }
  c.oncontextmenu = (e) => e.preventDefault();
  c.onpointerdown = (e) => {
    push();
    c.setPointerCapture(e.pointerId);
    paint(e);
  };
  c.onpointermove = paint;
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
      notify("Выбери PNG размером 64 × 64 пикселя.");
    }
  };
  for (const id of ["erase", "brush", "undo"])
    $(`[data-cmd=${id}]`).onclick = (e) => {
      e.stopPropagation();
      if (id === "undo") {
        const img = history.pop();
        if (img) {
          ctx.putImageData(img, 0, 0);
          update();
        }
        return;
      }
      erase = id === "erase";
      $("[data-cmd=erase]").classList.toggle("active", erase);
      $("[data-cmd=brush]").classList.toggle("active", !erase);
    };
}
async function edit(p?: Pack) {
  let list: { id: string; type: string }[] = [];
  try {
    list = await call("versions");
  } catch (e) {
    if (!p) throw e;
  }
  if (p && !list.some((i) => i.id === p.mc))
    list.unshift({ id: p.mc, type: "release" });
  const channel = list.find((x) => x.id === p?.mc)?.type || "release";
  modal.innerHTML = `<div class="stack"><h2>${p ? "Настройки сборки" : "Новая сборка"}</h2><div class="row"><select id="badge" aria-label="Значок" style="width:80px">${options(Object.fromEntries(symbol.map((s) => [s, s])), p?.icon || symbol[0])}</select><input class="grow" placeholder="Название" id="name" maxlength="60" value="${esc(p?.name)}"></div><div class="row">${field("Канал", `<select id="channel">${options({ release: "Релизы", snapshot: "Снапшоты" }, channel)}</select>`)}${field("Minecraft", '<select id="mc"></select>')}</div><div class="row">${field("Загрузчик", `<select id="loader">${options(Object.fromEntries(loaders.map((l, i) => [l, labels[i]])), p?.loader || "vanilla")}</select>`)}${field("Версия загрузчика", `<input id="build" placeholder="Автоматически" value="${esc(p?.build)}">`)}</div><details><summary>Java и память</summary><div class="stack" style="margin-top:14px">${field(`RAM, МБ · 0 = авто ${p ? "(" + current()?.recommended + " МБ)" : ""}`, `<input type="number" min="0" max="${state.mb}" id="ram" value="${p?.ram || 0}">`)}<input id="java" readonly value="${esc(p?.java)}" placeholder="Java автоматически"><div class="row">${btn("pickJava", "Указать java.exe")}${btn("auto", "Авто")}</div></div></details><small class="danger" id="error"></small><div class="split">${btn("cancel", "Отмена")}${btn("savePack", p ? "Сохранить" : "Создать", "Check", "primary")}</div></div>`;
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
  };
  modal.showModal();
  $("#name").focus();
}
function readFilters() {
  filter.query = val("query");
  filter.source = val("source");
  filter.category = document.querySelector("#category") ? val("category") : "";
}
async function act(code: string) {
  const [cmd, arg] = code.split(":");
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
      if (page !== "Compass") page = "Boxes";
      break;
    case "edit":
    case "new":
      return edit(cmd === "edit" ? current() : undefined);
    case "cancel":
      modal.close();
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
      });
      modal.close();
      page = "Boxes";
      results = [];
      searched = false;
      break;
    case "type":
      readFilters();
      filter.type = arg;
      filter.category = "";
      searched = false;
      results = [];
      break;
    case "source":
      readFilters();
      filter.category = "";
      searched = false;
      results = [];
      break;
    case "dir":
      section = arg as keyof typeof dirs;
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
    case "install":
      message = await call("install", {
        ...filter,
        key: results[Number(arg)].key,
      });
      if (message) {
        page = "Boxes";
        section =
          filter.type === "shader"
            ? "shaderpacks"
            : filter.type === "resourcepack"
              ? "resourcepacks"
              : "mods";
        results = [];
        searched = false;
      }
      break;
    case "import":
      message = await call("import");
      if (message) {
        page = "Boxes";
        results = [];
        searched = false;
      }
      break;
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
    case "theme":
    case "reset":
      await call(
        "theme",
        cmd === "theme"
          ? {
              theme: val("theme"),
              color: val("color"),
              motion: $<HTMLInputElement>("#motion").checked,
            }
          : { theme: "night", color: "#ae8bff", motion: true },
      );
      message = "Оформление сохранено";
      break;
    case "providersDialog": {
      const blank = (name: string, secret = false) =>
        `<input type="${secret ? "password" : "text"}" id="${name}" placeholder="Не менять" autocomplete="off" spellcheck="false" maxlength="2048">`;
      modal.innerHTML = `<div class="stack"><h2>Подключения</h2><small>Для личных регистраций. Пустое поле сохраняет текущее значение. Вводить пароль Microsoft или Ely.by здесь не нужно. Адрес возврата: http://localhost:38643/</small>
      ${field("Microsoft · ID приложения", blank("SHD_MSA_ID"))}
      <div class="row">${field("Ely.by · ID клиента", blank("SHD_ELY_ID"))}${field("Ely.by · секрет клиента", blank("SHD_ELY_SECRET", true))}</div>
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
      const saved: string[] = await call(cmd);
      if (!saved.length) {
        done("Нет резервных копий этой сборки");
        return;
      }
      modal.innerHTML = `<div class="stack"><h2>Восстановление миров</h2><p>Копии появятся в отдельных папках. Текущие миры останутся на месте.</p>${field("Дата снимка (UTC)", `<select id="snapshot">${options(Object.fromEntries(saved.map((k) => [k, k.slice(0, 10) + " · " + k.slice(11, 19).replaceAll("-", ":")])), saved[0])}</select>`)}<small class="danger" id="error"></small><div class="split">${btn("cancel", "Отмена")}${btn("restore", "Восстановить", "RotateCcw", "primary")}</div></div>`;
      modal.showModal();
      return;
    }
    case "restore":
      message = await call(cmd, val("snapshot"));
      modal.close();
      break;
    case "skin":
      done(
        (await call("skin", $<HTMLCanvasElement>("#paint").toDataURL())) || "",
      );
      return;
    case "open":
      await call(cmd, arg || "");
      return;
    default:
      message = await call(cmd);
  }
  await render();
  if (message) done(message);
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
  if (t.id === "choose") void run(() => act("choose:" + t.value));
  if (t.id === "source") void run(() => act("source"));
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    const id = (e.target as HTMLElement).id;
    if (["query", "nickname", "name"].includes(id))
      void run(() =>
        act(id === "query" ? "search" : id === "name" ? "savePack" : "offline"),
      );
  }
});
void run(render);
