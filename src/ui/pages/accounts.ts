import { AvatarHead, Button, Card, esc } from "../components";
import { currentUser, store } from "../store";

export function renderAccounts(): string {
  const st = store.state;
  const active = currentUser();

  const leftCard = Card(
    `
    <div class="stack">
      <div class="split">
        <small>Активный профиль</small>
        <div class="row" style="gap:6px">
          <span class="tag">Всего: ${st.users.length}</span>
          ${st.users.length ? Button({ cmd: "refreshSkins", ico: "RefreshCw", variant: "icon", title: "Обновить скины профилей" }) : ""}
        </div>
      </div>
      ${
        active
          ? `<div class="row" style="gap:14px">
              ${AvatarHead(active, 52)}
              <div class="stack" style="gap:4px">
                <h2>${esc(active.name)}</h2>
                <span class="tag is-accent">${esc(active.kind)}</span>
              </div>
            </div>
            <small>${
              active.kind === "Microsoft"
                ? "Официальная учётная запись Minecraft Java Edition."
                : active.kind === "Ely.by"
                  ? "Профиль Ely.by (вход через браузер OAuth2; игра запускается локально)."
                  : "Локальный профиль для одиночной игры и LAN."
            }</small>`
          : `<div class="stack" style="gap:6px">
              <h3>Профиль не выбран</h3>
              <small>Создайте локальный ник справа или войдите через Microsoft / Ely.by.</small>
            </div>`
      }
    </div>
  `,
    "stagger-item",
    'style="--i:0"',
  );

  const rightCard = Card(
    `
    <div class="stack">
      <h3>Добавить или войти</h3>
      <div class="row">
        <input maxlength="16" class="ui-input grow" id="nickname" placeholder="Локальный ник (3–16 символов)">
        ${Button({ cmd: "offline", label: "Создать", ico: "Plus", variant: "primary" })}
      </div>
      <div class="row">
        ${Button({ cmd: "auth:Microsoft", label: "Войти через Microsoft" })}
        ${Button({ cmd: "auth:Ely.by", label: "Войти через Ely.by" })}
      </div>
      <details>
        <summary style="cursor:pointer;font-size:12.5px;color:var(--mut)">Настройки OAuth-подключений</summary>
        <div class="stack" style="margin-top:10px;gap:8px">
          <small>Ely.by уже подключён публичным клиентом ShdwnCraft. Для Microsoft требуется собственный Client ID в настройках.</small>
          <div>${Button({ cmd: "providersDialog", label: "Изменить ID / ключи", ico: "SlidersHorizontal" })}</div>
        </div>
      </details>
    </div>
  `,
    "stagger-item",
    'style="--i:1"',
  );

  const list = st.users.length
    ? `<div class="stack">
        <div class="split">
          <h3>Сохранённые профили</h3>
          <small>Любой профиль можно также закрепить за отдельной сборкой в её настройках.</small>
        </div>
        <div class="item-list">
          ${st.users
            .map((u, i) => {
              const boundPacks = st.packs.filter((p) => p.accountId === u.id).length;
              return `<div class="item-row stagger-item" style="--i:${i}">
                ${AvatarHead(u, 36)}
                <div class="grow">
                  <strong>${esc(u.name)}</strong><br>
                  <small>${esc(u.kind)}${boundPacks ? ` · закреплён за сборками: ${boundPacks}` : ""}</small>
                </div>
                ${Button({
                  cmd: `account:${i}`,
                  label: u.id === st.active ? "Активен" : "Выбрать",
                  ico: u.id === st.active ? "Check" : undefined,
                  active: u.id === st.active,
                })}
                ${Button({
                  cmd: `forget:${i}`,
                  ico: "Trash2",
                  variant: "icon",
                  extraClass: "is-danger",
                  title: "Убрать профиль",
                })}
              </div>`;
            })
            .join("")}
        </div>
      </div>`
    : "";

  return `<div class="accounts-grid">${leftCard}${rightCard}</div>${list}`;
}
