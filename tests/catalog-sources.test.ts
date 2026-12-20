import { test } from "node:test";
import { strict as assert } from "node:assert";
import { canonical, mergeVersions, rememberPairs } from "../src/ui/catalog-sources";

test("Одна запись в списке для подтверждённых площадок", () => {
  rememberPairs([{source:"mr",key:"abc",alternative:{source:"cf",key:"12345"}}]);
  assert.equal(canonical("cf:12345"), canonical("mr:abc"));
  assert.notEqual(canonical("cf:12346"), canonical("mr:abc"));
});

test("Совпадающие файлы сохраняют оба источника, новый бета-релиз не выбирается автоматически", () => {
  const file = {sha1:"shared",id:"1",datePublished:"2025-01-01",compatible:true,available:true,releaseType:"release"};
  const entries = [
    {item:{source:"mr",key:"abc"},info:{versions:[file]}},
    {item:{source:"cf",key:"123"},info:{versions:[
      {...file,id:"2"}, {...file,id:"3",sha1:"other",datePublished:"2025-02-01",releaseType:"beta"},
    ]}},
  ];
  const versions = mergeVersions(entries);
  assert.equal(versions.length,2);
  assert.equal(versions[1].variants.length,2);
  assert.equal(versions.find(v=>v.recommended).source,"mr");
  entries[1].info.versions[1].releaseType="release";
  assert.equal(mergeVersions(entries).find(v=>v.recommended).source,"cf");
});
