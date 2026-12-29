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
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let raf = 0;
  let lastX = 0;
  let lastY = 0;

  document.addEventListener(
    "pointermove",
    (e) => {
      if (document.body.matches(".low-spec,.still,.hidden-window,.game-active") ||
          reduced.matches) return;
      lastX = e.clientX;
      lastY = e.clientY;
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const cards = document.querySelectorAll<HTMLElement>('.spotlight, .play-btn[data-cmd="play"]:enabled');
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

const glowCache = new Map<string, string>();
let glowSeq = 0;
let lastGlowSource = "";
let lastFallback = "";

/**
 * Извлекает наиболее выраженный акцентный цвет изображения через offscreen canvas (24×24).
 */
export async function extractDominantColor(imageUrl: string): Promise<string | null> {
  if (!imageUrl || imageUrl === "./hero.jpg") return null;
  const cached = glowCache.get(imageUrl);
  if (cached) return cached;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const cv = document.createElement("canvas");
        cv.width = 24;
        cv.height = 24;
        const ctx = cv.getContext("2d");
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let bestR = 0,
          bestG = 0,
          bestB = 0,
          bestScore = 0;
        let avgR = 0,
          avgG = 0,
          avgB = 0,
          count = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 90) continue;
          const r = data[i],
            g = data[i + 1],
            b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max ? (max - min) / max : 0;
          const lum = (max + min) / 510;
          avgR += r;
          avgG += g;
          avgB += b;
          count++;
          if (lum < 0.14 || lum > 0.9) continue;
          const score = sat * 2.4 + (1 - Math.abs(lum - 0.55));
          if (score > bestScore) {
            bestScore = score;
            bestR = r;
            bestG = g;
            bestB = b;
          }
        }
        if (bestScore <= 0 && count > 0) {
          bestR = Math.round(avgR / count);
          bestG = Math.round(avgG / count);
          bestB = Math.round(avgB / count);
        }
        if (!bestR && !bestG && !bestB) return resolve(null);
        // Поднимаем минимальную яркость для гармоничного тёмного UI-свечения
        const boost = Math.max(1, 145 / Math.max(1, bestR, bestG, bestB));
        const r = Math.min(255, Math.round(bestR * Math.min(boost, 1.45)));
        const g = Math.min(255, Math.round(bestG * Math.min(boost, 1.45)));
        const b = Math.min(255, Math.round(bestB * Math.min(boost, 1.45)));
        const hex = `#${[r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
        if (glowCache.size >= 64) glowCache.delete(glowCache.keys().next().value!);
        glowCache.set(imageUrl, hex);
        resolve(hex);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}

/**
 * Плавно применяет адаптивное свечение под обложку/иконку сборки или сбрасывает на цвет темы.
 */
export function applyAdaptiveGlow(
  imageUrl: string | null | undefined,
  fallbackHex: string,
  enabled: boolean,
): void {
  const root = document.documentElement;
  const source = enabled && imageUrl && imageUrl !== "./hero.jpg" ? imageUrl : "";
  if (source === lastGlowSource && lastFallback === fallbackHex) return;
  lastGlowSource = source;
  lastFallback = fallbackHex;
  const seq = ++glowSeq;
  const notifyTray = (hex: string) => {
    try {
      (window as any).shd?.setTrayGlow?.(hex);
    } catch {
      // ignore tray ipc unavailable
    }
  };
  if (!source) {
    root.style.removeProperty("--glow-a");
    notifyTray(fallbackHex);
    return;
  }
  void extractDominantColor(source).then((hex) => {
    if (seq !== glowSeq) return;
    if (hex) root.style.setProperty("--glow-a", hex);
    else root.style.removeProperty("--glow-a");
    notifyTray(hex || fallbackHex);
  });
}
