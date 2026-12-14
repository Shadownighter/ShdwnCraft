export const ru = {
  appName: "ShdwnCraft",
  author: "Shadownighter",
  subtitle: "Minecraft · Java Edition",
  nav: {
    House: "Главная",
    Boxes: "Мои сборки",
    Compass: "Каталог",
    Shirt: "Скины",
    Users: "Аккаунты",
    Settings: "Настройки",
  },
  contentTypes: {
    modpack: "Сборки",
    mod: "Моды",
    resourcepack: "Ресурспаки",
    shader: "Шейдеры",
  },
  contentDirs: {
    mods: "Моды",
    resourcepacks: "Ресурспаки",
    shaderpacks: "Шейдеры",
  },
  themes: {
    night: "Полночь",
    obsidian: "Обсидиан",
    graphite: "Графит",
    charcoal: "Уголь",
    lagoon: "Лагуна",
  },
  status: {
    ready: "Готов к запуску",
    playing: "Игра запущена",
    busy: "Выполняется операция",
    offline: "Нет подключения к сети",
  },
  hero: {
    emptyTitle: "Твоя первая сборка",
    emptyDesc:
      "Выбери версию игры и загрузчик или найди готовую сборку в каталоге.",
    createPack: "Создать сборку",
    selectProfile: "Выбрать профиль",
    play: "Играть",
  },
  updates: {
    notConfigured: "Канал GitHub Releases не настроен",
    offline: "Нет подключения к интернету",
    upToDate: "Установлена актуальная версия",
    available: "Доступно обновление {version}",
    downloading: "Загрузка обновления…",
    downloaded: "Обновление {version} готово к установке",
    error: "Не удалось проверить обновление",
  },
} as const;

type Dict = typeof ru;

function lookup(obj: Record<string, unknown>, path: string): string | undefined {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (!cur || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === "string" ? cur : undefined;
}

export function t(
  key: string,
  params?: Record<string, string | number>,
  dict: Dict = ru,
): string {
  let text = lookup(dict as unknown as Record<string, unknown>, key) ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}
