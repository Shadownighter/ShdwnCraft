/**
 * Переводит 3D UV-координату попадания луча в точный пиксель развёртки 64×64,
 * ограничивая координату границами грани, чтобы не задеть соседние грани куба.
 */
export function uvToSkinPixel(
  u: number,
  v: number,
  uMin: number,
  uMax: number,
  vMin: number,
  vMax: number,
  size = 64,
): { x: number; y: number } {
  const pxMin = Math.max(0, Math.min(size - 1, Math.round(uMin * size)));
  const pxMax = Math.max(pxMin, Math.min(size - 1, Math.round(uMax * size) - 1));
  const pyMin = Math.max(0, Math.min(size - 1, Math.round((1 - vMax) * size)));
  const pyMax = Math.max(pyMin, Math.min(size - 1, Math.round((1 - vMin) * size) - 1));
  const rawX = Math.floor(u * size);
  const rawY = Math.floor((1 - v) * size);
  return {
    x: Math.max(pxMin, Math.min(pxMax, rawX)),
    y: Math.max(pyMin, Math.min(pyMax, rawY)),
  };
}
