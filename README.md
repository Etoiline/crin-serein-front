# Crin Serein Front

Application web React avec TypeScript de Crin Serein.

Version de l'application : `0.1.0`, déclarée dans `package.json`.

[Historique des changements](CHANGELOG.md) · [Instructions agent et validation](AGENTS.md)

## Parcours prévus

- Inscription et connexion.
- Liste des chevaux et fiche détaillée de chaque cheval.
- Saisie et consultation de l'historique des soins.
- Affichage des prochaines échéances, notamment maréchal-ferrant et dentiste.

L'application consommera l'API commune du dépôt backend.

## Fonctionnement connecté retenu

La première version nécessite une connexion à l'API. TanStack Query gérera le chargement
et le cache des données pour accélérer leur affichage. L'interface présentera les états
de chargement et les erreurs, et confirmera les enregistrements après réussite côté backend.

Les décisions communes sont décrites dans le document `web-mobile.md` du dépôt documentaire.

## Socle disponible

- React 19 avec TypeScript strict et Vite pour le développement et le build.
- TanStack Query installé avec un cache propre à l'application.
- Accueil provisoire et vérification réelle de la disponibilité de l'API.
- États de chargement et d'erreur, nouvelle tentative et annulation des requêtes réseau.
- Dépendances figées dans `package.json` et verrouillées dans `pnpm-lock.yaml`.
- Contrôles ESLint, Prettier, TypeScript et tests Vitest avec Testing Library.

Les fonctionnalités métier, la navigation, l'authentification et la charte visuelle seront
détaillées séparément. La version applicative évolue uniquement lors d'une release demandée.

## Démarrage local

Utiliser Node.js 24, à partir de `24.15.0`, et pnpm `12.4.1`.

```powershell
# Installer exactement les dépendances décrites par le verrou du dépôt.
pnpm install --frozen-lockfile

# Démarrer sur un port distinct de celui d'AionFit.
pnpm dev
```

L'application est accessible à <http://127.0.0.1:5174>.
Le backend doit fonctionner sur <http://127.0.0.1:8001> pour afficher le service disponible.
Vite relaie `/api/health/ready` vers `/health/ready` de FastAPI, sur la même origine navigateur.
Le frontend ne possède aucun identifiant PostgreSQL.

Les valeurs par défaut fonctionnent sans `.env`. Pour les adapter, copier `.env.example`
en `.env` et ajuster `VITE_API_BASE_URL` ou `API_PROXY_TARGET`.
Les variables `VITE_*` sont publiques et intégrées au JavaScript envoyé au navigateur :
ne jamais y placer de secret. Le relais Vite est un outil de développement ; le routage
HTTPS de production reste à configurer avec l'hébergement.

## Vérifications

```powershell
# Vérifier le style, le formatage, les scénarios réseau et le build TypeScript/Vite.
pnpm validate

# Prévisualiser le build local sur un port distinct de celui d'AionFit.
pnpm preview
```

Le build produit `dist/`. La prévisualisation locale utilise <http://127.0.0.1:4174>.
Les fichiers du socle sont commentés en français. Pour le manifeste JSON strict,
`description` et `_comment` expliquent son rôle sans introduire de syntaxe invalide.
Le verrou est généré par pnpm, avec son explication française après le premier marqueur YAML.

Le guide détaillé se trouve dans `crin-serein-doc/guides/developper-le-frontend.md`.

## Vérifications automatiques

Le [workflow frontend](.github/workflows/ci.yml) exécute `pnpm validate` sur chaque push
et pull request. Il lit la contrainte Node.js et pnpm `12.4.1` depuis `package.json`,
restaure le cache du verrou puis installe avec `pnpm install --frozen-lockfile`.
Les tests simulent l'API et ne nécessitent aucun secret ni backend en fonctionnement.
Les permissions du jeton se limitent à la lecture des sources ; le workflow ne publie rien.

Le [guide commun](https://github.com/Etoiline/crin-serein-doc/blob/dev/guides/verifications-github-actions.md)
décrit les contrôles, leur reproduction locale et les vérifications à confirmer sur GitHub.

## Dépôts associés

- [API FastAPI](https://github.com/Etoiline/crin-serein-back)
- [Application mobile](https://github.com/Etoiline/crin-serein-mobile)
- [Documentation commune](https://github.com/Etoiline/crin-serein-doc)

Les développements se font sur `dev`. La branche `main` sert de référence stable.
