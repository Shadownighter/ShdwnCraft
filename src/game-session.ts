import { readdirSync, readFileSync, watchFile, unwatchFile } from "node:fs";
import { join } from "node:path";
import type { Pack } from "./settings";

// При полном перезапуске лаунчера статус восстанавливается только для живой
// игры. Временный файл принадлежит модулю игры до завершения процесса Java.
function runningGame(directory: string, packs: Pack[]) {
  let newest: {pack: Pack; started: number; file: string} | undefined;
  let entries;
  try { entries = readdirSync(directory, {withFileTypes:true}); } catch { return; }
  for (const entry of entries) {
    if (!entry.isFile() || !/^shd-game-[\w-]+\.tmp$/.test(entry.name)) continue;
    const file = join(directory, entry.name);
    try {
      const {packId, pid, started} = JSON.parse(readFileSync(file, "utf8"));
      const pack = packs.find(p => p.id === packId);
      if (!pack || !Number.isSafeInteger(pid) || pid <= 0 || !Number.isSafeInteger(started) ||
          started <= (newest?.started ?? 0) || started > Date.now()/1000) continue;
      process.kill(pid, 0); // Проверка существования процесса без отправки сигнала.
      newest = {pack, started, file};
    } catch { /* Игра уже закрылась или файл ещё не записан. */ }
  }
  return newest;
}

// Игра запущена предыдущим экземпляром лаунчера. Следим за ней и без Discord.
export function watchRunningGame(directory: string, packs: Pack[],
  changed: (game: ReturnType<typeof runningGame>) => void) {
  let stop: (() => void) | undefined;
  const update = () => {
    stop?.();
    stop = undefined;
    const game = runningGame(directory, packs);
    if (game) {
      const {file} = game;
      const check = (stat: import("node:fs").Stats) => {
        if (!stat.nlink && stop === unsubscribe) update();
      };
      const unsubscribe = () => unwatchFile(file, check);
      stop = unsubscribe;
      watchFile(file, {persistent:false, interval:1500}, check);
    }
    changed(game);
  };
  update();
  return () => {
    stop?.();
    stop = undefined;
  };
}
