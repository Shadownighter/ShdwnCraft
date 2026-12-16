export type ButtonLoadingOptions = {
  text?: string;
  tooltip?: string;
  spinIcon?: boolean;
};

type SavedButtonState = {
  html?: string;
  disabled: boolean;
  title: string | null;
  tooltip: string | null;
  iconOnly: boolean;
};

const savedStates = new WeakMap<HTMLElement, SavedButtonState>();

function isIconOnlyButton(btn: HTMLElement): boolean {
  if (btn.classList.contains("is-icon")) return true;
  const text = (btn.textContent || "").trim();
  return !text && !!btn.querySelector("svg");
}

function setLabelText(btn: HTMLElement, text: string): void {
  const spans = Array.from(btn.querySelectorAll<HTMLElement>("span")).filter(
    (s) => !s.classList.contains("ui-spinner") && !s.classList.contains("console-dot-err"),
  );
  if (spans.length > 0) {
    spans[0].textContent = text;
    return;
  }
  for (const node of Array.from(btn.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE && (node.textContent || "").trim()) {
      node.textContent = text;
      return;
    }
  }
  const span = document.createElement("span");
  span.textContent = text;
  btn.appendChild(span);
}

export function setButtonLoading(
  btn: HTMLElement | null | undefined,
  loading: boolean,
  opts?: ButtonLoadingOptions,
): void {
  if (!btn || (loading && !btn.isConnected)) return;
  const asBtn = btn as HTMLButtonElement;

  if (loading) {
    if (savedStates.has(btn)) return;
    const iconOnly = isIconOnlyButton(btn);
    savedStates.set(btn, {
      html: iconOnly ? undefined : btn.innerHTML,
      disabled: !!asBtn.disabled,
      title: btn.getAttribute("title"),
      tooltip: btn.getAttribute("data-tooltip"),
      iconOnly,
    });
    btn.classList.add("is-loading");
    const spinIcon = opts?.spinIcon && !!btn.querySelector("svg");
    if (iconOnly || spinIcon) btn.classList.add("is-spinning");
    btn.setAttribute("aria-busy", "true");
    if ("disabled" in asBtn) asBtn.disabled = true;

    if (opts?.tooltip) {
      if (btn.hasAttribute("data-tooltip")) {
        btn.setAttribute("data-tooltip", opts.tooltip);
      } else {
        btn.setAttribute("title", opts.tooltip);
      }
    }

    if (spinIcon) {
      if (opts?.text) setLabelText(btn, opts.text);
    } else if (!iconOnly) {
      const spinner = document.createElement("span");
      spinner.className = "ui-spinner";
      spinner.setAttribute("aria-hidden", "true");
      const firstSvg = btn.querySelector("svg");
      if (firstSvg) {
        firstSvg.replaceWith(spinner);
      } else {
        btn.prepend(spinner);
      }
      if (opts?.text) setLabelText(btn, opts.text);
    }
    return;
  }

  const prev = savedStates.get(btn);
  if (!prev) return;
  savedStates.delete(btn);
  if (!btn.isConnected) return;

  btn.classList.remove("is-loading", "is-spinning");
  btn.removeAttribute("aria-busy");
  if ("disabled" in asBtn) asBtn.disabled = prev.disabled;
  if (!prev.iconOnly && prev.html !== undefined) {
    btn.innerHTML = prev.html;
  }
  if (prev.title !== null) btn.setAttribute("title", prev.title);
  else btn.removeAttribute("title");
  if (prev.tooltip !== null) btn.setAttribute("data-tooltip", prev.tooltip);
  else btn.removeAttribute("data-tooltip");
}

export async function withButtonLoading<T>(
  btn: HTMLElement | null | undefined,
  fn: () => Promise<T>,
  opts?: ButtonLoadingOptions,
): Promise<T> {
  setButtonLoading(btn, true, opts);
  try {
    return await fn();
  } finally {
    setButtonLoading(btn, false);
  }
}
