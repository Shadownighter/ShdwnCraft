import { Button, Dropdown, Tabs, esc } from "../components";
import { icon, type IconName } from "../icons";
import { currentPack, loaderLabel, store } from "../store";

const CATEGORIES: {
  id: string;
  label: string;
  ico: IconName;
  color: string;
}[] = [
  { id: "", label: "Все", ico: "Globe", color: "#5eead4" },
  { id: "horror", label: "Хоррор", ico: "Skull", color: "#f87171" },
  { id: "combat", label: "PvP", ico: "Swords", color: "#fb923c" },
  { id: "technology", label: "Технологии", ico: "Cpu", color: "#60a5fa" },
  { id: "magic", label: "Магия", ico: "Sparkles", color: "#c084fc" },
  { id: "survival", label: "Выживание", ico: "Trees", color: "#4ade80" },
  { id: "adventure", label: "Приключения", ico: "MapIcon", color: "#fbbf24" },
  { id: "rpg", label: "RPG", ico: "Shield", color: "#f472b6" },
  { id: "optimization", label: "Оптимизация FPS", ico: "Zap", color: "#38bdf8" },
  { id: "worldgen", label: "Исследование", ico: "Compass", color: "#a3e635" },
];

function safeThumbSrc(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const v = raw.trim();
  return /^https:\/\/.+/i.test(v) ? v : "";
}

function monogram(name: unknown): string {
  const words = String(name || "SC")
    .replace(/[^A-Za-zА-Яа-я0-9 ]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return (words[0]?.slice(0, 2) || "SC").toUpperCase();
}

export function renderCatalog(): string {
  const st = store.state;
  const p = currentPack();
  const f = store.filter;
  const favSet = new Set(st.favoriteProjects || []);

  // Hero-витрина популярной сборки (сверху)
  const feat = store.featured[store.featuredIndex] || store.featured[0];
  let heroHtml = "";
  if (feat) {
    const cover = feat.gallery || feat.image || "";
    const isBlur = !feat.gallery && !!feat.image;
    const mcVer = feat.latestVersion || "";
    const lds = (feat.loaders || []).map(loaderLabel).slice(0, 2).join(" · ");
    heroHtml = `<section class="cat-hero">
      ${cover ? `<img class="cat-hero-bg ${isBlur ? "is-blur" : ""}" src="${esc(cover)}" alt="">` : ""}
      <div class="cat-hero-inner">
        <div class="cat-hero-info">
          <div class="row" style="gap:6px">
            <span class="tag is-accent">Популярная сборка</span>
            ${mcVer ? `<span class="tag">${esc(mcVer)}</span>` : ""}
            ${lds ? `<span class="tag">${esc(lds)}</span>` : ""}
          </div>
          <h2>${esc(feat.name)}</h2>
          <p class="cut-2">${esc(feat.desc)}</p>
          <div class="row" style="margin-top:6px">
            ${Button({ cmd: `featInfo:${store.featuredIndex}`, label: "Подробнее", ico: "Info" })}
            ${Button({ cmd: `featInstall:${store.featuredIndex}`, label: "Установить", ico: "Download", variant: "primary" })}
          </div>
        </div>
        <div class="cat-hero-thumbs">
          ${store.featured
            .slice(0, 8)
            .map((item, idx) => {
              const src = safeThumbSrc(item.image) || safeThumbSrc(item.gallery);
              return `<button type="button" data-cmd="featPick:${idx}" class="cat-thumb-btn ${idx === store.featuredIndex ? "is-active" : ""}" title="${esc(item.name)}">
                <span class="cat-thumb-fallback">${esc(monogram(item.name))}</span>
                ${src ? `<img class="fallback-img" src="${esc(src)}" alt="">` : ""}
              </button>`;
            })
            .join("")}
        </div>
      </div>
    </section>`;
  }

  // 2 аккуратных ряда категорий с цветными иконками
  const catGrid = `<div class="cat-grid">
    ${CATEGORIES.map(
      (c) => `<button type="button" data-cmd="cat:${esc(c.id)}" class="cat-pill ${f.category === c.id ? "is-active" : ""}">
        <span class="cat-pill-ico" style="background:${c.color}22;color:${c.color}">${icon(c.ico, 14)}</span>
        <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.label)}</span>
      </button>`,
    ).join("")}
  </div>`;

  // Единая панель поиска, фильтров и типов контента
  const filterRow = `<div class="ui-card spotlight stack" style="padding:12px 14px">
    <div class="split">
      ${Tabs(
        [
          { id: "modpack", label: "Сборки" },
          { id: "mod", label: "Моды" },
          { id: "resourcepack", label: "Ресурспаки" },
          { id: "shader", label: "Шейдеры" },
        ],
        f.type,
        "type",
      )}
      <div class="row" style="gap:8px">
        ${
          f.type !== "modpack" && st.packs.length
            ? `<label class="row" style="gap:6px;cursor:pointer" title="Показывать только файлы для выбранной сборки (${esc(p?.mc || "")})">
                <input type="checkbox" id="compat-only-toggle" class="ui-switch" ${f.compatibleOnly ? "checked" : ""}>
                <small>Только под мою сборку</small>
              </label>
              <div style="min-width:170px">${Dropdown(
                "choose",
                Object.fromEntries(
                  st.packs.map((x) => [x.id, `${x.name} · ${x.mc}`]),
                ),
                p?.id || "",
                "",
                "Целевая сборка",
              )}</div>`
            : ""
        }
        ${Button({
          cmd: "toggleFavFilter",
          label: `Избранное${favSet.size ? " (" + favSet.size + ")" : ""}`,
          ico: "Heart",
          active: f.favoritesOnly,
        })}
      </div>
    </div>
    <div class="row" style="gap:8px">
      <input id="query" class="ui-input grow" placeholder="Поиск по названию или ключевым словам…" value="${esc(f.query)}">
      <div style="width:155px">${Dropdown(
        "sort",
        {
          downloads: "По загрузкам",
          relevance: "Релевантность",
          updated: "Обновлённые",
          newest: "Новые",
        },
        f.sort,
        "",
        "Сортировка",
      )}</div>
      <div style="width:138px">${Dropdown(
        "source",
        { mr: "Modrinth", cf: "CurseForge" },
        f.source,
        "",
        "Источник",
      )}</div>
      ${Button({ cmd: "search", label: "Найти", ico: "Search", variant: "primary" })}
    </div>
  </div>`;

  const visible = f.favoritesOnly
    ? store.results.filter((x) => favSet.has(`${x.source || f.source}:${x.key}`))
    : store.results;

  const cardsHtml = visible.length
    ? `<div class="catalog-cards">
        ${visible
          .map((x, vi) => {
            const idx = store.results.indexOf(x);
            const src = x.source || f.source;
            const isFav = favSet.has(`${src}:${x.key}`);
            const cover = x.gallery || x.image || "";
            const isBlur = !x.gallery && !!x.image;
            const badgeLoaders = (x.loaders || []).slice(0, 2).map(loaderLabel);
            const iconSrc = safeThumbSrc(x.image);
            return `<article class="proj-card spotlight stagger-item" style="--i:${vi}">
              <div class="proj-cover">
                ${cover ? `<img loading="lazy" class="${isBlur ? "is-blur" : ""}" src="${esc(cover)}" alt="">` : ""}
                <button type="button" data-cmd="favProj:${src}:${esc(x.key)}" class="proj-heart ${isFav ? "is-fav" : ""}" title="В избранное">${icon("Heart", 15)}</button>
                <div class="proj-badges">
                  ${badgeLoaders.map((l: string) => `<span>${esc(l)}</span>`).join("")}
                  ${x.latestVersion ? `<span>${esc(x.latestVersion)}</span>` : ""}
                </div>
              </div>
              <div class="proj-body">
                <div class="row" style="gap:10px;flex-wrap:nowrap">
                  <span class="proj-icon" style="position:relative;display:grid;place-items:center;overflow:hidden">
                    <small style="font-weight:700;color:var(--a)">${esc(monogram(x.name))}</small>
                    ${iconSrc ? `<img loading="lazy" class="fallback-img" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover" src="${esc(iconSrc)}" alt="">` : ""}
                  </span>
                  <div class="grow" style="min-width:0">
                    <h3 style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.name)}</h3>
                    ${x.author ? `<small>от ${esc(x.author)}</small>` : ""}
                  </div>
                </div>
                <p class="cut-2 grow">${esc(x.desc)}</p>
                <div class="split">
                  <small>↓ ${Intl.NumberFormat("ru", { notation: "compact" }).format(x.count || 0)}</small>
                  <div class="row" style="gap:6px">
                    ${Button({ cmd: `projInfo:${idx}`, label: "Подробнее" })}
                    ${Button({ cmd: `enqueue:${idx}`, label: "Установить", ico: "Download", variant: "primary" })}
                  </div>
                </div>
              </div>
            </article>`;
          })
          .join("")}
      </div>`
    : `<div class="empty">${store.searched ? "Ничего не найдено по выбранным фильтрам." : "Загружаем каталог…"}</div>`;

  const pager =
    store.searched && visible.length
      ? `<div class="split">
          ${f.page > 0 ? Button({ cmd: "prev", label: "Назад" }) : "<span></span>"}
          <small>Страница ${f.page + 1}</small>
          ${store.results.length === 18 ? Button({ cmd: "next", label: "Дальше", ico: "ChevronRight" }) : "<span></span>"}
        </div>`
      : "";

  return `${heroHtml}${catGrid}${filterRow}${cardsHtml}${pager}`;
}
