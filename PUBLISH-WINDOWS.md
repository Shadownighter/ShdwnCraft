# Выпуск ShdwnCraft 1.2.0 из Windows CMD

Команды выполняйте по одной в обычной командной строке Windows. При ошибке остановитесь. Команды отправки находятся только в разделе 4.

## 1. До отправки

Проверьте установку поверх 1.1.0 на тестовом профиле, запуск игры, импорт сборки, обновление модов и работу обеих витрин каталога. Сохраните копии важных миров. Для Microsoft нужен одобренный идентификатор приложения. Секрет CurseForge должен оставаться в Cloudflare.

Откройте CMD в папке с package.json или перейдите туда первой командой.

```cmd
cd /d D:\ShdwnCraft\ShdwnCraft
git status -sb
git remote get-url origin
git fetch --no-tags origin main
git log --oneline HEAD..origin/main
git diff --name-only HEAD origin/main
git ls-remote origin refs/tags/v1.2.0
git tag --list v1.2.0
```

Ожидается ветка main и репозиторий https://github.com/Shadownighter/ShdwnCraft.git. Обе проверки нового тега должны вернуть пустой результат. Если тег уже существует, не заменяйте его.

На момент подготовки локальная ветка отставала на один коммит 46a5f97 с комментарием в .env.example. Локальный тег v1.1.0 указывает на cca7cd6, удалённый — на 46a5f97. Старый тег не трогайте. Если удалённые изменения всё ещё затрагивают только .env.example, выполните

```cmd
git merge --ff-only origin/main
git status -sb
```

Если появились другие изменения, сначала сравните их со своей работой и повторите сборку после объединения. Не используйте reset --hard или принудительную отправку.

## 2. Проверка файлов выпуска

Установщик уже собран. Если код и конфигурация сборки не менялись, переходите к проверке хеша. Для повторной сборки нужны Node.js 22.12+, Python 3.11+, curl и NSIS 3. При отсутствии node_modules выполните `npm ci`, при отсутствии runtime — `python runtime.py`.

```cmd
if not exist D:\ShdwnCraft\_tmp mkdir D:\ShdwnCraft\_tmp
set "TEMP=D:\ShdwnCraft\_tmp"
set "TMP=D:\ShdwnCraft\_tmp"
npm test
npm run win
```

Команда win включает build и локальную упаковку с --publish never. Пересборка заменяет установщик и контрольные суммы. После неё обновите результаты в CHECKS.md.

```cmd
certutil -hashfile ShdwnCraft-Setup-1.2.0.exe SHA256
type SHA256SUMS
type latest.yml
git check-ignore .env .env.local latest.yml ShdwnCraft-Setup-1.2.0.exe
```

Сравните SHA-256. В latest.yml должны быть версия 1.2.0 и имя нового установщика. Последняя команда должна вывести все четыре пути.

## 3. Подготовка коммита

```cmd
git add -- README.md CHANGELOG.md RELEASE-1.2.0.md CHECKS.md DEV.md PUBLISH-WINDOWS.md SHA256SUMS
git add -- package.json package-lock.json setup.nsi core/catalog.py core/engine.py core/java_runtime.py
git add -- src/diagnostics.ts src/game-skins.ts src/ipc-commands.ts src/launchers.ts src/main.ts src/settings.ts src/style.css src/ui.ts
git add -- src/ui/pages/home.ts src/ui/pages/packs.ts src/ui/pages/settings.ts src/ui/pages/skins.ts
git add -- tests/check.py tests/launchers.test.ts tests/providers.py tests/settings.test.ts tests/skins.test.ts
git diff --cached --check
git diff --cached --name-status
git status -sb
```

Проверьте список. В нём должны быть src/game-skins.ts и RELEASE-1.2.0.md. Не добавляйте .env, данные профилей, ключи, установщик, latest.yml или папки сборки. SHA256SUMS уже отслеживается в этом репозитории.

```cmd
git commit -m "ShdwnCraft 1.2.0 — перенос сборок и обновление модов"
git status -sb
```

## 4. Отправка на GitHub

Сначала отправьте ветку. Только после успешной отправки создайте и отправьте один новый тег.

```cmd
git push origin main
git tag -a v1.2.0 -m "ShdwnCraft 1.2.0"
git push origin refs/tags/v1.2.0
```

## 5. Черновик релиза

```cmd
start "" "https://github.com/Shadownighter/ShdwnCraft/releases/new"
notepad RELEASE-1.2.0.md
explorer .
```

Выберите существующий тег v1.2.0. Заголовок — **ShdwnCraft 1.2.0 — перенос сборок и обновление модов**. Вставьте текст из RELEASE-1.2.0.md. Прикрепите три файла из корня проекта одной сборки

- ShdwnCraft-Setup-1.2.0.exe
- latest.yml
- SHA256SUMS

Выберите **Save draft**. До публикации проверьте каждый файл и тег. Для стабильного выпуска снимите отметку Pre-release, выберите Set as the latest release и нажмите Publish release, только когда будете готовы. После публикации проверьте получение обновления в установленной версии 1.1.0.

## 6. Краткое описание репозитория

Поле About на GitHub редактируется отдельно от README. Если хотите обновить его, откройте шестерёнку рядом с About и вставьте этот текст.

> Лаунчер Minecraft Java Edition для Windows. Перенос сборок из других лаунчеров, обновление модов, общий каталог Modrinth и CurseForge, подбор Java и редактор скинов.
