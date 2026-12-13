import { AvatarHead, Button, Card, Dropdown, esc, fmtDuration } from "../components";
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
    const label = store.state.playing
      ? "Игра запущена"
      : isBusyLaunch
        ? store.lastProgress.text || "Запуск…"
        : "Играть";
    mainBtn = `<button type="button" data-cmd="play" class="ui-btn is-primary play-btn" ${store.state.playing ? "disabled" : ""}>
      ${icon("Play", 16)}
      <span>${esc(label)}</span>
      ${isBusyLaunch && pct > 0 ? `<span class="play-btn-bar" style="width:${pct}%"></span>` : ""}
    </button>`;
  }

  const packSelector =
    st.packs.length > 0
      ? `<div style="min-width:210px;max-width:270px">${Dropdown(
          "hero-choose",
          Object.fromEntries(
            st.packs.map((x) => [x.id, `${x.icon} ${x.name} · ${x.mc}`]),
          ),
          p?.id || "",
          "",
          "Выбор активной сборки",
        )}</div>`
      : Button({
          cmd: "inspectImport",
          label: "Импорт сборки",
          ico: "Download",
        });

  const nextBg = packCoverUrl(p);
  const showCrossfade = !!store.heroPrevBgUrl && store.heroPrevBgUrl !== nextBg;
  const modCount = p?.modCount || 0;

  const heroBadges = p
    ? `<div class="row" style="gap:6px">
        <span class="tag is-accent">${esc(loaderLabel(p.loader))}${p.build ? " " + esc(p.build) : ""}</span>
        <span class="tag">${esc(p.mc)}</span>
        ${p.loader !== "vanilla" ? `<span class="tag">Модов: ${modCount}</span>` : ""}
        <span class="tag">${p.ram || st.defaultRam || p.recommended} МБ RAM</span>
        ${p.playTime ? `<span class="tag">${icon("Clock", 12)} ${fmtDuration(p.playTime)}</span>` : ""}
        ${boundUser ? `<span class="tag is-ok">${icon("Users", 12)} ${esc(boundUser.name)}</span>` : ""}
      </div>`
    : "";

  const recent = [...st.packs]
    .sort((a, b) => {
      if (!!a.favorite !== !!b.favorite) return a.favorite ? -1 : 1;
      return (b.lastPlayed || "").localeCompare(a.lastPlayed || "");
    })
    .slice(0, 3);

  // 1. Карточка обзора: Сборки и быстрый запуск
  const buildsCard = Card(
    `<div class="split">
      <div class="row" style="gap:8px">${icon("Boxes", 16)}<h3>Сборки и запуск</h3></div>
      ${Button({ cmd: st.packs.length ? "nav:Boxes" : "new", label: st.packs.length ? "Все сборки" : "Создать", ico: st.packs.length ? "ArrowRight" : "Plus", variant: "ghost" })}
    </div>
    ${
      recent.length
        ? `<div class="stack" style="gap:8px">
            ${recent
              .map(
                (x) => `<div class="recent-card ${x.id === st.current ? "is-active" : ""}" data-pack-id="${esc(x.id)}">
                  <button type="button" data-cmd="choose:${esc(x.id)}" class="row grow" style="background:none;border:0;color:inherit;text-align:left;cursor:pointer;padding:0;font:inherit">
                    <span class="pack-badge" style="width:34px;height:34px;font-size:17px">${x.icon}</span>
                    <div class="grow" style="min-width:0">
                      <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.name)}</div>
                      <small>${esc(x.mc)} · ${esc(loaderLabel(x.loader))}</small>
                    </div>
                  </button>
                  ${Button({ cmd: `quickPlay:${x.id}`, ico: "Play", variant: "icon", title: "Быстрый запуск" })}
                </div>`,
              )
              .join("")}
          </div>`
        : `<p>Пока нет сборок. Создайте чистую сборку или выберите готовую в Каталоге.</p>`
    }`,
    "overview-card stagger-item",
    'style="--i:0"',
  );

  // 2. Карточка обзора: Активный профиль
  const profileCard = Card(
    `<div class="split">
      <div class="row" style="gap:8px">${icon("Users", 16)}<h3>Активный профиль</h3></div>
      <span class="tag ${u ? "is-accent" : ""}">${u ? esc(u.kind) : "Не выбран"}</span>
    </div>
    ${
      u
        ? `<div class="row" style="gap:14px">
            ${AvatarHead(u.name, 44)}
            <div class="grow" style="min-width:0">
              <strong style="font-size:16px">${esc(u.name)}</strong><br>
              <small>${
                u.kind === "Microsoft"
                  ? "Лицензия Microsoft Java Edition"
                  : u.kind === "Ely.by"
                    ? "Профиль Ely.by (локальная игра)"
                    : "Локальный профиль"
              }</small>
            </div>
          </div>`
        : `<p>Добавьте локальный ник или войдите через Microsoft / Ely.by для запуска игры.</p>`
    }
    <div class="row" style="gap:8px">
      ${st.users.length > 0 ? Button({ cmd: "toggleAccountPopover", label: "Сменить аккаунт", ico: "ChevronDown" }) : ""}
      ${Button({ cmd: "nav:Users", label: "Добавить", ico: "UserPlus", variant: u ? "ghost" : "primary" })}
    </div>`,
    "overview-card stagger-item",
    'style="--i:1"',
  );

  // 3. Карточка обзора: Система и готовность
  const ramVal = p ? `${p.ram || st.defaultRam || p.recommended} МБ` : st.defaultRam ? `${st.defaultRam} МБ` : "Авто";
  const javaVal = p?.java || st.defaultJava ? "Своя Java" : "Авто (Mojang)";
  const closeVal = st.closeAction === "quit" ? "Закрывать" : "В трей";
  const rpcVal =
    st.discordRpc === false
      ? "Выкл"
      : st.discordConfigured
        ? "Готов"
        : "Без App ID";
  const sysCard = Card(
    `<div class="split">
      <div class="row" style="gap:8px">${icon("Cpu", 16)}<h3>Система и готовность</h3></div>
      ${Button({ cmd: "nav:Settings", label: "Настройки", ico: "ArrowRight", variant: "ghost" })}
    </div>
    <div class="stack" style="gap:2px">
      <div class="overview-meta-row"><small>Оперативная память (RAM)</small><strong>${esc(ramVal)}</strong></div>
      <div class="overview-meta-row"><small>Среда Java</small><strong>${esc(javaVal)}</strong></div>
      <div class="overview-meta-row"><small>Кнопка × / После запуска</small><strong>${esc(closeVal)}</strong></div>
      <div class="overview-meta-row"><small>Discord Rich Presence</small><strong>${esc(rpcVal)}</strong></div>
    </div>`,
    "overview-card stagger-item",
    'style="--i:2"',
  );

  // 4. Карточка обзора: Галерея и медиа
  const shots = st.recentScreenshots || [];
  const mediaCard = Card(
    `<div class="split">
      <div class="row" style="gap:8px">${icon("Camera", 16)}<h3>Галерея и медиа</h3></div>
      ${Button({ cmd: "nav:Camera", label: "Скриншоты", ico: "ArrowRight", variant: "ghost" })}
    </div>
    ${
      shots.length
        ? `<div class="mini-shots-row">
            ${shots
              .map(
                (s, idx) =>
                  `<button type="button" data-cmd="openOverviewShot:${idx}" class="mini-shot" title="${esc(s.packName)} · ${esc(s.file)}"><img src="${esc(s.url)}" alt="${esc(s.file)}"></button>`,
              )
              .join("")}
          </div>
          <small>Последние снимки из игры (клавиша F2 в Minecraft).</small>`
        : `<div class="row" style="gap:10px;opacity:0.85">
            <span class="pack-badge" style="width:40px;height:40px">${icon("ImageIcon", 18)}</span>
            <small>Скриншоты появятся здесь автоматически после нажатия <strong>F2</strong> в любой сборке.</small>
          </div>`
    }`,
    "overview-card stagger-item",
    'style="--i:3"',
  );

  return `
    <section class="home-hero">
      ${showCrossfade ? `<img class="home-hero-bg is-prev" src="${esc(store.heroPrevBgUrl)}" alt="">` : ""}
      <img class="home-hero-bg" src="${esc(nextBg)}" alt="">
      <div class="home-hero-body">
        <span class="home-hero-eyebrow">ShdwnCraft · Minecraft Java Edition</span>
        <h2>${esc(p ? p.name : "Твой мир — твои правила")}</h2>
        ${heroBadges}
        ${!p ? `<p>Создайте чистую или модовую сборку, либо импортируйте .mrpack, .zip или .shdwn.</p>` : ""}
        <div class="row" style="margin-top:6px">
          ${mainBtn}
          ${packSelector}
          ${p ? Button({ cmd: "pickPackCover", ico: "Camera", variant: "icon", title: "Сменить обложку сборки" }) : ""}
        </div>
      </div>
    </section>

    <section class="stack" style="gap:12px">
      <div class="split">
        <h3>Обзор лаунчера</h3>
        ${st.packs.length ? Button({ cmd: "new", label: "Новая сборка", ico: "Plus", variant: "ghost" }) : ""}
      </div>
      <div class="overview-grid">
        ${buildsCard}
        ${profileCard}
        ${sysCard}
        ${mediaCard}
      </div>
    </section>
  `;
}
