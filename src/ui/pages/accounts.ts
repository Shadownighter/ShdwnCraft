import { Button, Card, esc } from "../components";
import { Head3D } from "../head3d";
import { api, currentUser, store } from "../store";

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
              ${Head3D(active, 56)}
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
      <div class="auth-btn-row">
        <button type="button" data-cmd="auth:Microsoft" class="ui-btn auth-provider-btn">
          <svg width="15" height="15" viewBox="0 0 21 21" aria-hidden="true">
            <rect x="1" y="1" width="9" height="9" fill="#f25022"/>
            <rect x="11" y="1" width="9" height="9" fill="#7fba00"/>
            <rect x="1" y="11" width="9" height="9" fill="#00a4ef"/>
            <rect x="11" y="11" width="9" height="9" fill="#ffb900"/>
          </svg>
          <span>Войти через Microsoft</span>
        </button>
        <button type="button" data-cmd="auth:Ely.by" class="ui-btn auth-provider-btn">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M12 2.5 4.5 5.8v5.9c0 5 3.2 9.4 7.5 10.8 4.3-1.4 7.5-5.8 7.5-10.8V5.8L12 2.5Z" fill="#22c55e" fill-opacity="0.18" stroke="#22c55e" stroke-width="1.8" stroke-linejoin="round"/>
            <path d="M9.2 8.5h6M9.2 12h4.8M9.2 15.5h6" stroke="#4ade80" stroke-width="1.8" stroke-linecap="round"/>
          </svg>
          <span>Войти через Ely.by</span>
        </button>
      </div>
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
        <div class="item-list account-profile-list">
          ${st.users
            .map((u, i) => {
              const boundPacks = st.packs.filter((p) => p.accountId === u.id).length;
              return `<div class="item-row account-order-row" data-profile-id="${esc(u.id)}">
                <small class="profile-position">#${i + 1}</small>
                ${Head3D(u, 40)}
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
        <small class="danger account-order-error" role="alert" hidden></small>
      </div>`
    : "";

  return `<div class="accounts-grid" data-page-region="account-cards">
    <div data-page-region="account-active">${leftCard}</div>
    <div data-page-region="account-add">${rightCard}</div>
  </div><div data-page-region="account-list">${list}</div>`;
}


type ProfileRow = {
  el: HTMLElement;
  id: string;
  top: number;
  height: number;
  position: HTMLElement | null;
};

type ProfileLayout = {
  rows: ProfileRow[];
  order: ProfileRow[];
  held: ProfileRow;
  listTop: number;
  gap: number;
  destination: number;
  offset: number;
};

type ProfileDrag = {
  list: HTMLElement;
  scroller: HTMLElement;
  row: HTMLElement;
  pointerId: number;
  startY: number;
  currentY: number;
  frame?: number;
  layout?: ProfileLayout;
};

let profileDrag: ProfileDrag | undefined;
let settlingProfileOrder = false;

function measureProfiles(drag: ProfileDrag): ProfileLayout | undefined {
  const listTop = drag.list.getBoundingClientRect().top;
  const rows = Array.from(drag.list.querySelectorAll<HTMLElement>("[data-profile-id]"), el => {
    const rect = el.getBoundingClientRect();
    return {
      el,
      id: el.dataset.profileId!,
      top: rect.top - listTop,
      height: rect.height,
      position: el.querySelector<HTMLElement>(".profile-position"),
    };
  });
  const destination = rows.findIndex(row => row.el === drag.row);
  if (rows.length < 2 || destination === -1) return;
  return {
    rows,
    order: rows,
    held: rows[destination],
    listTop,
    gap: rows[1].top - rows[0].top - rows[0].height,
    destination,
    offset: 0,
  };
}

function setProfileOffset(row: ProfileRow, offset: number) {
  row.el.style.setProperty("--profile-offset", offset + "px");
}

function previewProfileOrder(layout: ProfileLayout, destination: number) {
  layout.order = layout.rows.filter(row => row !== layout.held);
  layout.order.splice(destination, 0, layout.held);
  layout.destination = destination;

  let top = layout.rows[0].top;
  layout.order.forEach((row, index) => {
    if (row.position) row.position.textContent = "#" + (index + 1);
    const offset = top - row.top;
    if (row === layout.held) layout.offset = offset;
    else setProfileOffset(row, offset);
    top += row.height + layout.gap;
  });
}

function moveHeldProfile(drag: ProfileDrag, clientY: number) {
  const layout = drag.layout;
  if (!layout) return;
  const delta = clientY - drag.startY + layout.listTop - drag.list.getBoundingClientRect().top;
  const center = layout.held.top + layout.held.height / 2 + delta;
  const destination = layout.rows.filter(row => row !== layout.held && center > row.top + row.height / 2).length;
  if (destination !== layout.destination) previewProfileOrder(layout, destination);
  setProfileOffset(layout.held, delta);
}

function waitForProfileAnimation() {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || document.body.matches(".still, .low-spec")) return Promise.resolve();
  return new Promise<void>(resolve => window.setTimeout(resolve, 180));
}

function commitProfileOrder(list: HTMLElement, order: ProfileRow[]) {
  const users = new Map(store.state.users.map(user => [user.id, user]));
  if (users.size === order.length && order.every(row => users.has(row.id))) {
    store.state.users = order.map(row => users.get(row.id)!);
  }
  if (!list.isConnected) return;

  const positions = new Map(store.state.users.map((user, index) => [user.id, index]));
  order.forEach(row => {
    list.append(row.el);
    const index = positions.get(row.id);
    if (index === undefined) return;
    for (const command of ["account", "forget"]) {
      const button = row.el.querySelector<HTMLElement>(`[data-cmd^="${command}:"]`);
      if (button) button.dataset.cmd = command + ":" + index;
    }
  });
}

async function finishProfileDrag(e: PointerEvent) {
  const drag = profileDrag;
  if (!drag || e.pointerId !== drag.pointerId) return;
  profileDrag = undefined;
  if (drag.frame !== undefined) cancelAnimationFrame(drag.frame);
  const { list, layout } = drag;
  if (!layout || !list.isConnected) return;

  moveHeldProfile(drag, e.type === "pointerup" ? e.clientY : drag.currentY);
  settlingProfileOrder = true;
  list.classList.remove("is-reordering");
  setProfileOffset(layout.held, layout.offset);
  const changed = layout.order.some((row, index) => row !== layout.rows[index]);
  const error = list.parentElement?.querySelector<HTMLElement>(".account-order-error");

  try {
    const animation = waitForProfileAnimation();
    if (changed) {
      const response = await api.call("reorderProfiles", layout.order.map(row => row.id));
      if (response?.error) throw new Error(response.error);
    }
    await animation;
    // Смена порядка DOM и сброс смещений происходят до следующего кадра.
    list.classList.add("is-applying-profile-order");
    if (changed) commitProfileOrder(list, layout.order);
  } catch (reason) {
    layout.rows.forEach((row, index) => {
      if (row.position) row.position.textContent = "#" + (index + 1);
      setProfileOffset(row, 0);
    });
    if (error?.isConnected) {
      error.textContent = reason instanceof Error ? reason.message : "Не удалось сохранить порядок профилей.";
      error.hidden = false;
    }
    await waitForProfileAnimation();
  } finally {
    layout.rows.forEach(row => row.el.style.removeProperty("--profile-offset"));
    layout.held.el.classList.remove("is-profile-lifted");
    if (list.classList.contains("is-applying-profile-order")) {
      // Применяем сброс сразу, пока переходы отключены.
      list.getBoundingClientRect();
      list.classList.remove("is-applying-profile-order");
    }
    settlingProfileOrder = false;
  }
}

function scheduleProfileDrag(drag: ProfileDrag) {
  if (drag.frame !== undefined) return;
  drag.frame = requestAnimationFrame(() => {
    drag.frame = undefined;
    if (profileDrag !== drag || !drag.list.isConnected) return;

    const scroller = drag.scroller;
    const rect = scroller.getBoundingClientRect();
    const edge = 52;
    const above = Math.max(0, rect.top + edge - drag.currentY);
    const below = Math.max(0, drag.currentY - rect.bottom + edge);
    const step = Math.max(-16, Math.min(16, (below - above) * .35));
    const before = scroller.scrollTop;
    if (step) scroller.scrollTop += Math.sign(step) * Math.ceil(Math.abs(step));
    moveHeldProfile(drag, drag.currentY);
    if (scroller.scrollTop !== before) scheduleProfileDrag(drag);
  });
}

document.addEventListener("pointerdown", e => {
  if (e.pointerType !== "mouse" || e.button !== 0 || profileDrag || settlingProfileOrder) return;
  if (!(e.target instanceof Element) || e.target.closest("button, [role='button'], a, input")) return;
  const row = e.target.closest<HTMLElement>(".account-order-row");
  const list = row?.closest<HTMLElement>(".account-profile-list");
  const scroller = list?.closest<HTMLElement>("#content");
  if (!row || !list || !scroller || list.children.length < 2) return;
  e.preventDefault();
  row.setPointerCapture(e.pointerId);
  profileDrag = { row, list, scroller, pointerId: e.pointerId, startY: e.clientY, currentY: e.clientY };
});

document.addEventListener("pointermove", e => {
  const drag = profileDrag;
  if (!drag || e.pointerId !== drag.pointerId || !drag.list.isConnected) return;
  if (!drag.layout) {
    if (Math.abs(e.clientY - drag.startY) < 5) return;
    drag.layout = measureProfiles(drag);
    if (!drag.layout) return;
    const error = drag.list.parentElement?.querySelector<HTMLElement>(".account-order-error");
    if (error) error.hidden = true;
    drag.list.classList.add("is-reordering");
    drag.row.classList.add("is-profile-lifted");
  }
  drag.currentY = e.clientY;
  scheduleProfileDrag(drag);
});

document.addEventListener("scroll", e => {
  const drag = profileDrag;
  if (drag?.layout && e.target === drag.scroller) scheduleProfileDrag(drag);
}, true);

document.addEventListener("pointerup", e => void finishProfileDrag(e));
document.addEventListener("pointercancel", e => void finishProfileDrag(e));
document.addEventListener("lostpointercapture", e => void finishProfileDrag(e));
document.addEventListener("dragstart", e => {
  if (e.target instanceof Element && e.target.closest(".account-order-row")) e.preventDefault();
});
