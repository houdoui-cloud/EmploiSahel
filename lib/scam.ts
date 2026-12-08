import { fold } from "@/lib/text";

const patterns: { label: string; needles: string[] }[] = [
  { label: "frais demandés au candidat", needles: ["frais d inscription", "frais de dossier", "frais de formation", "frais de candidature"] },
  { label: "paiement préalable", needles: ["paiement prealable", "payez avant", "paiement avant", "virement avant", "caution a verser", "envoyez de l argent", "envoyer de l argent"] },
  { label: "transfert d'argent", needles: ["western union", "moneygram", "mobile money", "orange money", "moov money", "wave money"] },
];

export function detectScam(...parts: Array<string | null | undefined>) {
  const text = fold(parts.filter(Boolean).join(" "));
  return patterns.filter((pattern) => pattern.needles.some((needle) => text.includes(needle))).map((pattern) => pattern.label);
}
