/**
 * Система плавных анимаций, скользящих индикаторов (Sliding Pill),
 * подсветки за курсором (Cursor Spotlight) и crossfade для Hero.
 */

let spotlightWired = false;
const tabPrevRects = new Map<string, { left: number; width: number }>();

/**
 * Подсветка границ и поверхности карточек `.spotlight` за курсором.
 * Автоматически пропускает работу в режиме слабых ПК (`body.low-spec`).
 */
export function initCursorSpotlight(): void {
  if (spotlightWired) return;
  spotlightWired = true;
  let raf = 0;
  let lastX = 0;
  let lastY = 0;

  document.addEventListener(
    "pointermove",
    (e) => {
      if (document.body.classList.contains("low-spec")) return;
      lastX = e.clientX;
      lastY = e.clientY;
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const cards = document.querySelectorAll<HTMLElement>(".spotlight");
        for (const card of cards) {
          const r = card.getBoundingClientRect();
          if (
            lastX >= r.left - 120 &&
            lastX <= r.right + 120 &&
            lastY >= r.top - 120 &&
            lastY <= r.bottom + 120
          ) {
            card.style.setProperty("--mx", `${Math.round(lastX - r.left)}px`);
            card.style.setProperty("--my", `${Math.round(lastY - r.top)}px`);
          }
        }
      });
    },
    { passive: true },
  );
}

/**
 * Плавно перемещает скользящий индикатор активного пункта сайдбара.
 */
export function syncSidebarPill(sidebarEl: HTMLElement): void {
  const pill = sidebarEl.querySelector<HTMLElement>(".nav-pill");
  const active = sidebarEl.querySelector<HTMLElement>(".nav-item.is-active");
  if (!pill || !active) {
    if (pill) pill.style.opacity = "0";
    return;
  }
  const top = active.offsetTop;
  const h = active.offsetHeight;
  pill.style.opacity = "1";
  pill.style.height = `${h}px`;
  pill.style.transform = `translate3d(0, ${top}px, 0)`;
}

/**
 * Анимирует скользящую подложку `.tab-pill` во всех контейнерах вкладок `.ui-tabs`.
 */
export function syncTabPills(rootEl: HTMLElement): void {
  const groups = rootEl.querySelectorAll<HTMLElement>(".ui-tabs[data-tab-group]");
  for (const group of groups) {
    const key = group.dataset.tabGroup || "";
    const pill = group.querySelector<HTMLElement>(".tab-pill");
    const active = group.querySelector<HTMLElement>(".ui-tab.is-active");
    if (!pill || !active) continue;

    const targetLeft = active.offsetLeft;
    const targetWidth = active.offsetWidth;
    const prev = tabPrevRects.get(key);
    const still = document.body.classList.contains("still");

    if (prev && !still && (prev.left !== targetLeft || prev.width !== targetWidth)) {
      pill.style.transition = "none";
      pill.style.width = `${prev.width}px`;
      pill.style.transform = `translate3d(${prev.left}px, 0, 0)`;
      pill.getBoundingClientRect();
      pill.style.transition = "";
      window.requestAnimationFrame(() => {
        pill.style.width = `${targetWidth}px`;
        pill.style.transform = `translate3d(${targetLeft}px, 0, 0)`;
      });
    } else {
      pill.style.transition = "none";
      pill.style.width = `${targetWidth}px`;
      pill.style.transform = `translate3d(${targetLeft}px, 0, 0)`;
      window.requestAnimationFrame(() => {
        pill.style.transition = "";
      });
    }

    tabPrevRects.set(key, { left: targetLeft, width: targetWidth });
  }
}
