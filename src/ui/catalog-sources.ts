export type SourceRef = {source:string; key:string; type:string};
export const providers:Record<string,string> = {mr:"Modrinth",cf:"CurseForge"};
export const idOf = (item:{source:string;key:string}) => item.source + ":" + item.key;
const pairs = new Map<string,string>();
try {
  for (const [cf,mr] of JSON.parse(localStorage.getItem("catalog-pairs") || "[]"))
    if (/^cf:\d+$/.test(cf) && /^mr:[\w-]+$/.test(mr)) pairs.set(cf,mr);
} catch { /* Повреждённый кэш будет восстановлен поиском. */ }
export const canonical = (id:string) => pairs.get(id) || id;

export function rememberPairs(rows:any[]) {
  for (const row of rows) if (row.alternative) pairs.set(idOf(row.alternative),idOf(row));
  while (pairs.size > 1000) pairs.delete(pairs.keys().next().value!);
  try { localStorage.setItem("catalog-pairs",JSON.stringify([...pairs])); } catch {}
}

export function sources(item:any) {
  return item.alternative ? [item,item.alternative] : [item];
}
export function labels(item:any) {
  return sources(item).map(x=>'<span class="provider-tag '+(x.source==="cf"?"cf":"mr")+'">'+(providers[x.source] || "")+'</span>').join(" ");
}
export function mergeVersions(entries:any[]) {
  const versions:any[] = [];
  for (const {item,info} of entries) for (const v of info.versions) {
    const copy = {...v,source:item.source,key:item.key};
    const existing = v.sha1 && versions.find(x=>x.sha1===v.sha1 && x.source!==item.source);
    if (!existing) versions.push(copy);
    else {
      const variants = [...(existing.variants || [{...existing}]),copy];
      if ((!existing.compatible && v.compatible) || (!existing.available && v.available && !existing.compatible))
        Object.assign(existing,copy);
      existing.both = true;
      existing.variants = variants;
    }
  }
  versions.sort((a,b)=>Date.parse(b.datePublished)-Date.parse(a.datePublished));
  const best = versions.find(x=>x.compatible && x.releaseType==="release");
  if (best) best.recommended=true;
  return versions;
}
