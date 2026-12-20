export function formatLastGame(value?: string, now = new Date()): string {
  const date = new Date(value ?? "");
  if (!Number.isFinite(date.getTime())) return "Ещё не играл";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const day = date.toDateString() === now.toDateString() ? "Сегодня"
    : date.toDateString() === yesterday.toDateString() ? "Вчера"
    : date.toLocaleDateString("ru-RU");
  return `${day}, ${date.toLocaleTimeString("ru-RU", { hour:"2-digit", minute:"2-digit" })}`;
}
