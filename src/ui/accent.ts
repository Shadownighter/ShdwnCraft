import { accentFill } from "./palette";
import type { State } from "../settings";

export function resolveAccent(state: Pick<State, "color" | "accentMode" | "accentEnd">, skin?: string | null) {
  const color = state.accentMode === "skin" && skin ? skin : state.color;
  return { color, end: state.accentMode === "gradient" ? state.accentEnd : color };
}

export function applyAccent(hex: string, end = hex) {
  if (!/^#[a-f0-9]{6}$/i.test(hex)) return;
  const style = document.documentElement.style;
  const color = hex.toLowerCase();
  if (!/^#[a-f0-9]{6}$/i.test(end)) end = color;
  if (style.getPropertyValue("--accent") === color && style.getPropertyValue("--accent-end") === end) return;
  style.setProperty("--accent-end", end);
  style.setProperty("--accent-fill", accentFill(color, end));
  const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  style.setProperty("--a", color);
  style.setProperty("--accent", color);
  style.setProperty("--accent-rgb", rgb.join(", "));
  style.setProperty("--accent-hover", "color-mix(in srgb, var(--accent) 84%, white)");
  style.setProperty("--accent-glow", "color-mix(in srgb, color-mix(in srgb, var(--accent), var(--accent-end)) 30%, transparent)");
  const [r, g, b] = rgb.map(c => c / 255).map(c =>
    c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  style.setProperty("--on-accent", .2126*r + .7152*g + .0722*b < .14 ? "#fff" : "#0b0e18");
}
