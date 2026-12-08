import type { Metadata } from "next";
import { deleteAlert } from "@/app/actions";
import { CsrfField } from "@/components/csrf";
import { Notice } from "@/components/chrome";
import { prisma } from "@/lib/db";
import { getAccount } from "@/lib/session";
import { one } from "@/lib/text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Alertes emploi", robots: { index: false, follow: false } };

export default async function AlertsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const account = await getAccount();
  if (!account?.candidate) {
    return (
      <main id="contenu" className="wrap page">
        <h1>Alertes</h1>
        <p>
          <a className="btn btn-primary" href="/candidat">
            Connectez-vous
          </a>
        </p>
      </main>
    );
  }
  const alerts = await prisma.jobAlert.findMany({ where: { candidateId: account.candidate.id }, orderBy: { createdAt: "desc" } });
  return (
    <main id="contenu" className="wrap page stack">
      <header>
        <p className="eyebrow">Candidat</p>
        <h1>Alertes emploi</h1>
        <p className="lede">Enregistrez une recherche depuis la page des offres. Les nouvelles annonces correspondantes partent par e-mail.</p>
      </header>
      <Notice ok={one(raw.ok)} erreur={one(raw.erreur)} />
      {alerts.length === 0 ? (
        <p className="panel">
          Aucune alerte. <a href="/offres">Choisir une recherche</a>.
        </p>
      ) : (
        <div className="job-list">
          {alerts.map((alert) => (
            <article key={alert.id} className="panel actions">
              <strong>{alert.label}</strong>
              <form action={deleteAlert}>
                <CsrfField />
                <input type="hidden" name="id" value={alert.id} />
                <button className="btn btn-ghost" type="submit">
                  Supprimer
                </button>
              </form>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
