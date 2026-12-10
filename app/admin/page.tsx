import type { Metadata } from "next";
import { addModerator, decideOffer, loginStaff } from "@/app/actions";
import { CsrfField } from "@/components/csrf";
import { LogoutButton, Notice } from "@/components/chrome";
import { JobStateBadge } from "@/components/state-badge";
import { contractLabel, countryName, sectorLabel } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { importSource, importSourceHref } from "@/lib/import-source";
import { getAccount } from "@/lib/session";
import { one, postedLabel } from "@/lib/text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Modération", robots: { index: false, follow: false } };

const tabs = [
  { code: "pending", label: "En attente" },
  { code: "approved", label: "Publiées" },
  { code: "rejected", label: "Refusées" },
] as const;

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const account = await getAccount();
  const staff = account && (account.role === "moderator" || account.role === "admin") ? account : null;
  const showHint = process.env.ALLOW_INDEXING !== "true";

  if (!staff) {
    return (
      <main id="contenu" className="wrap page stack">
        <header>
          <p className="eyebrow">Équipe</p>
          <h1>Modération</h1>
          <p className="lede">Chaque décision est enregistrée avec son auteur, sa date et son motif.</p>
        </header>
        <Notice ok={one(raw.ok)} erreur={one(raw.erreur)} />
        <form className="panel stack" action={loginStaff}>
          <CsrfField />
          <div className="field">
            <label htmlFor="email">E-mail</label>
            <input id="email" name="email" type="email" required />
          </div>
          <div className="field">
            <label htmlFor="motdepasse">Mot de passe</label>
            <input id="motdepasse" name="motdepasse" type="password" required />
          </div>
          {showHint ? (
            <p className="hint">
              Démonstration : admin@emploisahel.example / sahel-admin ou moderateur@emploisahel.example / sahel-moderateur
            </p>
          ) : null}
          <button className="btn btn-primary" type="submit">
            Ouvrir la modération
          </button>
        </form>
      </main>
    );
  }

  const requested = one(raw.etat);
  const etat = tabs.some((tab) => tab.code === requested) ? requested : "pending";
  const [jobs, counts] = await Promise.all([
    prisma.job.findMany({ where: { status: etat }, orderBy: { createdAt: "desc" }, take: 40 }),
    prisma.job.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const countOf = (status: string) => counts.find((row) => row.status === status)?._count._all ?? 0;

  return (
    <main id="contenu" className="wrap page stack">
      <header className="section-head">
        <div>
          <p className="eyebrow">{staff.role === "admin" ? "Administration" : "Modération"}</p>
          <h1>File des offres</h1>
          <p className="lede">
            <a href="/admin/journal">Journal des décisions</a>
            {" · "}
            <a href="/admin/signalements">Signalements</a>
            {staff.role === "admin" ? (
              <>
                {" · "}
                <a href="/admin/offres/importer-unjobs">Importer une offre UNjobs</a>
              </>
            ) : null}
          </p>
        </div>
        <LogoutButton next="/admin" />
      </header>
      <Notice ok={one(raw.ok)} erreur={one(raw.erreur)} />
      <nav className="chips" aria-label="État des offres">
        {tabs.map((tab) => (
          <a key={tab.code} className="chip" href={`/admin?etat=${tab.code}`} aria-current={etat === tab.code ? "page" : undefined}>
            {tab.label} ({countOf(tab.code)})
          </a>
        ))}
      </nav>
      <div className="job-list">
        {jobs.map((job) => {
          const origin = importSource(job.source);
          const sourceHref = origin ? importSourceHref(job.sourceUrl) : null;
          return (
            <article key={job.id} className="panel admin-job">
              <span className="badges">
                <JobStateBadge job={job} />
                <span className={`badge contract-${job.contractType}`}>{contractLabel(job.contractType)}</span>
                <span className="badge quiet">{sectorLabel(job.sector)}</span>
                {origin ? <span className="badge quiet">{origin.label}</span> : null}
              </span>
              <h2>{job.title}</h2>
              <p className="job-company">{job.company}</p>
              <p className="job-meta">
                {job.city}, {countryName(job.country)} · {postedLabel(job.postedAt)}
              </p>
              {origin ? (
                <p>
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
              {job.scamFlags ? <p className="notice err">Contrôle anti-arnaque : {job.scamFlags}</p> : null}
              <p>{job.description}</p>
              <form action={decideOffer} className="stack">
                <CsrfField />
                <input type="hidden" name="id" value={job.id} />
                <div className="field">
                  <label htmlFor={`motif-${job.id}`}>Motif</label>
                  <textarea id={`motif-${job.id}`} name="motif" required minLength={8} maxLength={1000} placeholder="Pourquoi cette décision ?" />
                </div>
                <div className="actions">
                  {job.status !== "approved" ? (
                    <button className="btn btn-sahel" name="decision" value="approved" type="submit">
                      Approuver
                    </button>
                  ) : null}
                  {job.status !== "rejected" ? (
                    <button className="btn btn-danger" name="decision" value="rejected" type="submit">
                      Refuser
                    </button>
                  ) : null}
                </div>
              </form>
            </article>
          );
        })}
      </div>
      {staff.role === "admin" ? (
        <form className="panel stack" action={addModerator}>
          <h2>Nouveau modérateur</h2>
          <CsrfField />
          <div className="field">
            <label htmlFor="staff-email">E-mail</label>
            <input id="staff-email" name="email" type="email" required />
          </div>
          <div className="field">
            <label htmlFor="staff-password">Mot de passe temporaire</label>
            <input id="staff-password" name="motdepasse" type="password" required minLength={8} />
          </div>
          <button className="btn btn-ghost" type="submit">
            Créer le compte
          </button>
        </form>
      ) : null}
    </main>
  );
}
