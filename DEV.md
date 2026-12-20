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
├─ build-main.cjs      # Сборка основного процесса и preload
├─ worker/curseforge.mjs  # Прокси каталога CurseForge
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
| `npm test` | Проверки TypeScript через `tsx` и Python через `runtime\python.exe` |
| `npm run build` | Проверка типов `tsc --noEmit`, сборка UI (`vite`) и `main`/`preload` (`esbuild`) |
| `npm start` | Сборка и запуск Electron в режиме разработки |
| `npm run smoke` | Автотест UI + IPC в Playwright (можно задать `SHD_TEST_APP` для `app.asar`) |
| `npm run win` | Полная сборка `ShdwnCraft-Setup-<версия>.exe`, `latest.yml` и `SHA256SUMS` |
| `./tests/windows.ps1 -Setup .\ShdwnCraft-Setup-<версия>.exe` | Проверка установщика, встроенного Python, окна и удаления в тестовой среде |

## 4. Подготовка выпуска 1.1.0

- Скрипт `build-main.cjs` читает публичные идентификаторы Microsoft и Discord из окружения, `.env` и `.env.local`. Для входа Microsoft проверьте одобрение приложения и авторизацию в собранной версии.
- Код прокси CurseForge находится в `worker/curseforge.mjs`. Секрет `CURSEFORGE_API_KEY` храните только в Cloudflare. Перед выпуском проверьте поиск и установку через рабочий адрес из `core/catalog.py`.
- Канал обновления по умолчанию — `Shadownighter/ShdwnCraft`. Ветка и тег релиза должны указывать на проверенный коммит.
- `npm run win` собирает приложение локально и создаёт в корне установщик, `latest.yml` и `SHA256SUMS`. При изменении или подписи установщика пересчитайте обе контрольные суммы и размер в метаданных.
- Проверьте установку поверх 1.0.0 на тестовом профиле. После публикации проверьте обновление из установленной версии 1.0.0.

Пошаговые команды CMD приведены в [инструкции по выпуску](PUBLISH-WINDOWS.md).
