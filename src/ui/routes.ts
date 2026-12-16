import type { IconName } from "./icons";

export type RouteId =
  | "House"
  | "Boxes"
  | "Compass"
  | "Shirt"
  | "Camera"
  | "Users"
  | "Settings";

export type RouteDef = {
  id: RouteId;
  label: string;
  icon: IconName;
  shortcut: string;
  description: string;
};

// Единый реестр разделов и бокового меню: новые вкладки (Серверы, Консоль и т.д.) добавляются одной записью.
export const ROUTES: RouteDef[] = [
  {
    id: "House",
    label: "Главная",
    icon: "House",
    shortcut: "Alt+1",
    description: "Hero-запуск и обзор лаунчера",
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
    label: "Редактор скинов",
    icon: "Shirt",
    shortcut: "Alt+4",
    description: "Локальный 2D/3D-редактор скинов 64×64",
  },
  {
    id: "Camera",
    label: "Скриншоты",
    icon: "Camera",
    shortcut: "Alt+5",
    description: "Галерея снимков экрана из всех сборок",
  },
  {
    id: "Users",
    label: "Аккаунты",
    icon: "Users",
    shortcut: "Alt+6",
    description: "Локальные профили, Microsoft и Ely.by",
  },
  {
    id: "Settings",
    label: "Настройки",
    icon: "Settings",
    shortcut: "Alt+7",
    description: "Тема, память, Java, трей и Discord RPC",
  },
];

export function routeById(id: RouteId): RouteDef {
  return ROUTES.find((r) => r.id === id) || ROUTES[0];
}
