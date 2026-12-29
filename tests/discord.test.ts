import test, { type TestContext } from "node:test";
import net from "node:net";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Pack } from "../src/settings";
import assert from "node:assert/strict";
import { DiscordPresence, encodeFrame } from "../src/discord";
import { watchRunningGame } from "../src/game-session";

test("Discord IPC frame encoding matches protocol layout", () => {
  const frame = encodeFrame(0, { v: 1, client_id: "123456789012345678" });
  const op = frame.readInt32LE(0);
  const len = frame.readInt32LE(4);
  const json = JSON.parse(frame.subarray(8, 8 + len).toString("utf8"));
  assert.equal(op, 0);
  assert.equal(len, frame.length - 8);
  assert.equal(json.v, 1);
  assert.equal(json.client_id, "123456789012345678");
});

test("DiscordPresence safely ignores disabled or missing client ID", () => {
  const rpc = new DiscordPresence();
  rpc.setConfig(false, "");
  rpc.setMenu();
  rpc.setPlaying("Demo", "1.21.1", "fabric");
  rpc.dispose();
  assert.ok(true);
});

function discordWire(t: TestContext) {
  const sent: {details:string; state?:string; timestamps?:{start:number}}[] = [];
  let socket: EventEmitter;
  t.mock.method(net, "createConnection", () => {
    socket = new EventEmitter();
    const write = (frame: Buffer) => {
      const data = JSON.parse(frame.subarray(8).toString());
      if (data.args?.activity) sent.push(data.args.activity);
      return true;
    };
    return Object.assign(socket, {write, end:write, destroy() {}, setTimeout() {}});
  });
  const rpc = new DiscordPresence();
  t.after(() => rpc.dispose());
  const ready = () => {
    socket.emit("connect");
    socket.emit("data", encodeFrame(1, {evt:"READY"}));
  };
  return {rpc, sent, ready};
}

test("Discord сохраняет сборку и время игры при возврате из трея и переподключении", t => {
  const {rpc, sent, ready} = discordWire(t);
  const id = "123456789012345678";
  const now = Date.now();
  const started = Math.floor(now/1000)-120;
  rpc.setConfig(true, id);
  ready();
  assert.equal(sent.pop()?.details, "В главном меню");
  rpc.setConfig(true, id);
  rpc.setPlaying("Перевал", "1.21.1", "fabric", "", started);
  t.mock.method(Date, "now", () => now + 5000);
  rpc.refreshPlaying();
  rpc.refreshPlaying();
  rpc.setConfig(false, id);
  rpc.setConfig(true, id);
  ready();
  assert.equal(sent.length, 3);
  for (const item of sent) {
    assert.equal(item.details, "Играет в Перевал");
    assert.equal(item.state, "Minecraft 1.21.1 · Fabric");
    assert.equal(item.timestamps?.start, started);
  }
  rpc.setMenu();
  rpc.refreshPlaying();
  assert.equal(sent.at(-1)?.details, "В главном меню");
  assert.equal(sent.at(-1)?.timestamps, undefined);
});

test("Discord после перезапуска восстанавливает живую игру до первой отправки и отслеживает выход", async t => {
  const dir = mkdtempSync(join(tmpdir(),"shd-rpc-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const {rpc, sent, ready} = discordWire(t);
  const started = Math.floor(Date.now()/1000)-100;
  const file = join(dir,"shd-game-active.tmp");
  writeFileSync(file,JSON.stringify({packId:"b",pid:process.pid,started}));
  writeFileSync(join(dir,"shd-game-invalid.tmp"),JSON.stringify({packId:"a",pid:0,started:started+1}));
  const packs = ["a","b"].map(id => ({id,name:id,mc:"1.21",loader:"forge"} as Pack));
  const sessions: (string | undefined)[] = [];
  const stop = watchRunningGame(dir, packs, game => {
    sessions.push(game?.pack.id);
    if (!game) return rpc.setMenu();
    const {pack, started} = game;
    rpc.setPlaying(pack.name, pack.mc, pack.loader, pack.cover, started);
  });
  t.after(stop);
  rpc.setConfig(true,"123456789012345678");
  ready();
  assert.equal(sent.length,1);
  assert.equal(sent[0].details,"Играет в b");
  assert.equal(sent[0].timestamps?.start,started);
  unlinkSync(file);
  for (let i=0; i<45 && sent.length<2; i++) await new Promise(r => setTimeout(r,100));
  assert.equal(sent.at(-1)?.details,"В главном меню");
  assert.deepEqual(sessions, ["b", undefined]);
});
