export const operationMessages = {
  memory: "Игре не хватило оперативной памяти — увеличьте ОЗУ в настройках сборки.",
  java: "Неподходящая версия Java для этой версии Minecraft — выберите автоподбор Java.",
  mods: "Не хватает обязательного мода-библиотеки или конфликтуют версии модов — подробности в консоли.",
  access: "Файл занят другой программой или не хватает прав доступа — закройте запущенный Minecraft и повторите.",
  network: "Нет подключения к интернету или сервер временно недоступен.",
  timeout: "Сервер слишком долго не отвечает — попробуйте ещё раз через пару секунд.",
  rateLimit: "Слишком много запросов к серверу — подождите несколько секунд.",
};

export function humanizeError(error: unknown, context = "", fallback = "Операция не завершилась — повторите или откройте консоль."): string {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  const text = [code, error instanceof Error ? error.name : "", message].join(" ");
  const http = /(?:HTTP(?:Error|[\s/]+[\d.]+)?|status(?: code)?|ответил|ответ сервера|ошибка входа|returned)[:= )-]*\s*(401|403|429)\b|\b(401|403|429)\s+(?:Client Error|Unauthorized|Forbidden|Too Many Requests)/i.exec(text);
  const status = http?.[1] || http?.[2] || (/^(401|403|429)$/.test(message.trim()) ? message.trim() : "");
  if (status === "429" || /too many requests|rate.?limit/i.test(text)) return operationMessages.rateLimit;
  if (status === "401" || status === "403") {
    if (/auth|login|вход/i.test(context)) return status === "401"
      ? "Сервис входа не подтвердил ваши данные — войдите в аккаунт ещё раз."
      : "Сервис входа отказал в доступе — проверьте права аккаунта и повторите вход.";
    return status === "401"
      ? "Сервис требует авторизацию — проверьте настройки доступа."
      : "Сервис не разрешил доступ — проверьте настройки или повторите запрос позже.";
  }
  if (/OutOfMemoryError|Java heap space|GC overhead|Could not reserve enough space|не хватило (?:оперативной|выделенной) памяти|недостаточно оперативной памяти/i.test(text)) return operationMessages.memory;
  if (/UnsupportedClassVersionError|class file version|неподходящая версия Java|версия Java не подходит|выбранная Java не подходит/i.test(text)) return operationMessages.java;
  if (/ModResolutionException|ModLoadingException|MissingModsException|Missing (?:mandatory|dependency|required|library|libraries|mods?|or unsupported mandatory)|NoClassDefFoundError|Несовместимая зависимость|конфликт или нехватка модов|моды не смогли загрузиться/i.test(text)) return operationMessages.mods;
  if (/\b(?:EACCES|EBUSY|EPERM|PermissionError|AccessDeniedException)\b|permission denied|file is being used|\[WinError (?:5|32)\]/i.test(text)) return operationMessages.access;
  if (/ETIMEDOUT|AbortError|TimeoutError|(?:read|connect) timeout|timed out|timeout=|ERR_CONNECTION_TIMED_OUT/i.test(text)) return operationMessages.timeout;
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ERR_INTERNET_DISCONNECTED|EAI_AGAIN|NameResolutionError|ConnectionError|Failed to fetch|NetworkError|max retries exceeded|network is unreachable/i.test(text)) return operationMessages.network;
  if (/Нет совместимых файлов|Версия (?:игры не подходит|не подходит этой сборке)/i.test(text)) return "Для этой комбинации Minecraft и загрузчика нет файла — проверьте вкладку «Версии».";
  const line = message.trim().split(/\r?\n/)[0] || "";
  if (/^[А-ЯЁ]/i.test(line) && !/(?:^|\s)(?:HTTP\s*\d+|Traceback|TypeError|ReferenceError|(?:[A-Z]+Error):|[A-Z]:[\\/]|https?:\/\/|\{["'])/i.test(line)
      && line.length <= 220) return line;
  return fallback;
}
