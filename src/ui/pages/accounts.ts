import { Button, Card, esc } from "../components";
import { currentUser, store } from "../store";

export function renderAccounts(): string {
  const st = store.state;
  const active = currentUser();

  const leftCard = Card(`
    <div class="stack">
      <small>Активный профиль</small>
      ${
        active
          ? `<div class="row" style="gap:14px">
              <span class="pack-badge" style="width:52px;height:52px;font-size:22px">${esc(active.name[0])}</span>
              <div class="stack" style="gap:3px">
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
  `);

  const rightCard = Card(`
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
  `);

  const list = st.users.length
    ? `<div class="stack">
        <h3>Сохранённые профили</h3>
        <div class="item-list">
          ${st.users
            .map(
              (u, i) => `<div class="item-row">
                <span class="pack-badge" style="width:36px;height:36px;font-size:15px">${esc(u.name[0])}</span>
                <div class="grow">
                  <strong>${esc(u.name)}</strong><br>
                  <small>${esc(u.kind)}</small>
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
              </div>`,
            )
            .join("")}
        </div>
      </div>`
    : "";

  return `<div class="accounts-grid">${leftCard}${rightCard}</div>${list}`;
}
