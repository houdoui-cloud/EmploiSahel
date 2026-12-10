"use client";

import { useState } from "react";
import { analyzeUnjobsPasteAction, saveUnjobsOfferAction } from "@/app/admin/offres/importer-unjobs/actions";
import { contracts, countries, sectors } from "@/lib/catalog";
import { errorMessages } from "@/lib/messages";
import type { UnjobsDraft } from "@/lib/unjobs";

const emptyDraft: UnjobsDraft = {
  id: "",
  url: "",
  title: "",
  company: "",
  country: "",
  city: "",
  sector: "ong",
  contractType: "cdd",
  closing: "",
  description: "",
  usable: false,
};

function message(code: string) {
  return errorMessages[code] || errorMessages.serveur;
}

function offerHref(status: string, slug: string) {
  return status === "approved" ? `/offres/${slug}` : `/admin?etat=${status === "rejected" ? "rejected" : "pending"}`;
}

export function UnjobsImportForm({ csrf }: { csrf: string }) {
  const [url, setUrl] = useState("");
  const [content, setContent] = useState("");
  const [draft, setDraft] = useState<UnjobsDraft | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string; href?: string; hrefLabel?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  function onPaste(event: React.ClipboardEvent<HTMLDivElement>) {
    const html = event.clipboardData.getData("text/html");
    const text = event.clipboardData.getData("text/plain");
    if (!html && !text) return;
    event.preventDefault();
    event.currentTarget.innerText = text;
    setContent(html.trim() ? html : text);
  }

  async function analyze() {
    setBusy(true);
    setNotice(null);
    const data = new FormData();
    data.set("csrf", csrf);
    data.set("lien", url);
    data.set("contenu", content);
    const result = await analyzeUnjobsPasteAction(data);
    setBusy(false);
    if (!result.ok) {
      setNotice({ kind: "err", text: message(result.error) });
      return;
    }
    setDraft(result.draft);
    setNotice(
      result.draft.usable
        ? { kind: "ok", text: "Champs proposés à partir du collage. Relisez-les avant d'enregistrer." }
        : { kind: "err", text: "Aucun titre exploitable dans le collage. Vous pouvez remplir le formulaire à la main." },
    );
  }

  async function save(publish: boolean) {
    if (!draft) return;
    setBusy(true);
    setNotice(null);
    const data = new FormData();
    data.set("csrf", csrf);
    data.set("lien", draft.url);
    data.set("titre", draft.title);
    data.set("organisation", draft.company);
    data.set("pays", draft.country);
    data.set("ville", draft.city);
    data.set("secteur", draft.sector);
    data.set("contrat", draft.contractType);
    data.set("cloture", draft.closing);
    data.set("description", draft.description);
    data.set("publication", publish ? "publier" : "attente");
    const result = await saveUnjobsOfferAction(data);
    setBusy(false);
    if (!result.ok) {
      setNotice({ kind: "err", text: message(result.error) });
      return;
    }
    if (!result.result.created) {
      const existing = result.result.existing;
      setNotice({
        kind: "err",
        text: `Cette fiche est déjà enregistrée : ${existing.title}.`,
        href: offerHref(existing.status, existing.slug),
        hrefLabel: existing.status === "approved" ? "Voir l'offre" : "Voir dans la file",
      });
      return;
    }
    setNotice({
      kind: "ok",
      text: publish ? "Offre publiée." : "Offre enregistrée en attente de modération.",
      href: offerHref(result.result.status, result.result.slug),
      hrefLabel: publish ? "Voir l'offre" : "Voir dans la file",
    });
  }

  const form = draft ?? emptyDraft;

  return (
    <div className="stack">
      {notice ? (
        <p className={notice.kind === "ok" ? "notice ok" : "notice err"}>
          {notice.text}{" "}
          {notice.href ? <a href={notice.href}>{notice.hrefLabel}</a> : null}
        </p>
      ) : null}
      <form
        className="panel stack"
        onSubmit={(event) => {
          event.preventDefault();
          void analyze();
        }}
      >
        <input type="hidden" name="csrf" value={csrf} />
        <div className="field">
          <label htmlFor="lien">Lien de la fiche UNjobs</label>
          <input
            id="lien"
            name="lien"
            type="url"
            required
            placeholder="https://unjobs.org/vacancies/…"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="collage">Contenu copié de la page</label>
          <div
            id="collage"
            className="paste-box"
            role="textbox"
            aria-multiline="true"
            contentEditable
            suppressContentEditableWarning
            onPaste={onPaste}
            onInput={(event) => setContent(event.currentTarget.innerText)}
          />
          <span className="hint">Collez le texte de la fiche (Ctrl+A puis Ctrl+C sur la page UNjobs). Le HTML du presse-papiers est lu s’il est présent. Aucune requête n’est envoyée à unjobs.org.</span>
        </div>
        <button className="btn btn-primary" type="submit" disabled={busy}>
          Analyser
        </button>
      </form>

      {draft ? (
        <form
          className="panel stack"
          onSubmit={(event) => {
            event.preventDefault();
          }}
        >
          <h2>Offre à enregistrer</h2>
          <p className="hint">
            Source : UNjobs · <a href={form.url}>{form.url}</a>
          </p>
          <div className="field">
            <label htmlFor="titre">Intitulé</label>
            <input id="titre" required minLength={8} maxLength={120} value={form.title} onChange={(event) => setDraft({ ...form, title: event.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="organisation">Organisation</label>
            <input id="organisation" required minLength={2} maxLength={120} value={form.company} onChange={(event) => setDraft({ ...form, company: event.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="pays">Pays</label>
            <select id="pays" required value={form.country} onChange={(event) => setDraft({ ...form, country: event.target.value })}>
              <option value="">Choisir</option>
              {countries.map((country) => (
                <option key={country.code} value={country.code}>
                  {country.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="ville">Ville</label>
            <input id="ville" required minLength={2} maxLength={80} value={form.city} onChange={(event) => setDraft({ ...form, city: event.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="secteur">Secteur</label>
            <select id="secteur" required value={form.sector} onChange={(event) => setDraft({ ...form, sector: event.target.value })}>
              {sectors.map((sector) => (
                <option key={sector.code} value={sector.code}>
                  {sector.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="contrat">Contrat</label>
            <select id="contrat" required value={form.contractType} onChange={(event) => setDraft({ ...form, contractType: event.target.value })}>
              {contracts.map((contract) => (
                <option key={contract.code} value={contract.code}>
                  {contract.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="cloture">Date de clôture (si elle est connue)</label>
            <input id="cloture" type="date" value={form.closing} onChange={(event) => setDraft({ ...form, closing: event.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="description">Extrait</label>
            <textarea id="description" required minLength={40} maxLength={480} value={form.description} onChange={(event) => setDraft({ ...form, description: event.target.value })} />
            <span className="hint">{form.description.length}/480 caractères. Seul un court extrait est conservé.</span>
          </div>
          <div className="actions">
            <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => void save(false)}>
              Enregistrer en attente
            </button>
            <button className="btn btn-sahel" type="button" disabled={busy} onClick={() => void save(true)}>
              Publier directement
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
