# Instructions agent

Ce fichier décrit les règles de documentation et de validation du dépôt `crin-serein-front`.

## Contexte

Consulter le [README](README.md), le [guide de contribution](CONTRIBUTING.md)
et le [guide de développement](docs/developpement.md) pour installer et tester
le web depuis ce seul dépôt. Vérifier les comportements attendus dans les
[parcours utilisateur](docs/parcours.md) et les tests du domaine concerné.

Le web utilise React, TypeScript et TanStack Query. Centraliser les échanges
HTTP dans le [client API](src/lib/api/client.ts) et préserver la séparation
des données entre sessions. Traiter les failles selon [SECURITY.md](SECURITY.md).
En cas d’écart entre le code et la documentation, signaler le point à
clarifier avant de le présenter comme une décision du projet.

## Documentation du code

Pour chaque fichier de code ou de configuration créé ou modifié :

1. Commenter tous les fichiers en français, avec une explication de leur rôle puis des
   commentaires utiles sur les intentions non évidentes.
2. Ajouter ou mettre à jour la documentation pertinente en français.
3. Éviter les commentaires redondants qui répètent simplement le code.
4. Respecter les formats : les fichiers TypeScript JSONC acceptent les commentaires ;
   le manifeste JSON utilise `description` et `_comment`. Le verrou pnpm reste généré
   automatiquement : conserver le premier marqueur `---` en première ligne et placer
   le commentaire français expliquant son rôle immédiatement après ce marqueur.

## Validation

Quand l'utilisateur valide effectivement les changements en disant « je valide » :

1. Mettre à jour `CHANGELOG.md` avec une entrée en anglais immédiatement sous
   `# Changelog`, avant la première section de version s'il en existe une.
   Ne pas ajouter de numéro de version ni de date et ne pas créer de titre `Unreleased`
   ou `Non publié`.
2. Résumer uniquement les changements qui viennent d'être validés, de manière concise.
3. Stager les fichiers pertinents de ce dépôt avec `git add`, y compris le changelog.
4. Créer immédiatement le commit avec un message en anglais commençant par un Gitmoji
   adapté, sans se contenter de proposer le message.
5. Ne pas pousser le commit. Un push nécessite une demande explicite de l'utilisateur.

Une citation de cette expression pour discuter du processus n'est pas une validation.
Préparer les modifications sans commit automatique tant qu'elles ne sont pas validées,
sauf demande explicite de commit. Ne pas créer d'entrée en double ou de commit vide.
Si plusieurs dépôts sont concernés, créer un commit distinct dans chaque dépôt modifié
couvert par la validation.

Les entrées du changelog et les messages de commit restent en anglais, concis et centrés
sur les changements visibles ou importants pour le projet. Les versions applicatives
ne sont pas incrémentées automatiquement lors d'une validation.

## Création d'une release

Dans le changelog, enchaîner les puces sans ligne vide entre elles. Conserver une
ligne vide autour des titres de section, y compris lors des validations ordinaires.

Ajouter un titre de version daté dans `CHANGELOG.md` uniquement lorsque l'utilisateur
demande effectivement de créer une release.

1. Si l'incrément n'est pas précisé, demander à l'utilisateur quoi incrémenter : `patch`,
   `minor` ou `major`. Attendre sa réponse avant de modifier la version ou le changelog.
   Ne pas choisir d'incrément par défaut.
2. Identifier la version courante du projet. Si aucune version n'est déclarée,
   demander la version initiale à l'utilisateur.
3. Appliquer l'incrément demandé : `patch` augmente le correctif ; `minor` augmente
   la version mineure et remet le correctif à zéro ; `major` augmente la version majeure
   et remet les deux autres nombres à zéro. Synchroniser les fichiers portant la version.
4. Ajouter le titre `## X.Y.Z - YYYY-MM-DD` sous `# Changelog`, au-dessus des entrées
   ajoutées lors des validations, pour les regrouper dans cette release.
5. Conserver les anciennes sections de release et leurs entrées sans les réécrire.

La date est celle de la création de la release, dans le fuseau Europe/Paris.

La version applicative est déclarée dans `package.json`. La synchroniser avec `README.md`
lors d'une release, sans modifier les versions des dépendances pour ce seul changement.
