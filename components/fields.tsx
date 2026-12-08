import { contracts, countries, dateWindows, sectors } from "@/lib/catalog";

type SelectProps = {
  id: string;
  name: string;
  label: string;
  defaultValue?: string;
  required?: boolean;
  allowEmpty?: boolean;
  emptyLabel?: string;
  wide?: boolean;
};

function Field({ id, label, wide, children }: { id: string; label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={wide ? "field wide" : "field"}>
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

export function CountryField({
  id = "pays",
  name = "pays",
  label = "Pays",
  defaultValue = "",
  required = false,
  allowEmpty = true,
  emptyLabel = "Tous les pays",
}: Partial<SelectProps>) {
  return (
    <Field id={id} label={label}>
      <select id={id} name={name} data-pays="select" defaultValue={defaultValue} required={required}>
        {allowEmpty ? <option value="">{emptyLabel}</option> : <option value="">Choisir</option>}
        {countries.map((country) => (
          <option key={country.code} value={country.code}>
            {country.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function CityField({
  id = "ville",
  name = "ville",
  label = "Ville",
  defaultValue = "",
  required = false,
  allowEmpty = true,
  emptyLabel = "Toutes les villes",
}: Partial<SelectProps>) {
  return (
    <Field id={id} label={label}>
      <select id={id} name={name} data-ville="select" defaultValue={defaultValue} required={required}>
        {allowEmpty ? <option value="">{emptyLabel}</option> : <option value="">Choisir</option>}
        {countries.map((country) => (
          <optgroup key={country.code} label={country.name} data-pays={country.code}>
            {country.cities.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </Field>
  );
}

export function SectorField({
  id = "secteur",
  name = "secteur",
  label = "Secteur",
  defaultValue = "",
  required = false,
  allowEmpty = true,
  emptyLabel = "Tous les secteurs",
}: Partial<SelectProps>) {
  return (
    <Field id={id} label={label}>
      <select id={id} name={name} defaultValue={defaultValue} required={required}>
        {allowEmpty ? <option value="">{emptyLabel}</option> : <option value="">Choisir</option>}
        {sectors.map((sector) => (
          <option key={sector.code} value={sector.code}>
            {sector.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function ContractField({
  id = "contrat",
  name = "contrat",
  label = "Contrat",
  defaultValue = "",
  required = false,
  allowEmpty = true,
  emptyLabel = "Tous les contrats",
}: Partial<SelectProps>) {
  return (
    <Field id={id} label={label}>
      <select id={id} name={name} defaultValue={defaultValue} required={required}>
        {allowEmpty ? <option value="">{emptyLabel}</option> : <option value="">Choisir</option>}
        {contracts.map((contract) => (
          <option key={contract.code} value={contract.code}>
            {contract.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function DateField({ defaultValue = "" }: { defaultValue?: string }) {
  return (
    <Field id="depuis" label="Date de publication">
      <select id="depuis" name="depuis" defaultValue={defaultValue}>
        <option value="">Toutes les dates</option>
        {dateWindows.map((window) => (
          <option key={window.code} value={window.code}>
            {window.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function SearchForm({
  q = "",
  pays = "",
  ville = "",
}: {
  q?: string;
  pays?: string;
  ville?: string;
}) {
  return (
    <form className="search-form" action="/offres" method="get" data-search="">
      <div className="field wide">
        <label htmlFor="q">Métier ou mot-clé</label>
        <input
          id="q"
          name="q"
          defaultValue={q}
          placeholder="infirmier, solaire, comptable…"
          enterKeyHint="search"
          maxLength={80}
        />
      </div>
      <CountryField defaultValue={pays} />
      <CityField defaultValue={ville} />
      <button className="btn btn-primary" type="submit">
        Rechercher
      </button>
    </form>
  );
}
