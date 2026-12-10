import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { flagOffer, sendApplication } from "@/app/actions";
import { CsrfField } from "@/components/csrf";
import { Notice } from "@/components/chrome";
import { contractLabel, countryName, sectorLabel } from "@/lib/catalog";
import { importSource, importSourceHref } from "@/lib/import-source";
import { employmentType, getPublicJob } from "@/lib/jobs";
import { indexingEnabled, siteUrl } from "@/lib/site";
import { getAccount } from "@/lib/session";
import { formatPhone, one, postedLabel } from "@/lib/text";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const countryIso: Record<string, string> = { niger: "NE", mali: "ML", burkina: "BF" };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const job = await getPublicJob((await params).id);
  if (!job) return { title: "Offre introuvable" };
  const index = indexingEnabled();
  return {
    title: `${job.title} à ${job.city}`,
    description: `${job.title} — ${job.company}, ${job.city}, ${countryName(job.country)}.`,
    alternates: { canonical: `/offres/${job.slug}` },
    robots: index ? { index: true, follow: true } : { index: false, follow: false },
  };
}

export default async function JobPage({ params, searchParams }: Props) {
  const raw = await searchParams;
  const job = await getPublicJob((await params).id);
  if (!job) notFound();
  const account = await getAccount();
  const origin = importSource(job.source);
  const sourceHref = origin ? importSourceHref(job.sourceUrl) : null;
  const requirements = job.requirements
    .split("\n")
    .map((line) => line.replace(/^[-•]\s*/, "").trim())
    .filter(Boolean);
  const paragraphs = job.description.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: job.title,
    description: job.description,
    datePosted: job.postedAt.toISOString(),
    validThrough: job.expiresAt.toISOString(),
    employmentType: employmentType(job.contractType),
    hiringOrganization: { "@type": "Organization", name: job.company },
    jobLocation: {
      "@type": "Place",
      address: {
        "@type": "PostalAddress",
        addressLocality: job.city,
        addressCountry: countryIso[job.country] || job.country,
      },
    },
    url: `${siteUrl()}/offres/${job.slug}`,
    directApply: job.applyMode === "internal",
    ...(sourceHref ? { sameAs: sourceHref } : {}),
  };

  return (
    <main id="contenu" className="wrap page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <p className="eyebrow">
        <a href="/offres">Offres</a>
        {" · "}
        <a href={`/pays/${job.country}`}>{countryName(job.country)}</a>
        {" · "}
        {sectorLabel(job.sector)}
      </p>
      <Notice ok={one(raw.ok)} erreur={one(raw.erreur)} />
      <div className="split">
        <article className="stack">
          <header className="stack">
            <span className="badges">
              <span className={`badge contract-${job.contractType}`}>{contractLabel(job.contractType)}</span>
              <span className="badge quiet">{postedLabel(job.postedAt)}</span>
            </span>
            <h1>{job.title}</h1>
            <p className="job-company">
              {job.employer && job.employer.name === job.company ? (
                <a href={`/entreprises/${job.employer.slug}`}>{job.company}</a>
              ) : (
                job.company
              )}
            </p>
            <p className="job-meta">
              {job.city}, {countryName(job.country)}
              {job.salary ? ` · ${job.salary}` : ""}
            </p>
            {origin ? (
              <p className="job-meta">
                Source : {origin.label}
                {sourceHref ? (
                  <>
                    {" · "}
                    <a href={sourceHref} rel="noopener noreferrer" target="_blank">
                      Annonce originale
                    </a>
                  </>
                ) : null}
              </p>
            ) : null}
          </header>
          <div className="prose">
            {paragraphs.map((paragraph) => (
              <p key={paragraph.slice(0, 40)}>{paragraph}</p>
            ))}
          </div>
          <section>
            <h2>Profil recherché</h2>
            <div className="prose">
              <ul>
                {requirements.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </section>
          <form className="panel stack" action={flagOffer}>
            <h2>Signaler cette offre</h2>
            <CsrfField />
            <input type="hidden" name="id" value={job.id} />
            <div className="field">
              <label htmlFor="raison">Motif</label>
              <select id="raison" name="raison" required>
                <option value="Demande d'argent">Demande d’argent</option>
                <option value="Annonce trompeuse">Annonce trompeuse</option>
                <option value="Discrimination">Discrimination</option>
                <option value="Déjà pourvue">Déjà pourvue</option>
                <option value="Autre">Autre</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="details">Précision (facultatif)</label>
              <textarea id="details" name="details" maxLength={1000} />
            </div>
            <button className="btn btn-ghost" type="submit">
              Envoyer le signalement
            </button>
          </form>
        </article>

        <aside className="apply">
          <h2>{job.applyMode === "internal" ? "Postuler" : "Comment postuler"}</h2>
          {sourceHref ? (
            <p>
              <a className="btn btn-primary" href={sourceHref} rel="noopener noreferrer" target="_blank">
                {origin?.applyLabel ?? "Annonce originale"}
              </a>
            </p>
          ) : null}
          <p>{job.applyInstructions}</p>
          {job.applyMode === "internal" ? (
            account?.candidate ? (
              account.emailVerifiedAt ? (
                <form action={sendApplication} className="stack">
                  <CsrfField />
                  <input type="hidden" name="id" value={job.id} />
                  <div className="field">
                    <label htmlFor="message">Message (facultatif)</label>
                    <textarea id="message" name="message" maxLength={2000} placeholder="Quelques lignes pour le recruteur." />
                  </div>
                  <div className="field">
                    <label htmlFor="cv">Autre CV (facultatif)</label>
                    <input id="cv" name="cv" type="file" accept=".pdf,.doc,.docx,application/pdf" />
                    <span className="hint">
                      {account.candidate.cvFileName
                        ? `Sans nouveau fichier, le CV du profil (${account.candidate.cvFileName}) est joint.`
                        : "Ajoutez un CV : votre profil n’en a pas encore."}
                    </span>
                  </div>
                  <button className="btn btn-primary" type="submit">
                    Envoyer ma candidature
                  </button>
                </form>
              ) : (
                <p>
                  <a href="/verifier">Confirmez votre e-mail</a> avant de postuler.
                </p>
              )
            ) : (
              <p>
                <a className="btn btn-primary" href="/candidat">
                  Créer un profil pour postuler
                </a>
              </p>
            )
          ) : (
            <>
              {job.contactEmail ? (
                <p>
                  E-mail :{" "}
                  <a href={`mailto:${job.contactEmail}?subject=${encodeURIComponent(job.title)}`}>{job.contactEmail}</a>
                  {job.contactEmail.endsWith(".example") ? <span className="hint"> Adresse fictive.</span> : null}
                </p>
              ) : null}
              {job.contactPhone ? (
                <p>
                  Téléphone : <a href={`tel:${job.contactPhone.replace(/\s+/g, "")}`}>{formatPhone(job.contactPhone)}</a>
                  {job.id.startsWith("demo-") ? <span className="hint"> Numéro fictif.</span> : null}
                </p>
              ) : null}
            </>
          )}
          <p className="hint">EmploiSahel ne demande jamais de paiement pour consulter une offre ou pour postuler.</p>
        </aside>
      </div>
    </main>
  );
}
