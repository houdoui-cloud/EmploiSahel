import type { Metadata } from "next";
import { brand } from "@/lib/brand";

export const metadata: Metadata = { title: "Politique de confidentialité" };

export default function PrivacyPage() {
  return (
    <main id="contenu" className="wrap page prose">
      <h1>Politique de confidentialité</h1>
      <p>
        {brand.legal.company} traite les données des comptes pour permettre la publication d’offres et les candidatures. Contact : {brand.legal.email}.
      </p>
      <p>Données collectées : identité, coordonnées, profil, CV, messages de candidature, et journal des décisions de modération.</p>
      <p>
        Le CV est déposé avec votre accord, au moment de l’inscription ou de la candidature. Il est visible par vous, par le recruteur de l’offre concernée, et par l’équipe de modération. Il n’est pas publié.
      </p>
      <p>Les mots de passe sont stockés sous forme d’empreinte. Les cookies utilisés sont techniques : session, protection des formulaires, et mémorisation de ce choix.</p>
      <p>Vous pouvez demander l’accès ou la suppression de votre compte en écrivant à l’adresse de contact. Ce texte est à adapter au cadre juridique retenu.</p>
    </main>
  );
}
