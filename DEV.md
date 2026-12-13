# Руководство разработчика ShdwnCraft (DEV.md)

## 1. Структура проекта

```text
ShdwnCraft/
├─ src/
│  ├─ main.ts          # Electron main process, IPC, очередь, бэкапы, обновления
│  ├─ preload.ts       # Безопасный contextBridge (call, cancel, progress, queue)
│  ├─ ui.ts            # Интерфейс лаунчера и 3D-студия скинов
│  ├─ style.css        # Темы, адаптив (1366×768 @ 125%), режим low-spec
│  ├─ settings.ts      # Типы, валидация, расчёт RAM, миграция состояния 0.2.0
│  ├─ integrations.ts  # Валидация и фильтрация SHD_* для воркера
│  ├─ diagnostics.ts   # Анализ краш-логов и очистка отчётов от секретов
│  └─ i18n.ts          # Словарь локализации (ru)
├─ core/
│  ├─ engine.py        # Воркер: Mojang/Java/загрузчики/OAuth/запуск игры
│  └─ catalog.py       # Modrinth/CurseForge, пресеты, обновления, откат, импорт
├─ assets/             # Арт, иконка .ico, app-update.yml
├─ public/             # Веб-ассеты (art.webp, mark.png)
├─ tests/              # TS-тесты, Python-тесты, Playwright smoke, Windows PS1
├─ runtime.py          # Сборка встроенного Windows Python 3.13 + wheels по SHA-256
├─ wheels.json         # Зафиксированные хэши колёс PyPI
├─ setup.cjs           # Генератор uninstall-files.nsh, вызов NSIS, latest.yml, SHA256SUMS
└─ setup.nsi           # Сценарий установщика NSIS 3
```

## 2. Подготовка окружения разработки (Windows 10/11 x64)

1. Установите **Node.js 22.12+**, **Python 3.11+** (только для запуска `runtime.py`), **NSIS 3** (`makensis` в PATH или `C:\Program Files (x86)\NSIS\`).
2. Выполните:
   ```powershell
   npm ci
   python runtime.py
   ```
   Если загрузка бинарника Electron через `@electron/get` работает медленно или прерывается, используйте `electronDist: "node_modules/electron/dist"` (уже задано в `package.json`) после распаковки официального архива Electron в `node_modules/electron/dist`.

## 3. Команды разработки и проверки

| Команда | Назначение |
|---|---|
| `npm test` | Запуск 9 TypeScript-тестов и 12 Python-тестов через `runtime\python.exe` |
| `npm run build` | Проверка типов `tsc --noEmit`, сборка UI (`vite`) и `main`/`preload` (`esbuild`) |
| `npm start` | Сборка и запуск Electron в режиме разработки |
| `npm run smoke` | Автотест UI + IPC в Playwright (можно задать `SHD_TEST_APP` для `app.asar`) |
| `npm run win` | Полная сборка `ShdwnCraft-Setup-<версия>.exe`, `latest.yml` и `SHA256SUMS` |
| `./tests/windows.ps1 -Setup .\ShdwnCraft-Setup-<версия>.exe` | Проверка установщика, встроенного Python, окна и удаления в тестовой среде |

## 4. Что нужно для перехода от `1.0.0-rc.1` к финальному `1.0.0`

1. **Регистрация собственных приложений OAuth и API:**
   - **Microsoft Azure:** зарегистрировать Public Client (`http://localhost:38643/`), получить одобрение доступа к Minecraft Services, проверить живой вход в разделе «Аккаунты» с `SHD_MSA_ID`.
   - **Ely.by (опционально):** получить `SHD_ELY_ID` / `SHD_ELY_SECRET` и проверить вход; для поддержки скинов и серверов Ely.by потребуется подключение authlib-injector в `core/engine.py`.
   - **CurseForge (опционально):** получить ключ `SHD_CF_KEY` и проверить поиск/установку модов и модпаков на живом API.
2. **Публичный канал обновлений (GitHub Releases):**
   - Создать собственный репозиторий (например, `Shadownighter/ShdwnCraft`) и указать его в `Настройки → Подключения` (или через переменную среды).
   - Поднять версию в `package.json` и `package-lock.json` до `1.0.0`, а также константу `LAUNCHER_VERSION` / `UA` в `core/engine.py` и `core/catalog.py`.
3. **Подпись кода (Authenticode) и выпуск:**
   - Подписать `release\win-unpacked\ShdwnCraft.exe` и итоговый `ShdwnCraft-Setup-1.0.0.exe` сертификатом подписи кода (чтобы убрать предупреждение SmartScreen и обеспечить проверку издателя в `electron-updater`).
   - Пересчитать `latest.yml` (SHA-512) и `SHA256SUMS` (SHA-256) **строго после финальной подписи EXE**.
   - Загрузить `ShdwnCraft-Setup-1.0.0.exe`, `latest.yml` и `SHA256SUMS` в GitHub Releases и проверить автоматическое обновление с `1.0.0-rc.1` на `1.0.0`.
