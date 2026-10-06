# Crin Serein Front

Application web React avec TypeScript de Crin Serein.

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

## État initial

Dépôt initialisé. Le projet React, l'outillage et les dépendances restent à créer.

## Dépôts associés

- [API FastAPI](https://github.com/Etoiline/crin-serein-back)
- [Application mobile](https://github.com/Etoiline/crin-serein-mobile)
- [Documentation commune](https://github.com/Etoiline/crin-serein-doc)

Les développements se font sur `dev`. La branche `main` sert de référence stable.
