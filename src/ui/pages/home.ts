import { formatLastGame } from "../last-game";
import { PackIcon, packAccentStyle, packOption } from "../pack-icons";
import { createCustomSelect } from "../select";
import { AvatarHead, Button, Card, esc, fmtDuration } from "../components";
import { Head3D } from "../head3d";
import { icon } from "../icons";
import { currentPack, currentUser, loaderLabel, packCoverUrl, store } from "../store";

import type {ProfileTheme} from "../../settings";
import { ramLimit } from "../../settings";
import { ACCENT_SWATCHES, presets, gradient, matchPreset } from "../palette";
const theme = ():ProfileTheme => (store.state as {profileTheme?:ProfileTheme}).profileTheme ||
  {style:"gradient",color:presets[0].stops[0],cover:false,dynamic:false};

function sampleSkin(card: HTMLElement) {
  const url = currentUser()?.skinUrl || store.state.defaultSteveUrl;
  if (!url || card.dataset.sample === url) return;
  card.dataset.sample = url;
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.onload = () => {
    if (!card.isConnected || card.dataset.sample !== url) return;
    try {
      const ctx = document.createElement("canvas").getContext("2d");
      if (!ctx) return;
      const size = image.width/8;
      ctx.drawImage(image,size,size,size,size,0,0,8,8);
      const pixels = ctx.getImageData(0,0,8,8).data;
      const counts = new Map<string,number>();
      for (let i=0;i<pixels.length;i+=4) {
        if (pixels[i+3]<128) continue;
        const rgb = [pixels[i],pixels[i+1],pixels[i+2]].map(x => (x & 224)+16).join(",");
        counts.set(rgb,(counts.get(rgb)||0)+1);
      }
      const tone = [...counts].sort((a,b)=>b[1]-a[1])[0]?.[0];
      if (tone) card.style.setProperty("--skin-tone",`rgb(${tone})`);
    } catch { /* При недоступной текстуре остаётся цвет палитры. */ }
  };
  image.src = url;
}

export function mountPalette(save:(value:ProfileTheme)=>Promise<boolean>) {
  const card = document.querySelector<HTMLElement>(".profile-summary");
  const panel = document.querySelector<HTMLElement>("#profile-palette");
  const trigger = card?.querySelector<HTMLButtonElement>(".mesh-trigger");
  if (!card || !panel || !trigger || panel.matches(":popover-open")) return;
  let draft = {...theme()};
  const input = panel.querySelector<HTMLInputElement>("input[type=color]")!;
  const endInput = panel.querySelector<HTMLInputElement>("#player-end")!;
  const endColor = () => draft.end || matchPreset(draft.color)?.stops.at(-1) || "#7449cc";
  const preview = () => {
    if (draft.style === "skin") sampleSkin(card);
    panel.querySelectorAll<HTMLElement>("[data-palette-mode]").forEach(el => {
      el.hidden = el.dataset.paletteMode !== draft.style;
    });
    const preset = matchPreset(draft.color, draft.end);
    card.style.setProperty("--m1", draft.style === "skin" ? `var(--skin-tone,${draft.color})` : draft.color);
    if (draft.style === "gradient" && (preset || draft.end)) card.style.setProperty("--player-gradient",gradient(preset?.stops ?? [draft.color,endColor()]));
    else card.style.removeProperty("--player-gradient");
    card.classList.toggle("cover-tint",draft.cover);
    card.classList.toggle("prism",draft.style === "gradient" && preset?.stops.length === 4);
    card.classList.toggle("flat",draft.style === "solid");
    card.classList.toggle("flow",draft.dynamic && draft.style !== "solid");
    panel.querySelectorAll<HTMLElement>("[data-mode],[data-mesh]").forEach(b =>
      b.setAttribute("aria-pressed",String(b.dataset.mode === draft.style || (b.dataset.mesh === draft.color.toLowerCase() && (draft.style !== "gradient" || !!preset)))));
    panel.querySelector<HTMLElement>(".player-colors")!.hidden = draft.style === "skin";
    panel.querySelector<HTMLElement>("#player-start-label")!.textContent = draft.style === "solid" ? "Свой цвет" : "Начало";
    endInput.value = endColor();
    panel.querySelector("output[for=player-end]")!.textContent = endInput.value.toUpperCase();
    input.value = draft.color;
    panel.querySelector("output")!.textContent = draft.color.toUpperCase();
    panel.querySelector<HTMLInputElement>("#player-cover")!.checked = draft.cover;
    panel.querySelector<HTMLInputElement>("#player-flow")!.checked = draft.dynamic;
  };
  preview();
  const positionPalette = () => {
    const r = trigger.getBoundingClientRect();
    panel.style.left = Math.max(8,Math.min(innerWidth-panel.offsetWidth-8,r.right-panel.offsetWidth))+"px";
    panel.style.top = Math.max(8,r.bottom+panel.offsetHeight+12>innerHeight ? r.top-panel.offsetHeight-8 : r.bottom+8)+"px";
  };
  trigger.onclick = () => {
    draft = {...theme()};
    preview();
    panel.showPopover();
    positionPalette();
  };
  panel.onbeforetoggle = e => {
    if ((e as ToggleEvent).newState === "closed") { draft = {...theme()}; preview(); }
  };
  const selectColor = (color:string) => {
    if (draft.style === "skin") return;
    draft.color = color;
    preview();
  };
  input.oninput = () => {
    if (draft.style === "gradient") draft.end = endColor();
    selectColor(input.value);
  };
  endInput.oninput = () => { draft.end = endInput.value; preview(); };
  panel.onchange = e => {
    const el = e.target as HTMLInputElement;
    if (el.id === "player-flow") draft.dynamic = el.checked;
    if (el.id === "player-cover") draft.cover = el.checked;
    preview();
  };
  panel.onclick = async e => {
    const b = (e.target as Element).closest("button");
    if (!b) return;
    if (b.dataset.mesh) {
      if (draft.style === "gradient") delete draft.end;
      selectColor(b.dataset.mesh);
    }
    if (b.dataset.mode) {
      draft.style = b.dataset.mode;
      if (draft.style === "gradient" && !matchPreset(draft.color)) draft.end = endColor();
      preview();
      positionPalette();
    }
    if (b.id === "player-cancel") panel.hidePopover();
    if (b.id === "player-save") {
      b.disabled = true;
      try {
        if (await save({...draft}) && panel.isConnected) { panel.hidePopover(); draft={...theme()}; preview(); }
      } finally { b.disabled = false; }
    }
  };
}

export function homePlayState() {
  const id = currentPack()?.id;
  const playing = !!id && store.state.playing && store.state.playingPackId === id;
  const busy = !!id && !playing && store.launchingPackId === id;
  const progress = store.launchProgress;
  const pct = busy && progress.launchPackId === id && typeof progress.percent === "number" &&
    Number.isFinite(progress.percent) && progress.percent >= 0 && progress.percent <= 100
    ? Math.round(progress.percent) : null;
  const stages: Record<string,string> = {
    java: progress.text.includes("Распаковка") ? "Распаковка Java" : "Подготовка Java",
    install: "Подготовка игры", loader: "Загрузчик", auth: "Авторизация",
    launch: "Запуск…", backup: "Копия миров", download: "Загрузка…",
  };
  const stage = progress.launchPackId === id ? stages[progress.stage || ""] : "";
  const shortStage = progress.launchPackId === id && progress.stage !== "launch" && progress.text.length <= 17 ? progress.text : "";
  const label = playing ? "Игра запущена" : !busy ? "Играть" :
    pct !== null ? `Загрузка ${pct}%` : shortStage || stage || "Подготовка…";
  return {busy, playing, label, pct, locked: !!store.launchingPackId || !!store.state.playing};
}

export function renderHome(): string {
  const p = currentPack();
  const u = currentUser();
  const st = store.state;
  const boundUser = p?.accountId ? st.users.find((x) => x.id === p.accountId) : undefined;
  const effectiveUser = boundUser || u;

  const {busy: isBusyLaunch, label, locked, pct} = homePlayState();
  const allocated = Math.min(p?.ram || st.defaultRam || p?.recommended || 0, ramLimit(st.mb));

  let mainBtn = "";
  if (!p) {
    mainBtn = Button({
      cmd: "new",
      label: "Создать сборку",
      ico: "Plus",
      variant: "primary",
      extraClass: "play-btn first-pack",
    });
  } else if (!effectiveUser) {
    mainBtn = Button({
      cmd: "nav:Users",
      label: "Выбрать профиль",
      ico: "Users",
      variant: "primary",
      extraClass: "play-btn",
    });
  } else {
    mainBtn = `<button type="button" data-cmd="play" class="ui-btn is-primary play-btn${isBusyLaunch ? " is-loading" : ""}" aria-busy="${isBusyLaunch}" ${locked ? "disabled" : ""}>
      <span class="launch-fill" aria-hidden="true" style="transform:scaleX(${(pct ?? 0)/100})"></span>
      <span class="launch-shine" aria-hidden="true"></span>
      ${icon("Play", 16)}
      <span class="ui-spinner" aria-hidden="true" ${isBusyLaunch ? "" : "hidden"}></span>
      <span class="play-label">${esc(label)}</span>
    </button>`;
  }

  const packSelector = st.packs.length
    ? createCustomSelect("hero-choose", "Выбор сборки", st.packs.map(pack => packOption(pack, true)),
        p?.id || "", { showLabel: false, hero: true })
    : Button({cmd: "findPacks", label: "Открыть Каталог", ico: "Compass"});

  const nextBg = packCoverUrl(p);
  const showCrossfade = !!store.heroPrevBgUrl && store.heroPrevBgUrl !== nextBg;
  const modCount = p?.modCount || 0;

  const statusText = st.playing
    ? "Игра запущена"
    : isBusyLaunch
      ? `${store.launchProgress.text || label}`
      : !store.online
        ? "Автономный режим"
        : p
          ? "Готов к запуску"
          : "Добро пожаловать в ShdwnCraft";

  const heroTop = `<div class="home-hero-top" data-page-region="home-status">
    <span class="hero-glass-pill">
      <span class="${st.playing || isBusyLaunch ? "dot-busy" : "dot-ready"}"></span>
      <span>${esc(statusText)}</span>
    </span>
    ${
      effectiveUser
        ? `<button type="button" data-cmd="toggleAccountPopover" class="hero-glass-pill hero-account-pill" title="Сменить профиль">
            ${AvatarHead(effectiveUser, 20)}
            <span>${esc(effectiveUser.name)}</span>
            <small style="opacity:0.75">${esc(effectiveUser.kind)}</small>
          </button>`
        : ""
    }
  </div>`;

  const heroBadges = p
    ? `<div class="row" style="gap:6px">
        <span class="tag is-accent">${esc(loaderLabel(p.loader))}${p.build ? " " + esc(p.build) : ""}</span>
        <span class="tag">${esc(p.mc)}</span>
        ${p.loader !== "vanilla" ? `<span class="tag">Модов: ${modCount}</span>` : ""}
        <span class="tag">${allocated} МБ ОЗУ</span>
        ${p.playTime ? `<span class="tag">${icon("Clock", 12)} ${fmtDuration(p.playTime)}</span>` : ""}
      </div>`
    : "";

  const recent = [...st.packs]
    .sort((a, b) => {
      return (b.lastPlayed || "").localeCompare(a.lastPlayed || "");
    })
    .slice(0, 4);

  // Колонка 1: Сборки и запуск
  const buildsCard = Card(
    `<div class="split overview-card-head">
      <div class="row" style="gap:7px;flex-wrap:nowrap">${icon("Boxes", 16)}<h3>Сборки и запуск</h3></div>
      ${recent.length ? Button({ cmd:"nav:Boxes", label:"Все →", variant:"ghost", extraClass:"overview-head-link" }) : ""}
    </div>
    ${
      recent.length
        ? `<div class="stack recent-pack-list">
            ${recent
              .map(
                (x) => `<div class="recent-card ${x.id === st.current ? "is-active" : ""}" data-pack-id="${esc(x.id)}" style="${packAccentStyle(x)}">
                  <button type="button" data-cmd="openPackDetail:${esc(x.id)}" class="row grow recent-pack-link">
                    <span class="recent-pack-icon pack-icon-glow">${PackIcon(x, 34)}</span>
                    <span class="grow">
                      <span class="recent-pack-name" title="${esc(x.name)}">${esc(x.name)}</span>
                      <small>${esc(x.mc)} · ${esc(loaderLabel(x.loader))}</small>
                    </span>
                  </button>
                  ${Button({ cmd: `quickPlay:${x.id}`, ico: "Play", variant: "icon", title: "Быстрый запуск", disabled: locked })}
                </div>`,
              )
              .join("")}
          </div>`
        : `<div class="home-empty">${icon("Boxes",30)}<strong>Сборок пока нет</strong>
          <small>Создайте сборку или установите из каталога</small>
          ${Button({cmd:"new",label:"Создать сборку",ico:"Plus"})}</div>`
    }`,
    "overview-card stagger-item",
    'data-page-region="home-builds" style="--i:0"',
  );

  // Колонка 2: Активный профиль
  const totalSeconds = st.packs.reduce((sum, pack) => sum + (pack.playTime || 0), 0);
  const hours = (totalSeconds / 3600).toLocaleString("ru-RU", { maximumFractionDigits: 1 });
  const profileType = u?.kind === "Microsoft"
    ? "Профиль Microsoft"
    : u?.kind === "Ely.by"
      ? "Профиль Ely.by"
      : "Локальный профиль";
  const status = u?.kind === "Ely.by" || u?.kind === "Microsoft"
    ? `${store.online ? '<b class="player-online">В сети</b>' : "Не в сети"} · ${esc(u.kind)} аккаунт`
    : "Локальный профиль";
  const profileCard = Card(
    `<div class="row overview-card-head" data-page-region="home-profile-head">${icon("Users", 16)}<h3>Активный профиль</h3></div>
    ${!u ? `<div class="home-empty">
      <div class="row">${Head3D({name:"Steve",skinUrl:st.defaultSteveUrl || ""},48)}<strong>Добавить аккаунт</strong></div>
      <input class="ui-input" id="nickname" maxlength="16" placeholder="Введите никнейм..." aria-label="Никнейм">
      <div class="home-login">${Button({cmd:"offline",label:"+ Добавить локально",variant:"primary"})}
        ${Button({cmd:"auth:Ely.by",label:"Войти через Ely.by"})}</div>
      <small>Задайте ник или войдите в профиль</small></div>` : `
    <div class="profile-summary" data-page-region="home-profile-summary">
      <button class="mesh-trigger" type="button" title="Фон профиля" aria-controls="profile-palette">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a10 10 0 1 0 0 20c4 0-3-7 4-7s8-13-4-13Z"/><circle cx="7" cy="11" r="1"/><circle cx="11" cy="7" r="1"/><circle cx="16" cy="9" r="1"/></svg>
      </button>
      ${Head3D(u, 56)}
      <div class="profile-copy">
        <strong title="${esc(u?.name)}">${esc(u?.name || "Добавьте профиль")}</strong>
        <small>${u ? esc(profileType) : "Выберите ник или войдите в аккаунт"}</small>
      </div>
    </div>
    <div popover="auto" id="profile-palette">
      <strong>Цвет фона игрока</strong>
      <div class="player-modes"><button data-mode="gradient">Градиент</button><button data-mode="solid">Сплошной</button><button data-mode="skin">В тон скина</button></div>
      <div class="row">
      <div class="row" data-palette-mode="gradient" hidden>${presets.map(({name,stops})=>`<button type="button" data-mesh="${stops[0]}" title="${name}" aria-label="${name}" style="background:${gradient(stops)}"></button>`).join("")}
      </div>
      <div class="row" data-palette-mode="solid" hidden>
        ${ACCENT_SWATCHES.map(color => `<button type="button" data-mesh="${color}" title="${color}" aria-label="${color}" style="background:${color}"></button>`).join("")}
      </div>
      <small data-palette-mode="skin" hidden style="line-height:28px">Цвет подбирается по скину.</small>
      </div>
      <div class="player-colors">
        <label><span id="player-start-label">Начало</span><span class="row"><input id="player-start" type="color"><output for="player-start"></output></span></label>
        <label data-palette-mode="gradient"><span>Конец</span><span class="row"><input id="player-end" type="color"><output for="player-end"></output></span></label>
      </div>
      <label>Подсветка под обложку<input class="ui-switch" id="player-cover" type="checkbox"></label>
      <label>Динамический градиент<input class="ui-switch" id="player-flow" type="checkbox"></label>
      <div class="split"><button class="ui-btn" id="player-cancel">Отмена</button><button class="ui-btn is-primary" id="player-save">Применить</button></div>
    </div>
    <small class="profile-stats">Сборок: ${st.packs.length} · В игре: ${hours} ч</small>
    <div class="player-info">Последняя игра <span>${formatLastGame(u.lastPlayedAt)}</span></div>
    <div class="player-info status-row-home"><small>Статус</small><span class="player-status">${status}</span></div>
    <div class="profile-actions" data-page-region="home-profile-actions">
      ${Button({
        cmd: "toggleAccountPopover",
        label: "Сменить",
        ico: "ChevronDown",
        disabled: !st.users.length,
        attrs: 'aria-controls="account-popover" aria-expanded="false"',
      })}
      ${Button({ cmd: "nav:Users", label: "+ Добавить", variant: u ? "ghost" : "primary" })}
      ${Button({ cmd: "nav:Shirt", label: "Редактор скинов", variant: "ghost" })}
    </div>`}`,
    "overview-card profile-card stagger-item",
    'data-page-region="home-profile" style="--i:1"',
  );

  // Колонка 3: Система и скриншоты
  const gb = (mb:number) => (mb/1024).toLocaleString("ru-RU",{maximumFractionDigits:1});
  const ramVal = allocated ? `${allocated} МБ` : "Авто";
  const ramPercent = st.mb > 0 ? Math.min(100, 100 * allocated / st.mb) : 0;
  const javaVal = p?.java || st.defaultJava ? "Указана" : "Авто";
  const launchAction = st.launchAction === "keep" ? "Открытым" : st.launchAction === "quit" ? "Закрыть" : "В трей";
  const closeAction = st.closeAction === "quit" ? "Выход" : "В трей";
  const trayOrRpc = `${launchAction} · Discord ${st.discordRpc !== false ? "вкл" : "выкл"}`;
  const shots = (st.recentScreenshots || []).slice(0, 3);
  const sysShotsCard = Card(
    `<div class="split overview-card-head">
      <div class="row" style="gap:7px;flex-wrap:nowrap">${icon("Cpu", 16)}<h3>Система и снимки</h3></div>
      
    </div>
    <div class="stack" style="gap:2px">
      <div class="overview-meta-row"><small>Память ОЗУ</small><strong>${!p && allocated === (st.mb>=8192 ? 4096 : 2048) ? `<span class="auto-ram">Выбрано автоматически (Оптимально)</span>` : esc(ramVal)}</strong></div>
      <div class="overview-ram" role="meter" aria-label="Доля выделенной памяти" aria-valuenow="${Math.round(ramPercent)}" title="${ramVal} из ${st.mb} МБ">
        <span style="width:${ramPercent}%"></span>
      </div>
      <small>Выбрано ${gb(allocated)} ГБ из ${gb(st.mb)} ГБ</small>
      <div class="overview-meta-row" title="Java: ${esc(p?.java || st.defaultJava || "Авто")} · При запуске: ${launchAction} · При закрытии: ${closeAction}"><small>Java и запуск</small><strong>${esc(javaVal)} · ${esc(trayOrRpc)}</strong></div>
    </div>
    <div class="split"><strong>Снимки экрана</strong>${Button({cmd:"nav:Camera", label:`Галерея (${(st as {screenshotCount?:number}).screenshotCount ?? shots.length})`,variant:"ghost",extraClass:"overview-head-link"})}</div>
    ${
      shots.length
        ? `<div class="overview-shots">${shots.map((shot, i) =>
          `<button type="button" data-cmd="openOverviewShot:${i}" class="overview-shot-preview" title="${esc(shot.packName)} · ${esc(shot.file)}">
            <img src="${esc(shot.url)}" alt="${esc(shot.file)}">
          </button>`
        ).join("")}</div>`
        : `<div class="overview-shot-empty">
            ${icon("Camera", 22)}
            <strong>Снимков пока нет</strong><small>Нажмите F2 в игре для скриншота</small>
          </div>`
    }`,
    "overview-card system-card stagger-item",
    'data-page-region="home-system" style="--i:2"',
  );

  return `
    <section class="home-hero" data-page-region="home-hero">
      <div class="home-hero-art" data-page-region="home-art" aria-hidden="true">
        ${showCrossfade ? `<img class="home-hero-bg is-prev" src="${esc(store.heroPrevBgUrl)}" alt="">` : ""}
        <img class="home-hero-bg" src="${esc(nextBg)}" alt="">
      </div>
      ${heroTop}
      <div class="home-hero-bottom" data-page-region="home-launch">
        <div class="home-hero-identity">
          ${p ? PackIcon(p,64) : ""}
          <div class="stack" style="gap:6px;min-width:0">
            <h2 title="${esc(p?.name || "")}">${esc(p ? p.name : "Создайте свою первую сборку")}</h2>
            ${heroBadges || `<p>Выберите версию Minecraft и загрузчик или найдите готовый модпак в каталоге</p>`}
          </div>
        </div>
        <div class="hero-dock" role="group" aria-label="Запуск и настройки сборки">
          ${mainBtn}
          ${Button({ cmd: "cancelOp", ico: "X", variant: "danger", title: "Отменить", extraClass: "hero-cancel-btn", attrs: isBusyLaunch ? "" : "hidden" })}
          ${packSelector}
          ${
            p
              ? `${Button({ cmd: "edit", label: "Настроить", ico: "SlidersHorizontal" })}
                 ${Button({ cmd: "toggleHeroMenu", ico: "MoreHorizontal", variant: "icon", attrs: 'aria-haspopup="true" aria-controls="ctx-menu" aria-expanded="false"', title: "Действия со сборкой" })}`
              : ""
          }
        </div>
      </div>
    </section>

    <section class="stack home-overview" data-page-region="home-overview">
      <div class="split" data-page-region="home-overview-head">
        <h3>Обзор лаунчера</h3>
        <div class="pass" aria-hidden="true">
          <i class="pass-ridge"></i><i class="pass-light"></i><i class="pass-fog"></i>
          <canvas class="pass-forest"></canvas>
        </div>
        ${st.packs.length ? Button({ cmd: "new", label: "+ Новая сборка", variant: "ghost" }) : ""}
      </div>
      <div class="overview-grid" data-page-region="home-overview-grid">
        ${buildsCard}
        ${profileCard}
        ${sysShotsCard}
      </div>
    </section>
  `;
}
