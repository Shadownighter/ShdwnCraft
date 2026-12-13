# ShdwnCraft · 1.0.0-rc.1 · Архитектура

## 1. Общая схема

Приложение построено на связке **Electron + TypeScript + Vite** (оболочка, UI, файловая система, защита секретов, обновления) и изолированного **CPython 3.13.12 + minecraft-launcher-lib 8.0** (установка Minecraft, Java, загрузчиков, каталог Modrinth/CurseForge, запуск игры).

- `src/main.ts` — главный процесс Electron:
  - Регистрация локальной схемы `shd-local://bg/<file>` для безопасной загрузки пользовательского фона из `userData/backgrounds/`.
  - IPC-шлюзы `shd` и `shd-cancel` с проверкой `senderFrame` и `entry` URL.
  - Очередь загрузок (`enqueue`, `retryQueue`, `clearQueue`) с поддержкой отмены активного дочернего процесса Python (`taskkill /T /F` на Windows).
  - Управление сборками (`library.json` с миграцией `normalizeState`), резервными копиями миров (`backups/<packId>/<timestamp>/` + `backup-meta.json`, лимит хранения с защитой единственной копии), историей запусков, игровым временем и подсчётом места на диске.
  - Диагностика вылетов (`analyzeCrash`, `sanitizeReport`) и явные состояния автообновлений через `electron-updater`.
- `src/preload.ts` — минимальный `contextBridge` (`call`, `cancel`, `progress`, `queue`) без доступа к Node.js из renderer.
- `src/ui.ts`, `src/style.css`, `src/i18n.ts` — интерфейс без внешних фреймворков:
  - Словарь `ru` в `src/i18n.ts` для будущего перевода.
  - 4 темы (`night`, `lagoon`, `graphite`, `obsidian`), настройка акцента, пользовательский фон, отключаемые анимации и режим для слабых ПК (`lowSpec`).
  - Неблокирующий прогресс-док со скоростью, ETA, очередью и кнопкой «Отмена»; toast-уведомления; 3-колоночная студия скинов на базе `skinview3d`.
- `src/settings.ts` — типы данных, валидация, расчёт рекомендуемой RAM и `normalizeState`.
- `src/integrations.ts` — валидация и изоляция переменных `SHD_*` (в процесс игры `SHD_*` не передаются).
- `src/diagnostics.ts` — распознавание частых причин сбоев Minecraft и очистка отчётов от приватных данных.
- `core/engine.py` — рабочий процесс Python:
  - `TimedSession` с пулом `HTTPAdapter(pool_connections=32, pool_maxsize=32)` и автоматическим `Retry` при обрывах соединений.
  - Установка версий Mojang, Java-рантаймов, загрузчиков (`fabric`, `forge`, `neoforge`, `quilt`), запуск игры с записью вывода в `logs/launcher-launch.log` и передачей хвоста лога при ненулевом коде возврата.
- `core/catalog.py` — работа с Modrinth v2 и CurseForge v1:
  - Поиск с сортировкой и категориями, предпросмотр совместимости (`projectInfo`), пресеты оптимизации (`optimizationPreset`), транзакционная установка с проверкой хэшей, массовая проверка/обновление модов (`checkUpdates`, `updateMods`) с созданием снимка отката (`rollbackMods`), инспекция и импорт `.mrpack` / `.zip` / `.shdwn`.

## 2. Хранение данных на ПК пользователя (`%APPDATA%\ShdwnCraft`)

| Путь | Назначение |
|---|---|
| `library.json` | Профили (без секретов), сборки, избранное, тема, история запусков, защищённые токены в `vault` (DPAPI) |
| `integrations.dat` | Зашифрованные через Windows DPAPI параметры подключений (`SHD_*`) |
| `versions.json` | Кэш списка версий Mojang для офлайн-режима |
| `game/` | Общие версии Minecraft, библиотеки, ассеты и среды Java от Mojang |
| `instances/<UUID>/` | Изолированная папка сборки (`saves`, `mods`, `resourcepacks`, `shaderpacks`, `config`, `logs`, `.shdwn.json`) |
| `backups/<UUID>/` | Снимки миров (`backup-meta.json`) и снимки отката модов (`mods-rollback-*`) |
| `backgrounds/` | Локальные фоновые изображения интерфейса |

## 3. Сборка и установщик

`npm run win` собирает renderer (`vite`), main/preload (`esbuild`), каталог Windows x64 (`electron-builder --win --x64 --dir`) с предзагруженным `node_modules/electron/dist` и вшитым Python-рантаймом (`runtime.py`), после чего `setup.cjs` формирует NSIS-установщик (`setup.nsi`), `latest.yml` (SHA-512) и `SHA256SUMS` (SHA-256).
