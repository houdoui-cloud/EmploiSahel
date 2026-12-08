import { CityField, ContractField, CountryField, SectorField } from "@/components/fields";

export function JobFields({
  values,
}: {
  values?: {
    title?: string;
    country?: string;
    city?: string;
    sector?: string;
    contractType?: string;
    salary?: string | null;
    description?: string;
    requirements?: string;
    applyInstructions?: string;
    contactEmail?: string | null;
    contactPhone?: string | null;
    applyMode?: string;
  };
}) {
  const v = values ?? {};
  return (
    <>
      <div className="field">
        <label htmlFor="titre">Intitulé du poste</label>
        <input id="titre" name="titre" required minLength={8} maxLength={120} defaultValue={v.title} />
      </div>
      <div className="field">
        <label htmlFor="mode">Candidatures</label>
        <select id="mode" name="mode" defaultValue={v.applyMode || "internal"}>
          <option value="internal">Sur EmploiSahel</option>
          <option value="external">E-mail ou contact externe</option>
        </select>
      </div>
      <CountryField required allowEmpty={false} defaultValue={v.country} />
      <CityField required allowEmpty={false} defaultValue={v.city} />
      <SectorField required allowEmpty={false} defaultValue={v.sector} />
      <ContractField required allowEmpty={false} defaultValue={v.contractType} />
      <div className="field">
        <label htmlFor="duree">Durée de publication (jours)</label>
        <input id="duree" name="duree" type="number" min={7} max={90} defaultValue={30} />
      </div>
      <div className="field">
        <label htmlFor="remuneration">Rémunération (facultatif)</label>
        <input id="remuneration" name="remuneration" maxLength={120} defaultValue={v.salary || ""} />
      </div>
      <div className="field wide">
        <label htmlFor="description">Description du poste</label>
        <textarea id="description" name="description" required minLength={40} maxLength={5000} defaultValue={v.description} />
      </div>
      <div className="field wide">
        <label htmlFor="profil">Profil recherché</label>
        <textarea id="profil" name="profil" required minLength={20} maxLength={3000} defaultValue={v.requirements} />
      </div>
      <div className="field wide">
        <label htmlFor="candidature">Comment postuler</label>
        <textarea id="candidature" name="candidature" required minLength={10} maxLength={2000} defaultValue={v.applyInstructions} />
      </div>
      <div className="field">
        <label htmlFor="email">E-mail de contact</label>
        <input id="email" name="email" type="email" maxLength={160} defaultValue={v.contactEmail || ""} />
      </div>
      <div className="field">
        <label htmlFor="telephone">Téléphone</label>
        <input id="telephone" name="telephone" type="tel" maxLength={40} defaultValue={v.contactPhone || ""} />
      </div>
      <p className="hint wide">
        Pour un contact externe, indiquez au moins un e-mail ou un téléphone. Aucun frais ne doit être demandé au candidat.
      </p>
    </>
  );
}
