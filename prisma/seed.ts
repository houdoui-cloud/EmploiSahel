import { PrismaClient } from "@prisma/client";
import { buildSearchBlob } from "../lib/jobs";
import { detectScam } from "../lib/scam";
import { hashPassword } from "../lib/password";
import { storeBuffer } from "../lib/storage";
import { fold } from "../lib/text";

const prisma = new PrismaClient();

type SeedJob = {
  id: string;
  title: string;
  company: string;
  country: string;
  city: string;
  sector: string;
  contractType: string;
  description: string;
  requirements: string;
  salary: string | null;
  applyInstructions: string;
  contactEmail: string | null;
  contactPhone: string | null;
  status: "approved" | "pending" | "rejected";
  daysAgo: number;
};

const note = "Annonce fictive, créée uniquement pour la démonstration d'EmploiSahel.";

const jobs: SeedJob[] = [
  {
    id: "demo-infirmier-niamey",
    title: "Infirmier diplômé d'État",
    company: "Clinique Téra-Santé",
    country: "niger",
    city: "Niamey",
    sector: "sante",
    contractType: "cdi",
    description:
      "La Clinique Téra-Santé, établissement privé fictif du quartier Koira Kano, recrute un infirmier diplômé d'État pour le service de médecine générale. Vous accueillez les patients, réalisez les soins prescrits, surveillez les constantes et tenez le registre du service. Le travail se fait en rotation, avec un week-end sur deux.\n\nL'équipe compte douze soignants. Le poste est basé à Niamey, sans déplacement prolongé.\n\n" +
      note,
    requirements:
      "- Diplôme d'État d'infirmier reconnu au Niger\n- Au moins deux ans d'expérience en structure de soins\n- Français courant ; le zarma ou le haoussa est un atout\n- Rigueur dans le suivi des dossiers",
    salary: "180 000 FCFA / mois",
    applyInstructions:
      "Envoyez un CV et une lettre d'une page. Objet du message : Infirmier — Niamey. Aucun frais n'est demandé.",
    contactEmail: "recrutement@tera-sante.example",
    contactPhone: "+22700000001",
    status: "approved",
    daysAgo: 0,
  },
  {
    id: "demo-dev-niamey",
    title: "Développeur web",
    company: "Atelier Kode Sahel",
    country: "niger",
    city: "Niamey",
    sector: "numerique",
    contractType: "cdi",
    description:
      "Atelier Kode Sahel, coopérative fictive de développeurs à Niamey, cherche un développeur web pour des sites vitrines et de petits outils de gestion destinés à des associations. Vous travaillez en HTML, CSS et JavaScript, avec un collègue plus expérimenté.\n\n" +
      note,
    requirements:
      "- Portfolio ou dépôts montrant deux projets personnels\n- Bases solides de HTML, CSS et JavaScript\n- Envie d'expliquer simplement votre travail à des non-informaticiens",
    salary: "250 000 FCFA / mois",
    applyInstructions: "Envoyez un lien vers votre travail et un CV court.",
    contactEmail: "bonjour@kode-sahel.example",
    contactPhone: null,
    status: "approved",
    daysAgo: 1,
  },
  {
    id: "demo-suivi-niamey",
    title: "Chargé de suivi-évaluation",
    company: "ONG Horizon Ténéré",
    country: "niger",
    city: "Niamey",
    sector: "ong",
    contractType: "cdd",
    description:
      "L'ONG fictive Horizon Ténéré cherche un chargé de suivi-évaluation pour un programme d'alimentation scolaire dans la région de Tillabéri. Le poste est basé à Niamey, avec des missions courtes sur le terrain une semaine par mois. Contrat de 12 mois.\n\n" +
      note,
    requirements:
      "- Bac+3 en sciences sociales, statistiques ou équivalent\n- Expérience de collecte et d'analyse de données\n- Permis de conduire souhaité\n- Français rédigé ; une langue locale est un atout",
    salary: "320 000 FCFA / mois",
    applyInstructions: "Dossier : CV, trois références et une note d'une page sur une enquête que vous avez suivie.",
    contactEmail: "rh@horizon-tenere.example",
    contactPhone: "+22700000002",
    status: "approved",
    daysAgo: 4,
  },
  {
    id: "demo-comptable-maradi",
    title: "Comptable unique",
    company: "Établissements Hamani & Fils",
    country: "niger",
    city: "Maradi",
    sector: "finance",
    contractType: "cdi",
    description:
      "Maison de commerce fictive de Maradi, les Établissements Hamani & Fils recrutent un comptable pour la saisie, le rapprochement bancaire et la préparation des déclarations. Vous travaillez avec le gérant, au siège près du grand marché.\n\n" +
      note,
    requirements:
      "- BTS comptabilité ou expérience équivalente de trois ans\n- Maîtrise d'un tableur\n- Discrétion et ponctualité",
    salary: "160 000 FCFA / mois",
    applyInstructions: "Déposez le dossier au secrétariat, du lundi au jeudi avant 16 h, ou envoyez-le par e-mail.",
    contactEmail: "comptes@hamani-fils.example",
    contactPhone: null,
    status: "approved",
    daysAgo: 12,
  },
  {
    id: "demo-cereales-zinder",
    title: "Agent de collecte céréales",
    company: "Coopérative Tarka",
    country: "niger",
    city: "Zinder",
    sector: "agriculture",
    contractType: "cdd",
    description:
      "La coopérative fictive Tarka embauche un agent de collecte pour la campagne de mil et de niébé. Vous pesez les sacs, remettez les reçus et tenez le cahier de stock du magasin de Zinder. CDD de cinq mois, renouvelable.\n\n" +
      note,
    requirements:
      "- Savoir lire, écrire et calculer rapidement\n- Expérience d'un magasin ou d'une collecte agricole\n- Disponibilité les jours de marché",
    salary: "110 000 FCFA / mois",
    applyInstructions: "Présentez-vous au magasin de la coopérative avec une pièce d'identité, le matin.",
    contactEmail: null,
    contactPhone: "+22700000003",
    status: "approved",
    daysAgo: 6,
  },
  {
    id: "demo-hydraulique-dosso",
    title: "Consultant en hydraulique villageoise",
    company: "Bureau Sahel Eau",
    country: "niger",
    city: "Dosso",
    sector: "eau",
    contractType: "consultance",
    description:
      "Le bureau d'études fictif Sahel Eau cherche un consultant pour le diagnostic de vingt forages autour de Dosso : débit, état de la pompe, et recommandations d'entretien. Mission de trois mois, livrable en français.\n\n" +
      note,
    requirements:
      "- Ingénieur hydraulicien ou technicien supérieur expérimenté\n- Au moins une mission similaire documentée\n- Autonomie sur le terrain",
    salary: "Forfait 1 800 000 FCFA / 3 mois",
    applyInstructions: "Envoyez une offre technique d'une à deux pages et un budget.",
    contactEmail: "missions@sahel-eau.example",
    contactPhone: null,
    status: "approved",
    daysAgo: 9,
  },
  {
    id: "demo-alpha-niamey",
    title: "Bénévole en alphabétisation",
    company: "Association Karayé",
    country: "niger",
    city: "Niamey",
    sector: "education",
    contractType: "benevolat",
    description:
      "L'association fictive Karayé anime des cours du soir pour des femmes du quartier Yantala. Elle cherche deux bénévoles capables d'animer un atelier de lecture deux fois par semaine, avec des supports déjà préparés.\n\n" +
      note,
    requirements:
      "- Aisance à lire et à écrire en français\n- Patience et régularité le mardi et le jeudi soir\n- Expérience d'animation appréciée, non exigée",
    salary: null,
    applyInstructions: "Écrivez une courte présentation. Une rencontre est prévue au local de l'association.",
    contactEmail: "cours@association-karaye.example",
    contactPhone: "+22700000004",
    status: "approved",
    daysAgo: 2,
  },
  {
    id: "demo-sagefemme-sikasso",
    title: "Sage-femme",
    company: "CSCOM Les Rôniers",
    country: "mali",
    city: "Sikasso",
    sector: "sante",
    contractType: "cdi",
    description:
      "Le centre de santé communautaire fictif Les Rôniers, à Sikasso, recrute une sage-femme pour les consultations prénatales, les accouchements et le suivi post-natal. Vous travaillez avec deux matrones et un médecin de passage.\n\nLes gardes sont partagées. Un logement simple peut être proposé le premier mois.\n\n" +
      note,
    requirements:
      "- Diplôme de sage-femme reconnu au Mali\n- Expérience d'au moins un an en maternité\n- Calme en situation d'urgence\n- Bambara ou sénoufo apprécié",
    salary: "200 000 FCFA / mois",
    applyInstructions: "Envoyez CV et copie du diplôme. Les candidates retenues seront reçues à Sikasso.",
    contactEmail: "maternite@cscom-roniers.example",
    contactPhone: "+22300000001",
    status: "approved",
    daysAgo: 3,
  },
  {
    id: "demo-dev-bamako",
    title: "Développeuse d'applications mobiles",
    company: "Atelier Kode Bamako",
    country: "mali",
    city: "Bamako",
    sector: "numerique",
    contractType: "cdi",
    description:
      "Atelier Kode Bamako, studio fictif, construit une application de suivi de stock pour des boutiques de quartier. Le poste consiste à développer les écrans, tester sur téléphone Android d'entrée de gamme et écrire une documentation courte.\n\n" +
      note,
    requirements:
      "- Expérience d'une application mobile livrée, même personnelle\n- Attention à la légèreté : les téléphones des utilisateurs ont peu de mémoire\n- Français professionnel",
    salary: "280 000 FCFA / mois",
    applyInstructions: "Envoyez un CV et le lien d'une application ou d'une démo.",
    contactEmail: "studio@kode-bamako.example",
    contactPhone: null,
    status: "approved",
    daysAgo: 0,
  },
  {
    id: "demo-macon-bamako",
    title: "Maçon qualifié",
    company: "BTP Bamako Plus",
    country: "mali",
    city: "Bamako",
    sector: "btp",
    contractType: "cdd",
    description:
      "L'entreprise fictive BTP Bamako Plus recrute deux maçons pour un chantier d'école à Magnambougou. CDD de quatre mois. Les outils de base sont fournis, le déplacement sur le chantier est à votre charge.\n\n" +
      note,
    requirements:
      "- Trois ans de pratique en maçonnerie\n- Lecture d'un plan simple\n- Respect des horaires du chantier",
    salary: "8 000 FCFA / jour",
    applyInstructions: "Passez au dépôt de l'entreprise avec une pièce d'identité, du lundi au vendredi à 7 h 30.",
    contactEmail: null,
    contactPhone: "+22300000002",
    status: "approved",
    daysAgo: 8,
  },
  {
    id: "demo-agro-segou",
    title: "Chargée de projet agricole",
    company: "ONG Terre du Mandé",
    country: "mali",
    city: "Ségou",
    sector: "agriculture",
    contractType: "cdd",
    description:
      "L'ONG fictive Terre du Mandé accompagne des groupements maraîchers le long du fleuve. Elle cherche une chargée de projet à Ségou pour planifier les formations, suivre les parcelles et rédiger le rapport trimestriel.\n\n" +
      note,
    requirements:
      "- Formation en agronomie ou expérience solide auprès de coopératives\n- Aisance rédactionnelle en français\n- Permis A ou B souhaité",
    salary: "275 000 FCFA / mois",
    applyInstructions: "CV et une page sur un projet agricole que vous avez suivi.",
    contactEmail: "projets@terre-mande.example",
    contactPhone: null,
    status: "approved",
    daysAgo: 5,
  },
  {
    id: "demo-boutique-bamako",
    title: "Responsable de boutique",
    company: "Comptoir du Fleuve",
    country: "mali",
    city: "Bamako",
    sector: "commerce",
    contractType: "cdi",
    description:
      "Le Comptoir du Fleuve, enseigne fictive de tissus et d'articles ménagers, ouvre une deuxième boutique à Bamako. Le responsable tient la caisse, encadre deux vendeurs et passe la commande hebdomadaire.\n\n" +
      note,
    requirements:
      "- Expérience de vente et de caisse\n- Sens de l'accueil\n- Calcul rapide et honnêteté sur le stock",
    salary: "150 000 FCFA / mois + prime",
    applyInstructions: "Envoyez un CV ou déposez-le à la boutique du centre, le matin.",
    contactEmail: "boutique@comptoir-fleuve.example",
    contactPhone: "+22300000003",
    status: "approved",
    daysAgo: 15,
  },
  {
    id: "demo-stage-mopti",
    title: "Stage en journalisme local",
    company: "Le Courrier de Mopti",
    country: "mali",
    city: "Mopti",
    sector: "communication",
    contractType: "stage",
    description:
      "Le journal fictif Le Courrier de Mopti propose un stage de trois mois. Vous couvrez les marchés, les écoles et les initiatives de quartier, puis vous rédigez des brèves relues par la rédaction.\n\n" +
      note,
    requirements:
      "- Étudiant en communication, lettres ou journalisme\n- Trois textes déjà écrits, même scolaires\n- Curiosité et ponctualité",
    salary: "Indemnité 40 000 FCFA / mois",
    applyInstructions: "Envoyez deux textes et un CV. Le stage démarre en début de mois.",
    contactEmail: "redaction@courrier-mopti.example",
    contactPhone: null,
    status: "approved",
    daysAgo: 1,
  },
  {
    id: "demo-froid-kayes",
    title: "Technicien froid et climatisation",
    company: "Froid Sahel Services",
    country: "mali",
    city: "Kayes",
    sector: "energie",
    contractType: "cdd",
    description:
      "Froid Sahel Services, atelier fictif de Kayes, cherche un technicien pour l'installation et le dépannage de climatiseurs chez des commerces. Déplacements en ville dans la journée. CDD de six mois.\n\n" +
      note,
    requirements:
      "- Formation en froid ou électricité, ou apprentissage équivalent\n- Expérience d'au moins un an\n- Permis deux-roues",
    salary: "140 000 FCFA / mois",
    applyInstructions: "Appelez le matin ou envoyez un message avec votre expérience.",
    contactEmail: "atelier@froid-sahel.example",
    contactPhone: "+22300000004",
    status: "approved",
    daysAgo: 20,
  },
  {
    id: "demo-solaire-ouaga",
    title: "Ingénieur énergie solaire",
    company: "Sahel Solaire",
    country: "burkina",
    city: "Ouagadougou",
    sector: "energie",
    contractType: "cdi",
    description:
      "Sahel Solaire, société fictive basée à Ouagadougou, installe des kits pour des centres de santé ruraux. L'ingénieur dimensionne les systèmes, prépare les chantiers et forme les techniciens partenaires. Des missions d'une semaine ont lieu hors de la capitale.\n\n" +
      note,
    requirements:
      "- Diplôme d'ingénieur ou licence professionnelle en énergie\n- Une première expérience en solaire hors réseau\n- Permis B\n- Français ; le mooré est un atout",
    salary: "450 000 FCFA / mois",
    applyInstructions: "CV, diplômes et une note sur un chantier solaire auquel vous avez participé.",
    contactEmail: "carrieres@sahel-solaire.example",
    contactPhone: null,
    status: "approved",
    daysAgo: 2,
  },
  {
    id: "demo-francais-bobo",
    title: "Enseignante de français",
    company: "École Les Baobabs",
    country: "burkina",
    city: "Bobo-Dioulasso",
    sector: "education",
    contractType: "cdi",
    description:
      "L'école privée fictive Les Baobabs, à Bobo-Dioulasso, recrute une enseignante de français pour les classes de CM1 et CM2. Effectifs de 35 élèves. Le poste commence à la rentrée prochaine.\n\n" +
      note,
    requirements:
      "- Diplôme d'instituteur ou licence de lettres\n- Expérience en classe entière\n- Goût du travail d'équipe avec les parents",
    salary: "170 000 FCFA / mois",
    applyInstructions: "Envoyez CV et une lettre. Un essai en classe est prévu pour les personnes retenues.",
    contactEmail: "direction@ecole-baobabs.example",
    contactPhone: "+22600000001",
    status: "approved",
    daysAgo: 11,
  },
  {
    id: "demo-admin-koudougou",
    title: "Assistant administratif",
    company: "Cabinet Naaba Services",
    country: "burkina",
    city: "Koudougou",
    sector: "administration",
    contractType: "cdd",
    description:
      "Le cabinet fictif Naaba Services accompagne des mairies sur leurs courriers et leurs archives. Il cherche un assistant à Koudougou pour le classement, l'accueil et la rédaction de comptes rendus simples. CDD de huit mois.\n\n" +
      note,
    requirements:
      "- Baccalauréat\n- Saisie rapide et soin de l'orthographe\n- Discrétion sur les dossiers",
    salary: "130 000 FCFA / mois",
    applyInstructions: "Déposez une lettre manuscrite et un CV au secrétariat avant 12 h.",
    contactEmail: "secretariat@naaba-services.example",
    contactPhone: null,
    status: "approved",
    daysAgo: 7,
  },
  {
    id: "demo-genre-ouaga",
    title: "Consultante genre et inclusion",
    company: "Alliance Femmes du Sahel",
    country: "burkina",
    city: "Ouagadougou",
    sector: "ong",
    contractType: "consultance",
    description:
      "L'association fictive Alliance Femmes du Sahel commande une revue de ses formations : qui participe, qui décroche, et quelles adaptations proposer. La mission dure six semaines, basée à Ouagadougou, avec trois entretiens en région.\n\n" +
      note,
    requirements:
      "- Expérience d'une étude ou d'une évaluation sur le genre\n- Méthodes d'entretien maîtrisées\n- Rapport clair, sans jargon inutile",
    salary: "Forfait 1 200 000 FCFA",
    applyInstructions: "Proposition de deux pages et CV. Les dossiers incomplets ne sont pas lus.",
    contactEmail: "etudes@alliance-femmes-sahel.example",
    contactPhone: null,
    status: "approved",
    daysAgo: 4,
  },
  {
    id: "demo-clinique-ouahigouya",
    title: "Bénévole pour clinique mobile",
    company: "Relais Santé du Yatenga",
    country: "burkina",
    city: "Ouahigouya",
    sector: "sante",
    contractType: "benevolat",
    description:
      "Le Relais Santé du Yatenga, association fictive, organise une clinique mobile un samedi par mois autour d'Ouahigouya. Elle cherche des bénévoles pour l'accueil, la traduction et la tenue des listes. Les soins restent faits par le personnel qualifié.\n\n" +
      note,
    requirements:
      "- Disponible un samedi par mois\n- Respect de la confidentialité\n- Mooré parlé, de préférence",
    salary: null,
    applyInstructions: "Écrivez pour proposer votre aide. Une réunion d'information a lieu au local.",
    contactEmail: "relais@sante-yatenga.example",
    contactPhone: "+22600000002",
    status: "approved",
    daysAgo: 6,
  },
  {
    id: "demo-caisse-ouaga",
    title: "Caissière",
    company: "Caisse communautaire du Liptako",
    country: "burkina",
    city: "Ouagadougou",
    sector: "finance",
    contractType: "cdi",
    description:
      "La caisse fictive du Liptako recrute une caissière pour son guichet de Ouagadougou : dépôts, retraits, et mise à jour des carnets. Formation interne d'une semaine. Horaires de guichet, du lundi au vendredi.\n\n" +
      note,
    requirements:
      "- Expérience de caisse ou de guichet\n- Calcul exact et sang-froid\n- Casier judiciaire vierge exigé à l'embauche",
    salary: "155 000 FCFA / mois",
    applyInstructions: "CV et pièce d'identité par e-mail. Ne versez aucun argent à un intermédiaire.",
    contactEmail: "guichet@caisse-liptako.example",
    contactPhone: null,
    status: "approved",
    daysAgo: 18,
  },
  {
    id: "demo-chauffeur-niamey",
    title: "Chauffeur de liaison",
    company: "Trans-Sahel Démo",
    country: "niger",
    city: "Niamey",
    sector: "transport",
    contractType: "cdd",
    description:
      "Société fictive de liaison entre Niamey et Dosso. Le chauffeur assure deux allers-retours par semaine avec un minibus de neuf places, déjà assuré. CDD de six mois. Cette offre est en attente de modération dans le jeu de démonstration.\n\n" +
      note,
    requirements: "- Permis D valide\n- Cinq ans de conduite professionnelle\n- Connaissance de l'axe Niamey-Dosso",
    salary: "175 000 FCFA / mois",
    applyInstructions: "Envoyez permis et CV. Un essai routier est prévu.",
    contactEmail: "parc@trans-sahel-demo.example",
    contactPhone: null,
    status: "pending",
    daysAgo: 0,
  },
  {
    id: "demo-terrain-bamako",
    title: "Agent de terrain WASH",
    company: "Puits du Mandé",
    country: "mali",
    city: "Bamako",
    sector: "ong",
    contractType: "cdd",
    description:
      "L'association fictive Puits du Mandé prépare une enquête auprès de comités d'eau à Bamako et aux alentours. L'agent de terrain mène les entretiens et saisit les réponses le soir. Offre volontairement laissée en attente pour la démonstration de la modération.\n\n" +
      note,
    requirements: "- Expérience d'enquête de ménage\n- Bambara courant\n- Téléphone Android personnel",
    salary: "8 500 FCFA / jour",
    applyInstructions: "CV et disponibilité des six prochaines semaines.",
    contactEmail: "enquete@puits-mande.example",
    contactPhone: null,
    status: "pending",
    daysAgo: 1,
  },
  {
    id: "demo-graphiste-ouaga",
    title: "Graphiste junior",
    company: "Studio Calebasse",
    country: "burkina",
    city: "Ouagadougou",
    sector: "communication",
    contractType: "cdd",
    description:
      "Studio fictif de Ouagadougou, Calebasse cherche un graphiste junior pour des affiches de concert et des visuels de réseaux. CDD de quatre mois, au studio. Offre en attente dans les données de démonstration.\n\n" +
      note,
    requirements: "- Portfolio de cinq visuels\n- Maîtrise d'un logiciel de mise en page\n- Sens de la lisibilité sur téléphone",
    salary: "150 000 FCFA / mois",
    applyInstructions: "Envoyez un portfolio en PDF, pas un fichier trop lourd.",
    contactEmail: "studio@calebasse.example",
    contactPhone: null,
    status: "pending",
    daysAgo: 0,
  },
  {
    id: "demo-revenu-rapide",
    title: "Opportunité de revenu sans expérience",
    company: "Expéditeur inconnu",
    country: "niger",
    city: "Niamey",
    sector: "commerce",
    contractType: "cdi",
    description:
      "Gagnez beaucoup d'argent rapidement depuis chez vous. Des frais d'inscription sont demandés avant tout contact. Annonce fictive volontairement douteuse, pour illustrer un refus de modération.\n\n" +
      note,
    requirements: "- Aucune compétence demandée\n- Paiement préalable exigé",
    salary: "Revenu promis, non précisé",
    applyInstructions: "L'annonce demande un paiement. Elle doit être refusée.",
    contactEmail: "promo@revenu-opaque.example",
    contactPhone: null,
    status: "rejected",
    daysAgo: 2,
  },
  {
    id: "demo-vague-bamako",
    title: "Poste à pourvoir",
    company: "Structure non précisée",
    country: "mali",
    city: "Bamako",
    sector: "administration",
    contractType: "consultance",
    description:
      "On recrute. Envoyez votre dossier. Le lieu, la mission et la rémunération ne sont pas décrits. Annonce fictive trop vague, refusée dans la démonstration.\n\n" +
      note,
    requirements: "- Non précisé",
    salary: null,
    applyInstructions: "Envoyez un dossier, sans autre indication.",
    contactEmail: "contact@annonce-vague.example",
    contactPhone: null,
    status: "rejected",
    daysAgo: 3,
  },
];

async function main() {
  const employerHash = hashPassword("recruteur-demo");
  const admin = await prisma.account.upsert({
    where: { email: "admin@emploisahel.example" },
    update: { role: "admin", emailVerifiedAt: new Date(), passwordHash: hashPassword("sahel-admin") },
    create: {
      email: "admin@emploisahel.example",
      role: "admin",
      emailVerifiedAt: new Date(),
      passwordHash: hashPassword("sahel-admin"),
    },
  });
  await prisma.account.upsert({
    where: { email: "moderateur@emploisahel.example" },
    update: { role: "moderator", emailVerifiedAt: new Date(), passwordHash: hashPassword("sahel-moderateur") },
    create: {
      email: "moderateur@emploisahel.example",
      role: "moderator",
      emailVerifiedAt: new Date(),
      passwordHash: hashPassword("sahel-moderateur"),
    },
  });

  const employerIds = new Map<string, string>();
  for (const job of jobs) {
    const email = (job.contactEmail || `contact+${job.id}@emploisahel.example`).toLowerCase();
    let employerId = employerIds.get(job.company);
    if (!employerId) {
      const account = await prisma.account.upsert({
        where: { email },
        update: { role: "employer", emailVerifiedAt: new Date(), passwordHash: employerHash },
        create: { email, role: "employer", emailVerifiedAt: new Date(), passwordHash: employerHash },
      });
      const slug = fold(job.company).replace(/ /g, "-").replace(/-+/g, "-").slice(0, 60) || job.id;
      const profile = await prisma.employerProfile.upsert({
        where: { accountId: account.id },
        update: {
          name: job.company,
          sector: job.sector,
          country: job.country,
          city: job.city,
          contactEmail: email,
          contactPhone: job.contactPhone,
        },
        create: {
          accountId: account.id,
          name: job.company,
          slug,
          sector: job.sector,
          country: job.country,
          city: job.city,
          description: `${job.company} est une structure fictive de la démonstration EmploiSahel, basée à ${job.city}.`,
          contactEmail: email,
          contactPhone: job.contactPhone,
        },
      });
      employerId = profile.id;
      employerIds.set(job.company, employerId);
    }

    const postedAt = new Date(Date.now() - (job.daysAgo * 24 + 3) * 60 * 60 * 1000);
    const expiresAt =
      job.id === "demo-caisse-ouaga" ? new Date(Date.now() - 86_400_000) : new Date(Date.now() + 60 * 86_400_000);
    const data = {
      slug: job.id,
      employerId,
      title: job.title,
      company: job.company,
      country: job.country,
      city: job.city,
      sector: job.sector,
      contractType: job.contractType,
      description: job.description,
      requirements: job.requirements,
      salary: job.salary,
      applyMode: job.id === "demo-dev-niamey" ? "internal" : "external",
      applyInstructions: job.applyInstructions,
      contactEmail: job.contactEmail,
      contactPhone: job.contactPhone,
      status: job.status,
      scamFlags: detectScam(job.title, job.description, job.requirements, job.applyInstructions).join(", "),
      postedAt,
      expiresAt,
      closedAt: null,
      searchBlob: buildSearchBlob(job),
    };
    await prisma.job.upsert({
      where: { id: job.id },
      create: { id: job.id, ...data },
      update: data,
    });
  }

  await prisma.moderationDecision.deleteMany({ where: { jobId: { in: jobs.map((job) => job.id) } } });
  for (const job of jobs) {
    if (job.status === "pending") continue;
    await prisma.moderationDecision.create({
      data: {
        jobId: job.id,
        moderatorId: admin.id,
        action: job.status === "approved" ? "approved" : "rejected",
        reason:
          job.status === "approved"
            ? "Annonce de démonstration conforme."
            : job.id === "demo-revenu-rapide"
              ? "Demande de paiement aux candidats."
              : "Annonce trop imprécise pour être publiée.",
      },
    });
  }

  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  const demoPeople = [
    { email: "aicha.demo@exemple.example", name: "Aïcha Demo", status: "received", message: "Je joins mon CV de démonstration." },
    { email: "moussa.demo@exemple.example", name: "Moussa Demo", status: "shortlisted", message: "Disponible dès le mois prochain." },
  ];
  for (const person of demoPeople) {
    const cvKey = await storeBuffer("cv", pdf, ".pdf");
    const account = await prisma.account.upsert({
      where: { email: person.email },
      update: { role: "candidate", emailVerifiedAt: new Date(), passwordHash: hashPassword("motdepasse-demo") },
      create: {
        email: person.email,
        role: "candidate",
        emailVerifiedAt: new Date(),
        passwordHash: hashPassword("motdepasse-demo"),
      },
    });
    const profile = await prisma.candidateProfile.upsert({
      where: { accountId: account.id },
      update: { fullName: person.name, cvKey, cvFileName: "cv-demo.pdf" },
      create: {
        accountId: account.id,
        fullName: person.name,
        phone: "+22700000991",
        country: "niger",
        city: "Niamey",
        headline: "Développeur junior",
        bio: "Profil fictif pour illustrer les candidatures.",
        cvKey,
        cvFileName: "cv-demo.pdf",
      },
    });
    await prisma.application.upsert({
      where: { jobId_candidateId: { jobId: "demo-dev-niamey", candidateId: profile.id } },
      update: { status: person.status, message: person.message, cvKey, cvFileName: "cv-demo.pdf" },
      create: {
        jobId: "demo-dev-niamey",
        candidateId: profile.id,
        status: person.status,
        message: person.message,
        cvKey,
        cvFileName: "cv-demo.pdf",
      },
    });
  }

  const reporter = await prisma.account.findUnique({ where: { email: "aicha.demo@exemple.example" } });
  const alreadyReported = await prisma.report.findFirst({ where: { jobId: "demo-revenu-rapide", reason: "Demande d'argent" } });
  if (!alreadyReported && reporter) {
    await prisma.report.create({
      data: {
        jobId: "demo-revenu-rapide",
        accountId: reporter.id,
        reason: "Demande d'argent",
        details: "L'annonce fictive demande des frais d'inscription.",
      },
    });
  }

  const approved = jobs.filter((job) => job.status === "approved").length;
  console.log(`${jobs.length} offres de démonstration enregistrées, dont ${approved} au statut publié.`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
