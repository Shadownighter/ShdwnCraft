import { Button, Dropdown, esc, fmtDuration } from "../components";
import { icon } from "../icons";
import { currentPack, currentUser, loaderLabel, store } from "../store";

export function renderHome(): string {
  const p = currentPack();
  const u = currentUser();
  const st = store.state;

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
  } else if (!u) {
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

  const recent = [...st.packs]
    .sort((a, b) => {
      if (!!a.favorite !== !!b.favorite) return a.favorite ? -1 : 1;
      return (b.lastPlayed || "").localeCompare(a.lastPlayed || "");
    })
    .slice(0, 4);

  return `
    <section class="home-hero">
      <img class="home-hero-bg" src="./hero.jpg" alt="" />
      <div class="home-hero-body">
        <span class="home-hero-eyebrow">ShdwnCraft · Minecraft Java Edition</span>
        <h2>${esc(p ? p.name : "Твой мир — твои правила")}</h2>
        <p>${
          p
            ? `${esc(p.mc)} · ${esc(loaderLabel(p.loader))}${p.build ? " " + esc(p.build) : ""} · ${p.ram || st.defaultRam || p.recommended} МБ RAM${p.playTime ? " · " + fmtDuration(p.playTime) : ""}`
            : "Создайте чистую или модовую сборку, либо импортируйте .mrpack, .zip или .shdwn."
        }</p>
        <div class="row" style="margin-top:6px">
          ${mainBtn}
          ${packSelector}
        </div>
      </div>
    </section>

    ${
      recent.length
        ? `<section class="stack">
            <div class="split">
              <h3>Недавние сборки</h3>
              ${Button({ cmd: "new", label: "Новая сборка", ico: "Plus", variant: "ghost" })}
            </div>
            <div class="recent-row">
              ${recent
                .map(
                  (x) => `<div class="recent-card ${x.id === st.current ? "is-active" : ""}" data-pack-id="${esc(x.id)}">
                    <button type="button" data-cmd="choose:${esc(x.id)}" class="row grow" style="background:none;border:0;color:inherit;text-align:left;cursor:pointer;padding:0;font:inherit">
                      <span class="pack-badge">${x.icon}</span>
                      <div class="grow" style="min-width:0">
                        <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.name)}</div>
                        <small>${esc(x.mc)} · ${esc(loaderLabel(x.loader))}</small>
                      </div>
                    </button>
                    ${Button({ cmd: `quickPlay:${x.id}`, ico: "Play", variant: "icon", title: "Быстрый запуск" })}
                  </div>`,
                )
                .join("")}
            </div>
          </section>`
        : ""
    }
  `;
}
