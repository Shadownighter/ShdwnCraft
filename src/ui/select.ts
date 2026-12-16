import { esc } from "./components";

export type CustomSelectOption = {
  value: string;
  label: string;
  detail?: string;
  image?: string;
  menuImage?: string;
};

type CustomSelectLayout = {
  showLabel?: boolean;
  hero?: boolean;
  currentOption?: CustomSelectOption;
  emptyContent?: string;
};

export function createCustomSelect(
  id: string,
  label: string,
  choices: CustomSelectOption[] | Record<string, string>,
  value: string,
  layout: CustomSelectLayout = {},
) {
  const options = Array.isArray(choices) ? choices :
    Object.entries(choices).map(([value, label]) => ({ value, label }));
  const selected = options.find(option => option.value === value) ?? layout.currentOption ?? options[0];
  const empty = !options.length && !!layout.emptyContent;
  const optionContent = (option: CustomSelectOption, menu = false) => `${(menu && option.menuImage) || option.image || ""}
    <span class="picker-copy"><strong>${esc(option.label)}</strong></span>
    ${option.detail ? `<small>${esc(option.detail)}</small>` : ""}`;
  return `<div class="ui-field pack-select${layout.hero ? " hero-pack-select" : ""}" data-pack-select>
    <span id="${id}-label" ${layout.showLabel === false ? "hidden" : ""}>${esc(label)}</span>
    <input type="hidden" id="${id}" value="${esc(selected?.value || "")}">
    <button type="button" class="ui-input pack-select-trigger" popovertarget="${id}-menu"
      aria-haspopup="${empty ? "dialog" : "listbox"}" aria-expanded="false" aria-controls="${id}-menu"
      aria-labelledby="${id}-label ${id}-value" ${options.length || empty ? "" : "disabled"}>
      <span class="pack-select-value" id="${id}-value">${selected ? optionContent(selected) : "Нет доступных вариантов"}</span>
      <span class="pack-select-arrow" aria-hidden="true">▾</span>
    </button>
    <div class="pack-select-menu" id="${id}-menu" popover="auto" role="${empty ? "dialog" : "listbox"}" aria-labelledby="${id}-label">
      ${empty ? layout.emptyContent : options.map(option => `<button type="button" role="option" data-value="${esc(option.value)}"
        aria-selected="${option === selected}">
        <span class="pack-select-option">${optionContent(option, true)}</span>
        <span class="pack-select-check" aria-hidden="true">✓</span>
      </button>`).join("")}
    </div>
  </div>`;
}

function mountCustomSelect(field: HTMLElement) {
  const input = field.querySelector<HTMLInputElement>('input[type="hidden"]')!;
  const trigger = field.querySelector<HTMLButtonElement>(".pack-select-trigger")!;
  const value = trigger.querySelector(".pack-select-value")!;
  const menu = field.querySelector<HTMLElement>(".pack-select-menu")!;
  const options = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="option"]'));
  const widthFloor = field.classList.contains("hero-pack-select") ? 220 : 160;

  menu.addEventListener("beforetoggle", event => {
    const opening = (event as ToggleEvent).newState === "open";
    trigger.setAttribute("aria-expanded", String(opening));
    if (!opening) return;
    const rect = trigger.getBoundingClientRect();
    const above = Math.max(0, rect.top - 14);
    const below = Math.max(0, innerHeight - rect.bottom - 14);
    const desiredHeight = Math.min(240, options.length ? options.length * 38 + 12 : 124);
    const openAbove = below < desiredHeight && above > below;
    const width = Math.min(Math.max(rect.width, widthFloor), Math.max(0, innerWidth - 16));
    menu.style.width = width + "px";
    menu.style.maxHeight = Math.min(240, openAbove ? above : below) + "px";
    menu.style.left = Math.max(8, Math.min(rect.left, innerWidth - width - 8)) + "px";
    menu.style.top = openAbove ? "auto" : (rect.bottom + 6) + "px";
    menu.style.bottom = openAbove ? (innerHeight - rect.top + 6) + "px" : "auto";
  });
  menu.addEventListener("toggle", () => {
    if (menu.isConnected && menu.matches(":popover-open")) {
      const selected = options.find(option => option.getAttribute("aria-selected") === "true");
      if (selected) menu.scrollTop = Math.max(0, selected.offsetTop - (menu.clientHeight - selected.offsetHeight) / 2);
    }
  });

  function focusOption(option?: HTMLButtonElement) {
    if (!option) return;
    option.focus({ preventScroll: true });
    if (option.offsetTop < menu.scrollTop) menu.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = option.offsetTop + option.offsetHeight - menu.clientHeight;
    }
  }

  trigger.onkeydown = event => {
    if (!options.length || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    if (!menu.matches(":popover-open")) trigger.click();
    const selected = options.find(option => option.getAttribute("aria-selected") === "true");
    focusOption(selected ?? options[0]);
  };
  menu.onkeydown = event => {
    if (event.key === "Escape") {
      event.preventDefault();
      menu.hidePopover();
      trigger.focus({ preventScroll: true });
      return;
    }
    if (!options.length) return;
    const index = options.indexOf(document.activeElement as HTMLButtonElement);
    const keys: Record<string, number | undefined> = {
      ArrowDown: Math.min(options.length - 1, index + 1),
      ArrowUp: Math.max(0, index - 1),
      Home: 0,
      End: options.length - 1,
    };
    const next = keys[event.key];
    if (next === undefined) return;
    event.preventDefault();
    focusOption(options[next]);
  };
  menu.onclick = event => {
    const option = (event.target as Element).closest<HTMLButtonElement>("[data-value]");
    if (!option) return;
    menu.hidePopover();
    trigger.focus({ preventScroll: true });
    const next = option.dataset.value ?? "";
    if (!input.isConnected || input.value === next) return;
    const content = option.querySelector(".pack-select-option")!;
    value.replaceChildren(...Array.from(content.childNodes, node => node.cloneNode(true)));
    value.querySelector<HTMLElement>(".picker-icon")?.style.setProperty("--picker-size", "20px");
    input.value = next;
    options.forEach(item => item.setAttribute("aria-selected", String(item === option)));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    if (input.isConnected) input.dispatchEvent(new Event("change", { bubbles: true }));
  };
}

export function setCustomSelectDisabled(input: HTMLInputElement, disabled: boolean) {
  const trigger = input.closest("[data-pack-select]")?.querySelector<HTMLButtonElement>(".pack-select-trigger");
  input.disabled = disabled;
  if (trigger) trigger.disabled = disabled;
}

export function installCustomSelects() {
  const mounted = new WeakSet<HTMLElement>();
  const mount = (field: HTMLElement) => {
    if (mounted.has(field) || !field.isConnected) return;
    mounted.add(field);
    mountCustomSelect(field);
  };
  const scan = (root: HTMLElement) => {
    if (root.matches("[data-pack-select]")) mount(root);
    root.querySelectorAll<HTMLElement>("[data-pack-select]").forEach(mount);
  };
  scan(document.body);
  new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof HTMLElement && node.isConnected) scan(node);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });

  const closeOnScroll = (event: Event) => {
    for (const menu of document.querySelectorAll<HTMLElement>(".pack-select-menu:popover-open")) {
      if (!(event.target instanceof Node) || !menu.contains(event.target)) menu.hidePopover();
    }
  };
  document.addEventListener("scroll", closeOnScroll, true);
  window.addEventListener("resize", closeOnScroll);
}
