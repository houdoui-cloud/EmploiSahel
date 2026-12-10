import { safeHttpUrl } from "@/lib/text";

const SOURCES: Record<string, { label: string; applyLabel: string }> = {
  reliefweb: { label: "ReliefWeb", applyLabel: "Postuler sur ReliefWeb" },
  unjobs: { label: "UNjobs", applyLabel: "Postuler sur UNjobs" },
};

export function importSource(source: string | null | undefined) {
  if (!source) return null;
  return SOURCES[source] ?? null;
}

export function importSourceHref(sourceUrl: string | null | undefined) {
  return sourceUrl ? safeHttpUrl(sourceUrl) : null;
}
