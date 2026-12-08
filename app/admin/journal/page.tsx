import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Notice } from "@/components/chrome";
import { prisma } from "@/lib/db";
import { getAccount } from "@/lib/session";
import { one } from "@/lib/text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Journal de modération", robots: { index: false, follow: false } };

export default async function JournalPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const account = await getAccount();
  if (!account || (account.role !== "moderator" && account.role !== "admin")) redirect("/admin");
  const raw = await searchParams;
  const decisions = await prisma.moderationDecision.findMany({
    include: { job: true, moderator: true },
    orderBy: { createdAt: "desc" },
    take: 80,
  });
  return (
    <main id="contenu" className="wrap page stack">
      <p className="eyebrow">
        <a href="/admin">Modération</a>
      </p>
      <h1>Journal des décisions</h1>
      <Notice ok={one(raw.ok)} erreur={one(raw.erreur)} />
      {decisions.length === 0 ? (
        <p className="panel">Aucune décision enregistrée.</p>
      ) : (
        <div className="job-list">
          {decisions.map((decision) => (
            <article key={decision.id} className="panel stack">
              <span className={`badge status-${decision.action}`}>{decision.action === "approved" ? "Approuvée" : "Refusée"}</span>
              <h2>{decision.job.title}</h2>
              <p className="job-meta">
                {decision.moderator.email} ·{" "}
                {new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Niamey" }).format(decision.createdAt)}
              </p>
              <p>{decision.reason}</p>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
