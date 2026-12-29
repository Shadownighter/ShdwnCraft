import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { defaults } from "../src/settings";

const dom = new JSDOM("");
Object.assign(globalThis,{window:dom.window,document:dom.window.document});
test.after(()=>dom.window.close());

test("Панорама движется только на активной главной странице вне игры", async t => {
  const { syncMist } = await import("../src/ui/scenes");
  const {window} = dom;
  const root = window.document.createElement("div");
  root.className = "home-overview";
  root.innerHTML = '<div class="pass"><i class="pass-ridge"></i><i class="pass-light"></i><i class="pass-fog"></i></div>';
  document.body.append(root);
  const ridge = root.querySelector<HTMLElement>(".pass-ridge")!;
  const fog = root.querySelector<HTMLElement>(".pass-fog")!;
  const light = root.querySelector<HTMLElement>(".pass-light")!;
  const old = globalThis.matchMedia;
  globalThis.matchMedia = () => ({matches:false} as MediaQueryList);
  t.after(() => {
    globalThis.matchMedia = old;
    root.remove();
    document.body.className = "";
    syncMist();
  });
  t.mock.getter(document, "hidden", () => false);
  t.mock.method(document, "hasFocus", () => true);
  let now = 0;
  t.mock.method(performance,"now",() => now);
  let next: (() => void) | undefined;
  t.mock.method(window,"setTimeout",(fn:()=>void) => {next=fn; return 1;});
  t.mock.method(window,"clearTimeout",() => {next=undefined;});
  syncMist();
  const initial = [fog.style.transform,light.style.transform,ridge.style.transform];
  now += 125;
  next!();
  assert.notEqual(fog.style.transform, initial[0]);
  assert.notEqual(light.style.transform, initial[1]);
  assert.notEqual(ridge.style.transform, initial[2]);
  for (const mode of ["low-spec","still","game-active"]) {
    document.body.className = mode;
    syncMist();
    assert.equal(next,undefined);
  }
  document.body.className = "";
  root.remove();
  syncMist();
  assert.equal(next,undefined);
});

test("Запуск использует только прогресс выбранной сборки, включая 0%, и ждёт сигнал игры", async () => {

    const {store} = await import("../src/ui/store");
    const {homePlayState,renderHome} = await import("../src/ui/pages/home");
    const pack = {id:"a",name:"Лес",mc:"1.21.1",icon:"auto",loader:"vanilla",ram:4096};
    Object.assign(store, {state:{...defaults,current:"a",packs:[pack],mb:16384,playing:false,
      active:"test",users:[{id:"test",name:"Test",kind:"Локальный"}]},
      lastProgress:{text:"Мод",stage:"catalog",percent:88}});
    assert.equal(homePlayState().label,"Играть");
    store.launchingPackId = pack.id;
    store.launchProgress = {text:"Авторизация",stage:"auth",launchPackId:"a"};
    assert.equal(homePlayState().label,"Авторизация");
    for (const percent of [0,12,100]) {
      store.launchProgress.percent = percent;
      assert.equal(homePlayState().label,"Загрузка "+percent+"%");
      assert.equal(homePlayState().playing,false);
      assert.equal(homePlayState().locked,true);
    }
    store.launchProgress.percent = NaN;
    assert.equal(homePlayState().pct,null);
    store.launchProgress = {text:"<div>",launchPackId:"a"};
    assert.ok(!renderHome().includes('class="play-label"><div>'));
    store.launchProgress = {text:"Файлы",launchPackId:"b",percent:75};
    assert.equal(homePlayState().pct,null);
    store.state.playing = true;
    store.state.playingPackId = "a";
    assert.equal(homePlayState().label,"Игра запущена");
    assert.equal(homePlayState().busy,false);
    store.launchingPackId="";
    store.state.playing=false;
    assert.equal(homePlayState().locked,false);

});

test("Обложка сохраняет пропорции баннера и кадрирование при разном масштабе", async () => {
  const {coverRect,matchesCover} = await import("../src/ui/cover-preview");
  const {store} = await import("../src/ui/store");
  const shot = {file:"кадр.png",packId:"b",packName:"B",url:"",mtime:"",sizeBytes:5};
  const button = document.createElement("button");
  Object.assign(button.dataset,{coverTarget:"a",coverSource:"b",coverFile:shot.file});
  Object.assign(store,{state:{current:"a",packs:[{id:"a"},{id:"b"}]}});
  assert.ok(matchesCover(button,shot));
  assert.ok(!matchesCover(button,{...shot,file:"другой.png"}));
  store.state.current = "b";
  assert.ok(!matchesCover(button,shot));
  for (const scale of [.8,1,1.25,2]) {
    const r = coverRect(1920,1080,320,180,1200*scale,360*scale,.5,.35);
    assert.ok(Math.abs(r.width-320)<.001 && Math.abs(r.height-96)<.001);
    assert.ok(Math.abs(r.top-29.4)<.001);
  }
  const wide = coverRect(4000,1000,320,180,1200,400,.5,.35);
  assert.ok(Math.abs(wide.left-40)<.001 && Math.abs(wide.width-240)<.001);
  assert.equal(wide.top,50);
  assert.equal(wide.height,80);
});
