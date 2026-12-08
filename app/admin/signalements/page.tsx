import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { markReport } from "@/app/actions";
import { CsrfField } from "@/components/csrf";
import { Notice } from "@/components/chrome";
import { prisma } from "@/lib/db";
import { getAccount } from "@/lib/session";
import { one } from "@/lib/text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Signalements", robots: { index: false, follow: false } };

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const account = await getAccount();
  if (!account || (account.role !== "moderator" && account.role !== "admin")) redirect("/admin");
  const raw = await searchParams;
  const reports = await prisma.report.findMany({
    where: { status: "open" },
    include: { job: true, account: true },
    orderBy: { createdAt: "desc" },
  });
  return (
    <main id="contenu" className="wrap page stack">
      <p className="eyebrow">
        <a href="/admin">Modération</a>
      </p>
      <h1>Signalements</h1>
      <Notice ok={one(raw.ok)} erreur={one(raw.erreur)} />
      {reports.length === 0 ? (
        <p className="panel">Aucun signalement ouvert.</p>
      ) : (
        <div className="job-list">
          {reports.map((report) => (
            <article key={report.id} className="panel stack">
              <h2>{report.job.title}</h2>
              <p>
                <strong>{report.reason}</strong>
                {report.account ? ` · ${report.account.email}` : ""}
              </p>
              {report.details ? <p>{report.details}</p> : null}
              <form action={markReport}>
                <CsrfField />
                <input type="hidden" name="id" value={report.id} />
                <button className="btn btn-ghost" type="submit">
                  Marquer comme lu
                </button>
              </form>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
