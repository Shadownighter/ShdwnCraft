import test from "node:test";
import assert from "node:assert/strict";
import { DiscordPresence, encodeFrame } from "../src/discord";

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
