export const ACCENT_SWATCHES = [
  "#9d7bff",
  "#44e2ed",
  "#5be0a8",
  "#f4be6a",
  "#f472b6",
  "#60a5fa",
];

export const presets = [
  { name: "Северное сияние", stops: ["#0d9488", "#6366f1"] },
  { name: "Изумрудная тень", stops: ["#090d0b", "#10b981"] },
  { name: "Призма", stops: ["#ec4899", "#8b5cf6", "#06b6d4", "#10b981"] },
  { name: "Закат в горах", stops: ["#4c1d95", "#d97706"] },
  { name: "Киберпанк", stops: ["#1e3a8a", "#db2777"] },
  { name: "Обсидиан", stops: ["#0f172a", "#334155"] },
];
export const gradient = (stops: string[]) => `linear-gradient(125deg, ${stops.join(", ")})`;

export function matchPreset(color: string, end?: string) {
  return presets.find(({stops}) => stops[0] === color.toLowerCase()
    && (end === undefined || stops[stops.length - 1] === end.toLowerCase()));
}

export function accentFill(color: string, end: string) {
  if (color === end) return color;
  return gradient(matchPreset(color, end)?.stops ?? [color, end]);
}
