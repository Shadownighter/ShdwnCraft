import { AvatarHead, Button, Card, Dropdown, PackIcon, esc, fmtDuration } from "../components";
import { icon } from "../icons";
import { currentPack, currentUser, loaderLabel, packCoverUrl, store } from "../store";

export function renderHome(): string {
  const p = currentPack();
  const u = currentUser();
  const st = store.state;
  const boundUser = p?.accountId ? st.users.find((x) => x.id === p.accountId) : undefined;
  const effectiveUser = boundUser || u;

  const isBusyLaunch =
    store.working &&
    ["install", "java", "loader", "launch", "auth", "playing"].includes(
      store.lastProgress.stage || "",
    );
  const pct =
    typeof store.lastProgress.percent === "number"
      ? Math.max(0, Math.min(100, store.lastProgress.percent))
      : 0;

  let mainBtn = "";
  if (!p) {
    mainBtn = Button({
      cmd: "new",
      label: "Создать сборку",
      ico: "Plus",
      variant: "primary",
      extraClass: "play-btn",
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
    const label = st.playing
      ? "Игра запущена"
      : isBusyLaunch
        ? store.lastProgress.text || "Подготовка…"
        : "Играть";
    mainBtn = `<button type="button" data-cmd="play" class="ui-btn is-primary play-btn" ${st.playing || isBusyLaunch ? "disabled" : ""}>
      ${icon("Play", 16)}
      <span>${esc(label)}</span>
      ${isBusyLaunch && pct > 0 ? `<span class="play-btn-bar" style="width:${pct}%"></span>` : ""}
    </button>`;
  }

  const packSelector =
    st.packs.length > 0
      ? `<div style="min-width:195px;max-width:255px">${Dropdown(
          "hero-choose",
          Object.fromEntries(
            st.packs.map((x) => [x.id, `${x.name} · ${x.mc}`]),
          ),
          p?.id || "",
          "",
          "Выбор активной сборки",
        )}</div>`
      : Button({
          cmd: "openImport",
          label: "Импорт сборки",
          ico: "Download",
        });

  const nextBg = packCoverUrl(p);
  const showCrossfade = !!store.heroPrevBgUrl && store.heroPrevBgUrl !== nextBg;
  const modCount = p?.modCount || 0;

  const statusText = st.playing
    ? "Игра запущена"
    : isBusyLaunch
      ? `${store.lastProgress.text || "Загрузка"}${pct > 0 ? ` · ${Math.round(pct)}%` : ""}`
      : !store.online
        ? "Автономный режим"
        : p
          ? "Готов к запуску"
          : "Нет сборок";

  const heroTop = `<div class="home-hero-top">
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
        <span class="tag">${p.ram || st.defaultRam || p.recommended} МБ ОЗУ</span>
        ${p.playTime ? `<span class="tag">${icon("Clock", 12)} ${fmtDuration(p.playTime)}</span>` : ""}
      </div>`
    : "";

  const recent = [...st.packs]
    .sort((a, b) => {
      if (!!a.favorite !== !!b.favorite) return a.favorite ? -1 : 1;
      return (b.lastPlayed || "").localeCompare(a.lastPlayed || "");
    })
    .slice(0, 3);

  // Колонка 1: Сборки и запуск
  const buildsCard = Card(
    `<div class="split overview-card-head">
      <div class="row" style="gap:7px;flex-wrap:nowrap">${icon("Boxes", 16)}<h3>Сборки и запуск</h3></div>
      ${Button({ cmd: st.packs.length ? "nav:Boxes" : "new", label: st.packs.length ? "Все →" : "Создать", variant: "ghost", extraClass: "overview-head-link" })}
    </div>
    ${
      recent.length
        ? `<div class="stack" style="gap:7px">
            ${recent
              .map(
                (x) => `<div class="recent-card ${x.id === st.current ? "is-active" : ""}" data-pack-id="${esc(x.id)}">
                  <button type="button" data-cmd="openPackDetail:${esc(x.id)}" class="row grow" style="background:none;border:0;color:inherit;text-align:left;cursor:pointer;padding:0;font:inherit">
                    ${PackIcon(x, 34)}
                    <div class="grow" style="min-width:0">
                      <div style="font-weight:600;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.name)}</div>
                      <small>${esc(x.mc)} · ${esc(loaderLabel(x.loader))}</small>
                    </div>
                  </button>
                  ${Button({ cmd: `quickPlay:${x.id}`, ico: "Play", variant: "icon", title: "Быстрый запуск" })}
                </div>`,
              )
              .join("")}
          </div>`
        : `<p>Пока нет сборок. Создайте свою или выберите готовую в Каталоге.</p>`
    }`,
    "overview-card stagger-item",
    'style="--i:0"',
  );

  // Колонка 2: Активный профиль
  const profileCard = Card(
    `<div class="split overview-card-head">
      <div class="row" style="gap:7px;flex-wrap:nowrap">${icon("Users", 16)}<h3>Активный профиль</h3></div>
      <span class="tag ${u ? "is-accent" : ""}">${u ? esc(u.kind) : "Не выбран"}</span>
    </div>
    ${
      u
        ? `<div class="row" style="gap:14px">
            ${AvatarHead(u, 44)}
            <div class="grow" style="min-width:0">
              <strong style="font-size:15.5px">${esc(u.name)}</strong><br>
              <small>${
                u.kind === "Microsoft"
                  ? "Официальная учётная запись"
                  : u.kind === "Ely.by"
                    ? "Профиль Ely.by"
                    : "Локальный профиль"
              }</small>
            </div>
          </div>`
        : `<p>Добавьте ник или войдите через Microsoft / Ely.by, чтобы начать игру.</p>`
    }
    <div class="row" style="gap:8px">
      ${st.users.length > 0 ? Button({ cmd: "toggleAccountPopover", label: "Сменить", ico: "ChevronDown" }) : ""}
      ${Button({ cmd: "nav:Users", label: "+ Добавить", ico: "UserPlus", variant: u ? "ghost" : "primary" })}
    </div>`,
    "overview-card stagger-item",
    'style="--i:1"',
  );

  // Колонка 3: Система и скриншоты
  const ramVal = p ? `${p.ram || st.defaultRam || p.recommended} МБ` : st.defaultRam ? `${st.defaultRam} МБ` : "Авто";
  const javaVal = p?.java || st.defaultJava ? "Указана" : "Авто";
  const trayOrRpc = `${st.closeAction === "quit" ? "Выход" : "В трей"} · ${st.discordRpc !== false ? "Discord вкл" : "Discord выкл"}`;
  const lastShot = (st.recentScreenshots || [])[0];
  const sysShotsCard = Card(
    `<div class="split overview-card-head">
      <div class="row" style="gap:7px;flex-wrap:nowrap">${icon("Cpu", 16)}<h3>Система и снимки</h3></div>
      ${Button({ cmd: "nav:Camera", label: "Галерея →", variant: "ghost", extraClass: "overview-head-link" })}
    </div>
    <div class="stack" style="gap:2px">
      <div class="overview-meta-row"><small>Память ОЗУ</small><strong>${esc(ramVal)}</strong></div>
      <div class="overview-meta-row"><small>Java и поведение</small><strong>${esc(javaVal)} · ${esc(trayOrRpc)}</strong></div>
    </div>
    ${
      lastShot
        ? `<button type="button" data-cmd="openOverviewShot:0" class="overview-shot-preview" title="${esc(lastShot.packName)} · ${esc(lastShot.file)}">
            <img src="${esc(lastShot.url)}" alt="${esc(lastShot.file)}">
            <span class="overview-shot-cap">${esc(lastShot.packName)}</span>
          </button>`
        : `<div class="overview-shot-empty">
            ${icon("Camera", 16)}
            <small>Нажмите <strong>F2</strong> в игре, чтобы сохранить скриншот.</small>
          </div>`
    }`,
    "overview-card stagger-item",
    'style="--i:2"',
  );

  return `
    <section class="home-hero">
      ${showCrossfade ? `<img class="home-hero-bg is-prev" src="${esc(store.heroPrevBgUrl)}" alt="">` : ""}
      <img class="home-hero-bg" src="${esc(nextBg)}" alt="">
      ${heroTop}
      <div class="home-hero-bottom">
        <div class="home-hero-identity">
          ${p ? PackIcon(p, 56) : `<span class="pack-badge" style="width:56px;height:56px">${icon("Sparkles", 26)}</span>`}
          <div class="stack" style="gap:6px;min-width:0">
            <h2>${esc(p ? p.name : "Твой мир — твои правила")}</h2>
            ${heroBadges || `<p>Создайте свою сборку, установите готовую из Каталога или перенесите из другого лаунчера.</p>`}
          </div>
        </div>
        <div class="hero-dock">
          ${mainBtn}
          ${isBusyLaunch ? Button({ cmd: "cancelOp", ico: "X", variant: "danger", title: "Отменить", extraClass: "hero-cancel-btn" }) : ""}
          ${packSelector}
          ${
            p
              ? `${Button({ cmd: "edit", label: "Настроить", ico: "SlidersHorizontal" })}
                 <div class="menu-anchor">
                   ${Button({ cmd: "toggleHeroMenu", ico: "MoreHorizontal", variant: "icon", title: "Действия со сборкой" })}
                   <div id="hero-more-menu" class="menu-drop menu-drop-up" hidden>
                     <button type="button" data-cmd="pickPackCover" class="ctx-item">${icon("Camera", 15)}<span>Сменить обложку</span></button>
                     ${p.cover ? `<button type="button" data-cmd="clearPackCover" class="ctx-item">${icon("ImageOff", 15)}<span>Сбросить обложку</span></button>` : ""}
                     <button type="button" data-cmd="open" class="ctx-item">${icon("FolderOpen", 15)}<span>Открыть папку</span></button>
                     <button type="button" data-cmd="createShortcut:${esc(p.id)}" class="ctx-item">${icon("ExternalLink", 15)}<span>Ярлык на рабочий стол</span></button>
                   </div>
                 </div>`
              : ""
          }
        </div>
      </div>
    </section>

    <section class="stack" style="gap:10px">
      <div class="split">
        <h3>Обзор лаунчера</h3>
        ${st.packs.length ? Button({ cmd: "new", label: "+ Новая сборка", variant: "ghost" }) : ""}
      </div>
      <div class="overview-grid">
        ${buildsCard}
        ${profileCard}
        ${sysShotsCard}
      </div>
    </section>
  `;
}
