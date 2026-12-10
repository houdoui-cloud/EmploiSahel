import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { UnjobsImportForm } from "@/components/unjobs-import-form";
import { csrfToken } from "@/lib/csrf";
import { getAccount } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Importer une offre UNjobs", robots: { index: false, follow: false } };

export default async function ImportUnjobsPage() {
  const account = await getAccount();
  if (!account || (account.role !== "admin" && account.role !== "moderator")) redirect("/admin");
  if (account.role !== "admin") redirect("/admin?erreur=role");
  return (
    <main id="contenu" className="wrap page stack">
      <p className="eyebrow">
        <a href="/admin">File des offres</a>
      </p>
      <h1>Importer une offre UNjobs</h1>
      <p className="lede">
        UNjobs interdit la collecte automatique. Ouvrez la fiche dans votre navigateur, sélectionnez toute la page, copiez-la, puis collez-la ici.
      </p>
      <UnjobsImportForm csrf={await csrfToken()} />
    </main>
  );
}
