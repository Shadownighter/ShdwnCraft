import { PackIcon as originalIcon, packIconImageUrl } from "./components";
import { normalizePackIconColor, type Pack, type PackEmblem } from "../settings";
import { createCustomSelect, type CustomSelectOption } from "./select";
import { loaderLabel, store } from "./store";

// Оригинальные иконки 128×128 из assets/icons/packs.
const png = (name: string) => new URL(`../../assets/icons/packs/${name}.png`, import.meta.url).href;

export const loaderPng: Record<string, string> = {
  vanilla: png("grass"),
  forge: png("forge"),
  fabric: png("fabric"),
  neoforge: png("neoforge"),
  quilt: png("quilt"),
  mojang: png("mojang"),
};

export const emblems: { id: PackEmblem; label: string; color: string; url: string }[] = [
  { id: "cube", label: "Дёрн", color: "#76a652", url: png("grass") },
  { id: "sword", label: "Крипер", color: "#619554", url: png("creeper") },
  { id: "gear", label: "Земля", color: "#a4734d", url: png("dirt") },
  { id: "portal", label: "Forge", color: "#6d8ab8", url: png("forge") },
  { id: "potion", label: "Mojang", color: "#be565d", url: png("mojang") },
  { id: "crystal", label: "Fabric", color: "#b8aa8b", url: png("fabric") },
  { id: "bolt", label: "NeoForge", color: "#c28455", url: png("neoforge") },
  { id: "star", label: "Quilt", color: "#9678be", url: png("quilt") },
  { id: "crafting-table", label: "Верстак", color: "#b58a50", url: png("crafting-table") },
  { id: "tnt", label: "ТНТ", color: "#ba635a", url: png("tnt") },
  { id: "herobrine", label: "Херобрин", color: "#a38b7d", url: png("herobrine") },
  { id: "diamond-pickaxe", label: "Алмазная кирка", color: "#56a6ad", url: png("diamond-pickaxe") },
  { id: "totem", label: "Тотем", color: "#b9a25e", url: png("totem") },
  { id: "elytra", label: "Элитра", color: "#8193a7", url: png("elytra") },
  { id: "missing", label: "Ошибка", color: "#9c639e", url: png("missing") },
  { id: "diamond", label: "Алмаз", color: "#64b4b8", url: png("diamond") },
];

type IconAppearance = Pick<Pack, "icon" | "loader" | "iconColor"> & { autoIconUrl?: string };

const loaderEmblem: Record<string, PackEmblem> = {
  vanilla: "cube", forge: "portal", fabric: "crystal", neoforge: "bolt", quilt: "star",
};
const imageColors = new Map<string, Promise<string | null>>();
const pendingCardColors = new WeakMap<HTMLElement, IconAppearance>();

export function defaultPackAccent(pack: IconAppearance) {
  const id = pack.icon.startsWith("emblem:") ? pack.icon.slice(7) : loaderEmblem[pack.loader];
  return emblems.find(emblem => emblem.id === id)?.color ?? "neutral";
}

export function packAccentRgb(color: string) {
  const hex = normalizePackIconColor(color);
  if (!hex || hex === "neutral") return "142, 142, 142";
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(", ");
}

export function packAccentStyle(pack: IconAppearance) {
  return "--pack-accent:" + packAccentRgb(normalizePackIconColor(pack.iconColor) ?? defaultPackAccent(pack));
}

export function samplePackAccent(pack: IconAppearance) {
  if (pack.icon.startsWith("emblem:")) return null;
  const url = packIconImageUrl({
    icon: pack.icon,
    autoIconUrl: pack.icon === "auto" ? pack.autoIconUrl : undefined,
  });
  if (!url) return null;
  const cached = imageColors.get(url);
  if (cached) return cached;

  const sampled = new Promise<string | null>(resolve => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onerror = () => resolve(null);
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(null);

      try {
        const square = Math.min(image.naturalWidth, image.naturalHeight);
        ctx.drawImage(image, (image.naturalWidth - square) / 2, (image.naturalHeight - square) / 2,
          square, square, 0, 0, 16, 16);
        const pixels = ctx.getImageData(0, 0, 16, 16).data;
        let weightSum = 0;
        const rgb = [0, 0, 0];
        for (let i = 0; i < pixels.length; i += 4) {
          const [r, g, b, alpha] = pixels.subarray(i, i + 4);
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const light = (min + max) / 510;
          const weight = alpha / 255 * (0.12 + (max - min) / 255) * (1 - Math.abs(light * 2 - 1));
          rgb[0] += r * weight;
          rgb[1] += g * weight;
          rgb[2] += b * weight;
          weightSum += weight;
        }
        if (!weightSum) return resolve(null);
        const subdued = rgb.map(channel => Math.round(channel / weightSum * 0.72 + 128 * 0.28));
        resolve("#" + subdued.map(channel => channel.toString(16).padStart(2, "0")).join(""));
      } catch {
        resolve(null);
      }
    };
    image.src = url;
  });
  if (imageColors.size >= 80) imageColors.delete(imageColors.keys().next().value!);
  imageColors.set(url, sampled);
  return sampled;
}

export function updateSampledPackAccents(container: HTMLElement) {
  const packs = new Map(store.state.packs.map(pack => [pack.id, pack]));
  container.querySelectorAll<HTMLElement>(":is(.pack-grid-card, .recent-card)[data-pack-id]").forEach(card => {
    const pack = packs.get(card.dataset.packId || "");
    if (!pack || pendingCardColors.get(card) === pack) return;
    pendingCardColors.set(card, pack);
    card.style.setProperty("--pack-accent", packAccentRgb(normalizePackIconColor(pack.iconColor) ?? defaultPackAccent(pack)));
    if (normalizePackIconColor(pack.iconColor)) return;
    void samplePackAccent(pack)?.then(color => {
      if (color && card.isConnected && pendingCardColors.get(card) === pack) {
        card.style.setProperty("--pack-accent", packAccentRgb(color));
      }
    });
  });
}

export function packArtIcon(url: string, size: number) {
  return `<img class="pack-art-icon" aria-hidden="true" alt="" src="${url}" width="${size}" height="${size}" style="width:${size}px;height:${size}px">`;
}

export function PackIcon(pack: Parameters<typeof originalIcon>[0], size: number) {
  if (typeof pack === "string") return originalIcon(pack, size);
  const emblem = emblems.find((e) => pack.icon === "emblem:" + e.id);
  if (emblem) return packArtIcon(emblem.url, size);
  if (packIconImageUrl(pack)) return originalIcon(pack, size);
  if (!pack.icon || pack.icon === "auto") {
    const lp = loaderPng[pack.loader || "vanilla"];
    if (lp) return packArtIcon(lp, size);
  }
  return originalIcon(pack, size);
}

export function packSelectIcon(pack: Parameters<typeof PackIcon>[0], size: 20 | 24 | 28) {
  return `<span class="picker-icon" aria-hidden="true" style="--picker-size:${size}px">${PackIcon(pack, size)}</span>`;
}

export function packOption(pack: typeof store.state.packs[number], hero = false): CustomSelectOption {
  return {
    value: pack.id,
    label: pack.name,
    detail: `${loaderLabel(pack.loader)} · ${pack.mc}`,
    image: packSelectIcon(pack, 20),
    menuImage: hero ? packSelectIcon(pack, 28) : undefined,
  };
}

export function packSelect(id: string, current: string, label = "Целевая сборка", showLabel = false) {
  return createCustomSelect(id, label, store.state.packs.map(pack => packOption(pack)), current, { showLabel });
}
