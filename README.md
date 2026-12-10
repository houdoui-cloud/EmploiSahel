# EmploiSahel

Site d'offres d'emploi pour le Mali, le Burkina Faso et le Niger. Le projet est porté par Ismael Abdoulaye, à Niamey.

Le nom **EmploiSahel** se change dans `lib/brand.ts`, avec les mentions légales (raison sociale, adresse, hébergeur). L'interface est en français. Les fichiers `lib/i18n/` prévoient le haoussa, le bambara, le mooré et le zarma : les clés manquantes restent en français.

Les offres livrées avec le projet sont **fictives**. L'indexation Google est coupée tant que `ALLOW_INDEXING` n'est pas `true`.

## Parcours

- Recherche par mot-clé, pays, ville, secteur, contrat et date. Pages pays et villes.
- Compte candidat et compte recruteur séparés, avec confirmation d'e-mail et mot de passe oublié.
- Le recruteur a un tableau (en attente, publiée, refusée, expirée, fermée), modifie, ferme ou renouvelle ses offres. Sa page publique liste les offres ouvertes.
- Le candidat postule avec le CV de son profil ou un autre fichier, et un message. Le recruteur télécharge les CV et passe la candidature en reçue, présélectionnée, rejetée ou retenue.
- Une offre peut rester en contact externe (e-mail, téléphone) au lieu du formulaire.
- Alertes e-mail sur une recherche enregistrée.
- Modérateurs et administrateurs distincts, journal (qui, quand, motif), signalements, et repérage des annonces qui demandent de l'argent.
- Pages mentions légales, conditions, confidentialité, et bandeau pour les cookies techniques.

## Lancer en local

Prérequis : Node.js 20+, PostgreSQL.

```bash
# Exemple de base locale
sudo -u postgres psql -c "CREATE USER emploisahel WITH PASSWORD 'emploisahel' SUPERUSER;"
sudo -u postgres psql -c "CREATE DATABASE emploisahel OWNER emploisahel;"

cp .env.example .env
npm install
npm run db:setup
npm run dev
```

Ouvrez http://localhost:3000.

`npm run db:setup` applique les migrations et charge les offres fictives. Relancer `npm run db:seed` réécrit ces offres de démonstration. Les comptes créés ensuite dans le site ne sont pas effacés.

Comptes de démonstration :

| Rôle | E-mail | Mot de passe |
| --- | --- | --- |
| Recruteur (Atelier Kode Sahel, Niamey, avec candidatures) | bonjour@kode-sahel.example | recruteur-demo |
| Candidat | aicha.demo@exemple.example | motdepasse-demo |
| Administrateur | admin@emploisahel.example | sahel-admin |
| Modérateur | moderateur@emploisahel.example | sahel-moderateur |

Les autres entreprises fictives se connectent avec l'e-mail de contact de leur offre et le mot de passe `recruteur-demo`.

Contrôle des parcours (recherche, e-mail de confirmation, modération journalisée, candidature, alerte) :

```bash
npm run check
```

Les courriels partent dans la console et dans `data/mail.log` quand `EMAIL_PROVIDER=console`.

Alertes, à la main ou via le cron :

```bash
npm run alerts
curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/alertes
```

Import des offres ReliefWeb ouvertes au Mali, au Burkina Faso et au Niger. Elles arrivent **en attente** de modération, avec le lien vers l'annonce d'origine et la mention « Source : ReliefWeb ». Les candidatures se font sur ReliefWeb, pas via le formulaire EmploiSahel. Relancer l'import ne crée pas de doublon et ne réécrit pas une offre déjà approuvée, refusée ou encore en attente.

```bash
npm run import-reliefweb
curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/import-reliefweb
```

La réponse est `{ "fetched", "created", "skipped" }`. Une date de clôture déjà passée est ignorée ; sans date de clôture, l'offre est proposée pour 30 jours. L'API utilisée est `https://api.reliefweb.int/v2/jobs` (la v1 répond 410). Chaque appel exige un `appname` **pré-approuvé** depuis novembre 2025 : un nom libre, y compris le défaut `emploisahel-import`, est refusé en HTTP 403. L'endpoint renvoie alors 502 et explique comment demander un appname (organisation, usage, caractères aléatoires) puis le ranger dans `RELIEFWEB_APPNAME`. Formulaire : https://docs.google.com/forms/d/e/1FAIpQLScR5EE_SBhweLLg_2xMCnXNbT6md4zxqIB00OL0yZWyrqX_Nw/viewform

Les offres importées sont rattachées au compte système « Offres ReliefWeb » (`offres-reliefweb@emploisahel.invalid`), qui n'a pas de mot de passe utilisable.

Import des offres UNjobs pour les lieux d'affectation au Niger, au Mali et au Burkina Faso (`https://unjobs.org/duty_stations/niger`, `/mali` et `/burkina-faso`). Le slug avec tiret est celui du site : `/duty_stations/burkina_faso` répond, mais sans les annonces. Elles arrivent **en attente** de modération, avec un court extrait, le lien vers la fiche UNjobs et la mention « Source : UNjobs ». Les candidatures se font sur UNjobs, pas via le formulaire EmploiSahel. Relancer l'import ne crée pas de doublon et ne réécrit pas une offre déjà en base. Les pages sont lues l'une après l'autre (au plus 5 pages par pays), avec une pause d'environ une seconde et l'agent `EmploiSahelBot/1.0`.

```bash
npm run import-unjobs
curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/import-unjobs
```

La réponse contient `{ "fetched", "created", "skipped" }` pour le total et pour chaque pays (`countries.niger`, `countries.mali`, `countries.burkina`). Une date de clôture déjà passée est ignorée ; sans date de clôture, l'offre est proposée pour 30 jours. Si UNjobs renvoie un contrôle anti-robot et qu'aucune offre n'a pu être lue, l'endpoint répond 502.

Les offres importées sont rattachées au compte système « Offres UNjobs » (`offres-unjobs@emploisahel.invalid`), qui n'a pas de mot de passe utilisable.

## Variables de production

Railway injecte `PORT` tout seul. Le démarrage écoute cette valeur (`next start -H 0.0.0.0 -p $PORT`). Ne la fixez pas à la main.

Le disque du conteneur est éphémère : sans stockage S3, les CV et logos disparaissent à chaque redéploiement. `EMAIL_PROVIDER=console` n’envoie rien à l’extérieur (journal du conteneur seulement).

### Obligatoires

| Variable | Rôle | Valeur |
| --- | --- | --- |
| `DATABASE_URL` | Postgres. Sans elle Prisma ne démarre pas. | Référence Railway du plugin Postgres, par exemple `${{Postgres.DATABASE_URL}}` |
| `SESSION_SECRET` | Signature des cookies de session. | `VeAW05UiuUv0Z5sIY79iCt0xiZq3rPANl6AqoXF1nZo=` (ou `openssl rand -base64 32`) |
| `APP_URL` | Liens des e-mails, canoniques, sitemap. Sans slash final. | `https://<votre-service>.up.railway.app` |
| `CRON_SECRET` | Autorise `POST /api/cron/alertes`, `POST /api/cron/import-reliefweb` et `POST /api/cron/import-unjobs` (`Authorization: Bearer …`). Sans secret, l’endpoint répond 401. | `3qhVAu4uVxIzxj2/0SdU26J8yvmwwBB1E3GI6zpzUkQ=` (ou `openssl rand -base64 32`) |
| `EMAIL_PROVIDER` | `resend` ou `smtp`. | `resend` |
| `EMAIL_FROM` | Expéditeur accepté par le fournisseur. | `EmploiSahel <noreply@votredomaine>` |
| `RESEND_API_KEY` | Obligatoire si `EMAIL_PROVIDER=resend`. | Clé du tableau Resend |
| `SMTP_HOST` | Obligatoire si `EMAIL_PROVIDER=smtp`, à la place de `RESEND_API_KEY`. | Hôte SMTP |
| `S3_BUCKET` | Bucket des CV et logos. | Nom du bucket Railway |
| `S3_ACCESS_KEY_ID` | Clé d’accès du bucket. | Fournie avec le bucket |
| `S3_SECRET_ACCESS_KEY` | Secret du bucket. | Fournie avec le bucket |
| `S3_ENDPOINT` | Obligatoire pour un bucket Railway, MinIO ou R2 (pas pour AWS S3 classique). | URL endpoint du bucket |

### Facultatives

| Variable | Défaut | Quand la régler |
| --- | --- | --- |
| `SMTP_PORT` | `587` | Autre port SMTP |
| `SMTP_USER` | aucun | Authentification SMTP |
| `SMTP_PASSWORD` | aucun | Authentification SMTP |
| `SMTP_SECURE` | `false` | `true` pour le port 465 |
| `S3_REGION` | `auto` | Région imposée par le fournisseur |
| `S3_FORCE_PATH_STYLE` | `true` | `false` seulement pour AWS S3 virtuel-host |
| `ALLOW_INDEXING` | `false` | `true` uniquement quand les offres réelles doivent sortir dans Google for Jobs. Les fiches ont déjà le JSON-LD `JobPosting`. |
| `RELIEFWEB_APPNAME` | `emploisahel-import` | Appname ReliefWeb pré-approuvé. Sans approbation, `POST /api/cron/import-reliefweb` répond 502. Le défaut n'est pas accepté par l'API. |
| `UPLOAD_DIR` | `./data/uploads` | Inutile sur Railway si S3 est configuré. Le disque local ne survit pas au redéploiement. |
| `MAIL_LOG` | `data/mail.log` | Journal local des courriels. Éphémère sur Railway. |
| `PORT` | `3000` en local | Déjà définie par Railway. Ne pas l’écraser. |
| `NODE_ENV` | `production` sur Railway | Déjà définie par la plateforme. |

Les formulaires qui modifient des données envoient un jeton anti-CSRF. Les connexions, inscriptions et candidatures sont limitées en fréquence. Les mots de passe sont hachés. Les CV acceptent PDF et Word (4 Mo), les logos PNG, JPEG ou WebP (1 Mo), après contrôle du contenu.

## Déployer sur Railway

Railway ne déploie que depuis GitHub : https://github.com/houdoui-cloud/emploisahel (`main`).

Commandes (déjà dans `railway.toml` et `package.json`) :

- Build : `npm run build` (`prisma generate && next build`)
- Pre-deploy : `npx prisma migrate deploy`
- Start : `npm start` (`node scripts/prepare.mjs && prisma migrate deploy && next start -H 0.0.0.0 -p $PORT`)

1. Nouveau projet Railway, service depuis le dépôt GitHub `houdoui-cloud/emploisahel`, branche `main`.
2. Ajoutez Postgres et copiez `DATABASE_URL`.
3. Ajoutez un bucket et renseignez `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`. `S3_REGION=auto` et `S3_FORCE_PATH_STYLE=true` conviennent au bucket Railway.
4. Collez `SESSION_SECRET`, `CRON_SECRET`, `APP_URL`, `EMAIL_PROVIDER`, `EMAIL_FROM` et la clé du fournisseur d’e-mail.
5. Laissez `ALLOW_INDEXING` absent ou à `false` tant que les offres de démonstration sont en base.
6. Planifiez `POST /api/cron/alertes`, `POST /api/cron/import-reliefweb` et `POST /api/cron/import-unjobs` avec l’en-tête `Authorization: Bearer <CRON_SECRET>`. Pour ReliefWeb, définissez d'abord `RELIEFWEB_APPNAME` avec un appname approuvé.
7. Après le premier déploiement, `npx prisma db seed` dans un shell du service seulement si vous voulez le jeu fictif.

## Pile

Next.js (App Router), React, Prisma 6, PostgreSQL. Courriel interchangeable. Fichiers sur disque ou S3. Pages serveur, sans police ni image distante.

## Ce qui reste après cette v1

- Traductions effectives en haoussa, bambara, mooré et zarma (la structure est prête).
- Envoi d'un vrai e-mail de bienvenue au modérateur créé par l'admin, sans afficher le mot de passe temporaire.
- Suppression de compte en libre-service et export des données.
- Paiement ou mise en avant d'annonces, non prévus ici.
