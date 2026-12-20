# Выпуск ShdwnCraft 1.1.0 из Windows CMD

Выполняйте команды по одной в обычной командной строке Windows. При ошибке остановитесь. Команды рассчитаны на существующую рабочую копию и один выпуск. Создавать репозиторий заново не нужно.

## 1. До отправки

Закройте тестовую копию лаунчера, включая трей. Проверьте установщик на отдельном профиле Windows или в виртуальной машине. Проверьте обновление поверх 1.0.0, сохранность сборок, номер под «Клавиши», общий каталог, установку модов, смену цвета и статус Discord. Убедитесь, что вошли в GitHub с правом записи в Shadownighter/ShdwnCraft.

```cmd
cd /d D:\ShdwnCraft\ShdwnCraft
git status -sb
git remote get-url origin
git fetch origin --tags
git rev-list --left-right --count HEAD...origin/main
git tag --list v1.1.0
git check-ignore .env .env.local latest.yml ShdwnCraft-Setup-1.1.0.exe
```

Ожидаются ветка **main**, адрес **https://github.com/Shadownighter/ShdwnCraft.git**, счётчик **0 0**, пустой вывод проверки тега и четыре игнорируемых пути. Если появились чужие коммиты или тег уже занят, сначала разберите изменения. Не используйте принудительную отправку.

## 2. Файлы выпуска

Если готовый установщик проверен и код не менялся, пропустите пересборку. При изменении исходников заново выполните следующие команды и проверьте новый установщик. В этой рабочей копии зависимости и runtime уже установлены.

```cmd
if not exist D:\ShdwnCraft\_tmp mkdir D:\ShdwnCraft\_tmp
set "TEMP=D:\ShdwnCraft\_tmp"
set "TMP=D:\ShdwnCraft\_tmp"
npm test && npm run win
```

Проверьте файлы в корне проекта. В latest.yml должны быть версия 1.1.0 и имя нового EXE. Сравните результат certutil со строкой в SHA256SUMS.

```cmd
type latest.yml
type SHA256SUMS
certutil -hashfile ShdwnCraft-Setup-1.1.0.exe SHA256
```

Все три файла берите из одного прохода сборки. После проверки и коммита не пересобирайте установщик без обновления контрольных сумм.

## 3. Подготовьте коммит

```cmd
git add -- .env.example CHANGELOG.md CHECKS.md DEV.md README.md RELEASE-1.1.0.md PUBLISH-WINDOWS.md SHA256SUMS
git add -- package.json package-lock.json setup.nsi build-main.cjs core/catalog.py core/engine.py worker/curseforge.mjs
git add -- src/catalog-compatibility.ts src/discord.ts src/integrations.ts src/main.ts src/preload.ts src/settings.ts src/style.css src/ui.ts
git add -- src/ui/accent.ts src/ui/catalog-sources.ts src/ui/last-game.ts src/ui/palette.ts src/ui/store.ts src/ui/pages/catalog.ts src/ui/pages/home.ts src/ui/pages/settings.ts
git add -- tests/accent.test.ts tests/catalog-sources.test.ts tests/integrations.test.ts tests/last-game.test.ts tests/providers.py
git diff --cached --check
git diff --cached --name-status
git diff --cached --stat
git status --short
```

Проверьте список. Допустим пустой шаблон .env.example с публичным ID Discord. Не добавляйте .env, токены, ключи, профили, runtime, EXE и latest.yml. Файл SHA256SUMS уже отслеживается в этом репозитории. При ошибке добавления снимите файл с индекса командой `git restore --staged -- "путь"`. Рабочая копия останется на диске.

## 4. Зафиксируйте и отправьте

```cmd
git commit -m "ShdwnCraft 1.1.0 — общий каталог и установка модов из двух источников"
git status -sb
git log -1 --oneline
```

Ожидается только main впереди origin/main на один коммит. Следующие команды отправят исходники и тег на GitHub. При первом push может потребоваться вход через браузер.

```cmd
git push origin main
git tag -a v1.1.0 -m "ShdwnCraft 1.1.0"
git push origin refs/tags/v1.1.0
```

## 5. Подготовьте черновик на GitHub

1. Откройте [новый релиз](https://github.com/Shadownighter/ShdwnCraft/releases/new) и выберите существующий тег **v1.1.0**.
2. Введите заголовок **ShdwnCraft 1.1.0 — единый каталог Modrinth и CurseForge**. Скопируйте текст из [RELEASE-1.1.0.md](RELEASE-1.1.0.md). В CMD можно выполнить `notepad RELEASE-1.1.0.md`.
3. Прикрепите **ShdwnCraft-Setup-1.1.0.exe**, **latest.yml** и **SHA256SUMS** из корня проекта. Файл .blockmap для этой сборки не создаётся.
4. Нажмите **Save draft**. Черновик не раздаёт обновление игрокам. Перед публикацией убедитесь, что выбран правильный тег, все файлы загрузились, а предварительная версия выключена.
5. Когда будете готовы, опубликуйте обычный релиз как последний и проверьте обновление с установленной версии 1.0.0.

Краткое описание для поля About можно скопировать вручную из description в package.json. Отправка исходников это поле не меняет.
