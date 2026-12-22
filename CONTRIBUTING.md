# Contribuer à l’application web Crin Serein

[Accueil](README.md) · [Développement](docs/developpement.md) · [Sécurité](SECURITY.md)

**Vous soupçonnez une faille ?** Suivez la [procédure de signalement privé](SECURITY.md)
avant de publier une issue, du code ou une capture. Gardez les détails dans le rapport privé.

## Signaler un bug ou proposer une évolution

Cherchez d’abord dans les issues ouvertes et fermées. Si le bug est nouveau, ouvrez
**Issues → New issue → Signaler un bug du web**. Décrivez le cas le plus court
avec des données fictives, le résultat attendu et le résultat obtenu. Précisez le
navigateur, la taille de l’écran et le mode de navigation si cela change le résultat.
Pour une évolution importante, présenter le besoin dans une issue permet de discuter
du périmètre avant d’écrire le code.

## Préparer une branche

Créez un fork sur GitHub, clonez **votre fork** puis ouvrez un terminal à sa racine.
Dans ce nouveau clone, `origin` désigne votre fork. Remplacez `URL_SOURCE` par l’adresse
de clonage du dépôt d’origine, disponible sous **Code**. Adaptez le nom de la branche.

```sh
# Ajouter le dépôt d’origine une seule fois dans ce clone.
git remote add upstream URL_SOURCE
# Récupérer dev même si le fork ne contient que main.
git fetch --no-tags upstream dev
# Partir de la dernière version de dev sans suivre la branche du dépôt d’origine.
git switch --no-track -c fix/calendrier-rappels upstream/dev
```

Avant le premier commit, vérifiez l’identité associée à ce clone avec
`git config user.name` et `git config user.email`. Pour garder votre adresse privée,
copiez l’adresse `noreply` fournie dans les paramètres email de GitHub et configurez-la
avec `git config --local user.email "ADRESSE_NOREPLY"` en remplaçant le paramètre.

## Développer et tester le web

Utilisez Git et les versions de [package.json](package.json), actuellement Node.js
26.12.1 et pnpm 12.15.0. À la racine du dépôt, les commandes suivantes fonctionnent
sans compte ni serveur API. Vitest simule les réponses HTTP.

```sh
# Respecter le verrou du projet pour reproduire les versions testées en CI.
pnpm install --frozen-lockfile

# Exemple de test ciblé sur les fiches chevaux.
pnpm exec vitest run src/features/horses/horses.test.tsx

# Enchaîner ESLint, Prettier, Vitest, le typage TypeScript et le build Vite.
pnpm validate
```

Pour essayer l’interface, lancez `pnpm dev` puis ouvrez [le site local](http://127.0.0.1:5174).
Après un build réussi, `pnpm preview` sert [le site compilé](http://127.0.0.1:4174).
Pour utiliser un compte de test, connectez le site à une [API locale](README.md#connexion-à-lapi).
Les deux serveurs Vite relaient `/api` vers `127.0.0.1:8001` par défaut. Les variables
`VITE_*` sont publiques. N’y placez aucun secret.

- Regroupez les écrans, appels et tests dans [la fonctionnalité concernée](src/features).
  Réservez [les composants partagés](src/components) aux usages communs. Respectez le
  typage strict et ajoutez un test qui reproduit le bug avant la correction.
- Utilisez le [client HTTP](src/lib/api/client.ts) pour la session et le jeton CSRF.
  Vérifiez les données à rafraîchir dans [TanStack Query](src/lib/query-client.ts)
  après une écriture et le nettoyage du cache au changement de compte.
- Testez le [parcours modifié](docs/parcours.md) au clavier et sur petit écran.
  Vérifiez les états de chargement, d’erreur et de liste vide. En cas de conflit,
  préservez la saisie et la révision initiale jusqu’au choix de la personne.
- Expliquez en français le rôle des fichiers, les choix non évidents et les changements
  de parcours. Si les dépendances évoluent, régénérez [le verrou](pnpm-lock.yaml)
  avec pnpm et conservez son en-tête français juste après `---`. Consultez les
  [contrôles de la CI](README.md#tests).

Le [parcours de bout en bout](docs/developpement.md#tests-de-bout-en-bout) utilise
un clone de l’API et Docker pour vérifier le site compilé avec Chromium et Caddy.

## Ouvrir une pull request

1. Relisez `git diff --cached` et lancez `git diff --cached --check` avant chaque commit.
   Écartez les secrets, les fichiers locaux et les données personnelles, y compris dans
   les captures et les journaux. Utilisez un message court en anglais précédé d’un
   Gitmoji, par exemple `🐛 Keep the selected month after editing a reminder`.
2. Vérifiez que `git remote get-url origin` désigne votre fork puis publiez votre branche
   avec `git push -u origin HEAD`. Sur GitHub, choisissez le dépôt d’origine et
   **`dev` comme branche de base**. `main` sert aux versions déployées et `demo` à la démonstration.
3. Décrivez un seul changement, liez l’issue éventuelle et indiquez les commandes
   exécutées, leurs résultats et les contrôles restant à faire. Si l’API évolue aussi,
   liez les deux pull requests et précisez l’ordre d’intégration.

Laissez la version et les tags à l’équipe qui prépare la release. L’entrée du
changelog est rédigée en anglais lors de la validation du changement.
