import type { Metadata } from "next";
import { brand } from "@/lib/brand";

export const metadata: Metadata = { title: "Mentions légales" };

export default function MentionsPage() {
  const legal = brand.legal;
  return (
    <main id="contenu" className="wrap page prose">
      <h1>Mentions légales</h1>
      <p>Les informations ci-dessous sont des emplacements à compléter avant une mise en ligne réelle.</p>
      <p>
        Éditeur : {legal.company}. {legal.form}. Siège : {legal.address}. Contact : {legal.email}. Directeur de la publication : {legal.director}.
      </p>
      <p>Hébergement : {legal.host}.</p>
      <p>
        {brand.name} est un service de mise en relation pour des offres d’emploi au {brand.countries}. Les annonces de démonstration sont fictives.
      </p>
    </main>
  );
}
