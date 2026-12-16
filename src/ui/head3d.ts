import {
  BackSide,
  BoxGeometry,
  Color,
  FrontSide,
  Group,
  LinearSRGBColorSpace,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  NoColorSpace,
  NoToneMapping,
  OrthographicCamera,
  Scene,
  Texture,
  Vector2,
  WebGLRenderer,
  type BufferAttribute,
} from "three";
import { AvatarHead, esc } from "./components";
import { store } from "./store";

const RENDER_SIZE = 256;
const SHADE_FACTORS = [0.76, 0.76, 1.0, 0.68, 0.94, 0.72];

const head3dCache = new Map<string, string>();
const head3dPending = new Map<string, Promise<string | null>>();

function setHeadUVs(
  box: BoxGeometry,
  u: number,
  v: number,
  texW: number,
  texH: number,
): void {
  const toFaceVertices = (x1: number, y1: number, x2: number, y2: number) => [
    new Vector2(x1 / texW, 1.0 - y2 / texH),
    new Vector2(x2 / texW, 1.0 - y2 / texH),
    new Vector2(x2 / texW, 1.0 - y1 / texH),
    new Vector2(x1 / texW, 1.0 - y1 / texH),
  ];
  const top = toFaceVertices(u + 8, v, u + 16, v + 8);
  const bottom = toFaceVertices(u + 16, v, u + 24, v + 8);
  const left = toFaceVertices(u, v + 8, u + 8, v + 16);
  const front = toFaceVertices(u + 8, v + 8, u + 16, v + 16);
  const right = toFaceVertices(u + 16, v + 8, u + 24, v + 16);
  const back = toFaceVertices(u + 24, v + 8, u + 32, v + 16);

  const uvAttr = box.attributes.uv as BufferAttribute;
  const uvRight = [right[3], right[2], right[0], right[1]];
  const uvLeft = [left[3], left[2], left[0], left[1]];
  const uvTop = [top[3], top[2], top[0], top[1]];
  const uvBottom = [bottom[0], bottom[1], bottom[3], bottom[2]];
  const uvFront = [front[3], front[2], front[0], front[1]];
  const uvBack = [back[3], back[2], back[0], back[1]];

  const newUVData: number[] = [];
  for (const uvArray of [uvRight, uvLeft, uvTop, uvBottom, uvFront, uvBack]) {
    for (const uv of uvArray) {
      newUVData.push(uv.x, uv.y);
    }
  }
  uvAttr.set(new Float32Array(newUVData));
  uvAttr.needsUpdate = true;
}

interface HeadRig {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: OrthographicCamera;
  matsBase: MeshBasicMaterial[];
  matsBack: MeshBasicMaterial[];
  matsFront: MeshBasicMaterial[];
  headMesh: Mesh;
  head2Back: Mesh;
  head2Front: Mesh;
  geoBase64: BoxGeometry;
  geoOuter64: BoxGeometry;
  geoBase32: BoxGeometry;
  geoOuter32: BoxGeometry;
}

let rig: HeadRig | null | undefined;

function getRig(): HeadRig | null {
  if (rig !== undefined) return rig;
  try {
    const renderer = new WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(1);
    renderer.setSize(RENDER_SIZE, RENDER_SIZE, false);
    renderer.toneMapping = NoToneMapping;
    renderer.outputColorSpace = LinearSRGBColorSpace;

    const scene = new Scene();
    const camera = new OrthographicCamera(-6.5, 6.5, 6.5, -6.5, 0.1, 100);
    camera.position.set(0, 0, 30);
    camera.lookAt(0, 0, 0);

    const headGroup = new Group();
    headGroup.rotation.order = "XYZ";
    headGroup.rotation.x = 0.25;
    headGroup.rotation.y = 0.44;
    scene.add(headGroup);

    const geoBase64 = new BoxGeometry(8, 8, 8);
    setHeadUVs(geoBase64, 0, 0, 64, 64);
    const geoOuter64 = new BoxGeometry(9, 9, 9);
    setHeadUVs(geoOuter64, 32, 0, 64, 64);

    const geoBase32 = new BoxGeometry(8, 8, 8);
    setHeadUVs(geoBase32, 0, 0, 64, 32);
    const geoOuter32 = new BoxGeometry(9, 9, 9);
    setHeadUVs(geoOuter32, 32, 0, 64, 32);

    const matsBase = SHADE_FACTORS.map(
      (s) =>
        new MeshBasicMaterial({
          color: new Color().setRGB(s, s, s),
          side: FrontSide,
          transparent: false,
        }),
    );

    const matsBack = SHADE_FACTORS.map(
      (s) =>
        new MeshBasicMaterial({
          color: new Color().setRGB(s * 0.85, s * 0.85, s * 0.85),
          side: BackSide,
          transparent: true,
          alphaTest: 0.01,
          depthWrite: true,
        }),
    );

    const matsFront = SHADE_FACTORS.map(
      (s) =>
        new MeshBasicMaterial({
          color: new Color().setRGB(s, s, s),
          side: FrontSide,
          transparent: true,
          alphaTest: 0.01,
          depthWrite: true,
        }),
    );

    const headMesh = new Mesh(geoBase64, matsBase);
    headMesh.renderOrder = 0;
    const head2Back = new Mesh(geoOuter64, matsBack);
    head2Back.renderOrder = 1;
    const head2Front = new Mesh(geoOuter64, matsFront);
    head2Front.renderOrder = 2;

    headGroup.add(headMesh, head2Back, head2Front);

    rig = {
      renderer,
      scene,
      camera,
      matsBase,
      matsBack,
      matsFront,
      headMesh,
      head2Back,
      head2Front,
      geoBase64,
      geoOuter64,
      geoBase32,
      geoOuter32,
    };
    return rig;
  } catch {
    rig = null;
    return null;
  }
}

function hasTransparentHatPixel(img: HTMLImageElement): boolean {
  const scale = Math.max(1, Math.floor(img.naturalWidth / 64));
  const sx = 32 * scale;
  const sy = 0;
  const sw = 32 * scale;
  const sh = 16 * scale;
  if (sx + sw > img.naturalWidth || sy + sh > img.naturalHeight) return false;
  const cv = document.createElement("canvas");
  cv.width = sw;
  cv.height = sh;
  const ctx = cv.getContext("2d");
  if (!ctx) return false;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  const data = ctx.getImageData(0, 0, sw, sh).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) return true;
  }
  return false;
}

function renderHeadToDataUrl(img: HTMLImageElement): string | null {
  const r = getRig();
  if (!r || !img.naturalWidth || !img.naturalHeight) return null;

  const isLegacy32 = img.naturalHeight * 2 === img.naturalWidth;
  const showOuter = !isLegacy32 || hasTransparentHatPixel(img);

  r.headMesh.geometry = isLegacy32 ? r.geoBase32 : r.geoBase64;
  r.head2Back.geometry = isLegacy32 ? r.geoOuter32 : r.geoOuter64;
  r.head2Front.geometry = isLegacy32 ? r.geoOuter32 : r.geoOuter64;
  r.head2Back.visible = showOuter;
  r.head2Front.visible = showOuter;

  const texture = new Texture(img);
  texture.colorSpace = NoColorSpace;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  for (const m of r.matsBase) {
    m.map = texture;
    m.needsUpdate = true;
  }
  for (const m of r.matsBack) {
    m.map = texture;
    m.needsUpdate = true;
  }
  for (const m of r.matsFront) {
    m.map = texture;
    m.needsUpdate = true;
  }

  try {
    r.renderer.setClearColor(0x000000, 0);
    r.renderer.clear();
    r.renderer.render(r.scene, r.camera);
    return r.renderer.domElement.toDataURL("image/png");
  } catch {
    return null;
  } finally {
    texture.dispose();
  }
}

function loadAndRenderHead3D(skinUrl: string): Promise<string | null> {
  if (head3dCache.has(skinUrl)) {
    return Promise.resolve(head3dCache.get(skinUrl)!);
  }
  const existing = head3dPending.get(skinUrl);
  if (existing) return existing;

  const task = new Promise<string | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const dataUrl = renderHeadToDataUrl(img);
      if (dataUrl) head3dCache.set(skinUrl, dataUrl);
      head3dPending.delete(skinUrl);
      resolve(dataUrl);
    };
    img.onerror = () => {
      head3dPending.delete(skinUrl);
      resolve(null);
    };
    img.src = skinUrl;
  });

  head3dPending.set(skinUrl, task);
  return task;
}

export function hydrateHead3D(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>("span.head3d-wrap[data-head3d-src]").forEach((el) => {
    const skinUrl = el.dataset.head3dSrc || "";
    if (!skinUrl) return;
    void loadAndRenderHead3D(skinUrl).then((dataUrl) => {
      if (!dataUrl || !el.isConnected || el.dataset.head3dSrc !== skinUrl) return;
      el.innerHTML = `<img class="head3d-img" src="${dataUrl}" alt="">`;
      delete el.dataset.head3dSrc;
    });
  });
}

export function Head3D(
  user: { name: string; skinUrl?: string; headUrl?: string },
  size: number,
): string {
  const skinUrl = user.skinUrl || store.state?.defaultSteveUrl || "";
  if (!skinUrl) return AvatarHead(user, size);

  const cached = head3dCache.get(skinUrl);
  if (cached) {
    return `<span class="head3d-wrap" style="--head:${size}px" aria-hidden="true"><img class="head3d-img" src="${cached}" alt=""></span>`;
  }

  window.requestAnimationFrame(() => hydrateHead3D());
  return `<span class="head3d-wrap" style="--head:${size}px" data-head3d-src="${esc(skinUrl)}" aria-hidden="true">${AvatarHead(user, size)}</span>`;
}
