import type { IconName } from "./icons";

export type RouteId =
  | "House"
  | "Boxes"
  | "Compass"
  | "Shirt"
  | "Users"
  | "Settings";

export type RouteDef = {
  id: RouteId;
  label: string;
  icon: IconName;
  shortcut: string;
  description: string;
};

// Единый реестр разделов и бокового меню: новые вкладки (Серверы, Скриншоты, Консоль) добавляются одной записью.
export const ROUTES: RouteDef[] = [
  {
    id: "House",
    label: "Главная",
    icon: "House",
    shortcut: "Alt+1",
    description: "Быстрый запуск и недавние сборки",
  },
  {
    id: "Boxes",
    label: "Мои сборки",
    icon: "Boxes",
    shortcut: "Alt+2",
    description: "Моды, ресурспаки, шейдеры и миры",
  },
  {
    id: "Compass",
    label: "Каталог",
    icon: "Compass",
    shortcut: "Alt+3",
    description: "Сборки, моды и оформление Modrinth и CurseForge",
  },
  {
    id: "Shirt",
    label: "Скины",
    icon: "Shirt",
    shortcut: "Alt+4",
    description: "Локальный 2D/3D-редактор скинов 64×64",
  },
  {
    id: "Users",
    label: "Аккаунты",
    icon: "Users",
    shortcut: "Alt+5",
    description: "Локальные профили, Microsoft и Ely.by",
  },
  {
    id: "Settings",
    label: "Настройки",
    icon: "Settings",
    shortcut: "Alt+6",
    description: "Тема, память, Java, трей и обновления",
  },
];

export function routeById(id: RouteId): RouteDef {
  return ROUTES.find((r) => r.id === id) || ROUTES[0];
}
