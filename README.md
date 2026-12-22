# Crin Serein · Web

Crin Serein réunit les fiches des chevaux, leur historique de soins, les rappels et les
dépenses. Pour préparer la prochaine visite du maréchal, on peut par exemple retrouver
son dernier passage, consulter son coût et planifier le suivant.

**Version de l'application** `0.5.2` · React · TypeScript · Vite · [Historique](CHANGELOG.md)

[Démarrage rapide](#démarrage-rapide) · [Connexion à l’API](#connexion-à-lapi) · [Fonctionnalités](#fonctionnalités) · [Architecture](#architecture) · [Tests](#tests) · [Contribuer](CONTRIBUTING.md)

Pour [signaler une vulnérabilité en privé](SECURITY.md), gardez les détails hors des issues et des pull requests.

<!-- Conserver les captures dans docs/images, hors de public/ qui est livré au
     navigateur. Utiliser uniquement le carnet fictif sur une instance isolée. -->

![Accueil de Crin Serein avec la fiche fictive de Belle, ses derniers soins, son prochain rendez-vous et ses dépenses](docs/images/accueil.png)

## Démarrage rapide

Utiliser Node.js **26.12.1** et pnpm **12.15.0**. Les versions sont déclarées dans
[package.json](package.json). L’installation, le build et les [tests Vitest](#tests)
fonctionnent avec ce seul dépôt. Pour afficher l’application, il faut aussi
[une API Crin Serein](#connexion-à-lapi). Avec les ports par défaut, le web ne
demande aucun fichier `.env`.

Depuis la racine du dépôt web, lancer les commandes suivantes.

```powershell
# Installer les versions du verrou, y compris le runtime du projet si nécessaire.
pnpm install --frozen-lockfile

# Démarrer Vite. Le terminal reste ouvert tant que le serveur fonctionne.
pnpm dev
```

Ouvrir <http://127.0.0.1:5174>. L’application interroge `/api/auth/me` avant
d’afficher l’accueil. Si la session ne peut pas être vérifiée, démarrer l’API
puis cliquer sur **Réessayer**. Sur l’accueil, déplier **Disponibilité du service**
pour contrôler la connexion à la base.

## Connexion à l’API

Si l’API est déjà configurée sur `http://127.0.0.1:8001` et que le compte existe,
passer à la [connexion](http://127.0.0.1:5174/connexion). Pour une instance neuve,
ouvrir un second terminal **à la racine du dépôt Crin Serein API** avec Docker
en mode Linux et Compose 2.24.4 ou plus récent.

```powershell
# Dans le dépôt de l’API uniquement. Les secrets restent du côté serveur.
docker compose run --build --rm --no-deps init-local
docker compose -f compose.yaml -f compose.mail-local.yaml up --build -d --wait

# Une seule fois hors démo, après les migrations. Le mot de passe est masqué.
docker compose exec api python -m scripts.bootstrap_admin
```

1. Confirmer avec `OUI` que l’on contrôle l’adresse du premier administrateur.
   Cette attestation remplace la vérification par email pour ce compte uniquement.
   Saisir deux fois le mot de passe de 15 à 128 caractères.
2. Se connecter, ouvrir **Administration → CGU**, rédiger et publier les conditions
   générales d’utilisation. Un brouillon garde les inscriptions fermées.
3. Dans un autre profil de navigateur, ouvrir [Créer un compte](http://127.0.0.1:5174/inscription).
   Récupérer le lien dans [Mailpit](http://127.0.0.1:8026) pour terminer l’inscription.

Vite transmet [`/api/health/ready`](http://127.0.0.1:5174/api/health/ready) à
`/health/ready` sur l’API. Si la réponse ne contient pas `"database":"ok"`,
consulter le [diagnostic du relais et des inscriptions](docs/developpement.md#diagnostic-local).
Les variables `VITE_*` sont lisibles dans le navigateur. Garder les secrets côté serveur.

## Fonctionnalités

| Page                                   | Usage                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------- |
| [Mes chevaux](docs/images/chevaux.png) | Rechercher une fiche, ajouter une photo et retrouver les soins du cheval.             |
| **Soins**                              | Consigner les interventions, le professionnel et le prix, puis filtrer l’historique.  |
| **Rappels**                            | Planifier une date ou une fréquence après le dernier soin et consulter le calendrier. |
| [Dépenses](docs/images/depenses.png)   | Comparer les mois et ouvrir les soins qui composent un montant.                       |
| **Mon compte**                         | Gérer les accès, exporter ses données ou demander la suppression du compte.           |

Les captures utilisent des données fictives. Le [guide des parcours](docs/parcours.md)
explique les filtres, les rappels hérités et la récupération d’une saisie en cas de conflit.

## Architecture

- [App.tsx](src/app/App.tsx) déclare les routes React Router et distingue les accès
  publics, les pages du carnet et l’administration.
- [Les fonctionnalités](src/features) regroupent les écrans, appels API et tests par domaine.
  [Les composants partagés](src/components) et [les styles](src/styles) servent plusieurs pages.
- [Le client HTTP](src/lib/api/client.ts) transmet la session et le jeton CSRF.
  [TanStack Query](src/lib/query-client.ts) gère les lectures et leur cache.
- [Vite](vite.config.ts) relaie les appels en développement.
  Dans l’image [Docker](Dockerfile), [Caddy](Caddyfile) sert le build et relaie `/api`.

## Tests

```powershell
# Vitest simule les réponses de l’API. Aucun compte de test n’est requis.
pnpm test:run

# Vérifier la qualité, les tests et la compilation du frontend.
pnpm validate

# Rechercher les avis de sécurité, outils de développement compris.
pnpm audit --audit-level=info

# Après un build réussi, servir dist/ et relayer /api sur le port 4174.
pnpm preview
```

Avec l’API locale démarrée, ouvrir [la connexion du build](http://127.0.0.1:4174/connexion)
et vérifier la connexion puis la déconnexion. Si les formulaires échouent,
consulter les [réglages de prévisualisation](docs/developpement.md#prévisualiser-le-build).

`pnpm validate` enchaîne ESLint, Prettier, Vitest, le typage TypeScript et le build Vite.
La [CI](.github/workflows/ci.yml) active le test de `.dockerignore`, lance
[Gitleaks](docs/developpement.md#contrôle-gitleaks) et refuse toute alerte de
[pnpm audit](docs/developpement.md#audit-des-dépendances).
Le guide décrit [Dependabot et l’activation des règles de branche](docs/developpement.md#mises-à-jour-et-protection-des-branches)
ainsi que la [démonstration Railway](docs/developpement.md#démonstration-railway).

Pour tester le site compilé avec **Chromium, Caddy et la vraie API**, lancer
le [parcours Playwright](docs/developpement.md#tests-de-bout-en-bout) depuis ce dépôt
avec Python 3.13, Git, Docker Compose et un clone du backend.

```powershell
# Adapter le chemin du backend si nécessaire. Le point désigne le dépôt web courant.
python ../crin-serein-back/scripts/verify_ci.py --e2e .
```
