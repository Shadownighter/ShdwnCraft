import { installedFeature, featureBadge, projectKey } from "../featured";
import { canonical, labels } from "../catalog-sources";
import { remoteImageUrl } from "../description";
import { getCompatibilityReason } from "../../catalog-compatibility";
import { Button, Tabs, esc } from "../components";
import { createCustomSelect } from "../select";
import { packSelect } from "../pack-icons";
import { icon, type IconName } from "../icons";
import { currentPack, loaderLabel, store } from "../store";

const CATEGORIES: { id: string; label: string; ico: IconName; color: string }[] = [
  { id: "", label: "Все", ico: "LayoutGrid", color: "#22d3ee" },
  { id: "horror", label: "Хоррор", ico: "Skull", color: "#ef4444" },
  { id: "combat", label: "PvP", ico: "Swords", color: "#f97316" },
  { id: "technology", label: "Технологии", ico: "Cog", color: "#60a5fa" },
  { id: "magic", label: "Магия", ico: "Sparkles", color: "#a855f7" },
  { id: "survival", label: "Выживание", ico: "Flame", color: "#4ade80" },
  { id: "adventure", label: "Приключения", ico: "MapIcon", color: "#f59e0b" },
  { id: "rpg", label: "RPG", ico: "Crown", color: "#c084fc" },
  { id: "optimization", label: "Оптимизация FPS", ico: "Zap", color: "#38bdf8" },
  { id: "worldgen", label: "Исследование", ico: "Compass", color: "#10b981" },
];

function monogram(name: unknown): string {
  const words = String(name || "SC")
    .replace(/[^A-Za-zА-Яа-я0-9 ]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return (words[0]?.slice(0, 2) || "SC").toUpperCase();
}

export function renderCatalogHero(loading: boolean, paused = false, category = "", hidden = false): string {
  const feat = store.featured[store.featuredIndex];
  const restore = hidden && !loading ? '<button class="feat-restore" data-cmd="featRestore">Вернуть скрытые сборки</button>' : "";
  let heroHtml = "";
  if (feat) {
    const pack = installedFeature(feat,store.state.packs);
    const favorite = store.state.favoriteProjects?.some(k => canonical(k) === projectKey(feat));
    const badge = featureBadge(feat,CATEGORIES.find(c=>category && c.id===category)?.label || "");
    const updated = Date.parse(feat.updated);
    const count = new Intl.NumberFormat("ru", {notation:"compact",maximumFractionDigits:1}).format(feat.count || 0);
    const many = store.featured.length > 1;
    const pauseLabel = paused ? "Продолжить автосмену" : "Приостановить автосмену";
    const cover = remoteImageUrl(feat.gallery) || remoteImageUrl(feat.image);
    const isBlur = !feat.gallery && !!feat.image;
    const mcVer = feat.latestVersion || "";
    const lds = (feat.loaders || []).map(loaderLabel).slice(0, 2).join(" · ");
    heroHtml = `<section class="cat-hero" aria-label="Витрина сборок">
      <div class="feat-tools">${restore}
        <button class="proj-heart ${favorite ? "is-fav" : ""}" data-cmd="favProj:${esc(feat.source)}:${esc(feat.key)}" aria-pressed="${!!favorite}" aria-label="Избранное" title="${favorite ? "Убрать из избранного" : "В избранное"}">${icon("Heart",16)}</button>
        <button data-cmd="featHide" title="Скрыть эту рекомендацию" aria-label="Скрыть эту рекомендацию">${icon("EyeOff",16)}</button>
        ${many ? `<button data-cmd="featPause" aria-pressed="${paused}" title="${pauseLabel}" aria-label="${pauseLabel}">${icon(paused ? "Play" : "Pause",16)}</button>` : ""}
      </div>
      ${cover ? `<img referrerpolicy="no-referrer" class="cat-hero-bg ${isBlur ? "is-blur" : ""}" src="${esc(cover)}" alt="">` : ""}
      <div class="cat-hero-inner">
        <div class="cat-hero-info">
          <div class="row" style="gap:6px">
            <span class="tag is-accent">${esc(badge)}</span>${labels(feat)}
            ${mcVer ? `<span class="tag">${esc(mcVer)}</span>` : ""}
            ${lds ? `<span class="tag">${esc(lds)}</span>` : ""}
          </div>
          <h2 title="${esc(feat.name)}">${esc(feat.name)}</h2>
          <p class="cut-2">${esc(feat.descRu || feat.desc)}</p>
          <small class="feat-stats">${icon("Download",13)} ${count}${Number.isFinite(updated) ? " · Обновлено " + new Date(updated).toLocaleDateString("ru-RU") : ""}</small>
          <div class="row" style="margin-top:6px">
            ${Button({ cmd: `featInfo:${store.featuredIndex}`, label: "Подробнее", ico: "Info" })}
            ${pack ? Button({cmd: `quickPlay:${pack.id}`, label:"Играть", ico:"Play", variant:"primary"}) : Button({ cmd: `featInstall:${store.featuredIndex}`, label: "Установить", ico: "Download", variant: "primary" })}
          </div>
        </div>
        <div class="cat-hero-thumbs">
          ${many ? `<button class="feat-arrow" data-cmd="featStep:-1" aria-label="Предыдущая сборка">${icon("ChevronLeft",16)}</button>` : ""}
          ${store.featured
            .slice(0, 8)
            .map((item, idx) => {
              const src =
                remoteImageUrl(item.image) || remoteImageUrl(item.gallery);
              return `<button type="button" data-cmd="featPick:${idx}" aria-label="${esc(item.name)}" aria-current="${idx === store.featuredIndex}" class="cat-thumb-btn ${idx === store.featuredIndex ? "is-active" : ""}" title="${esc(item.name)}">
                <span class="cat-thumb-fallback">${esc(monogram(item.name))}</span>
                ${src ? `<img referrerpolicy="no-referrer" class="fallback-img" src="${esc(src)}" alt="">` : ""}
              </button>`;
            })
            .join("")}
          ${many ? `<button class="feat-arrow" data-cmd="featStep:1" aria-label="Следующая сборка">${icon("ChevronRight",16)}</button>` : ""}
        </div>
      </div>
      ${many ? '<div class="feat-clock"></div>' : ""}
    </section>`;
  }

  return heroHtml || restore || (loading ? '<div class="cat-hero catalog-skeleton" aria-label="Загружаем подборку"></div>' : "");
}

export function renderCatalog(): string {
  const st = store.state;
  const f = store.filter;
  const p = currentPack();
  const favSet = new Set(st.favoriteProjects || []);

  // 2 аккуратных ряда категорий с цветными иконками
  const catGrid = `<div class="cat-grid" id="catalog-categories">
    ${CATEGORIES.map(
      (
        c,
      ) => `<button type="button" data-cmd="cat:${esc(c.id)}" class="cat-pill ${f.category === c.id ? "is-active" : ""}" style="--cat-c:${c.color}">
        <span class="cat-pill-ico">${icon(c.ico, 20)}</span>
        <span class="cat-pill-label">${esc(c.label)}</span>
      </button>`,
    ).join("")}
  </div>`;

  // Единая панель поиска, фильтров и типов контента
  const filterRow = `<div class="ui-card spotlight stack" id="catalog-controls" style="padding:12px 14px">
    <div class="catalog-filter-top">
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
      <div class="catalog-filter-options">
        ${
          st.packs.length
            ? `<div class="row" id="catalog-compat" ${f.type === "modpack" ? "hidden" : ""}><label class="row" style="gap:6px;cursor:pointer" title="Показывать только файлы для выбранной сборки (${esc(p?.mc || "")})">
                <input type="checkbox" id="compat-only-toggle" class="ui-switch" ${f.compatibleOnly ? "checked" : ""}>
                <small>Только под мою сборку</small>
              </label>
              <div class="catalog-target">${packSelect("choose", p?.id || "")}</div></div>`
            : ""
        }
        <button type="button" class="ui-btn catalog-favorites ${f.favoritesOnly ? "is-active" : ""}"
          data-cmd="toggleFavFilter" aria-pressed="${f.favoritesOnly}">
          ${icon("Heart", 16)}<span data-favorite-label>Избранное${favSet.size ? " (" + favSet.size + ")" : ""}</span>
        </button>
      </div>
    </div>
    <div class="catalog-search-row">
      <input id="query" class="ui-input grow" placeholder="Поиск по названию, словам или ID CurseForge…" value="${esc(f.query)}">
      <div class="catalog-sort">${createCustomSelect(
        "sort",
        "Сортировка",
        {
          downloads: "По загрузкам",
          relevance: "Релевантность",
          updated: "Обновлённые",
          newest: "Новые",
        },
        f.sort,
        { showLabel: false },
      )}</div>
      <div class="catalog-source">${createCustomSelect(
        "source",
        "Источник",
        { all: "Все источники", mr: "Modrinth", cf: "CurseForge" },
        f.source,
        { showLabel: false },
      )}</div>
      ${Button({ cmd: "search", label: "Найти", ico: "Search", variant: "primary" })}
    </div>
  </div>`;

  return `<div id="catalog-hero"></div>${catGrid}${filterRow}<div id="catalog-grid"></div><div id="catalog-dock">${renderCatalogDock()}</div>`;
}

export function renderCatalogResults(loading: boolean, error: string): string {
  const f = store.filter;
  const p = currentPack();
  const installed = new Set((store.state.catalogInstalled || []).map(canonical));
  const favSet = new Set((store.state.favoriteProjects || []).map(canonical));
  if (loading) {
    const card = `<div class="catalog-card-skeleton catalog-skeleton" aria-hidden="true">
      <div class="catalog-skeleton-cover"></div>
      <div class="catalog-skeleton-copy"><i></i><i></i><span><b></b><b></b></span></div>
    </div>`;
    return `<div class="catalog-cards" aria-label="Загружаем результаты">${card.repeat(12)}</div>`;
  }
  if (error) return `<div class="empty">${esc(error)}</div>`;
  const vanillaMods = f.type === "mod" && f.compatibleOnly && p?.loader === "vanilla";
  const visible = vanillaMods ? [] : f.favoritesOnly
    ? store.results.filter((x) =>
        favSet.has(canonical(`${x.source || f.source}:${x.key}`)),
      )
    : store.results;

  const cardsHtml = vanillaMods
    ? `<p class="compatibility-reason">${esc(getCompatibilityReason({ type: "mod" }, p).text)}</p>`
    : visible.length
    ? `<div class="catalog-cards">
        ${visible
          .map((x, vi) => {
            const idx = store.results.indexOf(x);
            const src = x.source || f.source;
            const present = installed.has(canonical(src+":"+x.key));
            const isFav = favSet.has(canonical(`${src}:${x.key}`));
            const cover = remoteImageUrl(x.gallery) || remoteImageUrl(x.image);
            const badgeLoaders = (x.loaders || []).slice(0, 2).map(loaderLabel);
            const iconSrc = remoteImageUrl(x.image);
            const selectable = f.type !== "modpack";
            return `<article class="proj-card spotlight" style="--i:${vi}"
              ${selectable ? `data-project="${idx}" data-project-key="${esc(src + ":" + x.key)}"` : ""}>
              <div class="proj-cover ${x.gallery ? "" : "proj-cover-clean"}">
                ${cover ? `<img referrerpolicy="no-referrer" loading="lazy" src="${esc(cover)}" alt="">` : esc(monogram(x.name))}
                ${selectable ? `<button type="button" class="project-select" aria-label="Выбрать ${esc(x.name)}" aria-pressed="false">
                  ${icon("Check", 17)}
                </button>` : ""}
                <button type="button" data-cmd="favProj:${src}:${esc(x.key)}" class="proj-heart ${isFav ? "is-fav" : ""}" aria-pressed="${isFav}" title="${isFav ? "Убрать из избранного" : "В избранное"}">${icon("Heart", 15)}</button>
                <div class="proj-badges">
                  ${badgeLoaders.map((l: string) => `<span>${esc(l)}</span>`).join("")}
                  ${x.latestVersion ? `<span>${esc(x.latestVersion)}</span>` : ""}
                </div>
              </div>
              <div class="proj-body">
                <div class="row" style="gap:10px;flex-wrap:nowrap">
                  <span class="proj-icon" style="position:relative;display:grid;place-items:center;overflow:hidden">
                    <small style="font-weight:700;color:var(--a)">${esc(monogram(x.name))}</small>
                    ${iconSrc ? `<img referrerpolicy="no-referrer" loading="lazy" class="fallback-img" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover" src="${esc(iconSrc)}" alt="">` : ""}
                  </span>
                  <div class="grow" style="min-width:0">
                    <h3 style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.name)}</h3>
                    ${x.author ? `<small>от ${esc(x.author)}</small>` : ""}
                  </div>
                </div>
                <div class="provider-line">${labels(x)}</div>
                <p class="cut-2 grow">${esc(x.desc)}</p>
                <div class="split">
                  <small>↓ ${Intl.NumberFormat("ru", { notation: "compact" }).format(x.count || 0)}</small>
                  <div class="row" style="gap:6px">
                    ${Button({ cmd: `projInfo:${idx}`, label: "Подробнее" })}
                    ${Button({ cmd: `enqueue:${idx}`, label: present ? "Установлено" : "Установить", disabled:present, ico: present?"Check":"Download", variant: "primary" })}
                  </div>
                </div>
              </div>
            </article>`;
          })
          .join("")}
      </div>`
    : `<div class="empty">${store.searched ? "Ничего не найдено по выбранным фильтрам." : "Загружаем каталог…"}</div>`;

  const pager =
    store.searched && (visible.length || f.page || store.catalogMore)
      ? `<div class="split">
          ${f.page > 0 ? Button({ cmd: "prev", label: "Назад" }) : "<span></span>"}
          <small>Страница ${f.page + 1}</small>
          ${store.catalogMore ? Button({ cmd: "next", label: "Дальше", ico: "ChevronRight" }) : "<span></span>"}
        </div>`
      : "";

  return (store.catalogNotice ? `<small class="compatibility-reason">${esc(store.catalogNotice)}</small>` : "") + cardsHtml + pager;
}

export function catalogPauseButton() {
  return `<button type="button" class="ui-btn dl-pause-btn" data-cmd="catalogPause"
    title="Пауза" aria-label="Пауза" aria-pressed="false" hidden>
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path class="pause-symbol" d="M3 2h3.5v12H3zm6.5 0H13v12H9.5z"/>
      <path class="resume-symbol" d="M4 1.5 14 8 4 14.5z"/>
    </svg>
  </button>`;
}

function renderCatalogDock() {
  return `<div id="catalog-batch-dock" class="row" hidden inert>
    <strong data-selected-count aria-live="polite"></strong>
    ${Button({cmd:"batchOpen",label:"Открыть список"})}
    ${Button({cmd:"batchInstall",variant:"primary",label:"Установить все"})}
    ${Button({cmd:"batchClear",variant:"icon",ico:"X",title:"Сбросить выделение"})}
  </div>`;
}
