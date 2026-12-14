# ShdwnCraft 1.0.0-rc.1 — протокол проверок (Windows 11 x64)

Все нативные проверки выполнены на **Windows 11 Pro x64 (10.0.26100)** с использованием временных тестовых каталогов на диске `D:`.

## 1. Модульные и UI-автотесты

| Проверка | Команда | Результат | Что покрыто |
|---|---|---|---|
| TypeScript unit-тесты | `npx tsx --test tests/*.test.ts` | **17 / 17 PASS** | Валидация путей, сборок, умных иконок (`isValidPackIcon`) и обложек (`cover`), расчёт RAM, миграция состояния (`normalizeState`, `charcoal`, `adaptiveGlow`, `density`, `fontStyle`, трей, `discordRpc`), маршрутизация `SHD_*`, Discord IPC `encodeFrame`, автоопределение скинов, официальный Steve и 3D UV-маппинг, диагностика крашей, очистка отчётов |
| Python unit-тесты (ядро) | `runtime\python.exe -I -B tests/check.py` | **8 / 8 PASS** | Защита путей `content_path`, round-trip экспорт/импорт `.shdwn` (лёгкий манифест с `config/` и полный `.zip` с `.jar`), инспекция `.jar` модов (`inspect_mods`: совместимость загрузчика/версии + авто-извлечение иконки), `.mrpack`, CurseForge `manifest.json`, офлайн UUID, блокировка недоверенных URL |
| Python unit-тесты (провайдеры) | `runtime\python.exe -I -B tests/providers.py` | **8 / 8 PASS** | Фикстуры Microsoft/Ely.by/CurseForge, редиректы и отказ при битом хэше, транзакционная установка, авто-установка обязательных зависимостей без дублирования, проверка обновлений модов и откат, маппинг всех категорий каталога |
| Playwright Electron UI + IPC (сборка) | `npm run smoke` | **PASS** | Frameless titlebar, увеличенный Hero (`350px+`) + Обзор 2×2, Empty State, мульти-аккаунты + Account Switcher, отмена OAuth, `#download-dock` + поповер очереди + мгновенная отмена, Скриншоты + лайтбокс, Живая консоль `>_`, обновлённые Настройки (карточки тем, `data-density="compact"`, `data-font="gaming"`, RAM-пресеты, сегменты), переделанная модалка «Новая сборка» (пикер иконок + эмблемы + пилюли загрузчиков), скин-редактор (+ 3D-рисование), «Миры»/«Моды», диалог выбора экспорта `.shdwn`/`.zip`, бэкапы, клонирование, `Ctrl+K`, компактное окно `1090×610`, 0 `pageerror` |
| Playwright Electron UI + IPC (`app.asar`) | `SHD_TEST_APP=...app.asar npm run smoke` | **PASS** | Полный прогон из упакованного `release\win-unpacked\resources\app.asar` |
| Визуальная проверка экранов и трея | Playwright скриншоты + ревью | **PASS** | Проверены все разделы, обновлённые Настройки (`settings_polished.png`), новая модалка сборки (`new_pack_modal.png`), «Мои сборки» (`packs_polished.png`), `#download-dock` + поповер очереди (`download_dock.png`, `download_popover.png`), официальный Steve + 3D-рисование (`skin_3d_paint.png`) и прокручиваемое тёмное меню трея `#tray` без `pageerror` |

## 2. Установщик, обновление и целостность (Windows 11 x64)

| Проверка | Сценарий | Результат | Примечания |
|---|---|---|---|
| Сборка дистрибутива | `npm run win` | **PASS** | `tsc`, `vite`, `esbuild`, `electron-builder --dir`, NSIS 3.13 (`ShdwnCraft-Setup-1.0.0-rc.1.exe`, 171 060 292 Б), `latest.yml`, `SHA256SUMS` |
| Установка в путь с кириллицей и пробелами | `pwsh -File ./tests/windows.ps1` (`D:\ShdwnCraft\_verify\ShdwnCraft Тест`) | **PASS** | Сверка SHA-512 с `latest.yml`, тихая установка, встроенный `python.exe` (`export` + `inspectArchive` + `import`), открытие окна `ShdwnCraft`, полное удаление |
| Обновление поверх 0.2.0 | Тихая установка `0.2.0` → создание данных 0.2.0 и мира → установка `1.0.0-rc.1` поверх → запуск → удаление | **PASS** | В реестре обновлено `DisplayVersion = 1.0.0-rc.1`, `library.json` и `saves/MyWorld/level.dat` сохранены до и после удаления |
| Обновления (локальный HTTP-тест) | `SHD_UPDATE_TEST_URL` + локальный HTTP-сервер | **PASS (частично)** | Подтверждены состояния «не настроен» (`not-configured`), «доступно» (`available 9.9.9`) и отказ при подменённом `SHA-512` (`Ошибка загрузки или проверки SHA-512`). Загрузка фиктивного не-PE бинарника ожидаемо не доходит до финальной установки реального подписанного EXE. |

## 3. Реальная матрица Minecraft Java Edition на Windows 11 x64

Запуски проводились через упакованный дистрибутив (`release\win-unpacked\resources\runtime\python.exe` + `core\engine.py`) с локальным профилем `Shadownighter`:

| ОС | Версия MC | Подобранная Java | Загрузчик / мод | Результат | Подтверждение в логах и окнах |
|---|---|---|---|---|---|
| Windows 11 Pro x64 | `1.21.1` | Mojang Java 21 (`java-runtime-delta`, авто) | `vanilla` | **PASS** | Реальное окно `Minecraft 1.21.1`, LWJGL 3.3.3, OpenAL, атласы текстур, чистое закрытие (`Игра закрыта`) |
| Windows 11 Pro x64 | `1.21.1` | Mojang Java 21 (авто) | `fabric` `0.20.1` + Modrinth `Sodium 0.8.15+mc1.21.1` | **PASS** | `optimizationPreset` нашёл 6 совместимых модов; Sodium установлен с проверкой SHA-512; окно `Minecraft* 1.21.1`, в логе `Loading 11 mods ... sodium 0.8.15+mc1.21.1` |
| Windows 11 Pro x64 | `1.21.1` | Mojang Java 21 (авто) | `neoforge` `21.1.268` | **PASS** | Установка инсталлятора + библиотеки, окно `Minecraft NeoForge* 1.21.1`, `ModLauncher` + `AnimationLoader` |
| Windows 11 Pro x64 | `1.21.1` | Mojang Java 21 (авто) | `forge` `52.1.2` | **PASS** | Установка с патчером (`ForgeAutoRenamingTool`, `binarypatcher`), окно `Minecraft* Forge 1.21.1`, `ModLauncher` |
| Windows 11 Pro x64 | `1.21.1` | Mojang Java 21 (авто) | `quilt` `0.30.2` / `0.31.0-beta.6` | **PASS** | Установка + маппинги, окно `Minecraft* 1.21.1`, `Quilt Loader 0.30.2`, атласы текстур |
| Windows 11 Pro x64 | `1.16.5` | Mojang Java 8 (`jre-legacy`, авто) | `vanilla` (`repair`) | **PASS** | Клиент `1.16.5.jar` и отдельная среда `jre-legacy` скачаны автоматически рядом с Java 21 (запуск игры для 1.16.5 не проводился) |
| Windows 11 Pro x64 | `1.21.1` | Mojang Java 21 | Невалидный JVM-флаг (`-XX:+InvalidFlagForShdwnTest`) | **PASS** | Вылет зафиксирован, `engine.py` вернул событие `crash` (5080 байт лога) для `analyzeCrash` |

## 4. Что НЕ проверено в реальной среде (ограничения rc.1)

- **Microsoft OAuth 2.0** и **Ely.by OAuth 2.0** проверялись только на модульных фикстурах, не с реальными зарегистрированными Client ID и живыми аккаунтами. Ely.by в текущей реализации не поддерживает сетевую сессию серверов и синхронизацию скинов.
- **CurseForge API** проверялся только на тестовых ответах, т.к. отсутствует личный API-ключ владельца (`SHD_CF_KEY`).
- **Обновление через реальный GitHub Releases** между двумя опубликованными выпусками не проверялось, т.к. публичный репозиторий владельца ещё не настроен.
- **Интерактивный вход в одиночный мир с сохранением блоков внутри Minecraft** в 1.0.0-rc.1 не автоматизирован: проверялись загрузка окна, LWJGL, OpenAL, атласы текстур и чистое завершение процесса; сохранность и восстановление тестового `level.dat` подтверждены через бэкап-систему лаунчера и апгрейд-тест.
- **Подпись кода (Authenticode):** установщик и EXE не подписаны сертификатом издателя.
