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
    /UnsupportedClassVersionError|has been compiled by a more recent version of the Java Runtime|only recognizes class file versions up to/i.test(
      text,
    )
  ) {
    const major = Number(text.match(/class file version (\d+)\.\d+/i)?.[1]) - 44;
    return {
      title: "Версия Java не подходит",
      explanation: major >= 8 && major <= 40 ? `Игра или один из модов требует Java ${major} или новее.` : `Выбранная Java не подходит для Minecraft ${pack.mc}.`,
      suggestions: [
        "Откройте настройки сборки и переключите Java в режим «Авто».",
        "Откройте меню «⋯» сборки и нажмите «Проверить и починить файлы», чтобы загрузилась нужная Java.",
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
      title: "Недостаточно оперативной памяти",
      explanation: `Игре не хватило выделенной памяти (сейчас: ${pack.ram || "авто"} МБ).`,
      suggestions: [
        "Увеличьте память в настройках сборки или в «Настройки → Производительность и Java».",
        "Включите режим памяти «Для больших сборок», нажмите «Ускорить игру (FPS)» или отключите тяжёлые ресурспаки.",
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
      title: "Конфликт или нехватка модов",
      explanation:
        "Некоторые моды требуют дополнительные библиотеки или не подходят друг к другу.",
      suggestions: [
        conflicts.length
          ? `Обратите внимание на моды: ${conflicts.join(", ")}.`
          : "Проверьте, для той же ли версии игры установлены все моды.",
        "Отключите недавно добавленные моды или нажмите «Откат» во вкладке «Моды».",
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
      title: "Моды не смогли загрузиться",
      explanation:
        "Один или несколько модов не подходят к этой версии игры или требуют другой мод.",
      suggestions: [
        conflicts.length
          ? `Проверьте моды: ${conflicts.join(", ")}.`
          : "Проверьте, что все моды подходят под выбранную версию игры и загрузчик.",
        "Отключите проблемный мод переключателем во вкладке «Моды» и запустите игру снова.",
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
      title: "Два мода мешают друг другу",
      explanation:
        "Два мода пытаются изменить одну и ту же часть игры и конфликтуют между собой.",
      suggestions: [
        merged.length
          ? `Скорее всего, конфликтуют: ${merged.join(", ")}.`
          : "Попробуйте по очереди отключить недавно установленные моды.",
        "Проверьте обновления модов или откатите недавнее обновление.",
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
      title: "Проблема с видеокартой или графикой",
      explanation:
        "Игра не смогла открыть экран на текущей видеокарте или драйвере.",
      suggestions: [
        "Если у вас две видеокарты, нажмите «Дать приоритет мощной видеокарте» в «Настройки → Производительность и Java».",
        "Обновите драйвер видеокарты и попробуйте временно отключить шейдеры.",
      ],
      conflicts,
      rawTail,
    };
  }

  if (/EXCEPTION_ACCESS_VIOLATION|A fatal error has been detected by the Java Runtime|hs_err_pid/i.test(text)) {
    return {
      title: "Критическая ошибка среды запуска игры",
      explanation:
        "Игра внезапно остановилась из-за системной ошибки видеодрайвера или лишних параметров запуска.",
      suggestions: [
        "Откройте настройки сборки и очистите дополнительные параметры запуска, если вводили их вручную.",
        "Обновите драйвер видеокарты и выполните проверку файлов в меню «⋯».",
      ],
      conflicts,
      rawTail,
    };
  }

  return {
    title: "Игра неожиданно закрылась",
    explanation:
      "Произошёл сбой во время работы Minecraft. Подробности сохранены в журнале сборки.",
    suggestions: [
      "Откройте «Настройки сборки → Папка → logs/latest.log» или нажмите «Скопировать чистый отчёт» ниже.",
      "Выполните «Проверить и починить файлы» в меню «⋯» и убедитесь, что моды подходят к версии игры.",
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
    /(--(?:accessToken|refreshToken|uuid|xuid|clientid)(?:\s+|=))(?:"[^"]*"|\S+)/gi,
    "$1<REDACTED>",
  );
  out = out.replace(/(\bBearer\s+)[^\s",}\r\n]+/gi, "$1<REDACTED>");
  out = out.replace(
    /(["\x27]?(?:refresh[_-]?token|access[_-]?token|client_secret|session[_-]?(?:id|uuid)|uuid|xuid|x-api-key|SHD_[A-Z0-9_]+)["\x27]?\s*[:=]\s*)(?:"[^"]*"|\x27[^\x27]*\x27|[^ \t,\r\n}]+)/gi,
    "$1<REDACTED>",
  );
  out = out.replace(/(["\x27]?authorization["\x27]?\s*[:=]\s*)[^\r\n,}]+/gi, "$1<REDACTED>");
  for (const s of secrets) {
    if (s && s.length >= 3) {
      out = out.replaceAll(s, "<REDACTED>");
    }
  }
  return out;
}
