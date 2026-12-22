# Développer et tester le web

[Retour au README](../README.md) · [Guide des parcours](parcours.md)

## Diagnostic local

Le [serveur Vite](../vite.config.ts) écoute sur `127.0.0.1:5174` en développement
et sur `127.0.0.1:4174` en [prévisualisation](#prévisualiser-le-build). La page et
ses requêtes utilisent la même origine. Le navigateur envoie `/api/…` à Vite, qui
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
| Seul le deuxième appel échoue                           | Vérifier `API_PROXY_TARGET` et relancer le serveur Vite concerné.                                             |
| L’inscription affiche `terms_unavailable` côté API      | Publier les CGU dans l’administration. Enregistrer un brouillon seul laisse les demandes fermées.             |
| L’API répond `email_unavailable`                        | Activer le complément `compose.mail-local.yaml` dans le dépôt API.                                            |
| L’état est `open` sans réception du lien                | Vérifier [Mailpit](http://127.0.0.1:8026) et le transport SMTP. Cet état indique la configuration du service. |
| Le port 5174 ou 4174 est pris                           | Libérer le port ou configurer une autre origine explicitement dans le web et l’API.                           |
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

Les [tests des exclusions](../tests/file-exclusions.test.ts) vérifient Git et
le refus d'une sauvegarde dans `public/` avec des données fictives. La CI active
aussi le test du contexte Docker. Il vérifie que les configurations GitHub restent
dans Git et hors du contexte Docker. Il utilise une image vide et un répertoire
temporaire, sans réseau ni service. Pour le reproduire sur l’hôte, définir
`CRIN_TEST_DOCKERIGNORE=1` puis lancer `pnpm exec vitest run tests/file-exclusions.test.ts`.
Sans cette variable, seuls les tests Git et Vite de ce fichier s’exécutent.

Le compilateur TypeScript natif est fourni par `@typescript/native`.
L’alias `typescript` fournit en parallèle l’API JavaScript de TypeScript 6 à ESLint.
Conserver les deux usages lors d’une mise à jour du [manifeste](../package.json)
et régénérer [le verrou](../pnpm-lock.yaml) avec la version déclarée de pnpm.

## Prévisualiser le build

Avec l’API locale en service, lancer `pnpm build` puis `pnpm preview` depuis la
racine du frontend. Ouvrir <http://127.0.0.1:4174/connexion>. La prévisualisation
sert `dist/` et relaie `/api` vers `API_PROXY_TARGET`, comme en développement.
Recompiler après toute modification des sources ou des variables `VITE_*`.

1. Vérifier [la disponibilité de l’API](http://127.0.0.1:4174/api/health/ready).
2. Se connecter puis se déconnecter. Ces deux requêtes vérifient aussi la
   transmission du cookie de session, de l’origine et du jeton CSRF.
3. En cas de `403 csrf_failed`, vérifier le `.env` **du backend**. Si
   `ALLOWED_WEB_ORIGINS` existe déjà, ajouter à son tableau JSON l’origine exacte
   utilisée, par exemple `http://127.0.0.1:4174`. Conserver les autres origines
   nécessaires, puis relancer Compose avec les mêmes fichiers qu’au démarrage.

Les liens email utilisent `PUBLIC_WEB_URL` du backend, par défaut sur le port
`5174`. Pour les tester avec le seul build, régler cette variable sur
`http://127.0.0.1:4174` avant de redémarrer l’API et de demander un nouveau lien.
En production, le relais est assuré par Caddy et les origines sont en HTTPS.

## Tests de bout en bout

Prévoir deux clones Git de confiance, Python 3.13 et Docker Compose 2.24.4 ou
supérieur avec des conteneurs Linux. Depuis ce dépôt, indiquer le chemin du
lanceur du backend. Le dernier argument désigne le dépôt web à tester.

```powershell
# Le lanceur prépare ses propres données. Aucun service local à démarrer.
python ../crin-serein-back/scripts/verify_ci.py --e2e .
```

Le [Dockerfile](../Dockerfile) construit le site servi par Caddy et une cible
`e2e` distincte avec la version de Chromium attendue par le verrou pnpm.
Le téléchargement du navigateur a lieu dans Docker. La pile utilise sa propre
base PostgreSQL migrée et sa propre boîte Mailpit. Le port `8080` appartient
à la boucle locale partagée par le navigateur et Caddy, sans port publié sur l’hôte.

- Les [tests du relais](../tests/e2e/relais.e2e.ts) distinguent la santé du site
  de celle de l’API. Ils contrôlent le retrait du préfixe `/api`, le refus de
  l’accès direct et la conservation des erreurs JSON.
- Le [parcours du carnet](../tests/e2e/carnet.e2e.ts) publie les premières CGU
  depuis une session administrative. Dans une session distincte, une utilisatrice
  [confirme son adresse](../tests/e2e/compte.ts), accepte les CGU et se connecte.
  Le scénario crée et modifie un cheval, ajoute un soin et un rappel, puis vérifie
  le refus d’une déconnexion sans jeton CSRF et la déconnexion depuis le menu.
  Le rechargement de chaque fiche oblige l’application à relire les données
  depuis l’API.

Pour diagnostiquer un échec, consulter l’étape Playwright affichée dans le terminal.
Les captures et traces sont désactivées pour ne pas conserver de liens de confirmation
ou de données de session. Le lanceur retire la pile temporaire après l’essai.
Relancer toute la commande pour repartir d’une base vide.

Les fichiers `*.e2e.ts` sont vérifiés par TypeScript et ESLint. Le parcours
Docker se lance séparément de `pnpm validate`, qui reste utilisable avec le
seul dépôt web.

## Intégration continue

Le [workflow frontend](../.github/workflows/ci.yml) lance trois contrôles indépendants
à chaque push et pull request. Il les rejoue le mardi à 03 h 37 UTC sur la branche
par défaut pour détecter les avis publiés depuis le dernier commit.
[Gitleaks](#contrôle-gitleaks) recherche les secrets dans l’historique.
[pnpm audit](#audit-des-dépendances) examine les versions verrouillées.

Le contrôle de qualité lit la contrainte Node.js et la version
de pnpm `12.15.0` depuis `package.json`, restaure le cache du verrou puis exécute
`pnpm install --frozen-lockfile` et `pnpm validate`.
Les tests Vitest simulent l'API et ne nécessitent aucun secret ni backend en fonctionnement.
Le [test de prévisualisation](../tests/preview.test.ts) démarre Vite et une API HTTP
fictive sur des ports temporaires. Il vérifie le relais d’un formulaire, le cookie
de réponse et les en-têtes de protection des pages.
Le scénario d'ajout puis de déplacement d'un rappel dans le calendrier couvre les
réponses immédiates et différées. Après l'enregistrement, il attend le retrait du
filtre de type des rappels et le chargement du calendrier avant de sélectionner
une journée, puis ouvre la modification depuis le résumé de la journée complète.
Les permissions du jeton se limitent à la lecture des sources. Le workflow ne publie rien.

Pour vérifier un changement visuel, compléter les tests par un passage dans le
navigateur sur ordinateur et petit écran. Utiliser des données fictives dans une
base isolée. Les captures des guides vont dans `docs/images/`. Écarter les
coordonnées, identifiants, cookies et liens temporaires avant de les partager.

## Audit des dépendances

Le contrôle **Audit des dépendances web** utilise la version de pnpm du manifeste pour lire
`pnpm-lock.yaml` sans installer les dépendances du projet. Pour reproduire
l’analyse, lancer [`pnpm audit --audit-level=info`](https://pnpm.io/cli/audit)
depuis la racine du dépôt. Le registre est interrogé pour les dépendances directes
et indirectes, y compris les outils de développement.

Toute alerte bloque le contrôle, même sans correctif publié. Un verrou absent
ou vide et une erreur du registre le font aussi échouer. Examiner l’avis,
mettre à jour les versions dès qu’un correctif est disponible puis relancer
l’audit et `pnpm validate`. La CI ne réécrit jamais le verrou.

## Mises à jour et protection des branches

[Dependabot](../.github/dependabot.yml) propose le lundi les mises à jour des
dépendances gérées par pnpm via l’écosystème `npm` et celles des actions GitHub.
Les PR de version ciblent `dev`. Examiner en particulier les versions majeures,
les modifications du verrou et les SHA des actions. Les commandes écrites dans
les étapes `run` et l’image Gitleaks restent à vérifier séparément.

Conserver le fichier sur la branche par défaut `main` et créer aussi `dev`.
Activer les alertes et les mises à jour de sécurité Dependabot dans les réglages
GitHub. Les [correctifs de sécurité](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#target-branch)
ciblent la branche par défaut. Reporter dans `dev` les corrections intégrées à `main`
avant la prochaine promotion.

Le [modèle de protection](../.github/rulesets/branches.json) est un fichier JSON
à [importer dans GitHub](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/managing-rulesets-for-a-repository#importing-a-ruleset).
Sa présence dans Git ne modifie aucun réglage distant.

1. Créer les branches `main`, `dev` et `demo` puis vérifier les noms des trois
   contrôles après la première exécution de la CI.
2. Dans **Settings**, ouvrir **Rulesets**, puis **New ruleset → Import a ruleset**.
   Charger le fichier de ce dépôt, vérifier les branches et les contrôles requis,
   choisir **Active** et enregistrer avec **Create**.
3. Vérifier sur une PR que GitHub attend les résultats avant la fusion. Lors du
   renommage d’un job, mettre à jour le modèle et la règle déjà enregistrée.

La règle interdit la suppression et les envois forcés sur les trois branches.
Elle exige une PR à jour avec sa cible, les discussions résolues et tous les
contrôles du workflow. Chaque `context` reprend le nom affiché du job et
`integration_id` le rattache à GitHub Actions. La liste des dérogations est vide.
Le seuil de zéro approbation permet à une personne seule de fusionner sa PR une
fois les contrôles réussis.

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

## Signalements de sécurité

Consulter [la politique de sécurité](../SECURITY.md) avant de transmettre une
alerte. Si elle touche les deux applications, mentionner les deux composants
dans un seul rapport privé. Ne jamais copier le rapport dans un test, une
issue, un message de commit ou les journaux de la CI.

Sur un dépôt public, un administrateur peut [activer les signalements privés](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configure-for-a-repository)
dans **Settings → Advanced Security → Private vulnerability reporting**.
Vérifier depuis un compte sans droits d’administration que **Report a vulnerability**
affiche le [formulaire du projet](../.github/VULNERABILITY_REPORT.yml), sans le soumettre.
S’abonner aux alertes de sécurité pour recevoir les nouveaux signalements.

Dans les mêmes réglages, vérifier **Secret Protection** puis activer
[Push protection](https://docs.github.com/en/code-security/how-tos/secure-your-secrets/prevent-future-leaks/enable-push-protection)
pour bloquer les secrets reconnus avant leur arrivée dans le dépôt. Le contrôle
Gitleaks ci-dessous intervient après réception des commits par GitHub.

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
