import type { SkinViewer } from "skinview3d";
import { CanvasTexture, DirectionalLight, Mesh, MeshBasicMaterial, PlaneGeometry } from "three";

// Свет живёт только в сцене просмотрщика. Холсты текстуры и экспорта здесь не используются.
export function studioLight(view: SkinViewer) {
  const ambient = view.globalLight.intensity;
  const front = view.cameraLight.intensity;
  const key = new DirectionalLight(0xffffff, 0);
  const rim = new DirectionalLight(0xe1efff, 0);
  const tile = document.createElement("canvas");
  tile.width = tile.height = 64;
  const ctx = tile.getContext("2d")!;
  const shade = ctx.createRadialGradient(32,32,0,32,32,32);
  shade.addColorStop(0,"#000c");
  shade.addColorStop(1,"#0000");
  ctx.fillStyle = shade;
  ctx.fillRect(0,0,64,64);
  const map = new CanvasTexture(tile);
  const floor = new Mesh(new PlaneGeometry(18,11),
    new MeshBasicMaterial({map, transparent:true, depthWrite:false}));
  floor.position.y = -16.3;
  floor.rotation.x = -Math.PI/2 + .14;
  view.scene.add(key,rim,floor);

  let visible = false, rotate = false, frame = 0, value = 0, start = 0, from = 0;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  function lighting(amount: number) {
    value = amount;
    key.position.set(-4,7,5).applyQuaternion(view.camera.quaternion);
    rim.position.set(4,3,-5).applyQuaternion(view.camera.quaternion);
    // При начале штриха завершаем обратный переход сразу.
    view.globalLight.intensity = ambient * (1 - .38 * amount);
    view.cameraLight.intensity = front * (1 - .3 * amount);
    key.intensity = 2.08 * amount;
    rim.intensity = .92 * amount;
    floor.visible = amount > 0 && view.playerObject.skin.leftLeg.visible;
    floor.material.opacity = .66 * amount;
  }
  let active = false;
  function update() {
    if (frame || !active) return;
    frame = requestAnimationFrame(now => {
      frame = 0;
      const goal = rotate ? 1 : 0;
      const t = document.body.matches(".still,.low-spec,.game-active") || reduced.matches
        ? 1 : Math.min(1,Math.max(0,(now-start)/320));
      lighting(from + (goal-from) * t*t*(3-2*t));
      if (view.renderPaused) view.render();
      if (t < 1 && value !== goal) update();
    });
  }
  function refresh() {
    active = visible && !document.hidden && !document.body.matches(".game-background") &&
      !document.querySelector("dialog[open]");
    view.canvas.closest(".model-box")?.classList.toggle("scene-paused",!active);
    view.renderPaused = !active || !view.animation;
    if (!active) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else update();
  }
  const observer = new IntersectionObserver(([entry]) => {
    if (!view.canvas.isConnected) return;
    visible = entry.isIntersecting;
    refresh();
  });
  observer.observe(view.canvas);
  const dialogs = new MutationObserver(refresh);
  document.querySelectorAll("dialog").forEach(node=>dialogs.observe(node,{attributes:true,attributeFilter:["open"]}));
  view.controls.addEventListener("change",update);
  view.canvas.addEventListener("webglcontextrestored",refresh);
  document.addEventListener("visual-budget",refresh);
  lighting(0);
  return {
    update, refresh,
    mode(next:boolean) {
      if (rotate === next) return;
      from = value;
      start = performance.now();
      rotate = next;
      update();
    },
    paint() {
      if (!rotate && value) {
        from = 0;
        lighting(0);
        update();
      }
    },
    dispose() {
      visible = active = false;
      observer.disconnect();
      dialogs.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener("visual-budget",refresh);
      view.canvas.removeEventListener("webglcontextrestored",refresh);
      view.controls.removeEventListener("change",update);
      view.scene.remove(key,rim,floor);
      floor.geometry.dispose();
      floor.material.dispose();
      map.dispose();
      key.dispose();
      rim.dispose();
    }
  };
}
