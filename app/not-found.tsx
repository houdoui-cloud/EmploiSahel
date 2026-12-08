export default function NotFound() {
  return (
    <main id="contenu" className="wrap page stack">
      <p className="eyebrow">404</p>
      <h1>Page introuvable</h1>
      <p className="lede">Ce lien ne mène nulle part, ou l’offre n’est pas encore publiée.</p>
      <p>
        <a className="btn btn-primary" href="/offres">
          Voir les offres
        </a>
      </p>
    </main>
  );
}
