import { JSDOM } from "jsdom";
import assert from "node:assert/strict";
import test from "node:test";

test("Описание проекта оставляет только безопасную разметку и разрешённые ссылки", async () => {
  const dom = new JSDOM("");
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
  });
  try {
    const { description } = await import("../src/ui/description");
    for (const markdown of [true, false]) {
      const fragment = description(
        'Текст\n\n<a href="javascript:alert(1)" data-cmd="trash">X</a><a href="https://github.com/example">Проект</a><img src="https://example.com/a.png" onerror="alert(1)"><script>alert(1)</script><iframe></iframe>',
        markdown,
      );
      assert(
        !fragment.querySelector(
          "script,iframe,[onerror],[href],[data-cmd=trash]",
        ),
      );
      assert.equal(
        fragment.querySelector("img")?.referrerPolicy,
        "no-referrer",
      );
      assert.equal(
        fragment.querySelector("a[data-cmd]")?.getAttribute("data-cmd"),
        "openSite:https://github.com/example",
      );
    }
    assert.equal(
      description("**Описание**", true).querySelector("strong")?.textContent,
      "Описание",
    );
  } finally {
    dom.window.close();
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
  }
});
