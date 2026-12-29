import { canonical } from "./catalog-sources";
import type { Pack } from "../settings";

export const projectKey = (item:any) => canonical(item.source + ":" + item.key);
export const titleKey = (name:string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export function installedFeature(item:any, packs:Pack[]) {
  const linked = packs.filter(p => p.catalogProject && canonical(p.catalogProject) === projectKey(item));
  if (linked.length) return linked[0];
  // Для старых установок проверяем адрес обложки вместе с названием.
  const matches = packs.filter(p => !p.catalogProject && p.cover && p.cover === item.gallery &&
    titleKey(p.name) === titleKey(item.name));
  return matches.length === 1 ? matches[0] : undefined;
}

export function chooseFeatures(rows:any[], hidden:string[]) {
  const seen = new Set<string>();
  return rows.filter(item => {
    if (!item?.name || !item.key) return false;
    const id = projectKey(item), name = titleKey(item.name);
    if (hidden.includes(name) || seen.has(name) || seen.has(id)) return false;
    seen.add(name);
    seen.add(id);
    return true;
  }).slice(0,8);
}

export function featureBadge(item:any, category:string, now=Date.now()) {
  if (category) return category;
  const recent = (date:string, days:number) => {
    const age = now - Date.parse(date);
    return age >= 0 && age < days * 86400000;
  };
  if (recent(item.created,30)) return "Новинка";
  if (item.categories?.includes("optimization")) return "Оптимизация FPS";
  if (recent(item.updated,14)) return "Недавно обновлено";
  return "Популярная сборка";
}
