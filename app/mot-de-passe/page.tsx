import type { Metadata } from "next";
import { askPasswordReset, choosePassword } from "@/app/actions";
import { CsrfField } from "@/components/csrf";
import { Notice } from "@/components/chrome";
import { one } from "@/lib/text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mot de passe", robots: { index: false, follow: false } };

export default async function PasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const token = one(raw.token);
  return (
    <main id="contenu" className="wrap page stack">
      <h1>Mot de passe</h1>
      <Notice ok={one(raw.ok)} erreur={one(raw.erreur)} />
      {token ? (
        <form className="panel stack" action={choosePassword}>
          <CsrfField />
          <input type="hidden" name="token" value={token} />
          <div className="field">
            <label htmlFor="motdepasse">Nouveau mot de passe</label>
            <input id="motdepasse" name="motdepasse" type="password" required minLength={8} autoComplete="new-password" />
          </div>
          <button className="btn btn-primary" type="submit">
            Enregistrer
          </button>
        </form>
      ) : (
        <form className="panel stack" action={askPasswordReset}>
          <CsrfField />
          <p>Indiquez l’e-mail du compte. S’il existe, un lien de réinitialisation est envoyé.</p>
          <div className="field">
            <label htmlFor="email">E-mail</label>
            <input id="email" name="email" type="email" required />
          </div>
          <button className="btn btn-primary" type="submit">
            Envoyer le lien
          </button>
        </form>
      )}
    </main>
  );
}
