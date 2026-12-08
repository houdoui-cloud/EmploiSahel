export type Country = {
  code: string;
  name: string;
  cities: readonly string[];
};

export const countries: readonly Country[] = [
  {
    code: "niger",
    name: "Niger",
    cities: ["Niamey", "Zinder", "Maradi", "Tahoua", "Agadez", "Dosso", "Diffa", "Tillabéri"],
  },
  {
    code: "mali",
    name: "Mali",
    cities: ["Bamako", "Sikasso", "Ségou", "Mopti", "Kayes", "Gao", "Tombouctou", "Koutiala"],
  },
  {
    code: "burkina",
    name: "Burkina Faso",
    cities: [
      "Ouagadougou",
      "Bobo-Dioulasso",
      "Koudougou",
      "Ouahigouya",
      "Banfora",
      "Kaya",
      "Tenkodogo",
      "Fada N'Gourma",
    ],
  },
];

export const sectors = [
  { code: "agriculture", label: "Agriculture et élevage" },
  { code: "sante", label: "Santé" },
  { code: "education", label: "Éducation" },
  { code: "numerique", label: "Informatique et numérique" },
  { code: "btp", label: "BTP" },
  { code: "commerce", label: "Commerce" },
  { code: "finance", label: "Finance et comptabilité" },
  { code: "ong", label: "ONG et humanitaire" },
  { code: "administration", label: "Administration" },
  { code: "transport", label: "Transport et logistique" },
  { code: "energie", label: "Énergie" },
  { code: "communication", label: "Communication et médias" },
  { code: "eau", label: "Eau et assainissement" },
] as const;

export const contracts = [
  { code: "cdi", label: "CDI" },
  { code: "cdd", label: "CDD" },
  { code: "stage", label: "Stage" },
  { code: "consultance", label: "Consultance" },
  { code: "benevolat", label: "Bénévolat" },
] as const;

export const dateWindows = [
  { code: "1", label: "Depuis 24 heures" },
  { code: "7", label: "Depuis 7 jours" },
  { code: "30", label: "Depuis 30 jours" },
] as const;

export function countryByCode(code: string) {
  return countries.find((country) => country.code === code);
}

export function countryName(code: string) {
  return countryByCode(code)?.name ?? code;
}

export function cityInCountry(city: string, countryCode: string) {
  return countryByCode(countryCode)?.cities.includes(city) ?? false;
}

export function sectorByCode(code: string) {
  return sectors.find((sector) => sector.code === code);
}

export function sectorLabel(code: string) {
  return sectorByCode(code)?.label ?? code;
}

export function contractByCode(code: string) {
  return contracts.find((contract) => contract.code === code);
}

export function contractLabel(code: string) {
  return contractByCode(code)?.label ?? code;
}
