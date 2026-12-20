import { test } from "node:test";
import { strict as assert } from "node:assert";
import { normalizeState } from "../src/settings";
import { formatLastGame } from "../src/ui/last-game";

test("Последняя игра по местному времени на границе года", () => {
  const now = new Date(2026, 0, 1, 20);
  assert.equal(formatLastGame(undefined, now), "Ещё не играл");
  assert.equal(formatLastGame(new Date(2026, 0, 1, 18, 42).toISOString(), now), "Сегодня, 18:42");
  assert.equal(formatLastGame(new Date(2025, 11, 31, 9, 5).toISOString(), now), "Вчера, 09:05");
  assert.equal(formatLastGame(new Date(2025, 11, 30, 9, 5).toISOString(), now), "30.12.2025, 09:05");
});

test("Время запуска сохраняется отдельно для каждого ID", () => {
  const user = {id:"a", name:"Alex", kind:"Локальный"};
  const lastPlayedAt = new Date().toISOString();
  const history = [{user:"Alex", startedAt:lastPlayedAt, exitCode:0}];
  const users = [user, {...user, id:"b", lastPlayedAt}];
  const saved = normalizeState({users, history});
  const restored = normalizeState(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(restored.users.map(u => u.lastPlayedAt), [undefined, lastPlayedAt]);
  assert.equal(normalizeState({users:[user], history}).users[0].lastPlayedAt, lastPlayedAt);
  history[0].exitCode = -1;
  assert.equal(normalizeState({users:[user], history}).users[0].lastPlayedAt, undefined);
});
