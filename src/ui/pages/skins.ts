import { SkinViewer, WalkingAnimation } from "skinview3d";
import { MOUSE, Raycaster, Vector2, type Mesh, type Object3D } from "three";
import { uvToSkinPixel } from "../skin-uv";
import { Button, Card, Dropdown, esc } from "../components";
import { icon } from "../icons";
import { currentUser, store } from "../store";

let skinBaseData: ImageData | undefined;
let skinOverlayData: ImageData | undefined;
let history: { base: ImageData; over: ImageData }[] = [];
let redoStack: { base: ImageData; over: ImageData }[] = [];
let toolMode: "brush" | "erase" | "fill" | "dropper" = "brush";
let activeLayer: "base" | "overlay" = "base";
let mode3d: "rotate" | "paint" = "paint";
let slimModel = false;
let viewer: SkinViewer | undefined;
let viewerResizeObserver: ResizeObserver | undefined;
let studioKeyHandler: ((e: KeyboardEvent) => void) | undefined;
let userEdited = false;
let lastLoadedSkinSig = "";
let studioLoadExternalUrl: ((url: string, pushHistory?: boolean) => void) | undefined;

export function disposeSkinViewer(): void {
  viewerResizeObserver?.disconnect();
  viewerResizeObserver = undefined;
  if (studioKeyHandler) {
    document.removeEventListener("keydown", studioKeyHandler);
    studioKeyHandler = undefined;
  }
  studioLoadExternalUrl = undefined;
  viewer?.dispose();
  viewer = undefined;
}

export function loadSkinUrlInStudio(url: string): void {
  studioLoadExternalUrl?.(url, true);
}

export function renderWardrobeListHtml(): string {
  const list = store.wardrobe || [];
  if (!list.length) {
    return `<div class="wardrobe-empty">
      <small>Гардероб пока пуст. Сохраните нарисованный скин или добавьте PNG / скин по нику.</small>
    </div>`;
  }
  return `<div class="wardrobe-list">
    ${list
      .map(
        (w) => `<div class="item-row wardrobe-item" data-wardrobe-id="${esc(w.id)}">
          <span class="avatar-wrap" style="width:32px;height:32px">
            <img class="avatar-head-img" src="${esc(w.headUrl || w.url)}" alt="${esc(w.name)}">
          </span>
          <div class="grow" style="min-width:0">
            <div style="font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(w.name)}</div>
            <small>${w.slim ? "Тонкие руки" : "Обычные руки"}</small>
          </div>
          <div class="row hover-reveal" style="gap:4px;flex-wrap:nowrap">
            ${Button({ cmd: `wearWardrobe:${w.id}`, label: "Надеть", variant: "primary", extraClass: "wardrobe-wear-btn", title: "Применить скин к активному профилю" })}
            ${Button({ cmd: `editWardrobe:${w.id}`, ico: "Pencil", variant: "icon", title: "Открыть в редакторе" })}
            ${Button({ cmd: `delWardrobe:${w.id}`, ico: "Trash2", variant: "icon", extraClass: "is-danger", title: "Удалить из гардероба" })}
          </div>
        </div>`,
      )
      .join("")}
  </div>`;
}

export function renderSkins(): string {
  const viewMode = store.skinViewMode || "3d";
  const hidden = store.skinHiddenParts;
  const u = currentUser();

  return `<div class="skin-studio-grid">
    ${Card(`
      <div class="stack" style="gap:10px">
        <h3>Инструменты</h3>
        <div class="tool-grid-2x3">
          ${Button({ cmd: "brush", label: "Кисть", ico: "Pencil", active: true, title: "Кисть (B)" })}
          ${Button({ cmd: "erase", label: "Ластик", ico: "Eraser", title: "Ластик (E)" })}
          ${Button({ cmd: "fill", label: "Заливка", ico: "PaintBucket", title: "Заливка (G)" })}
          ${Button({ cmd: "dropper", label: "Пипетка", ico: "Pipette", title: "Пипетка (I)" })}
          ${Button({ cmd: "undo", label: "Назад", ico: "Undo2", title: "Отменить (Ctrl+Z)" })}
          ${Button({ cmd: "redo", label: "Вперёд", ico: "Redo2", title: "Повторить (Ctrl+Y)" })}
        </div>
        <div class="split">
          <div style="width:86px">${Dropdown("brush-size", { "1": "1 px", "2": "2 px", "3": "3 px" }, "1", "", "Размер кисти")}</div>
          <label class="row" style="gap:6px;cursor:pointer"><input id="sym-x" type="checkbox" class="ui-switch"> <small>Симметрия</small></label>
        </div>
        <div class="split">
          <small>Цвет</small>
          <input id="ink" aria-label="Цвет" type="color" value="#9d7bff" style="width:48px;height:28px;border:0;background:transparent;cursor:pointer">
        </div>
        <div class="swatches">
          ${[
            "#9d7bff",
            "#44e2ed",
            "#2a224d",
            "#f3f5ff",
            "#151824",
            "#000000",
            "#f3c6a5",
            "#d9a07e",
            "#8d5524",
            "#4a2c18",
            "#e05263",
            "#52d681",
          ]
            .map(
              (c) =>
                `<button type="button" data-cmd="swatch:${c}" class="swatch" style="background:${c}" title="${c}"></button>`,
            )
            .join("")}
        </div>
        <div class="stack" style="gap:6px;padding-top:4px;border-top:1px solid var(--border)">
          <small>Шаблоны</small>
          <div class="row" style="gap:5px">
            ${Button({ cmd: "skinPreset:steve", label: "Стив", variant: "ghost" })}
            ${u?.skinUrl ? Button({ cmd: "skinPreset:profile", label: "Мой скин", variant: "ghost" }) : ""}
            ${Button({ cmd: "skinPreset:shadow", label: "Обсидиан", variant: "ghost" })}
            ${Button({ cmd: "skinPreset:ranger", label: "Рейнджер", variant: "ghost" })}
          </div>
        </div>
        <div class="row" style="gap:6px;margin-top:auto">
          ${Button({ cmd: "importSkinBtn", label: "Импорт", ico: "FolderOpen", extraClass: "grow" })}
          <input id="png" type="file" accept="image/png" hidden>
          ${Button({ cmd: "skin", label: "Экспорт", ico: "Save", variant: "primary", extraClass: "grow" })}
        </div>
      </div>
    `)}

    ${Card(`
      <div class="stack skin-stage-card">
        <div class="split">
          <div class="ui-tabs" role="group" aria-label="Вид редактора">
            <button type="button" data-view-mode="3d" class="ui-tab ${viewMode === "3d" ? "is-active" : ""}">3D-редактор</button>
            <button type="button" data-view-mode="2d" class="ui-tab ${viewMode === "2d" ? "is-active" : ""}">Плоский вид</button>
            <button type="button" data-view-mode="both" class="ui-tab ${viewMode === "both" ? "is-active" : ""}">Оба экрана</button>
          </div>
          <div class="row" style="gap:8px">
            <div class="ui-tabs" role="group" aria-label="Слой">
              <button type="button" data-layer="base" class="ui-tab is-active">Основной слой</button>
              <button type="button" data-layer="overlay" class="ui-tab">Внешний слой</button>
            </div>
            <span class="tag" id="coords">64 × 64</span>
          </div>
        </div>

        <div class="skin-stage-wrap view-${esc(viewMode)}">
          <div class="skin-3d-pane" ${viewMode === "2d" ? "hidden" : ""}>
            <div class="split">
              <div class="row" style="gap:5px">
                <small style="margin-right:2px">Части:</small>
                <button type="button" data-body-part="head" class="ui-btn part-chip ${hidden.head ? "" : "is-active"}" title="Показать/скрыть голову">Голова</button>
                <button type="button" data-body-part="body" class="ui-btn part-chip ${hidden.body ? "" : "is-active"}" title="Показать/скрыть тело">Тело</button>
                <button type="button" data-body-part="arms" class="ui-btn part-chip ${hidden.arms ? "" : "is-active"}" title="Показать/скрыть руки">Руки</button>
                <button type="button" data-body-part="legs" class="ui-btn part-chip ${hidden.legs ? "" : "is-active"}" title="Показать/скрыть ноги">Ноги</button>
              </div>
              <div class="ui-tabs" role="group" aria-label="Режим мыши">
                <button type="button" data-3d-mode="paint" class="ui-tab is-active">Рисовать</button>
                <button type="button" data-3d-mode="rotate" class="ui-tab">Вращать ЛКМ</button>
              </div>
            </div>
            <div class="model-box is-paint" id="model-box">
              <canvas id="model"></canvas>
            </div>
            <div class="split">
              <div class="row" style="gap:6px">
                ${Button({ cmd: "cam:front", label: "Спереди" })}
                ${Button({ cmd: "cam:side", label: "Сбоку" })}
                ${Button({ cmd: "cam:back", label: "Сзади" })}
                ${Button({ cmd: "cam:reset", label: "Сброс", variant: "ghost" })}
              </div>
              <div class="row" style="gap:10px">
                <label class="row" style="gap:6px;cursor:pointer"><input id="walk-toggle" type="checkbox" class="ui-switch"> <small>Ходьба</small></label>
                <div class="ui-tabs" role="group" aria-label="Толщина рук">
                  <button type="button" data-arm-model="classic" class="ui-tab ${!slimModel ? "is-active" : ""}">Обычные руки</button>
                  <button type="button" data-arm-model="slim" class="ui-tab ${slimModel ? "is-active" : ""}">Тонкие руки</button>
                </div>
              </div>
            </div>
            <small id="hint">ЛКМ — рисовать по 3D-модели, ПКМ — вращать, колёсико — приблизить. Горячие клавиши: B, E, G, I, Ctrl+Z.</small>
          </div>

          <div class="skin-2d-pane" ${viewMode === "3d" ? "hidden" : ""}>
            <div class="split">
              <small>Плоский вид скина (ЛКМ — рисовать, ПКМ — пипетка)</small>
              <label class="row" style="gap:6px;cursor:pointer"><input id="grid-toggle" type="checkbox" class="ui-switch"> <small>Сетка</small></label>
            </div>
            <div class="canvas-box">
              <canvas id="paint" width="64" height="64"></canvas>
            </div>
          </div>
        </div>
      </div>
    `)}

    ${Card(`
      <div class="stack" style="gap:10px">
        <div class="split">
          <div class="row" style="gap:6px">${icon("Shirt", 16)}<h3>Гардероб</h3></div>
          <span class="tag">${store.wardrobe.length}</span>
        </div>
        <div class="stack" style="gap:6px">
          ${Button({ cmd: "saveToWardrobe", label: "Сохранить текущий", ico: "Save", variant: "primary" })}
          ${Button({ cmd: "addToWardrobeModal", label: "Добавить скин", ico: "Plus" })}
        </div>
        <div id="wardrobe-drop-zone" class="stack" style="gap:8px">
          ${renderWardrobeListHtml()}
        </div>
        <small>Перетащите PNG-файл в окно или загрузите скин по нику игрока.</small>
      </div>
    `)}
  </div>`;
}

function drawStevePreset(
  baseCtx: CanvasRenderingContext2D,
  overCtx: CanvasRenderingContext2D,
) {
  baseCtx.clearRect(0, 0, 64, 64);
  overCtx.clearRect(0, 0, 64, 64);
  const rect = (x: number, y: number, w: number, h: number, c: string) => {
    baseCtx.fillStyle = c;
    baseCtx.fillRect(x, y, w, h);
  };
  rect(0, 0, 32, 16, "#2f2116");
  rect(8, 10, 8, 6, "#b88a68");
  rect(8, 10, 1, 1, "#2f2116");
  rect(15, 10, 1, 1, "#2f2116");
  rect(9, 12, 1, 1, "#ffffff");
  rect(10, 12, 1, 1, "#49428b");
  rect(13, 12, 1, 1, "#49428b");
  rect(14, 12, 1, 1, "#ffffff");
  rect(11, 13, 2, 1, "#8f5f42");
  rect(10, 14, 1, 2, "#462f1e");
  rect(11, 14, 2, 1, "#784f39");
  rect(13, 14, 1, 2, "#462f1e");
  rect(11, 15, 2, 1, "#462f1e");
  rect(16, 16, 24, 16, "#00a8a8");
  rect(22, 20, 4, 2, "#b88a68");
  rect(40, 16, 16, 16, "#b88a68");
  rect(40, 16, 16, 6, "#00a8a8");
  rect(32, 48, 16, 16, "#b88a68");
  rect(32, 48, 16, 6, "#00a8a8");
  rect(0, 16, 16, 16, "#3c44aa");
  rect(0, 30, 16, 2, "#525252");
  rect(16, 48, 16, 16, "#3c44aa");
  rect(16, 62, 16, 2, "#525252");
}

function drawPreset(
  baseCtx: CanvasRenderingContext2D,
  overCtx: CanvasRenderingContext2D,
  preset: "steve" | "shadow" | "ranger" | "classic",
) {
  if (preset === "steve") {
    drawStevePreset(baseCtx, overCtx);
    return;
  }
  baseCtx.clearRect(0, 0, 64, 64);
  overCtx.clearRect(0, 0, 64, 64);
  const palettes = {
    shadow: { hair: "#24193f", body: "#1d2033", accent: "#9d7bff", eye: "#44e2ed", skin: "#d9b2a1" },
    ranger: { hair: "#3d281e", body: "#18363e", accent: "#44e2ed", eye: "#5be0a8", skin: "#e5bfa6" },
    classic: { hair: "#4a2c18", body: "#2b528c", accent: "#47a3c9", eye: "#3b2c68", skin: "#dfba9f" },
  }[preset];

  for (const [x, y, w, h, color] of [
    [0, 0, 32, 16, palettes.hair],
    [0, 16, 56, 16, palettes.body],
    [16, 48, 32, 16, palettes.body],
    [8, 9, 8, 7, palettes.skin],
    [9, 11, 2, 1, palettes.eye],
    [13, 11, 2, 1, palettes.eye],
    [20, 21, 8, 2, palettes.accent],
    [22, 23, 2, 4, palettes.accent],
  ] as const) {
    baseCtx.fillStyle = color;
    baseCtx.fillRect(x, y, w, h);
  }
  if (preset === "shadow") {
    overCtx.fillStyle = "#9d7bff88";
    overCtx.fillRect(40, 8, 8, 2);
  }
}

function applySkinImage(
  img: HTMLImageElement,
  baseCtx: CanvasRenderingContext2D,
  overCtx: CanvasRenderingContext2D,
) {
  baseCtx.clearRect(0, 0, 64, 64);
  overCtx.clearRect(0, 0, 64, 64);
  if (img.naturalHeight === 32) {
    baseCtx.drawImage(img, 0, 0, 64, 32);
    return;
  }
  baseCtx.drawImage(img, 0, 0, 64, 64);
  const overlayRegions: [number, number, number, number][] = [
    [32, 0, 32, 16],
    [0, 32, 56, 16],
    [0, 48, 16, 16],
    [48, 48, 16, 16],
  ];
  for (const [rx, ry, rw, rh] of overlayRegions) {
    overCtx.drawImage(baseCtx.canvas, rx, ry, rw, rh, rx, ry, rw, rh);
    baseCtx.clearRect(rx, ry, rw, rh);
  }
}

export function mountSkinStudio(
  onError: (msg: string) => void,
  profileSkinUrl = "",
  profileId = "",
  defaultSteveUrl = "",
  resolveDefaultSteve?: () => Promise<string>,
): void {
  const c = document.querySelector<HTMLCanvasElement>("#paint")!;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const baseCanvas = document.createElement("canvas");
  baseCanvas.width = 64;
  baseCanvas.height = 64;
  const baseCtx = baseCanvas.getContext("2d", { willReadFrequently: true })!;
  const overCanvas = document.createElement("canvas");
  overCanvas.width = 64;
  overCanvas.height = 64;
  const overCtx = overCanvas.getContext("2d", { willReadFrequently: true })!;
  const mergeCanvas = document.createElement("canvas");
  mergeCanvas.width = 64;
  mergeCanvas.height = 64;
  const mergeCtx = mergeCanvas.getContext("2d", { willReadFrequently: true })!;

  toolMode = "brush";
  activeLayer = "base";
  mode3d = "paint";
  let cachedSteveUrl = defaultSteveUrl;
  let loadSeq = 0;

  const skinSig = `${profileId}|${profileSkinUrl || defaultSteveUrl}`;
  const shouldAutoLoadProfile = !userEdited && skinSig !== lastLoadedSkinSig;

  if (skinBaseData && skinOverlayData && !shouldAutoLoadProfile) {
    baseCtx.putImageData(skinBaseData, 0, 0);
    overCtx.putImageData(skinOverlayData, 0, 0);
  } else {
    drawPreset(baseCtx, overCtx, "steve");
    lastLoadedSkinSig = skinSig;
  }

  function composeView() {
    mergeCtx.clearRect(0, 0, 64, 64);
    mergeCtx.drawImage(baseCanvas, 0, 0);
    mergeCtx.drawImage(overCanvas, 0, 0);

    ctx.clearRect(0, 0, 64, 64);
    if (activeLayer === "base") {
      ctx.drawImage(baseCanvas, 0, 0);
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.drawImage(overCanvas, 0, 0);
      ctx.restore();
    } else {
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.drawImage(baseCanvas, 0, 0);
      ctx.restore();
      ctx.drawImage(overCanvas, 0, 0);
    }
  }

  composeView();

  const modelBox = document.querySelector<HTMLElement>("#model-box");
  const modelCanvas = document.querySelector<HTMLCanvasElement>("#model")!;
  const initialW = Math.max(300, Math.min(540, Math.round((modelBox?.clientWidth || 380) - 12)));
  const initialH = store.skinViewMode === "both" ? 340 : 410;

  function applyBodyPartVisibility() {
    if (!viewer) return;
    const sk = viewer.playerObject.skin;
    const h = store.skinHiddenParts;
    sk.head.visible = !h.head;
    sk.body.visible = !h.body;
    sk.leftArm.visible = !h.arms;
    sk.rightArm.visible = !h.arms;
    sk.leftLeg.visible = !h.legs;
    sk.rightLeg.visible = !h.legs;
  }

  try {
    viewer = new SkinViewer({
      canvas: modelCanvas,
      width: initialW,
      height: initialH,
      skin: mergeCanvas,
      model: slimModel ? "slim" : "default",
    });
    viewer.controls.enableZoom = true;
    viewer.playerObject.rotation.y = -0.35;
    applyBodyPartVisibility();
    if (modelBox && typeof ResizeObserver !== "undefined") {
      viewerResizeObserver = new ResizeObserver((entries) => {
        if (!viewer) return;
        const rect = entries[0]?.contentRect;
        if (!rect || rect.width < 120) return;
        const w = Math.max(260, Math.min(560, Math.round(rect.width - 12)));
        const h = store.skinViewMode === "both" ? 340 : 410;
        viewer.setSize(w, h);
      });
      viewerResizeObserver.observe(modelBox);
    }
  } catch {
    const hint = document.querySelector("#hint");
    if (hint) hint.textContent = "Для 3D-превью требуется WebGL. Экспорт доступен.";
  }

  const curCtx = () => (activeLayer === "base" ? baseCtx : overCtx);

  function sync(fast = false) {
    skinBaseData = baseCtx.getImageData(0, 0, 64, 64);
    skinOverlayData = overCtx.getImageData(0, 0, 64, 64);
    composeView();
    if (
      fast &&
      viewer?.playerObject?.skin?.map &&
      viewer.skinCanvas.width === 64 &&
      viewer.skinCanvas.height === 64
    ) {
      const sctx = viewer.skinCanvas.getContext("2d");
      if (sctx) {
        sctx.clearRect(0, 0, 64, 64);
        sctx.drawImage(mergeCanvas, 0, 0);
        viewer.playerObject.skin.map.needsUpdate = true;
        return;
      }
    }
    viewer?.loadSkin(mergeCanvas, { model: slimModel ? "slim" : "default" });
    applyBodyPartVisibility();
  }

  function loadUrlIntoStudio(url: string, seq = loadSeq) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (seq !== loadSeq || img.naturalWidth < 64) return;
      applySkinImage(img, baseCtx, overCtx);
      sync();
    };
    img.onerror = () => {
      if (seq !== loadSeq) return;
      onError("Не удалось загрузить текстуру скина");
    };
    img.src = url;
  }

  studioLoadExternalUrl = (url: string, pushHistory = true) => {
    if (pushHistory) push();
    const seq = ++loadSeq;
    loadUrlIntoStudio(url, seq);
  };

  function loadOfficialSteve(markEdited: boolean) {
    const seq = ++loadSeq;
    if (cachedSteveUrl) {
      loadUrlIntoStudio(cachedSteveUrl, seq);
      return;
    }
    drawPreset(baseCtx, overCtx, "steve");
    sync();
    if (!resolveDefaultSteve) return;
    void resolveDefaultSteve()
      .then((url) => {
        if (!url || seq !== loadSeq) return;
        cachedSteveUrl = url;
        if (markEdited || !userEdited) {
          loadUrlIntoStudio(url, seq);
        }
      })
      .catch(() => {});
  }

  if (shouldAutoLoadProfile) {
    if (profileSkinUrl) loadUrlIntoStudio(profileSkinUrl);
    else loadOfficialSteve(false);
  }

  function push() {
    loadSeq++;
    userEdited = true;
    history.push({
      base: baseCtx.getImageData(0, 0, 64, 64),
      over: overCtx.getImageData(0, 0, 64, 64),
    });
    if (history.length > 32) history.shift();
    redoStack = [];
  }

  function hexToRgba(hex: string): [number, number, number, number] {
    const clean = hex.replace("#", "");
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
      255,
    ];
  }

  function floodFill(sx: number, sy: number, fillHex: string) {
    const targetCtx = curCtx();
    const img = targetCtx.getImageData(0, 0, 64, 64);
    const d = img.data;
    const idx0 = (sy * 64 + sx) * 4;
    const target = [d[idx0], d[idx0 + 1], d[idx0 + 2], d[idx0 + 3]];
    const next = hexToRgba(fillHex);
    if (target.every((v, i) => v === next[i])) return;
    const stack = [[sx, sy]];
    const seen = new Uint8Array(64 * 64);
    while (stack.length) {
      const [x, y] = stack.pop()!;
      if (x < 0 || x >= 64 || y < 0 || y >= 64) continue;
      const pos = y * 64 + x;
      if (seen[pos]) continue;
      const p = pos * 4;
      if (
        d[p] !== target[0] ||
        d[p + 1] !== target[1] ||
        d[p + 2] !== target[2] ||
        d[p + 3] !== target[3]
      )
        continue;
      seen[pos] = 1;
      d[p] = next[0];
      d[p + 1] = next[1];
      d[p + 2] = next[2];
      d[p + 3] = next[3];
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    targetCtx.putImageData(img, 0, 0);
  }

  function applyPixel(x: number, y: number, allowMirror = true) {
    const sz = Number(
      document.querySelector<HTMLSelectElement>("#brush-size")?.value || 1,
    );
    const sym = allowMirror && document.querySelector<HTMLInputElement>("#sym-x")?.checked;
    const ink = document.querySelector<HTMLInputElement>("#ink")?.value || "#9d7bff";
    const targetCtx = curCtx();
    const drawAt = (px: number, py: number) => {
      if (px < 0 || py < 0 || px >= 64 || py >= 64) return;
      if (toolMode === "erase") targetCtx.clearRect(px, py, sz, sz);
      else {
        targetCtx.fillStyle = ink;
        targetCtx.fillRect(px, py, sz, sz);
      }
    };
    drawAt(x, y);
    if (sym) drawAt(63 - x - (sz - 1), y);
  }

  function applyToolAt(
    x: number,
    y: number,
    click: boolean,
    isDropper: boolean,
    allowMirror: boolean,
    fastSync: boolean,
  ) {
    const coords = document.querySelector("#coords");
    if (coords) coords.textContent = `${x}, ${y}`;
    if (isDropper) {
      const px = curCtx().getImageData(x, y, 1, 1).data;
      const ink = document.querySelector<HTMLInputElement>("#ink");
      if (ink) {
        ink.value =
          "#" + [...px.slice(0, 3)].map((i) => i.toString(16).padStart(2, "0")).join("");
      }
      return;
    }
    if (toolMode === "fill") {
      if (click) {
        const ink = document.querySelector<HTMLInputElement>("#ink")?.value || "#9d7bff";
        floodFill(x, y, ink);
        sync(fastSync);
      }
      return;
    }
    applyPixel(x, y, allowMirror);
    sync(fastSync);
  }

  function paint(e: PointerEvent, click = false) {
    const b = c.getBoundingClientRect();
    const x = Math.max(0, Math.min(63, Math.floor(((e.clientX - b.left) * 64) / b.width)));
    const y = Math.max(0, Math.min(63, Math.floor(((e.clientY - b.top) * 64) / b.height)));
    const coords = document.querySelector("#coords");
    if (coords) coords.textContent = `${x}, ${y}`;
    const dropper = e.buttons === 2 || (toolMode === "dropper" && e.buttons === 1);
    if (!dropper && e.buttons !== 1) return;
    applyToolAt(x, y, click, dropper, true, false);
  }

  c.oncontextmenu = (e) => e.preventDefault();
  c.onpointerdown = (e) => {
    if (e.buttons === 1 && toolMode !== "dropper") push();
    c.setPointerCapture(e.pointerId);
    paint(e, true);
  };
  c.onpointermove = (e) => paint(e, false);

  const raycaster = new Raycaster();
  const ndc = new Vector2();
  let painting3d = false;
  let pushed3d = false;
  let last3dKey = "";

  function getTargetMeshes(): Object3D[] {
    if (!viewer) return [];
    const sk = viewer.playerObject.skin;
    const parts = [sk.head, sk.body, sk.rightArm, sk.leftArm, sk.rightLeg, sk.leftLeg].filter(
      (part) => part.visible,
    );
    return parts.map((p) => (activeLayer === "base" ? p.innerLayer : p.outerLayer));
  }

  function pick3dPixel(e: PointerEvent): { x: number; y: number } | null {
    if (!viewer) return null;
    const rect = modelCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    viewer.playerObject.updateMatrixWorld(true);
    raycaster.setFromCamera(ndc, viewer.camera);
    const hits = raycaster.intersectObjects(getTargetMeshes(), true);
    const hit = hits.find((h) => h.uv && h.face && h.object.visible);
    if (!hit || !hit.uv || !hit.face) return null;
    const mesh = hit.object as Mesh;
    const uvAttr = mesh.geometry?.attributes?.uv;
    if (!uvAttr) return uvToSkinPixel(hit.uv.x, hit.uv.y, 0, 1, 0, 1, 64);
    const ua = uvAttr.getX(hit.face.a);
    const ub = uvAttr.getX(hit.face.b);
    const uc = uvAttr.getX(hit.face.c);
    const va = uvAttr.getY(hit.face.a);
    const vb = uvAttr.getY(hit.face.b);
    const vc = uvAttr.getY(hit.face.c);
    return uvToSkinPixel(
      hit.uv.x,
      hit.uv.y,
      Math.min(ua, ub, uc),
      Math.max(ua, ub, uc),
      Math.min(va, vb, vc),
      Math.max(va, vb, vc),
      64,
    );
  }

  function set3dMode(next: "rotate" | "paint") {
    mode3d = next;
    document
      .querySelectorAll<HTMLElement>("[data-3d-mode]")
      .forEach((b) => b.classList.toggle("is-active", b.dataset["3dMode"] === next));
    document.querySelector("#model-box")?.classList.toggle("is-paint", next === "paint");
    const hint = document.querySelector("#hint");
    if (hint && viewer) {
      hint.textContent =
        next === "paint"
          ? "ЛКМ — рисовать по 3D-модели, ПКМ — вращать, колёсико — приблизить. Клавиши: B, E, G, I, Ctrl+Z."
          : "ЛКМ — вращать модель. Переключитесь на «Рисовать», чтобы рисовать прямо по 3D-модели.";
    }
    if (viewer?.controls) {
      viewer.controls.mouseButtons =
        next === "paint"
          ? { LEFT: null as any, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE }
          : { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE };
    }
  }

  set3dMode("paint");

  document.querySelectorAll<HTMLElement>("[data-3d-mode]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      set3dMode((btn.dataset["3dMode"] as "rotate" | "paint") || "paint");
    };
  });

  document.querySelectorAll<HTMLElement>("[data-view-mode]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const next = (btn.dataset.viewMode as "3d" | "2d" | "both") || "3d";
      store.skinViewMode = next;
      document
        .querySelectorAll<HTMLElement>("[data-view-mode]")
        .forEach((b) => b.classList.toggle("is-active", b.dataset.viewMode === next));
      const wrap = document.querySelector<HTMLElement>(".skin-stage-wrap");
      if (wrap) wrap.className = `skin-stage-wrap view-${next}`;
      const p3 = document.querySelector<HTMLElement>(".skin-3d-pane");
      const p2 = document.querySelector<HTMLElement>(".skin-2d-pane");
      if (p3) p3.hidden = next === "2d";
      if (p2) p2.hidden = next === "3d";
      if (viewer && modelBox && next !== "2d") {
        const w = Math.max(260, Math.min(560, Math.round((modelBox.clientWidth || 380) - 12)));
        viewer.setSize(w, next === "both" ? 340 : 410);
      }
    };
  });

  document.querySelectorAll<HTMLElement>("[data-body-part]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const part = btn.dataset.bodyPart as keyof typeof store.skinHiddenParts;
      if (!part) return;
      store.skinHiddenParts[part] = !store.skinHiddenParts[part];
      btn.classList.toggle("is-active", !store.skinHiddenParts[part]);
      applyBodyPartVisibility();
    };
  });

  document.querySelectorAll<HTMLElement>("[data-arm-model]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      slimModel = btn.dataset.armModel === "slim";
      document
        .querySelectorAll<HTMLElement>("[data-arm-model]")
        .forEach((b) => b.classList.toggle("is-active", (b.dataset.armModel === "slim") === slimModel));
      sync();
    };
  });

  modelCanvas.oncontextmenu = (e) => e.preventDefault();
  modelCanvas.onpointerdown = (e) => {
    if (mode3d !== "paint" || e.button !== 0) return;
    painting3d = true;
    pushed3d = false;
    last3dKey = "";
    const px = pick3dPixel(e);
    if (!px) return;
    if (toolMode !== "dropper") {
      push();
      pushed3d = true;
    }
    last3dKey = `${px.x},${px.y}`;
    applyToolAt(px.x, px.y, true, toolMode === "dropper", false, true);
  };
  modelCanvas.onpointermove = (e) => {
    if (mode3d !== "paint") return;
    const px = pick3dPixel(e);
    if (!px) return;
    const coords = document.querySelector("#coords");
    if (coords) coords.textContent = `${px.x}, ${px.y}`;
    if (!painting3d || !(e.buttons & 1)) return;
    const key = `${px.x},${px.y}`;
    if (key === last3dKey) return;
    last3dKey = key;
    if (!pushed3d && toolMode !== "dropper") {
      push();
      pushed3d = true;
    }
    applyToolAt(px.x, px.y, false, toolMode === "dropper", false, true);
  };
  const end3dStroke = () => {
    painting3d = false;
    pushed3d = false;
    last3dKey = "";
  };
  modelCanvas.onpointerup = end3dStroke;
  modelCanvas.onpointercancel = end3dStroke;

  document.querySelectorAll<HTMLButtonElement>("[data-layer]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      activeLayer = btn.dataset.layer as "base" | "overlay";
      document
        .querySelectorAll("[data-layer]")
        .forEach((b) => b.classList.toggle("is-active", b === btn));
      composeView();
    };
  });

  document.querySelector<HTMLElement>("[data-cmd=importSkinBtn]")!.onclick = () =>
    document.querySelector<HTMLInputElement>("#png")!.click();

  document.querySelector<HTMLInputElement>("#png")!.onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      if (file.size > 1e6 || file.type !== "image/png") throw Error();
      const img = await createImageBitmap(file);
      if (img.width !== 64 || (img.height !== 64 && img.height !== 32)) throw Error();
      push();
      baseCtx.clearRect(0, 0, 64, 64);
      overCtx.clearRect(0, 0, 64, 64);
      baseCtx.drawImage(img, 0, 0);
      img.close();
      sync();
    } catch {
      onError("Выберите PNG-скин размером 64 × 64 (или 64 × 32) пикселя.");
    }
  };

  const selectTool = (nextTool: typeof toolMode) => {
    toolMode = nextTool;
    for (const k of ["brush", "erase", "fill", "dropper"]) {
      document
        .querySelector(`[data-cmd=${k}]`)
        ?.classList.toggle("is-active", k === toolMode);
    }
  };

  for (const id of ["brush", "erase", "fill", "dropper"]) {
    document.querySelector<HTMLElement>(`[data-cmd=${id}]`)!.onclick = (e) => {
      e.stopPropagation();
      selectTool(id as typeof toolMode);
    };
  }

  const doUndo = () => {
    const prev = history.pop();
    if (prev) {
      redoStack.push({
        base: baseCtx.getImageData(0, 0, 64, 64),
        over: overCtx.getImageData(0, 0, 64, 64),
      });
      baseCtx.putImageData(prev.base, 0, 0);
      overCtx.putImageData(prev.over, 0, 0);
      sync();
    }
  };

  const doRedo = () => {
    const next = redoStack.pop();
    if (next) {
      history.push({
        base: baseCtx.getImageData(0, 0, 64, 64),
        over: overCtx.getImageData(0, 0, 64, 64),
      });
      baseCtx.putImageData(next.base, 0, 0);
      overCtx.putImageData(next.over, 0, 0);
      sync();
    }
  };

  document.querySelector<HTMLElement>("[data-cmd=undo]")!.onclick = (e) => {
    e.stopPropagation();
    doUndo();
  };

  document.querySelector<HTMLElement>("[data-cmd=redo]")!.onclick = (e) => {
    e.stopPropagation();
    doRedo();
  };

  studioKeyHandler = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || document.querySelector("dialog[open]") || store.cmdOpen) {
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
      e.preventDefault();
      if (e.shiftKey) doRedo();
      else doUndo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.code === "KeyY") {
      e.preventDefault();
      doRedo();
      return;
    }
    if (!e.ctrlKey && !e.altKey && !e.metaKey) {
      if (e.code === "KeyB") selectTool("brush");
      else if (e.code === "KeyE") selectTool("erase");
      else if (e.code === "KeyG") selectTool("fill");
      else if (e.code === "KeyI") selectTool("dropper");
    }
  };
  document.addEventListener("keydown", studioKeyHandler);

  document.querySelectorAll<HTMLElement>("[data-cmd^='swatch:']").forEach((sw) => {
    sw.onclick = (e) => {
      e.stopPropagation();
      const ink = document.querySelector<HTMLInputElement>("#ink");
      if (ink) ink.value = sw.dataset.cmd!.split(":")[1];
      if (toolMode === "erase" || toolMode === "dropper") {
        selectTool("brush");
      }
    };
  });

  document
    .querySelectorAll<HTMLElement>("[data-cmd^='skinPreset:']")
    .forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        push();
        const kind = btn.dataset.cmd!.split(":")[1];
        if (kind === "profile" && profileSkinUrl) {
          loadUrlIntoStudio(profileSkinUrl);
          return;
        }
        if (kind === "steve") {
          loadOfficialSteve(true);
          return;
        }
        drawPreset(
          baseCtx,
          overCtx,
          kind as "steve" | "shadow" | "ranger" | "classic",
        );
        sync();
      };
    });

  document.querySelector<HTMLInputElement>("#grid-toggle")!.onchange = (e) => {
    c.classList.toggle("show-grid", (e.target as HTMLInputElement).checked);
  };

  document.querySelector<HTMLInputElement>("#walk-toggle")!.onchange = (e) => {
    if (!viewer) return;
    viewer.animation = (e.target as HTMLInputElement).checked
      ? new WalkingAnimation()
      : null;
  };

  for (const cam of ["front", "side", "back", "reset"]) {
    document.querySelector<HTMLElement>(`[data-cmd="cam:${cam}"]`)!.onclick = (
      e,
    ) => {
      e.stopPropagation();
      if (!viewer) return;
      if (cam === "front") viewer.playerObject.rotation.y = 0;
      if (cam === "side") viewer.playerObject.rotation.y = Math.PI / 2;
      if (cam === "back") viewer.playerObject.rotation.y = Math.PI;
      if (cam === "reset") viewer.playerObject.rotation.y = -0.35;
    };
  }

  (c as any)._exportMerged = () => mergeCanvas.toDataURL("image/png");
  (c as any)._isSlim = () => slimModel;
}
