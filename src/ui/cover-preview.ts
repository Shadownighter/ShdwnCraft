import { currentPack,store,type ScreenshotEntry } from "./store";
import { renderHome } from "./pages/home";
import { esc } from "./components";
import { animateScene, mayAnimate } from "./scenes";

export function coverBinding(shot: ScreenshotEntry) {
  const id = currentPack()?.id || shot.packId;
  return `data-cover-target="${esc(id)}" data-cover-source="${esc(shot.packId)}" data-cover-file="${esc(shot.file)}"`;
}

export function matchesCover(button: HTMLElement, shot:ScreenshotEntry) {
  const d = button.dataset;
  return d.coverSource === shot.packId && d.coverFile === shot.file &&
    d.coverTarget === (currentPack()?.id || shot.packId) && store.state.packs.some(p=>p.id === d.coverTarget);
}

// Координаты object-fit:cover внутри показанного целиком снимка (object-fit:contain).
export function coverRect(iw:number,ih:number,w:number,h:number,bw:number,bh:number,px:number,py:number) {
  const fit = Math.min(w/iw,h/ih);
  const ratio = fit/Math.max(bw/iw,bh/ih);
  const width = bw*ratio, height = bh*ratio;
  return {width,height,left:(w-iw*fit)/2+(iw*fit-width)*px, top:(h-ih*fit)/2+(ih*fit-height)*py};
}

function measure(content:HTMLElement) {
  let art = content.querySelector<HTMLElement>(".home-hero-bg:not(.is-prev)");
  let probe: HTMLElement | undefined;
  if (!art) {
    // Главная размонтирована. Измеряем её сетку без загрузки картинок и подключения обработчиков.
    const template = document.createElement("template");
    template.innerHTML = renderHome();
    for (const node of template.content.querySelectorAll("[src],[id]")) {
      node.removeAttribute("src");
      node.removeAttribute("id");
    }
    probe = document.createElement("div");
    probe.inert = true;
    probe.className = "cover-probe";
    probe.style.width = content.offsetWidth+"px";
    probe.style.height = content.offsetHeight+"px";
    const page = document.createElement("div");
    page.className = "page-enter";
    page.dataset.page = "House";
    page.append(template.content);
    probe.append(page);
    document.body.append(probe);
    art = page.querySelector(".home-hero-bg:not(.is-prev)");
  }
  try {
    if (!art) return;
    const [x,y] = getComputedStyle(art).objectPosition.split(" ").map(v=>parseFloat(v)/100);
    const {width,height} = art.getBoundingClientRect();
    if (width && height) return {width,height,x,y};
  } finally { probe?.remove(); }
}

export function initCoverPreview(content:HTMLElement) {
  const selector = "[data-cover-target]";
  let stop: (()=>void) | undefined;
  let cached: ReturnType<typeof measure>;
  let lastSize = "";
  function begin(button:HTMLElement) {
    stop?.();
    const target = store.state.packs.find(p=>p.id === button.dataset.coverTarget);
    const host = (button.closest(".shot-card")?.querySelector(".shot-thumb") ||
      button.closest("#lightbox-layer")?.querySelector(".lightbox-stage")) as HTMLElement | null;
    const img = host?.querySelector("img");
    if (!target || !host || !img) return;
    host.querySelector(".cover-preview.leaving")?.remove();
    const thumbnail = host.classList.contains("shot-thumb");
    // Меняем масштаб того же изображения, в том числе для вертикальных скриншотов.
    const cropScale = () => {
      const ratio = (img.naturalWidth * img.clientHeight) / (img.naturalHeight * img.clientWidth);
      return Math.max(ratio, 1/ratio);
    };
    const transform = thumbnail ? getComputedStyle(img).transform : "none";
    const zoom = thumbnail && img.naturalWidth && img.clientWidth && img.clientHeight && mayAnimate()
      ? (transform === "none" ? 1 : new DOMMatrix(transform).a) * cropScale() : 1;
    const frame = document.createElement("span");
    frame.className = "cover-frame";
    const name = document.createElement("span");
    name.className = "cover-caption";
    name.textContent = "Обложка · "+target.name;
    const overlay = document.createElement("span");
    overlay.className = "cover-preview";
    overlay.setAttribute("aria-hidden","true");
    overlay.append(frame,name);
    function draw() {
      if (!host || !img || !button.isConnected) return stop?.();
      if (!img.naturalWidth || !img.clientWidth) return;
      const size = [content.offsetWidth,content.offsetHeight,devicePixelRatio,innerWidth,innerHeight].join(":");
      if (!cached || size !== lastSize) {
        cached = measure(content);
        lastSize = size;
      }
      const hero = cached;
      if (!hero) return;
      const r = coverRect(img.naturalWidth,img.naturalHeight,img.clientWidth,img.clientHeight,
        hero.width,hero.height,hero.x,hero.y);
      Object.assign(overlay.style,{left:img.offsetLeft+img.clientLeft+"px",top:img.offsetTop+img.clientTop+"px",
        width:img.clientWidth+"px",height:img.clientHeight+"px"});
      Object.assign(frame.style,{left:r.left+"px",top:r.top+"px",width:r.width+"px",height:r.height+"px"});
      if (!overlay.isConnected) host.append(overlay);
    }
    const observer = new ResizeObserver(draw);
    host.classList.add("trying-cover");
    const enter = zoom !== 1 && Number.isFinite(zoom)
      ? animateScene(img,[{transform:`scale(${zoom})`},{transform:"none"}],180) : undefined;
    observer.observe(img);
    observer.observe(content);
    img.addEventListener("load",draw);
    const end = () => {
      observer.disconnect();
      img.removeEventListener("load",draw);
      button.removeEventListener("pointerleave",end);
      button.removeEventListener("blur",end);
      enter?.cancel();
      host.classList.remove("trying-cover");
      if (thumbnail && img.naturalWidth && img.clientWidth && img.clientHeight && mayAnimate()) {
        const scale = 1 / cropScale();
        if (scale !== 1) animateScene(img,[{transform:`scale(${scale})`},{transform:"none"}],180);
      }
      overlay.classList.add("leaving");
      setTimeout(()=>overlay.remove(),190);
      stop = undefined;
    };
    stop = end;
    button.addEventListener("pointerleave",end);
    button.addEventListener("blur",end);
  }
  document.addEventListener("pointerover",e=>{
    const b = (e.target as Element).closest<HTMLElement>(selector);
    if (b && !b.contains(e.relatedTarget as Node | null)) begin(b);
  });
  document.addEventListener("focusin",e=>{
    const b = (e.target as Element).closest<HTMLElement>(selector);
    if (b?.matches(":focus-visible")) begin(b);
  });
  return () => { stop?.(); cached = undefined; };
}
