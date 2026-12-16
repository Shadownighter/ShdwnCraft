# ShdwnCraft · 1.0.0 · Архитектура

## 1. Общая схема

Приложение построено на связке **Electron + TypeScript + Vite** (оболочка, UI, файловая система, защита секретов, обновления) и изолированного **CPython 3.13.12 + minecraft-launcher-lib 8.0** (установка Minecraft, Java, загрузчиков, каталог Modrinth/CurseForge, запуск игры).

- `src/main.ts` — главный процесс Electron:
  - Безрамочное главное окно (`frame: false`) с IPC `shd-win` и кастомное тёмное popup-окно системного трея (`#tray`, IPC `shd-tray-action`), настраиваемое поведение при закрытии (`closeAction`) и при запуске игры (`launchAction`: сворачивать / оставлять / закрывать с отсоединением процесса).
  - Регистрация локальной схемы `shd-local://` (`bg/`, `cover/`, `shot/`) для безопасной загрузки фона, обложек сборок и скриншотов из `instances/*/screenshots/`.
  - Стриминг живой консоли запуска (`consoleBuffer`, `clearConsole`, `console-line`), управление скриншотами (`screenshots`, `copyScreenshot`, `revealScreenshot`, `deleteScreenshot`), выбор обложек сборок (`pickPackCover`, `clearPackCover`) и копирование очищенного краш-отчёта (`copyCrashReport`).
  - Интеграция с `DiscordPresence` (`src/discord.ts`) через Windows Named Pipe без сторонних библиотек.
  - IPC-шлюзы `shd` и `shd-cancel` с проверкой `senderFrame` и `entry` URL.
  - Очередь загрузок (`enqueue`, `retryQueue`, `clearQueue`) с поддержкой отмены активного дочернего процесса Python (`taskkill /T /F` на Windows).
  - Управление сборками (`library.json` с миграцией `normalizeState`), резервными копиями миров (`backups/<packId>/<timestamp>/` + `backup-meta.json`, лимит хранения с защитой единственной копии), управлением мирами (`worlds`, `openWorld`, `deleteWorld`), историей запусков, игровым временем и подсчётом места на диске.
  - Диагностика вылетов (`analyzeCrash`, `sanitizeReport`) и явные состояния автообновлений через `electron-updater`.
- `src/preload.ts` — минимальный `contextBridge` (`call`, `cancel`, `winControl`, `trayAction`, `progress`, `queue`, `onWindowState`, `onPlayingState`, `onTraySync`, `onNavigate`, `onConsoleLine`) без доступа к Node.js из renderer.
- `src/ui.ts`, `src/ui/` (`tokens.css`, `icons.ts`, `motion.ts`, `routes.ts`, `components.ts`, `store.ts`, `pages/*.ts`), `src/style.css`, `src/i18n.ts` — модульный интерфейс без внешних фреймворков:
  - Реестр разделов и бокового меню в `src/ui/routes.ts` (`Alt+1..7`), переиспользуемые UI-компоненты на CSS-переменных, палитра быстрых команд (`Ctrl+K`), Account Switcher в шапке, Живая консоль `>_`, лайтбокс скриншотов, контекстное меню ПКМ и всплывающий виджет загрузок.
  - Motion System в `src/ui/motion.ts` (`Cursor Spotlight`, `Sliding Pill` для сайдбара и вкладок, `Stagger`, crossfade Hero).
  - Словарь `ru` в `src/i18n.ts` для будущего перевода.
  - 4 темы (`night`, `lagoon`, `graphite`, `obsidian`), настройка акцента, пользовательский фон, отключаемые анимации и режим для слабых ПК (`lowSpec`), автосохранение настроек.
  - 3-колоночная студия скинов на базе `skinview3d` с поддержкой основного и внешнего слоёв.
- `src/settings.ts` — типы данных, валидация, расчёт рекомендуемой RAM и `normalizeState`.
- `src/integrations.ts` — валидация и изоляция переменных `SHD_*` (в процесс игры `SHD_*` не передаются).
- `src/diagnostics.ts` — распознавание частых причин сбоев Minecraft и очистка отчётов от приватных данных.
- `core/engine.py` — рабочий процесс Python:
  - `TimedSession` с пулом `HTTPAdapter(pool_connections=32, pool_maxsize=32)` и автоматическим `Retry` при обрывах соединений.
  - Установка версий Mojang, Java-рантаймов, загрузчиков (`fabric`, `forge`, `neoforge`, `quilt`), запуск игры с записью вывода в `logs/launcher-launch.log` и передачей хвоста лога при ненулевом коде возврата.
- `core/catalog.py` — работа с Modrinth v2 и CurseForge v1:
  - Поиск с сортировкой и категориями, подробности проекта и совместимость версий (`projectDetails`), очередь пакетной установки (`enqueueBatch`), пресеты оптимизации (`optimizationPreset`), транзакционная установка с проверкой хэшей, массовая проверка/обновление модов (`checkUpdates`, `updateMods`) с созданием снимка отката (`rollbackMods`), инспекция и импорт `.mrpack` / `.zip` / `.shdwn`.

## 2. Хранение данных

По умолчанию используется `%APPDATA%\ShdwnCraft`. Профиль Electron, библиотека, параметры подключений и `storage.json` остаются здесь. Игровые папки отсчитываются от `dataDir`. В `src/storage.ts` при переносе выполняются проверка доступного места, копирование во временный каталог целевого диска и сверка SHA-256. Запись `storage.json` происходит после проверки. Затем удаляются старые копии перенесённых папок.

Идентификатор сборки постоянен. Для пути к экземпляру используется `pack.dir || pack.id`. Порядок массива `packs` соответствует сетке библиотеки. Для установки модпака Python сначала распаковывает его в отдельную папку, затем основной процесс назначает читаемое имя по данным манифеста.

| Путь | Назначение |
|---|---|
| `library.json` | Профили (без секретов), сборки, избранное, тема, история запусков, защищённые токены в `vault` (DPAPI) |
| `integrations.dat` | Зашифрованные через Windows DPAPI параметры подключений (`SHD_*`) |
| `versions.json` | Кэш списка версий Mojang для офлайн-режима |
| `game/` | Общие версии Minecraft, библиотеки, ассеты и среды Java от Mojang |
| `instances/<dir или UUID>/` | Изолированная папка сборки (`saves`, `mods`, `resourcepacks`, `shaderpacks`, `config`, `logs`, `.shdwn.json`) |
| `backups/<UUID>/` | Снимки миров (`backup-meta.json`) и снимки отката модов (`mods-rollback-*`) |
| `shared/player-defaults/` | Эталоны настроек и списка серверов для новых сборок |
| `backgrounds/` | Локальные фоновые изображения интерфейса |

## 3. Сборка и установщик

`npm run win` собирает renderer (`vite`), main/preload (`esbuild`), каталог Windows x64 (`electron-builder --win --x64 --dir`) с предзагруженным `node_modules/electron/dist` и вшитым Python-рантаймом (`runtime.py`), после чего `setup.cjs` формирует NSIS-установщик (`setup.nsi`), `latest.yml` (SHA-512) и `SHA256SUMS` (SHA-256).
