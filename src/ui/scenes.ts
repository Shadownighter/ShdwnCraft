import { drawPassForest } from "./pass-forest";

const animations = new Set<Animation>();
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function mayAnimate() {
  return !document.hidden && document.hasFocus() &&
    !document.body.matches(".still,.low-spec,.game-active") &&
    !reducedMotion();
}

export function cancelScenes() {
  for (const a of animations) a.cancel();
}

// Один таймер для всей полосы. Рисуем только небольшой передний план.
let mistTimer = 0;
let forestSize: ResizeObserver | undefined;
let phase = 0;
export function syncMist() {
  window.clearTimeout(mistTimer);
  forestSize?.disconnect();
  forestSize = undefined;
  const pass = document.querySelector(".home-overview .pass");
  const ridge = pass?.querySelector<HTMLElement>(".pass-ridge");
  const forest = pass?.querySelector<HTMLCanvasElement>(".pass-forest");
  const fog = pass?.querySelector<HTMLElement>(".pass-fog");
  const light = pass?.querySelector<HTMLElement>(".pass-light");
  if (!fog || !light) return;
  const trees = forest?.getContext("2d");
  let bounds: DOMRectReadOnly | undefined;
  const drawTrees = () => {
    if (!trees || !forest || !bounds?.width || !bounds.height) return;
    // Масштаб экрана может меняться без изменения размеров окна. Не запрашиваем
    // разметку на каждом кадре, геометрию обновляет только ResizeObserver.
    const ratio = window.devicePixelRatio;
    const w = Math.min(4096, Math.round(bounds.width * ratio));
    const h = Math.min(320, Math.round(bounds.height * ratio));
    if (forest.width !== w) forest.width = w;
    if (forest.height !== h) forest.height = h;
    drawPassForest(trees, phase);
  };
  if (forest && trees) {
    forestSize = new ResizeObserver(([entry]) => {
      bounds = entry?.contentRect;
      drawTrees();
    });
    forestSize.observe(forest, {box:"device-pixel-content-box"});
  }
  if (!mayAnimate() || document.querySelector("dialog[open]")) return;
  let last = performance.now();
  const drift = () => {
    if (!fog.isConnected || !mayAnimate() || document.querySelector("dialog[open]")) return;
    const now = performance.now();
    phase += Math.min(now - last, 250) / 1000;
    last = now;
    drawTrees();
    if (ridge) ridge.style.transform = `translateX(${(-Math.sin(phase * .23) * .8).toFixed(2)}%)`;
    fog.style.transform = `translate(${(Math.sin(phase * .29) * 9).toFixed(2)}%, ${(Math.sin(phase * .48) * 4).toFixed(2)}%)`;
    light.style.transform = `translateX(${(Math.sin(phase * .16) * -17).toFixed(2)}%)`;
    light.style.opacity = (.56 + Math.sin(phase * .41) * .23).toFixed(2);
    mistTimer = window.setTimeout(drift, 1000 / 16);
  };
  drift();
}

export function syncVisualBudget(playing: boolean) {
  const body = document.body.classList;
  body.toggle("hidden-window", document.hidden);
  body.toggle("window-inactive", !document.hasFocus());
  body.toggle("game-active", playing);
  body.toggle("game-background", playing && !document.hasFocus());
  if (!mayAnimate()) cancelScenes();
  queueMicrotask(syncMist);
  document.dispatchEvent(new Event("visual-budget"));
}

export function animateScene(node: Element | null, frames: Keyframe[], duration: number, delay = 0) {
  if (!node) return;
  const a = node.animate(frames, {duration, delay, fill:"backwards", easing:"cubic-bezier(.25,.67,.32,1)"});
  animations.add(a);
  a.onfinish = a.oncancel = () => animations.delete(a);
  return a;
}

export function captureIcon(el: HTMLElement | null) {
  if (!el || !mayAnimate()) return;
  const box = el.getBoundingClientRect();
  if (!box.width || box.bottom <= 0 || box.top >= innerHeight) return;
  return {box, icon:el.cloneNode(true) as HTMLElement};
}

export function flyIcon(source: ReturnType<typeof captureIcon>, target: HTMLElement | null,
  kind: "created" | "focus" | "queue") {
  if (!source || !target || !mayAnimate()) return;
  const end = target.getBoundingClientRect();
  if (!end.width || end.bottom <= 0 || end.top >= innerHeight) return;
  const {box,icon} = source;
  const x = end.x + end.width/2 - box.x - box.width/2;
  const y = end.y + end.height/2 - box.y - box.height/2;
  const queued = kind === "queue", created = kind === "created";
  const duration = queued ? 520 : created ? 540 : 390;
  const scale = (queued ? 16 : end.width)/box.width;
  const ghost = document.createElement("div");
  ghost.className = "icon-flight";
  ghost.setAttribute("aria-hidden","true");
  ghost.style.cssText = `left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px`;
  icon.removeAttribute("id");
  ghost.append(icon);
  document.body.append(ghost);
  const move = (t:number,s:number,lift=0) =>
    `translate3d(${x*t}px,${y*t-lift}px,0) scale(${s})`;
  const flight = animateScene(ghost,[
    {transform:move(0,1),opacity:1},
    {transform:move(.58,(scale+1)/2,Math.min(30,Math.abs(y)*.18)),offset:.5,opacity:1},
    {transform:move(1,scale),offset:.93,opacity:1},
    {transform:move(1,scale),opacity:0}
  ],duration)!;
  const cleanup = () => ghost.remove();
  flight.finished.then(cleanup,cleanup);
  if (queued) return;
  animateScene(target,[
    {opacity:0,transform:"scale(1)",offset:0},
    {opacity:0,transform:"scale(1)",offset:.02},
    {opacity:1,transform:"scale(1.06)",offset:.36},
    {opacity:1,transform:"scale(1)"}
  ],210,duration-65);
  if (!created) return;
  const header = target.closest<HTMLElement>(".ui-card");
  if (!header) return;
  const bounds = header.getBoundingClientRect();
  const light = document.createElement("div");
  light.className = "arrival-light";
  light.style.left = end.x-bounds.x+end.width/2+"px";
  light.style.top = end.y-bounds.y+end.height/2+"px";
  header.append(light);
  const pulse = animateScene(light,[
    {opacity:0,transform:"scale(.36)"},{opacity:.75,transform:"scale(.65)",offset:.38},
    {opacity:0,transform:"scale(1.4)"}
  ],390,425)!;
  pulse.finished.then(()=>light.remove(),()=>light.remove());
  const tags = header.querySelectorAll(".tag");
  [header.querySelector("h2"),tags[0],tags[1],document.querySelector('[data-page-region="pack-tabs"]')]
    .forEach((el,i)=>animateScene(el,[{opacity:0,transform:"translateY(4px)"},{opacity:1,transform:"none"}],175,506+i*55));
}
