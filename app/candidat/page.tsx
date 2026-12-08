import type { Metadata } from "next";
import { loginCandidate, saveCandidateProfile, signupCandidate } from "@/app/actions";
import { CsrfField } from "@/components/csrf";
import { LogoutButton, Notice } from "@/components/chrome";
import { CityField, CountryField } from "@/components/fields";
import { countryName } from "@/lib/catalog";
import { getAccount } from "@/lib/session";
import { one } from "@/lib/text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Profil candidat", robots: { index: false, follow: false } };

export default async function CandidatePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const account = await getAccount();
  const candidate = account?.role === "candidate" ? account.candidate : null;
  const showHint = process.env.ALLOW_INDEXING !== "true";

  return (
    <main id="contenu" className="wrap page stack">
      <header>
        <p className="eyebrow">Candidats</p>
        <h1>{candidate ? "Mon profil" : "Créer un profil"}</h1>
        <p className="lede">
          <a href="/candidat/candidatures">Mes candidatures</a>
          {" · "}
          <a href="/candidat/alertes">Mes alertes</a>
          {" · "}
          <a href="/mot-de-passe">Mot de passe oublié</a>
        </p>
      </header>
      <Notice ok={one(raw.ok)} erreur={one(raw.erreur)} />
      {account && !account.emailVerifiedAt ? (
        <p className="notice err">
          Adresse non confirmée. <a href="/verifier">Renvoyer le lien</a>.
        </p>
      ) : null}

      {candidate && account ? (
        <section className="split">
          <form className="form-grid panel" action={saveCandidateProfile} data-search="">
            <CsrfField />
            <div className="field">
              <label htmlFor="nom">Nom complet</label>
              <input id="nom" name="nom" required minLength={2} maxLength={80} defaultValue={candidate.fullName} />
            </div>
            <div className="field">
              <label htmlFor="email">E-mail</label>
              <input id="email" name="email" type="email" required defaultValue={account.email} />
            </div>
            <div className="field">
              <label htmlFor="telephone">Téléphone</label>
              <input id="telephone" name="telephone" required minLength={6} defaultValue={candidate.phone} />
            </div>
            <div className="field">
              <label htmlFor="metier">Métier recherché</label>
              <input id="metier" name="metier" required minLength={2} defaultValue={candidate.headline} />
            </div>
            <CountryField required allowEmpty={false} defaultValue={candidate.country} />
            <CityField required allowEmpty={false} defaultValue={candidate.city} />
            <div className="field wide">
              <label htmlFor="presentation">Présentation</label>
              <textarea id="presentation" name="presentation" maxLength={1000} defaultValue={candidate.bio} />
            </div>
            <div className="field wide">
              <label htmlFor="cv">Remplacer le CV (PDF ou Word, 4 Mo)</label>
              <input id="cv" name="cv" type="file" accept=".pdf,.doc,.docx,application/pdf" />
              {candidate.cvKey ? <a href={`/fichiers/cv/${candidate.id}`}>Télécharger le CV actuel</a> : <span className="hint">Aucun CV pour le moment.</span>}
            </div>
            <button className="btn btn-primary" type="submit">
              Mettre à jour
            </button>
          </form>
          <aside className="panel stack">
            <h2>{candidate.fullName}</h2>
            <p>{candidate.headline}</p>
            <p className="muted">
              {candidate.city}, {countryName(candidate.country)}
            </p>
            <LogoutButton next="/candidat" />
          </aside>
        </section>
      ) : (
        <section className="split">
          <form className="form-grid panel" action={signupCandidate} data-search="">
            <CsrfField />
            <h2 className="wide">Nouveau profil</h2>
            <div className="field">
              <label htmlFor="nom">Nom complet</label>
              <input id="nom" name="nom" required minLength={2} maxLength={80} />
            </div>
            <div className="field">
              <label htmlFor="metier">Métier recherché</label>
              <input id="metier" name="metier" required minLength={2} />
            </div>
            <div className="field">
              <label htmlFor="email">E-mail</label>
              <input id="email" name="email" type="email" required />
            </div>
            <div className="field">
              <label htmlFor="motdepasse">Mot de passe</label>
              <input id="motdepasse" name="motdepasse" type="password" required minLength={8} autoComplete="new-password" />
            </div>
            <div className="field">
              <label htmlFor="telephone">Téléphone</label>
              <input id="telephone" name="telephone" type="tel" required minLength={6} />
            </div>
            <CountryField required allowEmpty={false} />
            <CityField required allowEmpty={false} />
            <div className="field wide">
              <label htmlFor="presentation">Présentation</label>
              <textarea id="presentation" name="presentation" maxLength={1000} />
            </div>
            <div className="field wide">
              <label htmlFor="cv">CV (PDF ou Word, 4 Mo, facultatif)</label>
              <input id="cv" name="cv" type="file" accept=".pdf,.doc,.docx,application/pdf" />
            </div>
            <button className="btn btn-primary" type="submit">
              Créer mon profil
            </button>
          </form>
          <form className="panel stack" action={loginCandidate}>
            <CsrfField />
            <h2>Déjà inscrit</h2>
            <div className="field">
              <label htmlFor="login-email">E-mail</label>
              <input id="login-email" name="email" type="email" required />
            </div>
            <div className="field">
              <label htmlFor="login-password">Mot de passe</label>
              <input id="login-password" name="motdepasse" type="password" required minLength={8} />
            </div>
            {showHint ? <p className="hint">Démonstration : aicha.demo@exemple.example / motdepasse-demo</p> : null}
            <button className="btn btn-sahel" type="submit">
              Me connecter
            </button>
          </form>
        </section>
      )}
    </main>
  );
}
