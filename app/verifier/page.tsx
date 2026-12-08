import type { Metadata } from "next";
import { confirmEmail, resendVerify } from "@/app/actions";
import { CsrfField } from "@/components/csrf";
import { Notice } from "@/components/chrome";
import { verifyEmail } from "@/lib/accounts";
import { InputError } from "@/lib/errors";
import { getAccount } from "@/lib/session";
import { one } from "@/lib/text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Confirmer l’e-mail", robots: { index: false, follow: false } };

export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const token = one(raw.token);
  let tokenError = "";
  if (token && !one(raw.ok) && !one(raw.erreur)) {
    try {
      await verifyEmail(token);
    } catch (error) {
      tokenError = error instanceof InputError ? error.code : "serveur";
    }
  }
  const account = await getAccount();
  const confirmed = Boolean(token && !tokenError) || Boolean(account?.emailVerifiedAt && !tokenError);
  return (
    <main id="contenu" className="wrap page stack">
      <h1>Confirmation de l’e-mail</h1>
      <Notice ok={token && !tokenError ? "verifie" : one(raw.ok)} erreur={tokenError || one(raw.erreur)} />
      {confirmed ? <p>Votre adresse est confirmée. Vous pouvez publier ou postuler.</p> : null}
      {account && !account.emailVerifiedAt ? (
        <form action={resendVerify} className="panel stack">
          <CsrfField />
          <p>Renvoyer le lien à {account.email}.</p>
          <button className="btn btn-primary" type="submit">
            Renvoyer
          </button>
        </form>
      ) : null}
      <form action={confirmEmail} className="panel stack">
        <CsrfField />
        <div className="field">
          <label htmlFor="token">Coller un code de confirmation</label>
          <input id="token" name="token" defaultValue={token} />
        </div>
        <button className="btn btn-ghost" type="submit">
          Confirmer
        </button>
      </form>
    </main>
  );
}
