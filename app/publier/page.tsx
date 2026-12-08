import type { Metadata } from "next";
import { publishJob } from "@/app/actions";
import { CsrfField } from "@/components/csrf";
import { Notice } from "@/components/chrome";
import { JobFields } from "@/components/job-fields";
import { getAccount } from "@/lib/session";
import { one } from "@/lib/text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Publier une offre", robots: { index: false, follow: false } };

export default async function PublishPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const account = await getAccount();
  return (
    <main id="contenu" className="wrap page stack">
      <header>
        <p className="eyebrow">Employeurs</p>
        <h1>Publier une offre</h1>
        <p className="lede">L’annonce reste en attente jusqu’à validation. Les offres incomplètes, payantes ou trompeuses sont refusées.</p>
      </header>
      <Notice ok={one(raw.ok)} erreur={one(raw.erreur)} />
      {!account?.employer ? (
        <section className="panel stack">
          <p>La publication est réservée aux comptes recruteur.</p>
          <p>
            <a className="btn btn-primary" href="/recruteur">
              Créer un compte recruteur
            </a>
          </p>
        </section>
      ) : !account.emailVerifiedAt ? (
        <section className="panel stack">
          <p>Confirmez votre e-mail avant de publier. En local, le lien est affiché dans la console du serveur.</p>
          <p>
            <a className="btn btn-primary" href="/verifier">
              Renvoyer le lien
            </a>
          </p>
        </section>
      ) : (
        <form className="form-grid panel" action={publishJob} data-search="">
          <CsrfField />
          <p className="wide">
            Publiée au nom de <strong>{account.employer.name}</strong>.
          </p>
          <JobFields values={{ country: account.employer.country, city: account.employer.city, sector: account.employer.sector, contactEmail: account.employer.contactEmail, contactPhone: account.employer.contactPhone }} />
          <button className="btn btn-primary" type="submit">
            Envoyer pour validation
          </button>
        </form>
      )}
    </main>
  );
}
