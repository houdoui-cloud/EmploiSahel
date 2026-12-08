import type { Metadata } from "next";
import { brand } from "@/lib/brand";

export const metadata: Metadata = { title: "Conditions d’utilisation" };

export default function TermsPage() {
  return (
    <main id="contenu" className="wrap page prose">
      <h1>Conditions d’utilisation</h1>
      <p>En créant un compte sur {brand.name}, vous vous engagez à publier des informations exactes et à ne pas demander d’argent aux candidats.</p>
      <p>Les offres sont relues avant publication. Une offre peut être refusée, fermée ou retirée si elle est incomplète, trompeuse ou signalée.</p>
      <p>Le candidat reste libre de postuler. {brand.name} n’est pas partie au contrat de travail qui peut en découler.</p>
      <p>Ces conditions sont un texte de départ à faire relire avant exploitation commerciale.</p>
    </main>
  );
}
