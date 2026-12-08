import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { saveEmployerProfile } from "@/app/actions";
import { CsrfField } from "@/components/csrf";
import { Notice } from "@/components/chrome";
import { CityField, CountryField, SectorField } from "@/components/fields";
import { getAccount } from "@/lib/session";
import { one } from "@/lib/text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Profil entreprise", robots: { index: false, follow: false } };

export default async function EmployerProfilePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const account = await getAccount();
  if (!account?.employer) redirect("/recruteur");
  const employer = account.employer;
  const raw = await searchParams;
  return (
    <main id="contenu" className="wrap page stack">
      <h1>Profil de {employer.name}</h1>
      <Notice ok={one(raw.ok)} erreur={one(raw.erreur)} />
      <form className="form-grid panel" action={saveEmployerProfile} data-search="">
        <CsrfField />
        <div className="field">
          <label htmlFor="nom">Nom</label>
          <input id="nom" name="nom" required minLength={2} defaultValue={employer.name} />
        </div>
        <div className="field">
          <label htmlFor="contact">E-mail public</label>
          <input id="contact" name="contact" type="email" required defaultValue={employer.contactEmail} />
        </div>
        <SectorField required allowEmpty={false} defaultValue={employer.sector} />
        <CountryField required allowEmpty={false} defaultValue={employer.country} />
        <CityField required allowEmpty={false} defaultValue={employer.city} />
        <div className="field">
          <label htmlFor="telephone">Téléphone</label>
          <input id="telephone" name="telephone" defaultValue={employer.contactPhone || ""} />
        </div>
        <div className="field wide">
          <label htmlFor="description">Présentation</label>
          <textarea id="description" name="description" required minLength={20} defaultValue={employer.description} />
        </div>
        <div className="field wide">
          <label htmlFor="logo">Nouveau logo</label>
          <input id="logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" />
          {employer.logoKey ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="logo-thumb" src={`/fichiers/logo/${employer.id}`} alt="" />
          ) : null}
        </div>
        <button className="btn btn-primary" type="submit">
          Enregistrer
        </button>
      </form>
    </main>
  );
}
