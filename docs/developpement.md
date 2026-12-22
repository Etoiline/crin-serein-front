# Développer et tester le web

[Retour au README](../README.md) · [Guide des parcours](parcours.md)

## Diagnostic local

Le [serveur Vite](../vite.config.ts) écoute sur `127.0.0.1:5174`. La page et ses
requêtes utilisent la même origine. Le navigateur envoie `/api/…` à Vite, qui
retire le préfixe et contacte FastAPI sur `127.0.0.1:8001` par défaut.
Le frontend ne se connecte jamais directement à PostgreSQL.

Au chargement, l’application attend la réponse de `GET /api/auth/me`. La réponse
`401 unauthenticated` permet d’afficher l’accueil public sans session.
Si le relais ne peut pas joindre l’API, le bouton **Réessayer** relance cette
vérification après le redémarrage du service. Le détail **Disponibilité du service**
apparaît sur l’accueil.

Depuis un deuxième terminal, vérifier dans l’ordre les trois réponses ci-dessous.
Sous Linux ou macOS, remplacer `curl.exe` par `curl`.

```powershell
# La première requête va directement à FastAPI. La deuxième traverse Vite.
# Toutes deux doivent indiquer que la base répond.
curl.exe http://127.0.0.1:8001/health/ready
curl.exe http://127.0.0.1:5174/api/health/ready

# Vérifier l’ouverture des inscriptions hors démo, sans demander d’email.
curl.exe http://127.0.0.1:5174/api/auth/registration-status
```

| Symptôme                                                | Vérification                                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| L’API ne répond pas                                     | Dans le dépôt API, vérifier les services et les migrations, puis le port publié.                              |
| Seul le deuxième appel échoue                           | Vérifier `API_PROXY_TARGET` et relancer `pnpm dev` après un changement de configuration.                      |
| L’inscription affiche `terms_unavailable` côté API      | Publier les CGU dans l’administration. Enregistrer un brouillon seul laisse les demandes fermées.             |
| L’API répond `email_unavailable`                        | Activer le complément `compose.mail-local.yaml` dans le dépôt API.                                            |
| L’état est `open` sans réception du lien                | Vérifier [Mailpit](http://127.0.0.1:8026) et le transport SMTP. Cet état indique la configuration du service. |
| Le port 5174 est pris                                   | Libérer le port ou configurer une autre origine explicitement dans le web et l’API.                           |
| Les lectures fonctionnent mais les formulaires échouent | Vérifier l’origine autorisée, la présence du cookie et le jeton CSRF.                                         |

Lorsque le service redevient disponible, **Réessayer** relit l’état.
La vérification ne rejoue jamais une ancienne demande d’envoi.

## Configuration

Les valeurs par défaut suffisent en local. Pour les personnaliser, copier
[.env.example](../.env.example) en `.env` avant de démarrer Vite. Les variables
`VITE_*` sont intégrées au JavaScript. Leur valeur est publique.

| Variable            | Quand la fournir       | Valeur ou rôle                                                              |
| ------------------- | ---------------------- | --------------------------------------------------------------------------- |
| `VITE_API_BASE_URL` | Développement ou build | `/api`, sur l’origine de l’application. Une origine différente est refusée. |
| `API_PROXY_TARGET`  | Serveur Vite           | `http://127.0.0.1:8001`, à adapter si le port de l’API change.              |
| `VITE_DEMO_MODE`    | Développement ou build | `false` par défaut. Réserver `true` à une API de démonstration isolée.      |
| `API_UPSTREAM`      | Démarrage de Caddy     | Adresse interne du service API.                                             |
| `API_PROXY_SECRET`  | Démarrage de Caddy     | Secret du relais correspondant à `TRUSTED_PROXY_SECRET` côté API.           |

Changer de port ou de domaine implique de vérifier `PUBLIC_WEB_URL` et
`ALLOWED_WEB_ORIGINS` côté API. Le premier réglage sert à construire les liens
des emails. Le second contrôle l’origine des formulaires.

## Organisation du code

| Point d’entrée                                                                                                                               | Responsabilité                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [main.tsx](../src/main.tsx) et [App.tsx](../src/app/App.tsx)                                                                                 | Monter React, installer les fournisseurs et choisir la route.                               |
| [AuthProvider](../src/features/auth/AuthProvider.tsx)                                                                                        | Restaurer la session, retirer les anciennes données privées lors d’un changement de compte. |
| [RegistrationGate](../src/features/auth/RegistrationGate.tsx)                                                                                | Contrôler la disponibilité avant l’inscription ou le renvoi d’un lien.                      |
| [Client HTTP](../src/lib/api/client.ts)                                                                                                      | Envoyer les requêtes, gérer les délais et traduire les erreurs de l’API.                    |
| [Chevaux](../src/features/horses), [soins](../src/features/care), [rappels](../src/features/reminders), [dépenses](../src/features/expenses) | Associer les écrans, leur état, les appels métier et les tests.                             |
| [Administration](../src/features/admin) et [CGU](../src/features/terms)                                                                      | Contrôler les comptes et gérer les versions des textes.                                     |

Le [client TanStack Query](../src/lib/query-client.ts) partage les lectures entre écrans.
La session est restaurée depuis `/auth/me`. Le cookie HttpOnly reste géré par le navigateur.
Lors d’une déconnexion, les lectures en cours sont annulées avant le retrait des caches
privés. Les onglets se signalent les changements de session sans s’échanger de secret.

Le brouillon du formulaire est distinct des données lues sur le serveur. Conserver la
révision affichée à l’ouverture évite qu’une actualisation du cache masque un conflit.
Les écritures attendent la confirmation du serveur avant d’annoncer un succès.
Le [guide du carnet](parcours.md#modifications-dans-deux-onglets) décrit ce cas.

## Commandes de développement

```powershell
# Vérifier les versions réellement lancées par pnpm pour ce dépôt.
pnpm exec node --version
pnpm exec tsc --version

# Pendant une modification, suivre les tests ou cibler une seule fonctionnalité.
pnpm test
# Arrêter le mode interactif avec q avant de lancer les commandes suivantes.
pnpm exec vitest run src/features/auth/auth.test.tsx
pnpm typecheck
pnpm lint
pnpm format:check

# Créer le dossier dist/ après vérification TypeScript, puis relire le résultat.
pnpm build
pnpm preview
```

Le build produit `dist/`. La prévisualisation locale utilise <http://127.0.0.1:4174>.
Les [tests des exclusions](../tests/file-exclusions.test.ts) vérifient Git et
le refus d'une sauvegarde dans `public/` avec des données fictives. Pour contrôler
aussi le contexte Docker, définir `CRIN_TEST_DOCKERIGNORE=1` et exécuter
`pnpm exec vitest run tests/file-exclusions.test.ts`. Cette vérification utilise
une image vide et un répertoire temporaire, sans démarrer de service.

Le compilateur TypeScript natif est fourni par `@typescript/native`.
L’alias `typescript` fournit en parallèle l’API JavaScript de TypeScript 6 à ESLint.
Conserver les deux usages lors d’une mise à jour du [manifeste](../package.json)
et régénérer [le verrou](../pnpm-lock.yaml) avec la version déclarée de pnpm.

## Intégration continue

Le [workflow frontend](../.github/workflows/ci.yml) lance deux contrôles indépendants
à chaque push et pull request. [Gitleaks](#contrôle-gitleaks) recherche les secrets
dans l'historique Git. Le second contrôle lit la contrainte Node.js et la version
de pnpm `12.15.0` depuis `package.json`, restaure le cache du verrou puis exécute
`pnpm install --frozen-lockfile` et `pnpm validate`.
Les tests simulent l'API et ne nécessitent aucun secret ni backend en fonctionnement.
Le scénario d'ajout puis de déplacement d'un rappel dans le calendrier couvre les
réponses immédiates et différées. Après l'enregistrement, il attend le retrait du
filtre de type des rappels et le chargement du calendrier avant de sélectionner
une journée, puis ouvre la modification depuis le résumé de la journée complète.
Les permissions du jeton se limitent à la lecture des sources. Le workflow ne publie rien.

Pour vérifier un changement visuel, compléter les tests par un passage dans le
navigateur sur ordinateur et petit écran. Utiliser des données fictives dans une
base isolée. Les captures des guides vont dans `docs/images/`. Écarter les
coordonnées, identifiants, cookies et liens temporaires avant de les partager.

## Démonstration Railway

Le Dockerfile compile React avec pnpm. Caddy sert le résultat et relaie `/api`
vers le service privé `Api`. Garder `VITE_API_BASE_URL=/api` pour que le navigateur
utilise le domaine visité. `API_UPSTREAM` et `API_PROXY_SECRET` restent côté serveur.

Rattacher le domaine HTTPS principal au service `Web` sur le port cible 8080.
Indiquer ce domaine au générateur du backend avec `--public-web-url https://demo.example.org`.
Pour chaque alias servi par `Web`, répéter `--allowed-web-origin` avec son origine
HTTPS complète. L'API peut alors vérifier l'origine des requêtes sur chaque domaine.
Un changement de domaine seul ne demande aucune recompilation du front.

Le [Dockerfile](../Dockerfile) attend les variables publiques lors du build.
Transmettre les deux réglages privés de relais au démarrage de [Caddy](../Caddyfile).
Avec un nouveau domaine, mettre également à jour le routage public de `Web`
et les origines autorisées côté API. Le [serveur Vite](../vite.config.ts) est
réservé au développement.

Le build `VITE_DEMO_MODE=true` affiche le bandeau de données fictives et préremplit
la connexion. Les inscriptions et les actions personnelles du compte sont retirées.
Le backend applique séparément ces interdictions. Les visiteurs peuvent ajouter,
modifier et supprimer des chevaux, des soins et des rappels. Le bandeau précise que
leurs essais sont partagés et effacés chaque jour à minuit (heure de Paris), lorsque
le carnet fictif initial est rétabli. L'identifiant fictif prérempli est commun
au front et à l'API et reste indépendant du domaine utilisé pour ouvrir la démo.

Le bandeau indique que le carnet partagé possède des plafonds de données, de photos
et de fréquence des écritures. Un refus de l'API explique la limite atteinte et
conserve le brouillon du formulaire. Les lectures restent possibles. Les valeurs
sont réglées côté API, sans seuil compilé dans le navigateur.

## Limites des requêtes

Le relais Caddy et l'API appliquent un plafond HTTP commun de **8 Mio**, compatible
avec les photos de 5 Mio encodées en JSON. Un refus **413**, même renvoyé en texte
par le proxy, affiche un message contrôlé. Une conversion de photo déjà occupée
retourne **503** avec un délai de reprise. Les formulaires conservent leur saisie.
Une vérification ou un hachage de mot de passe déjà occupé reçoit également un
message de reprise contrôlé, sans fermer la session ni perdre le formulaire.
L'API borne aussi le cumul des corps en mémoire à 32 Mio et leur réception à
30 secondes. Caddy limite la lecture des en-têtes à 10 secondes et celle du corps
à 30 secondes. Les refus **503** `request_processing_busy` et `account_busy`
permettent de réessayer sans annoncer une expiration de session. **408** explique
un envoi trop lent, même si le relais répond en texte. Un export lent n'occupe
plus la capacité de vérification des mots de passe pour les autres comptes.

Les exports ZIP ont un délai navigateur dédié de 90 secondes couvrant préparation
et lecture du fichier. Les échanges JSON conservent leurs 10 secondes. Le web
distingue un export occupé, une préparation trop lente et un volume trop important,
sans afficher de message brut du serveur ni rejouer la demande automatiquement.

## Fichiers privés et ressources publiques

Garder les variables de développement dans `.env` et les secrets du relais hors
des sources. Le modèle `.env.example` à la racine reste versionné. Le fichier
`.gitignore` écarte notamment les exports Railway, les jetons de registre dans
`.npmrc`, les clés, les certificats et les sauvegardes SQL, même dans un sous-dossier.
Avant publication, `git ls-files --cached --ignored --exclude-per-directory=.gitignore`
permet de repérer les fichiers déjà suivis malgré ces règles.

Le fichier `.dockerignore` exclut tout par défaut. Le Dockerfile copie séparément
les dépendances, les sources et les ressources utiles à Vite. Caddy reçoit la
configuration du relais et le contenu de `dist/`. Le secret `API_PROXY_SECRET`
est fourni au démarrage du conteneur.

Vite sert directement `public/` en développement et en copie le contenu dans
`dist/` lors du build local, indépendamment de Git et Docker. Au démarrage, la
configuration vérifie la présence du favicon et des quatre portraits SVG. Elle
refuse les liens et les fichiers inattendus. Ne jamais déposer de données privées
dans ce dossier, même lorsque le serveur de développement est déjà lancé.
Pour ajouter une ressource publique, vérifier son contenu puis déclarer son chemin
dans `.gitignore`, `.dockerignore`, `vite.config.ts` et le test des exclusions.

## Contrôle Gitleaks

À chaque push et pull request, [Gitleaks 8.30.1](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1)
analyse les commits accessibles depuis `HEAD`, fusions comprises. Il peut ainsi
repérer un jeton retiré dans un commit ultérieur. Les modifications locales non
commitées et les autres branches sans lien avec cette révision restent hors du
contrôle. Garder les secrets du relais hors des variables `VITE_*` et de `public/`.

Le conteneur analyse uniquement `.git` en lecture seule et sans réseau. Il utilise
les règles intégrées, sans les fichiers d'exclusion ni les commentaires d'exception
de la contribution. Une détection, une erreur Git ou une analyse vide ou incomplète
font échouer le contrôle. La CI ne publie aucun extrait ni rapport de détection.

Pour examiner une alerte, se placer sur la révision concernée dans un clone complet.
Depuis sa racine, exécuter dans PowerShell avec Docker en mode Linux la commande
suivante. Docker télécharge l'image au premier lancement si nécessaire.

```powershell
# Garder la même empreinte que dans .github/workflows/ci.yml.
$image = 'ghcr.io/gitleaks/gitleaks@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f'
$gitDir = git rev-parse --absolute-git-dir
docker run --rm --network=none --read-only `
  --env GIT_CONFIG_COUNT=1 --env GIT_CONFIG_KEY_0=safe.directory --env GIT_CONFIG_VALUE_0=/repo `
  --mount "type=bind,source=$gitDir,target=/repo,readonly" `
  $image git --no-banner --no-color --redact=100 --ignore-gitleaks-allow `
  --log-opts="--full-history --diff-merges=first-parent HEAD" /repo
```

Vérifier que le bilan affiche des commits analysés et aucune erreur Git.
Pour trouver le fichier et le commit concernés, ajouter `--verbose` après
`$image git`. Conserver cette sortie en local, car elle peut contenir des
métadonnées privées. Si un secret est réel, [le révoquer ou le renouveler](https://docs.github.com/en/code-security/tutorials/remediate-leaked-secrets/remediating-a-leaked-secret)
puis traiter les commits concernés avant publication.
