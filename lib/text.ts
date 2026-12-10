/** Minuscules sans accents, pour une recherche tolérante sur SQLite. */
export function fold(value: string) {
  return value
    .replace(/œ/g, "oe")
    .replace(/Œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/Æ/g, "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function cleanLine(value: string, max: number) {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

export function cleanText(value: string, max: number) {
  return value.replace(/\r\n/g, "\n").trim().slice(0, max);
}

/** http(s) only. Rejects javascript:, data:, and malformed values. */
export function safeHttpUrl(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function postedLabel(date: Date) {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Niamey",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const today = Date.parse(day.format(new Date()));
  const then = Date.parse(day.format(date));
  const days = Math.round((today - then) / 86_400_000);
  if (days <= 0) return "Aujourd'hui";
  if (days === 1) return "Hier";
  if (days < 30) return `Il y a ${days} jours`;
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Africa/Niamey",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export function formatPhone(value: string) {
  const compact = value.replace(/[^\d+]/g, "");
  const match = compact.match(/^(\+\d{3})(\d{8})$/);
  if (!match) return value;
  const rest = match[2];
  return `${match[1]} ${rest.slice(0, 2)} ${rest.slice(2, 4)} ${rest.slice(4, 6)} ${rest.slice(6)}`;
}

export function one(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}
