# Crin Serein Front

Application web React avec TypeScript de Crin Serein.

Version de l'application : `0.5.1`, déclarée dans `package.json`.

[Historique des changements](CHANGELOG.md) · [Instructions agent et validation](AGENTS.md)

## Démonstration Railway

La branche `demo`, créée depuis `dev`, sert de source au déploiement de démonstration.
`dev` conserve le développement commun et `main` est destinée aux versions validées
de l'application réelle. La sélection de branche dans Railway est décrite dans le guide.

Le Dockerfile compile React avec pnpm. Caddy sert le résultat et relaie `/api`
vers le service privé `Api`. Garder `VITE_API_BASE_URL=/api` pour que le navigateur
utilise le domaine visité. `API_UPSTREAM` et `API_PROXY_SECRET` restent côté serveur.

Rattacher le domaine HTTPS principal au service `Web` sur le port cible 8080.
Indiquer ce domaine au générateur du backend avec `--public-web-url https://demo.example.org`.
Pour chaque alias servi par `Web`, répéter `--allowed-web-origin` avec son origine
HTTPS complète. L'API peut alors vérifier l'origine des requêtes sur chaque domaine.
Un changement de domaine seul ne demande aucune recompilation du front.
Le [guide Railway et OVHcloud](../crin-serein-doc/guides/deployer-demo-railway-ovh.md)
détaille les réglages des services et du DNS.

Le build `VITE_DEMO_MODE=true` affiche le bandeau de données fictives et préremplit
la connexion. Les inscriptions et les actions personnelles du compte sont retirées ;
le backend applique séparément ces interdictions. Les visiteurs peuvent ajouter,
modifier et supprimer des chevaux, des soins et des rappels. Le bandeau précise que
leurs essais sont partagés et effacés chaque jour à minuit (heure de Paris), lorsque
le carnet fictif initial est rétabli. L'identifiant fictif prérempli est commun
au front et à l'API et reste indépendant du domaine utilisé pour ouvrir la démo.

Le bandeau indique que le carnet partagé possède des plafonds de données, de photos
et de fréquence des écritures. Un refus de l'API explique la limite atteinte et
conserve le brouillon du formulaire ; les lectures restent possibles. Les valeurs
sont réglées côté API, sans seuil compilé dans le navigateur.

## Parcours prévus

- Inscription et connexion.
- Liste des chevaux et fiche détaillée de chaque cheval.
- Saisie et consultation de l'historique des soins.
- Affichage des prochaines échéances, notamment maréchal-ferrant et dentiste.

L'application consomme l'API commune du dépôt backend. Les parcours d'authentification
sont implémentés et validés ; le premier carnet chevaux est validé le 11 octobre 2026.
Le parcours des soins est également implémenté et validé.

## Fonctionnement connecté retenu

La [gestion des CGU](../crin-serein-doc/cgu.md) propose **Administration → CGU**
pour préparer et publier les versions. La confirmation d'inscription exige un
accord explicite sur le texte affiché. Une modification importante ouvre une
nouvelle demande d'accord avant le carnet ; les textes et l'historique du compte
restent accessibles depuis le pied de page et Mon compte.

La mise en œuvre et le titre **Administration** commun aux écrans sont validés
le 17 octobre 2026. Les documents juridiques restent des brouillons ; leur
intégration et les contrôles avant ouverture des inscriptions sont suivis dans les
[travaux à terminer](../crin-serein-doc/a-faire.md).

La première version nécessite une connexion à l'API. TanStack Query gérera le chargement
et le cache des données pour accélérer leur affichage. L'interface présentera les états
de chargement et les erreurs, et confirmera les enregistrements après réussite côté backend.

Les décisions communes sont décrites dans le document `web-mobile.md` du dépôt documentaire.

## Socle disponible

- React 19 avec TypeScript strict et Vite pour le développement et le build.
- TanStack Query installé avec un cache propre à l'application.
- Parcours React Router : inscription, connexion, confirmation de l'email, récupération et compte.
- Actions privées depuis Mon compte : changement de mot de passe et d'email avec suivi des deux boîtes.
- Restauration de session depuis `/auth/me`, cookie HttpOnly et jeton CSRF pour les mutations.
- Annulation des lectures et retrait du cache lors d'une déconnexion ou d'un changement de compte.
- Accueil public présentant le carnet et disponibilité réelle du service dans un détail dépliable.
- États de chargement et d'erreur, nouvelle tentative et annulation des requêtes réseau.
- Dépendances figées dans `package.json` et verrouillées dans `pnpm-lock.yaml`.
- Contrôles ESLint, Prettier, TypeScript et tests Vitest avec Testing Library.

Les [choix fonctionnels et la mise en œuvre de l'authentification](../crin-serein-doc/authentification.md)
ont été validés par l'utilisateur le 8 octobre 2026.

### Accueil public

L’accueil des visiteurs associe une introduction, les accès au compte et un aperçu
illustratif de fiche cheval. Cet exemple est identifié comme fictif et ne charge
aucune donnée privée. Quatre repères présentent les chevaux, les soins, les rappels
et les dépenses. La composition passe de deux colonnes à une seule sur petit écran.
Le contrôle réel de disponibilité reste accessible sous **Disponibilité du service**.
Le mode démonstration remplace la création de compte par **Essayer la démonstration**.
Le composant et ses styles sont regroupés dans `src/features/welcome/`.

### Carnet privé

**Mes chevaux** propose une liste privée, l'ajout, la fiche, sa modification et sa suppression.
Les cartes placent désormais la photo à gauche des informations, y compris sur
petit écran. L'ajout et la modification proposent une photo JPEG, PNG ou WebP
de 5 Mo maximum, avec aperçu, remplacement et retrait. Sans photo, un portrait
local distinct correspond à jument, hongre, entier ou sexe non renseigné.
Le navigateur peut différer le chargement des cartes éloignées de la zone
visible. La fiche et le formulaire demandent leur portrait dès l'affichage.
Le décodage reste asynchrone et l'application ne met pas les photos en cache.
Les photos sont enregistrées avec la fiche et restent privées. L'API et sa
migration `0015_horse_photos` doivent être à jour. Voir les
[règles et limites](../crin-serein-doc/chevaux.md#photos-demandées-le-26-octobre-2026).
La pagination charge 25 fiches et affiche les commandes
**Précédent / Suivant**, la page et le total filtré. Recherche et sexe sont appliqués
côté serveur ; la saisie attend une pause de 300 ms et masque l'ancien résultat.
`q`, `sexe` et `page` conservent la consultation au retour d'une fiche ou d'une
modification. Changer les filtres revient à la première page ; supprimer la seule
fiche d'une dernière page rejoint la précédente. Les sélecteurs de soins, rappels
et dépenses gardent tous les chevaux via `/horses/options`, avec seulement leurs
identifiants et noms. Cette adaptation, demandée le 25 octobre 2026, est validée le 26 octobre 2026.
Le bouton **Supprimer le cheval** ouvre une confirmation nommée avec **Annuler** au focus.
Le dialogue garde le nom et la révision de la fiche tels qu'ils étaient à
l'ouverture, même si le cache est actualisé. Le `DELETE` envoie cette révision
dans `X-Revision` avec le jeton CSRF, sans corps. Si la fiche a changé,
**Recharger la fiche** remplace l'action de suppression. Une fois la lecture
réussie, il faut rouvrir le dialogue et confirmer la nouvelle version.
Seul un `204` ramène au carnet avec une notification. La confirmation précise
que la photo, les rappels individuels et les [soins](../crin-serein-doc/soins.md)
sont supprimés avec le cheval.

L'ajout d'un soin ou d'un rappel individuel renouvelle la révision du cheval.
Le web actualise la fiche et marque les listes de chevaux à relire. Une
confirmation de suppression ou un formulaire de modification déjà ouvert
conserve sa révision initiale. En cas de conflit, vérifier aussi les onglets
**Soins** et **Rappels** avant de confirmer de nouveau.

Si le cheval a disparu pendant l'ajout, le formulaire conserve le brouillon
et bloque l'envoi vers ce cheval. Quand le sélecteur est disponible, choisir
une autre fiche puis enregistrer reste une décision explicite du responsable.

Le formulaire de modification garde la révision chargée avec le brouillon.
Si une autre sauvegarde a déjà changé la fiche, le formulaire affiche le conflit
et garde les champs saisis et l'image choisie. **Recharger et remplacer ma saisie**
repart des données actuelles après une relecture réussie. Ce parcours utilise
l'API avec la migration `0017_horse_revision`.

La page privée **Soins**, accessible depuis la navigation principale, propose
l'ajout, l'historique trié de tous les chevaux, deux filtres combinables et une
fiche détaillée pour consulter, modifier ou supprimer chaque soin. **Tous les chevaux**
et **Tous les types** sont affichés par défaut ; chaque soin nomme son cheval.
Le choix du cheval ouvre `/soins/{horseId}` et le type figure dans `?type={typeId}`.
**Rechercher un soin** filtre côté API les notes, le produit et le professionnel,
sans distinction de casse ou d'accents. Chaque mot doit apparaître dans un des
trois champs ; la recherche se combine avec le cheval et le type. La saisie
attend une pause de 300 ms avant la lecture, et `q` conserve le texte dans l'adresse.
La croix efface seulement la recherche ; la réinitialisation efface aussi le type
et le cheval dans la vue générale. Dans l'onglet, le cheval reste fixe.
Les deux listes chargent 25 soins par page avec **Précédent**, **Suivant** et le
total filtré. `page` conserve la page au retour d'un détail ; changer un filtre
ou ajouter un soin revient à la première. Une dernière page devenue vide après
suppression rejoint automatiquement la précédente.
Chaque fiche possède les onglets **Informations** et **Soins**. Ce dernier affiche
et gère uniquement les soins de ce cheval, avec un filtre par type et le cheval
fixé dans le formulaire. `?onglet=soins&type={typeId}` permet de rouvrir ce panneau.
L'en-tête propose **Modifier la fiche** dans **Informations** et un unique bouton
**Ajouter un soin** dans **Soins**, centré à droite du nom du cheval.
La liste du cheval reprend les mêmes lignes que la vue générale, avec seulement
**Type**, **Date** et **Prix**. Toute la ligne ouvre la fiche détaillée ; les informations
complémentaires et les boutons de modification et de suppression figurent dans cette fiche.
Changer d'onglet conserve un brouillon ouvert ; une panne temporaire de la fiche
le garde également, tandis qu'un refus d'accès masque les deux panneaux.
Le lien **Voir tous les soins de mes chevaux** rejoint la vue générale.
La vue générale place **Ajouter un soin** à droite du titre **Soins**, puis affiche
les filtres et la liste. Sur petit écran, le bouton passe sous le titre.
Les titres des pages privées partagent la même typographie et la même taille
adaptative. Les boutons à leur droite sont centrés verticalement dans un en-tête commun.
Les sections gardent un nom accessible pour les lecteurs d'écran.
La liste générale affiche uniquement le type, le cheval, la date du soin et le prix,
dans quatre colonnes alignées avec des séparations fines. Chaque ligne entière est
un lien vers `/soins/{horseId}/{careId}` ; le clavier permet aussi de l'ouvrir.
Son chevron occupe une colonne fixe et reste centré verticalement sur chaque ligne.
Sur petit écran, les valeurs se répartissent sur deux colonnes avec leurs libellés.
Chaque type possède une teinte pastel discrète, commune à la liste générale et
à celle du cheval ; la fiche détaillée la rappelle par un petit point près du titre.
Le libellé reste visible et contrasté pour identifier le soin sans dépendre de la couleur.
La fiche détaillée contient la fin de cure, le professionnel,
le produit, les notes, les actions **Modifier le soin** et **Supprimer**, avec
confirmation. Le retour conserve les filtres ou l'onglet du cheval d'origine.
Une suppression confirmée ramène à cette vue et retire le soin des caches.
Dans cette vue, le formulaire demande le cheval du soin et le présélectionne
lorsque le contexte le permet.
Un carnet vide propose d'ajouter un cheval. Les filtres
restent bloqués tant qu'un formulaire est ouvert. Le catalogue vient
de l'API. Les cures gardent une fin facultative ; **Prix (€)** accepte une virgule
ou un point et distingue un prix absent de 0 €. Les erreurs conservent la saisie,
les écritures attendent le serveur et les réponses tardives ne recréent pas les
caches d'un ancien compte. Le [guide des soins](../crin-serein-doc/guides/tester-soins.md)
décrit les tests HTTP simulés et la relecture dans le navigateur.
Le formulaire d’édition du soin garde la révision du soin à son ouverture. En
cas de modification concurrente, **Recharger et remplacer ma saisie** recharge
la version enregistrée avant une nouvelle sauvegarde.
La confirmation de suppression garde ensemble le type, la date et la révision
du soin. En cas de conflit, **Recharger le soin** permet de vérifier les valeurs
actuelles. Une panne de lecture laisse le dialogue ouvert, sans répéter la suppression.
Dans la liste, la naissance est accompagnée de l'âge en années révolues entre parenthèses,
indiqué comme approximatif lorsque seule l'année de naissance est connue.
La connexion ouvre directement **Mes chevaux** ; une session déjà ouverte redirige
également les pages publiques vers ce carnet.
Les en-têtes de **Mon compte** et des pages du carnet affichent leur titre principal
sans les surtitres « Votre espace », « Votre carnet » et « Fiche cheval ».
Les pages **Mon compte** et **Mes chevaux** présentent directement les informations
et les actions, sans paragraphe introductif.
Les actions de **Mon compte** regroupent le changement de mot de passe et d'email ;
le carnet est accessible par **Mes chevaux** dans la navigation principale.
Leur contenu commence à la même hauteur sous la navigation, avec des titres de même taille
et un espacement supérieur commun, adapté aux petits écrans.
Les formulaires d'ajout et de modification de cheval commencent directement par les champs de saisie.
Les champs **Sexe** et **Race** sont alignés en haut de leur ligne, même avec une aide sous **Race**.
Les champs sont confirmés ; la [mise en œuvre validée](../crin-serein-doc/chevaux.md)
et son [guide de validation](../crin-serein-doc/guides/tester-chevaux.md) décrivent les
contrats, le cache, les erreurs et les contrôles de propriété. Les autres parcours
métier et la charte visuelle complète seront détaillés séparément.
La version applicative évolue uniquement lors d'une release demandée.

## Page des dépenses validée

**Dépenses**, dans la navigation privée, ouvre `/depenses` avec un graphique des
douze mois, le total annuel en euros et trois filtres combinables : cheval, type
de soin et année. L'année courante est sélectionnée par défaut. `cheval`, `type`
et `annee` conservent la sélection dans l'adresse ; réinitialiser rétablit tous
les chevaux, tous les types et l'année courante.

La page lit les douze agrégats SQL de `/care-events/expenses`, avec les filtres
de cheval, type et année. Les totaux couvrent tous les soins concernés, quelle
que soit la page d'historique affichée, sans télécharger l'historique complet.
Le cache est actualisé après les écritures confirmées ; les montants restent
des centimes entiers exacts.
Le prix d'une cure est affecté au mois de début. Un prix absent est exclu et signalé ;
0 € reste compté. Les montants des mois restent consultables au survol, au clavier
et dans un tableau dépliable. **Voir les soins** conserve le cheval, le type et
l'année dans la liste. Chaque mois du graphique est un lien vers ses soins,
avec les mêmes filtres et une pagination par 25. `annee` et `mois` conservent
la période au retour d'un détail et pendant la navigation. Un bandeau permet
de retirer uniquement la période ; réinitialiser les filtres retire aussi celle-ci.
Ces deux accès depuis les dépenses sont demandés et validés le 25 octobre 2026.

La [documentation des dépenses](../crin-serein-doc/depenses.md) décrit les états
vides, les protections, les paramètres d'adresse et les vérifications automatisées
et manuelles. La page, ses filtres et le regroupement mensuel sont validés par
l'utilisateur le 13 octobre 2026.

## Configuration des rappels validée

**Rappels**, demandé le 13 octobre 2026, ouvre la page privée `/rappels`, avec
deux modes de saisie : **Rappels automatiques**, calculés depuis le
dernier soin, et **Rappels ponctuels**, enregistrés à une date choisie.
Un bouton **Ajouter un rappel** ouvre le formulaire commun en modale et son choix de mode.
Le mode automatique
demande une durée en jours, semaines, mois ou années et affiche l'aperçu calculé ;
le formulaire ponctuel demande uniquement la date, sans fréquence.
**Tous les chevaux**, réservé au formulaire automatique, montre l'aperçu par
cheval et enregistre une règle générale pour les chevaux actuels et futurs.
Un réglage spécifique au cheval est prioritaire ; sa suppression réactive le
réglage général actuel. La fiche du cheval possède un onglet **Rappels**,
avec **Personnaliser** pour créer une exception et un filtre indépendant des soins.
La page générale permet de modifier ou désactiver les **Réglages généraux**.
**Configurer** modifie une règle automatique ; **Modifier** ajuste une date ponctuelle.
La liste commune trie les échéances et propose
des filtres combinés avec les états **En retard**, **Aujourd’hui** et **À venir**.
Le brouillon reste disponible sur panne et le succès attend le serveur.
Supprimer un cheval retire aussi ses rappels. La [documentation des rappels](../crin-serein-doc/rappels.md)
précise les contrats, les migrations `0008_care_reminders`, `0009_automatic_reminders`
et `0010_general_reminders` et les étapes
suivantes. Cette mise en œuvre est validée par l'utilisateur le 14 octobre 2026.

La modification d’un rappel individuel ou général suit le même parcours que
celle d’un soin. Une sauvegarde périmée conserve le brouillon jusqu’à son
annulation ou son remplacement explicite après une relecture réussie.
La désactivation reprend la révision du formulaire. Après un conflit, sauvegarde
et désactivation restent bloquées, même en cas de nouvelle saisie. **Recharger
et remplacer ma saisie** relit le réglage avant une nouvelle confirmation.
Si un autre onglet l'a déjà retiré, le web actualise la liste sans annoncer de succès.
Si la réponse d'un réglage général omet un cheval du formulaire, le web relit
les choix du carnet. Il refuse un résultat incomplet pour les chevaux encore
présents et ne rejoue jamais l'écriture.
Ces formulaires utilisent l’API avec la migration `0018_care_reminder_revisions`.

À la demande suivante, la consultation réunit les rappels automatiques et
ponctuels dans une seule liste, triée par échéance avec les règles sans date à la fin.
Les lignes reprennent celles des soins : **Type**, **Cheval**, **Échéance** et
**Rappel** (automatique ou ponctuel), avec un chevron centré. Un clic ouvre le
formulaire adapté ; la fréquence et le dernier soin restent dans ce formulaire.
La fiche du cheval garde la même liste sans son nom. Les réglages généraux sont
repliés sous la liste et l'ajout est commun aux deux modes.

Les listes chargent 25 rappels par page avec un total filtré. `page` conserve la
page générale, `rappel_page` celle de l'onglet du cheval, sans modifier les filtres
des soins. Changer un filtre ou enregistrer un rappel revient à la première
page ; une dernière page vidée par désactivation rejoint la précédente.
Le calendrier lit le résumé du mois demandé, avec au plus deux aperçus et le
compteur complet de chaque journée. Pour un ou deux rappels, le détail utilise
directement les lignes du résumé. À partir de trois, la liste du jour se charge
par pages de 25. Le panneau sans date attend son ouverture pour demander sa
première page. Les écritures rechargent les pages et les compteurs depuis le serveur.

La vue **Calendrier** est implémentée avec un sélecteur
**Liste / Calendrier**, la navigation mensuelle et le retour à **Aujourd’hui**.
Elle réutilise les filtres, les échéances effectives et les réglages validés.
Sélectionner un jour donne tous ses rappels dans la même liste commune.
Le lien **+ X autres** ouvre aussi la liste entière de la journée dans une modale,
avec les filtres actifs et les mêmes lignes cliquables. **Fermer** ou **Échap**
la referment et rendent le focus au lien. Sur mobile, ce lien est abrégé **+ X**.
Le défilement de la page est bloqué pendant l'ouverture ; la liste de la modale
reste défilable et la fermeture retrouve la position du calendrier.
Les rappels sans date restent
consultables séparément. La fiche du cheval propose la même vue avec son cheval
fixe. Le mois et la vue sont conservés dans l'adresse. Le calendrier, la liste
commune et la modale avec blocage du fond sont validés par l'utilisateur
le 15 octobre 2026.

À la demande suivante, l'ajout unique et le choix **Ponctuel / Automatique** dans
le formulaire sont validés par l'utilisateur le 15 octobre 2026. Le formulaire s'ouvre désormais
dans une modale native depuis la liste, le calendrier et la fiche du cheval.
**Fermer**, **Annuler** et **Échap** rendent le focus au déclencheur ; le fond reste
immobile et le formulaire défile dans la hauteur disponible, aussi sur mobile.
La fermeture est bloquée pendant une écriture ; une panne conserve la modale et la saisie.
Les refus d'accès ou une navigation retirent la modale et libèrent le défilement.
**Ponctuel** est sélectionné
à l'ouverture. Changer de mode conserve le cheval, le type, la date et la durée
déjà saisis ; seuls les champs utiles sont envoyés. **Tous les chevaux** reste
réservé au mode automatique ; revenir au ponctuel retrouve le cheval individuel.
Le mode d'un rappel existant reste fixe ; sa modification utilise la même modale.
La modale a aussi été vérifiée dans le navigateur sur ordinateur et à 320 pixels de largeur.

À la demande suivante, l'ajout d'un rappel automatique déjà présent est refusé,
y compris pour **Tous les chevaux**. Le message invite à ouvrir le rappel dans la
liste ou les **Réglages généraux** pour le modifier. La modale et le brouillon restent
ouverts ; aucun réglage ni échéance n'est remplacé. La modification d'une règle générale
envoie désormais un `PUT` avec son identité ; le `POST` sert uniquement à la création.
Ce correctif est validé par l'utilisateur le 16 octobre 2026.
Le contrôle complet du frontend passe avec 272 tests, lint, formatage et build.

## Entretien des dépendances

La mise à jour du 20 décembre 2026 associe React `19.3.1`, React Router `8.5.5`,
TanStack Query `5.108.9` et Vite `8.4.4`. Les tests utilisent Vitest `5.1.2`,
jsdom `31.3.0` et `@testing-library/jest-dom` `8.0.0`. Le manifeste fixe les
versions directes et le verrou pnpm inclut les dépendances transitives.

Le typage et le build utilisent TypeScript `7.1.2`, fourni par l'alias
`@typescript/native`. L'alias `typescript` pointe sur `@typescript/typescript6`
`6.0.2` pour fournir l'API JavaScript attendue par typescript-eslint `8.76.0`.
Cette [installation côte à côte documentée par Microsoft](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)
permet à `tsc` d'utiliser le compilateur 7 tout en conservant le lint.

Node.js `26.12.1`, les types Node `26.6.12` et pnpm `12.15.0` sont alignés entre le
développement, la CI et Docker. `devEngines.runtime` permet à pnpm d'installer le
runtime du projet et de l'utiliser pour ses commandes et scripts.

## Démarrage local

Utiliser Node.js `26.12.1` et pnpm `12.15.0`. L'installation pnpm récupère aussi le
runtime Node déclaré dans `devEngines.runtime` lorsqu'il manque.

```powershell
# Installer exactement les dépendances décrites par le verrou du dépôt.
pnpm install --frozen-lockfile

# Confirmer les versions du runtime du projet et du compilateur natif.
pnpm exec node --version
pnpm exec tsc --version

# Démarrer sur un port distinct de celui d'AionFit.
pnpm dev
```

L'application est accessible à <http://127.0.0.1:5174>.
Le backend doit fonctionner sur <http://127.0.0.1:8001> pour afficher le service disponible.
Vite relaie `/api/health/ready` vers `/health/ready` de FastAPI, sur la même origine navigateur.
Le frontend ne possède aucun identifiant PostgreSQL.

Pour les comptes, démarrer le backend avec `compose.mail-local.yaml` selon
le [guide de test](../crin-serein-doc/guides/tester-authentification.md). Les emails
sont alors interceptés dans Mailpit sur <http://127.0.0.1:8026>, sans fournisseur réel.

Sur une **base neuve hors démo**, créer d'abord le premier administrateur dans
un terminal interactif à la racine du backend après les migrations.

```powershell
# La commande demande une adresse maîtrisée et un mot de passe à saisir deux fois.
docker compose exec api python -m scripts.bootstrap_admin
```

Ouvrir <http://127.0.0.1:5174/connexion> avec ce compte. Dans **Administration → CGU**,
créer une version, la relire puis la publier. Un brouillon garde les inscriptions
fermées. La première publication demande aussi à l'administrateur son accord explicite.

Les pages `/inscription` et `/renvoyer-verification` consultent
`GET /api/auth/registration-status` avant d'afficher les champs. En cas d'indisponibilité,
**Réessayer** relit l'état sans envoyer de message. La connexion et la récupération
du mot de passe restent accessibles. Les liens de confirmation déjà reçus permettent
de relire les CGU sans perdre le jeton du lien.

L'email doit être vérifié avant connexion ; le lien demande une confirmation explicite.
Les mots de passe et secrets de session ne sont pas persistés dans le stockage du navigateur.
Le changement d'email conserve l'adresse actuelle jusqu'aux deux confirmations,
avec des liens valables 30 minutes. Les changements réussis conservent ce navigateur
et ferment les autres sessions, sans prolonger la durée absolue de connexion.

Les valeurs par défaut fonctionnent sans `.env`. Pour les adapter, copier `.env.example`
en `.env` et ajuster le préfixe `VITE_API_BASE_URL` ou `API_PROXY_TARGET`.
L'API web doit rester sur l'origine de l'application ; une URL d'une autre origine est refusée.
Les variables `VITE_*` sont publiques et intégrées au JavaScript envoyé au navigateur :
ne jamais y placer de secret. Le relais Vite est un outil de développement ; le routage
HTTPS de production reste à configurer avec l'hébergement.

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

### Contrôle Gitleaks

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

## Administration des comptes

La [partie administration](../crin-serein-doc/administration.md) est validée le 16 octobre 2026
sous `/admin`, avec une entrée de navigation réservée au rôle `admin` et une
liste paginée des comptes avec filtre de rôle et recherche par pseudo ou email.
Les comptes ordinaires ont le rôle `user` et ne
chargent pas cette liste. Le serveur contrôle indépendamment chaque accès ;
un changement de rôle retire aussi les données administratives du cache.

L'extension suivante ajoute **Modifier** sur chaque ligne, avec rôle et case
**Compte actif** dans un dialogue. Une réussite confirmée recharge les listes ;
une erreur conserve la saisie. La session est relue après une modification de soi.
Cette extension est validée par l'utilisateur le 16 octobre 2026.

## Export et suppression du compte

**Mon compte → Exporter mes données** propose une archive ZIP JSON/CSV après
saisie du mot de passe actuel. **Supprimer mon compte** présente le récapitulatif
et exige une case explicite avant fermeture immédiate des accès. L'effacement
intervient après sept jours, avec rappel 24 heures avant et report exceptionnel
après une panne email. L'annulation par mail est traitée par le support depuis
l'administration ; les anciennes sessions restent fermées après réactivation.

Ces pages restent accessibles sans nouvel accord CGU et retirent les caches
privés après confirmation serveur. Le contact provient du backend. Voir les
[règles et contrats](../crin-serein-doc/suppression-export.md) et le
[guide de vérification](../crin-serein-doc/guides/tester-suppression-export.md).

## Contrôles du frontend

```powershell
# Vérifier le style, le formatage, les scénarios réseau et le build TypeScript/Vite.
pnpm validate

# Prévisualiser le build local sur un port distinct de celui d'AionFit.
pnpm preview
```

Le build produit `dist/`. La prévisualisation locale utilise <http://127.0.0.1:4174>.
Les [tests des exclusions](tests/file-exclusions.test.ts) vérifient Git et
le refus d'une sauvegarde dans `public/` avec des données fictives. Pour contrôler
aussi le contexte Docker, définir `CRIN_TEST_DOCKERIGNORE=1` et exécuter
`pnpm exec vitest run tests/file-exclusions.test.ts`. Cette vérification utilise
une image vide et un répertoire temporaire, sans démarrer de service.

Les fichiers du socle sont commentés en français. Pour le manifeste JSON strict,
`description` et `_comment` expliquent son rôle sans introduire de syntaxe invalide.
Le verrou est généré par pnpm, avec son explication française après le premier marqueur YAML.

Le guide détaillé se trouve dans `crin-serein-doc/guides/developper-le-frontend.md`.

## Vérifications automatiques

Le relais Caddy et l'API appliquent un plafond HTTP commun de **8 Mio**, compatible
avec les photos de 5 Mio encodées en JSON. Un refus **413**, même renvoyé en texte
par le proxy, affiche un message contrôlé. Une conversion de photo déjà occupée
retourne **503** avec un délai de reprise ; les formulaires conservent leur saisie.
Une vérification ou un hachage de mot de passe déjà occupé reçoit également un
message de reprise contrôlé, sans fermer la session ni perdre le formulaire.
L'API borne aussi le cumul des corps en mémoire à 32 Mio et leur réception à
30 secondes. Caddy limite la lecture des en-têtes à 10 secondes et celle du corps
à 30 secondes. Les refus **503** `request_processing_busy` et `account_busy`
permettent de réessayer sans annoncer une expiration de session ; **408** explique
un envoi trop lent, même si le relais répond en texte. Un export lent n'occupe
plus la capacité de vérification des mots de passe pour les autres comptes.

Les exports ZIP ont un délai navigateur dédié de 90 secondes couvrant préparation
et lecture du fichier ; les échanges JSON conservent leurs 10 secondes. Le web
distingue un export occupé, une préparation trop lente et un volume trop important,
sans afficher de message brut du serveur ni rejouer la demande automatiquement.

Le [workflow frontend](.github/workflows/ci.yml) lance deux contrôles indépendants
à chaque push et pull request. [Gitleaks](#contrôle-gitleaks) recherche les secrets
dans l'historique Git. Le second contrôle lit la contrainte Node.js et la version
de pnpm `12.15.0` depuis `package.json`, restaure le cache du verrou puis exécute
`pnpm install --frozen-lockfile` et `pnpm validate`.
Les tests simulent l'API et ne nécessitent aucun secret ni backend en fonctionnement.
Le scénario d'ajout puis de déplacement d'un rappel dans le calendrier couvre les
réponses immédiates et différées. Après l'enregistrement, il attend le retrait du
filtre de type des rappels et le chargement du calendrier avant de sélectionner
une journée, puis ouvre la modification depuis le résumé de la journée complète.
Les permissions du jeton se limitent à la lecture des sources ; le workflow ne publie rien.

Le [guide commun](https://github.com/Etoiline/crin-serein-doc/blob/dev/guides/verifications-github-actions.md)
décrit les contrôles, leur reproduction locale et les vérifications à confirmer sur GitHub.

## Lire le code commenté

Les en-têtes expliquent le rôle de chaque composant, adaptateur HTTP, hook de requête
et feuille de style. La JSDoc des exports décrit les contrats et les préconditions,
notamment les différences entre état de formulaire, réponse validée et écriture
confirmée. Les commentaires des caches précisent les clés privées et les protections
contre les réponses reçues après changement de compte ou navigation.

Les fichiers TypeScript et workspace utilisent les commentaires JSONC permis par leur
lecteur. `package.json` reste en JSON strict avec ses champs documentaires ; les données
du verrou pnpm restent générées, avec leurs explications après le marqueur initial `---`.
Les tests distinguent la simulation du transport HTTP des composants et caches réellement
exercés ; la simulation des dialogues dans jsdom ne remplace pas un navigateur natif.

## Dépôts associés

- [API FastAPI](https://github.com/Etoiline/crin-serein-back)
- [Application mobile](https://github.com/Etoiline/crin-serein-mobile)
- [Documentation commune](https://github.com/Etoiline/crin-serein-doc)

Les développements se font sur `dev`. La branche `main` sert de référence stable.
