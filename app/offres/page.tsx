import type { Metadata } from "next";
import { saveSearchAlert } from "@/app/actions";
import { CsrfField } from "@/components/csrf";
import { CityField, ContractField, CountryField, DateField, SectorField } from "@/components/fields";
import { JobCard } from "@/components/job-card";
import { contractLabel, countryName, sectorLabel } from "@/lib/catalog";
import { emptyListing, listingHref, listJobs, type ListingQuery } from "@/lib/jobs";
import { getAccount } from "@/lib/session";
import { one } from "@/lib/text";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Offres d'emploi" };

function readQuery(raw: Record<string, string | string[] | undefined>): ListingQuery {
  const page = Number(one(raw.page));
  return emptyListing({
    q: one(raw.q).slice(0, 80),
    pays: one(raw.pays),
    ville: one(raw.ville),
    secteur: one(raw.secteur),
    contrat: one(raw.contrat),
    depuis: one(raw.depuis),
    page: Number.isFinite(page) ? page : 1,
  });
}

export default async function OffersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = readQuery(await searchParams);
  const account = await getAccount();
  const result = await listJobs(query);
  const summary = [
    query.q ? `« ${query.q} »` : "",
    query.pays ? countryName(query.pays) : "",
    query.ville,
    query.secteur ? sectorLabel(query.secteur) : "",
    query.contrat ? contractLabel(query.contrat) : "",
  ].filter(Boolean);

  return (
    <main id="contenu" className="wrap page stack">
      <header>
        <p className="eyebrow">Recherche</p>
        <h1>Offres d’emploi</h1>
        <p className="lede count">
          {result.mismatch
            ? "Cette ville ne correspond pas au pays choisi."
            : `${result.total} offre${result.total > 1 ? "s" : ""}${summary.length ? ` · ${summary.join(" · ")}` : ""}`}
        </p>
      </header>

      <form className="filters panel" action="/offres" method="get" data-search="">
        <div className="field wide">
          <label htmlFor="q">Mot-clé</label>
          <input id="q" name="q" defaultValue={query.q} maxLength={80} enterKeyHint="search" />
        </div>
        <CountryField defaultValue={query.pays} />
        <CityField defaultValue={query.ville} />
        <SectorField defaultValue={query.secteur} />
        <ContractField defaultValue={query.contrat} />
        <DateField defaultValue={query.depuis} />
        <button className="btn btn-primary" type="submit">
          Filtrer
        </button>
        <a className="btn btn-ghost" href="/offres">
          Effacer
        </a>
      </form>
      {account?.candidate ? (
        <form action={saveSearchAlert}>
          <CsrfField />
          <input type="hidden" name="q" value={query.q} />
          <input type="hidden" name="pays" value={query.pays} />
          <input type="hidden" name="ville" value={query.ville} />
          <input type="hidden" name="secteur" value={query.secteur} />
          <input type="hidden" name="contrat" value={query.contrat} />
          <button className="btn btn-ghost" type="submit">
            Recevoir les nouvelles offres de cette recherche
          </button>
        </form>
      ) : null}

      {result.jobs.length === 0 ? (
        <section className="panel">
          <h2>Aucune offre</h2>
          <p className="lede">Élargissez la recherche, ou publiez une offre : elle sera relue avant d’être mise en ligne.</p>
          <p>
            <a className="btn btn-sahel" href="/publier">
              Publier une offre
            </a>
          </p>
        </section>
      ) : (
        <div className="job-list">
          {result.jobs.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </div>
      )}

      {result.pages > 1 ? (
        <nav className="pager" aria-label="Pagination">
          {result.page > 1 ? (
            <a className="btn btn-ghost" href={listingHref(query, result.page - 1)}>
              Page précédente
            </a>
          ) : (
            <span />
          )}
          <span className="muted">
            Page {result.page} sur {result.pages}
          </span>
          {result.page < result.pages ? (
            <a className="btn btn-ghost" href={listingHref(query, result.page + 1)}>
              Page suivante
            </a>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </main>
  );
}
