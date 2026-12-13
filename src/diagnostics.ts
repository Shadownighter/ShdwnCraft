export type CrashReport = {
  title: string;
  explanation: string;
  suggestions: string[];
  conflicts: string[];
  rawTail: string;
};

function tailLines(logText: string, maxLines = 45): string {
  const lines = logText.replace(/\r\n/g, "\n").trim().split("\n");
  return lines.slice(-maxLines).join("\n");
}

function unique(items: string[]): string[] {
  return [...new Set(items.map((x) => x.trim()).filter(Boolean))];
}

function extractModConflicts(log: string): string[] {
  const found: string[] = [];
  for (const m of log.matchAll(
    /Mod ['"]([a-z0-9_-]{2,64})['"]|requires (?:any version of |version [^ ]+ of )?([a-z0-9_-]{2,64})|Mod ID: '([^']+)'|Duplicate mods found.*?:\s*([^\n]+)|Mod File ([^\s]+) needs language provider/gi,
  )) {
    const id = m[1] || m[2] || m[3] || m[4] || m[5];
    if (id && !["minecraft", "java", "fabricloader"].includes(id.toLowerCase())) {
      found.push(id);
    }
  }
  return unique(found).slice(0, 12);
}

export function analyzeCrash(
  logText: string,
  exitCode: number,
  pack: { mc: string; loader: string; ram: number },
): CrashReport {
  const text = logText || "";
  const rawTail = tailLines(text, 40);
  const conflicts = extractModConflicts(text);

  if (
    /UnsupportedClassVersionError|has been compiled by a more recent version of the Java Runtime|class file version \d+\.\d+/i.test(
      text,
    )
  ) {
    return {
      title: "Несовместимая версия Java",
      explanation: `Выбранная Java не подходит для Minecraft ${pack.mc} (${pack.loader}).`,
      suggestions: [
        "Откройте настройки сборки и переключите Java в режим «Авто».",
        "Нажмите «Установить / проверить», чтобы лаунчер загрузил подходящую Java от Mojang.",
      ],
      conflicts,
      rawTail,
    };
  }

  if (
    /OutOfMemoryError|Java heap space|GC overhead limit exceeded/i.test(text) ||
    exitCode === -805306369
  ) {
    return {
      title: "Недостаточно оперативной памяти (RAM)",
      explanation: `Игре не хватило выделенной памяти (сейчас: ${pack.ram || "авто"} МБ).`,
      suggestions: [
        "Увеличьте объём RAM в настройках сборки (например, на +1024 или +2048 МБ).",
        "Установите оптимизационные моды (FerriteCore, Sodium) или отключите тяжёлые ресурспаки.",
      ],
      conflicts,
      rawTail,
    };
  }

  if (
    /Incompatible mods found!|ModResolutionException|net\.fabricmc\.loader\.impl\.FormattedException/i.test(
      text,
    )
  ) {
    return {
      title: "Конфликт или нехватка зависимостей модов",
      explanation:
        "Загрузчик модов обнаружил несовместимые версии или отсутствующие библиотеки.",
      suggestions: [
        conflicts.length
          ? `Проверьте моды и зависимости: ${conflicts.join(", ")}.`
          : "Проверьте, для той же ли версии Minecraft и загрузчика установлены все моды.",
        "Попробуйте отключить недавно добавленные моды или откатить последнее обновление модов.",
      ],
      conflicts,
      rawTail,
    };
  }

  if (
    /ModLoadingException|Missing or unsupported mandatory dependencies|fml\.modloading|neoforged\.fml/i.test(
      text,
    )
  ) {
    return {
      title: "Ошибка загрузки модов Forge / NeoForge",
      explanation:
        "Один или несколько модов не смогли загрузиться на этапе инициализации.",
      suggestions: [
        conflicts.length
          ? `Обратите внимание на моды: ${conflicts.join(", ")}.`
          : "Проверьте совпадение версии модов с версией Minecraft и загрузчика.",
        "Удалите или отключите проблемный мод и запустите проверку файлов.",
      ],
      conflicts,
      rawTail,
    };
  }

  if (/MixinApplyError|MixinTransformerError|spongepowered\.asm\.mixin/i.test(text)) {
    const mixinTargets = unique(
      [...text.matchAll(/from mod ([a-z0-9_-]+)/gi)].map((m) => m[1]),
    );
    const merged = unique([...conflicts, ...mixinTargets]);
    return {
      title: "Конфликт модификаций (Mixin)",
      explanation:
        "Два мода изменяют один и тот же участок кода игры или используют несовместимую версию ядра.",
      suggestions: [
        merged.length
          ? `Возможные виновники: ${merged.join(", ")}.`
          : "Отключите по очереди недавно установленные моды.",
        "Проверьте обновления модов или откатите набор модов к предыдущему снимку.",
      ],
      conflicts: merged,
      rawTail,
    };
  }

  if (
    /GLFW error|WGL:|Pixel format not accelerated|OpenGL|atioglxx|nvoglv64|igxelpicd/i.test(
      text,
    )
  ) {
    return {
      title: "Ошибка графического драйвера или OpenGL",
      explanation:
        "Minecraft не смог инициализировать окно OpenGL на текущей видеокарте.",
      suggestions: [
        "Обновите драйвер видеокарты (NVIDIA / AMD / Intel) с официального сайта.",
        "Если используете шейдеры или моды рендеринга (Sodium/Iris), временно отключите их.",
      ],
      conflicts,
      rawTail,
    };
  }

  if (/EXCEPTION_ACCESS_VIOLATION|A fatal error has been detected by the Java Runtime|hs_err_pid/i.test(text)) {
    return {
      title: "Критическое завершение JVM",
      explanation:
        "Виртуальная машина Java аварийно завершилась на уровне нативного кода.",
      suggestions: [
        "Проверьте пользовательские аргументы JVM и очистите лишние флаги, если задавали их вручную.",
        "Обновите драйвер видеокарты и выполните «Установить / проверить» для сборки.",
      ],
      conflicts,
      rawTail,
    };
  }

  return {
    title: `Игра завершилась с кодом ${exitCode}`,
    explanation:
      "Minecraft закрылся неожиданно. Подробности записаны в журнал сборки.",
    suggestions: [
      "Откройте logs/latest.log в папке сборки и проверьте последние строки перед завершением.",
      "Выполните «Установить / проверить» и убедитесь, что моды соответствуют версии Minecraft.",
    ],
    conflicts,
    rawTail,
  };
}

export function sanitizeReport(text: string, secrets: string[] = []): string {
  let out = text || "";
  out = out.replace(/([A-Za-z]:\\Users\\)[^\\/\r\n]+/gi, "$1<USER>");
  out = out.replace(/(\/home\/)[^/\r\n]+/gi, "$1<USER>");
  out = out.replace(
    /(--(?:accessToken|uuid|xuid|clientid)\s+)[^\s\r\n]+/gi,
    "$1<REDACTED>",
  );
  out = out.replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1<REDACTED>");
  out = out.replace(
    /("?(?:refresh_token|access_token|client_secret|x-api-key|SHD_[A-Z0-9_]+)"?\s*[:=]\s*)"?[^"\s,\r\n}]+/gi,
    "$1<REDACTED>",
  );
  for (const s of secrets) {
    if (s && s.length >= 3) {
      out = out.replaceAll(s, "<REDACTED>");
    }
  }
  return out;
}
