import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { loginEmployer, signupEmployer } from "@/app/actions";
import { CsrfField } from "@/components/csrf";
import { Notice } from "@/components/chrome";
import { CityField, CountryField, SectorField } from "@/components/fields";
import { getAccount } from "@/lib/session";
import { one } from "@/lib/text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Espace recruteur", robots: { index: false, follow: false } };

export default async function EmployerAuthPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const account = await getAccount();
  if (account?.role === "employer") redirect("/recruteur/tableau");
  const raw = await searchParams;
  const showHint = process.env.ALLOW_INDEXING !== "true";
  return (
    <main id="contenu" className="wrap page stack">
      <header>
        <p className="eyebrow">Recruteurs</p>
        <h1>Compte entreprise</h1>
        <p className="lede">Publiez des offres, suivez leur statut et lisez les candidatures reçues sur EmploiSahel.</p>
      </header>
      <Notice ok={one(raw.ok)} erreur={one(raw.erreur)} />
      <section className="split">
        <form className="form-grid panel" action={signupEmployer} data-search="">
          <CsrfField />
          <h2 className="wide">Créer l’entreprise</h2>
          <div className="field">
            <label htmlFor="nom">Nom de l’entreprise</label>
            <input id="nom" name="nom" required minLength={2} maxLength={120} />
          </div>
          <div className="field">
            <label htmlFor="email">E-mail de connexion</label>
            <input id="email" name="email" type="email" required />
          </div>
          <div className="field">
            <label htmlFor="motdepasse">Mot de passe</label>
            <input id="motdepasse" name="motdepasse" type="password" required minLength={8} autoComplete="new-password" />
          </div>
          <div className="field">
            <label htmlFor="contact">E-mail public</label>
            <input id="contact" name="contact" type="email" placeholder="Le même que la connexion si vide" />
          </div>
          <SectorField required allowEmpty={false} />
          <CountryField required allowEmpty={false} />
          <CityField required allowEmpty={false} />
          <div className="field">
            <label htmlFor="telephone">Téléphone</label>
            <input id="telephone" name="telephone" type="tel" />
          </div>
          <div className="field wide">
            <label htmlFor="description">Présentation</label>
            <textarea id="description" name="description" required minLength={20} maxLength={3000} />
          </div>
          <div className="field wide">
            <label htmlFor="logo">Logo (PNG, JPEG ou WebP, 1 Mo)</label>
            <input id="logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" />
          </div>
          <button className="btn btn-primary" type="submit">
            Créer le compte
          </button>
        </form>
        <form className="panel stack" action={loginEmployer}>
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
          {showHint ? <p className="hint">Démonstration : bonjour@kode-sahel.example / recruteur-demo</p> : null}
          <button className="btn btn-sahel" type="submit">
            Ouvrir le tableau
          </button>
          <a href="/mot-de-passe">Mot de passe oublié</a>
        </form>
      </section>
    </main>
  );
}
