import test from "node:test";
import assert from "node:assert/strict";
import { chooseFeatures, installedFeature, featureBadge, titleKey } from "../src/ui/featured";
import type { Pack } from "../src/settings";

const sky = {source:"mr",key:"xyz",name:"Sky Pack",gallery:"https://cdn.modrinth.com/data/xyz/sky.jpg"};
test("Витрина исключает повторные рекомендации и скрытые проекты с обеих площадок",()=>{
  const cf = {...sky,name:"Sky-Pack",source:"cf",key:"123"};
  const rows = [sky,cf,...Array.from({length:12},(_,i)=>({...sky,key:String(i),name:"RPG "+i}))];
  assert.equal(chooseFeatures(rows,[]).length,8);
  assert.equal(chooseFeatures(rows,[])[1].name,"RPG 0");
  assert.equal(chooseFeatures(rows,[titleKey(sky.name)])[0].name,"RPG 0");
});

test("Играть предлагается по идентификатору проекта или уникальному совпадению названия и обложки",()=>{
  const old = {id:"abc",name:sky.name,cover:sky.gallery} as Pack;
  assert.equal(installedFeature(sky,[{...old,cover:""}]),undefined);
  assert.equal(installedFeature(sky,[old]),old);
  assert.equal(installedFeature(sky,[old,old]),undefined);
  assert.equal(installedFeature(sky,[{...old,name:"Моя сборка",catalogProject:"mr:xyz"}])?.id,"abc");
  assert.equal(installedFeature(sky,[{...old,catalogProject:"cf:xyz"}]),undefined);
});

test("Витрина учитывает категорию, свежесть и назначение сборки",()=>{
  const now = Date.parse("2026-03-05");
  assert.equal(featureBadge(sky,"Хоррор",now),"Хоррор");
  assert.equal(featureBadge({...sky,created:"2026-03-01"},"",now),"Новинка");
  assert.equal(featureBadge({...sky,updated:"2026-03-01"},"",now),"Недавно обновлено");
  assert.equal(featureBadge({...sky,categories:["optimization"]},"",now),"Оптимизация FPS");
});
