import { bm } from "@/lib/i18n/bm";
import { dje } from "@/lib/i18n/dje";
import { fr, type Messages } from "@/lib/i18n/fr";
import { ha } from "@/lib/i18n/ha";
import { mos } from "@/lib/i18n/mos";

export const locales = [
  { code: "fr", label: "Français" },
  { code: "ha", label: "Haoussa" },
  { code: "bm", label: "Bambara" },
  { code: "mos", label: "Mooré" },
  { code: "dje", label: "Zarma" },
] as const;

const packs: Record<string, Partial<Messages>> = { fr, ha, bm, mos, dje };

export function getMessages(locale = "fr"): Messages {
  const extra = packs[locale] ?? {};
  return {
    ...fr,
    nav: { ...fr.nav, ...extra.nav },
    jobState: { ...fr.jobState, ...extra.jobState },
    applicationState: { ...fr.applicationState, ...extra.applicationState },
    languages: { ...fr.languages, ...extra.languages },
  };
}

export function isLocale(value: string) {
  return locales.some((locale) => locale.code === value);
}
