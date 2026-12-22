# Utiliser le carnet

[Retour au README](../README.md) · [Installation et diagnostic](developpement.md#diagnostic-local)

La première connexion ouvre **Mes chevaux**. Les exemples ci-dessous utilisent les
données fictives de démonstration. Un nouveau compte ordinaire démarre avec un carnet
vide. L’application a besoin de l’API pour consulter et enregistrer les données.

## Compte et accès

[La page d’accueil](../src/features/welcome) présente la fiche fictive de Belle sans
lire de carnet personnel. Les visiteurs peuvent créer un compte lorsque les CGU
sont publiées et le transport email activé. Pour terminer l’inscription, ouvrir
le lien reçu, choisir un mot de passe et accepter le texte affiché.

Les pages `/inscription` et `/renvoyer-verification` consultent
`GET /api/auth/registration-status` avant d'afficher les champs. En cas d'indisponibilité,
**Réessayer** relit l'état sans envoyer de message. La connexion et la récupération
du mot de passe restent accessibles. Les liens de confirmation déjà reçus permettent
de relire les CGU sans perdre le jeton du lien.

Dans **Mon compte**, le changement d’email demande le mot de passe actuel et
la confirmation des deux adresses dans les 30 minutes. Après le changement
du mot de passe ou de l’adresse, la session de ce navigateur est renouvelée
sans prolonger son échéance absolue. Les autres sessions se ferment.

## Mes chevaux

![Le carnet fictif contient les fiches d’Aurore, de Nimbus et de Praline](images/chevaux.png)

Rechercher un nom, une race ou un mot des notes et combiner cette recherche avec
le filtre de sexe. L’âge est approximatif lorsque seule l’année de naissance est
connue. Ouvrir une carte pour accéder aux onglets **Informations**, **Soins** et
**Rappels**. Depuis **Informations**, choisir **Modifier la fiche**.

La pagination charge 25 fiches et affiche les commandes
**Précédent / Suivant**, la page et le total filtré. Recherche et sexe sont appliqués
côté serveur. La saisie attend une pause de 300 ms et masque l'ancien résultat.
`q`, `sexe` et `page` conservent la consultation au retour d'une fiche ou d'une
modification. Changer les filtres revient à la première page. Supprimer la seule
fiche d'une dernière page rejoint la précédente. Les sélecteurs de soins, rappels
et dépenses gardent tous les chevaux via `/horses/options`, avec seulement leurs
identifiants et noms.

### Photos

Une fiche accepte une photo JPEG, PNG ou WebP de 5 Mio maximum et 20 millions de
pixels au plus. On peut en vérifier l’aperçu, la remplacer ou la retirer. Sans photo,
un des quatre portraits SVG locaux est utilisé selon le sexe indiqué.
Le navigateur peut différer le chargement des cartes éloignées de la zone
visible. La fiche et le formulaire demandent leur portrait dès l'affichage.
Le décodage reste asynchrone et l'application ne met pas les photos en cache.
L’API contrôle l’accès à l’image. La photo est enregistrée avec les champs de la fiche.

### Modifications dans deux onglets

Le formulaire de modification garde la révision chargée avec le brouillon.
Si une autre sauvegarde a déjà changé la fiche, le formulaire affiche le conflit
et garde les champs saisis et l'image choisie. **Recharger et remplacer ma saisie**
repart des données actuelles après une relecture réussie.

Le bouton **Supprimer le cheval** ouvre une confirmation nommée avec **Annuler** au focus.
Le dialogue garde le nom et la révision de la fiche tels qu'ils étaient à
l'ouverture, même si le cache est actualisé. Le `DELETE` envoie cette révision
dans `X-Revision` avec le jeton CSRF, sans corps. Si la fiche a changé,
**Recharger la fiche** remplace l'action de suppression. Une fois la lecture
réussie, il faut rouvrir le dialogue et confirmer la nouvelle version.
Seul un `204` ramène au carnet avec une notification. La confirmation précise
que la photo, les rappels individuels et les soins
sont supprimés avec le cheval.

L'ajout d'un soin ou d'un rappel individuel renouvelle la révision du cheval.
Le web actualise la fiche et marque les listes de chevaux à relire. Une
confirmation de suppression ou un formulaire de modification déjà ouvert
conserve sa révision initiale. En cas de conflit, vérifier aussi les onglets
**Soins** et **Rappels** avant de confirmer de nouveau.

Si le cheval a disparu pendant l'ajout, le formulaire conserve le brouillon
et bloque l'envoi vers ce cheval. Quand le sélecteur est disponible, choisir
une autre fiche puis enregistrer reste une décision explicite du responsable.

## Soins

La page privée **Soins**, accessible depuis la navigation principale, propose
l'ajout, l'historique trié de tous les chevaux, deux filtres combinables et une
fiche détaillée pour consulter, modifier ou supprimer chaque soin. **Tous les chevaux**
et **Tous les types** sont affichés par défaut. Chaque soin nomme son cheval.
Le choix du cheval ouvre `/soins/{horseId}` et le type figure dans `?type={typeId}`.

**Rechercher un soin** filtre côté API les notes, le produit et le professionnel,
sans distinction de casse ou d'accents. Chaque mot doit apparaître dans un des
trois champs. La recherche se combine avec le cheval et le type. La saisie
attend une pause de 300 ms avant la lecture, et `q` conserve le texte dans l'adresse.
La croix efface seulement la recherche. La réinitialisation efface aussi le type
et le cheval dans la vue générale. Dans l'onglet, le cheval reste fixe.
Les deux listes chargent 25 soins par page avec **Précédent**, **Suivant** et le
total filtré. `page` conserve la page au retour d'un détail. Changer un filtre
ou ajouter un soin revient à la première. Une dernière page devenue vide après
suppression rejoint automatiquement la précédente.

Dans la fiche du cheval, **Ajouter un soin** fixe le cheval du formulaire.
`?onglet=soins&type={typeId}` rouvre le panneau filtré. Changer d’onglet conserve
un brouillon en cours. Depuis la page générale, choisir le cheval pour chaque ajout.
Le catalogue vient du serveur, la fin de cure est facultative et le prix accepte
le point ou la virgule comme séparateur décimal.

Chaque ligne est un lien vers `/soins/{horseId}/{careId}`, utilisable au clavier.
Le libellé accompagne la couleur du type. Sur un petit écran, les informations
se répartissent sur deux colonnes. La fiche du soin permet de consulter les notes,
le professionnel, le produit et la fin de cure. Après suppression, la navigation
retrouve les filtres ou l’onglet de départ.

Le formulaire d’édition du soin garde la révision du soin à son ouverture. En
cas de modification concurrente, **Recharger et remplacer ma saisie** recharge
la version enregistrée avant une nouvelle sauvegarde.
La confirmation de suppression garde ensemble le type, la date et la révision
du soin. En cas de conflit, **Recharger le soin** permet de vérifier les valeurs
actuelles. Une panne de lecture laisse le dialogue ouvert, sans répéter la suppression.

## Dépenses

![Exemple fictif de graphique annuel avec un total mensuel et un soin sans prix](images/depenses.png)

La page `/depenses` présente les douze mois et le total de l’année. Les filtres
`cheval`, `type` et `annee` restent dans l’adresse. Une réinitialisation revient
à l’année courante pour tous les chevaux et tous les types de soins.

La page lit les douze agrégats SQL de `/care-events/expenses`, avec les filtres
de cheval, type et année. Les totaux couvrent tous les soins concernés, quelle
que soit la page d'historique affichée, sans télécharger l'historique complet.
Le cache est actualisé après les écritures confirmées. Les montants restent
des centimes entiers exacts.
Le prix d'une cure est affecté au mois de début. Un prix absent est exclu et signalé.
Un montant de 0 € reste compté. Les montants des mois restent consultables au survol, au clavier
et dans un tableau dépliable. **Voir les soins** conserve le cheval, le type et
l'année dans la liste. Chaque mois du graphique est un lien vers ses soins,
avec les mêmes filtres et une pagination par 25. `annee` et `mois` conservent
la période au retour d'un détail et pendant la navigation. Un bandeau permet
de retirer uniquement la période. Réinitialiser les filtres retire aussi celle-ci.

## Rappels

Depuis la liste, le calendrier ou la fiche d’un cheval, cliquer sur **Ajouter un rappel**.

| Mode            | Exemple                                       | Calcul                                                                                              |
| --------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Ponctuel**    | Visite du maréchal déjà réservée              | Choisir le cheval, le type et une date.                                                             |
| **Automatique** | Contrôle dentaire un an après le dernier soin | Choisir une durée en jours, semaines, mois ou années. L’aperçu tient compte du soin le plus récent. |

Sans premier soin, le rappel automatique attend une date de référence.
**Tous les chevaux** enregistre une règle générale pour les chevaux actuels et futurs.
Dans l’onglet **Rappels** d’un cheval, **Personnaliser** crée une exception.
La désactivation de cette exception rétablit le réglage général en vigueur.
Le serveur refuse les doublons. Pour changer la durée, ouvrir le rappel existant
ou les **Réglages généraux**.

Le formulaire s’ouvre en mode **Ponctuel**. Changer de mode conserve la saisie
et seuls les champs pertinents sont envoyés. Le mode d’un rappel existant reste fixe.
**Échap**, **Fermer** et **Annuler** rendent le focus à la commande d’origine.
Pendant une écriture, le dialogue reste ouvert. Une erreur laisse la saisie disponible.

### Liste et calendrier

La liste regroupe les rappels ponctuels et automatiques par échéance. Elle affiche
les états **En retard**, **Aujourd’hui** et **À venir**, puis les rappels sans date.
Ouvrir une ligne permet de modifier le réglage.

Les listes chargent 25 rappels par page avec un total filtré. `page` conserve la
page générale, `rappel_page` celle de l'onglet du cheval, sans modifier les filtres
des soins. Changer un filtre ou enregistrer un rappel revient à la première
page. Une dernière page vidée par désactivation rejoint la précédente.
Le calendrier lit le résumé du mois demandé, avec au plus deux aperçus et le
compteur complet de chaque journée. Pour un ou deux rappels, le détail utilise
directement les lignes du résumé. À partir de trois, la liste du jour se charge
par pages de 25. Le panneau sans date attend son ouverture pour demander sa
première page. Les écritures rechargent les pages et les compteurs depuis le serveur.

Le sélecteur **Liste / Calendrier** conserve les filtres. En vue mensuelle,
**Aujourd’hui** ramène au mois courant. Le mois et la vue figurent dans l’adresse.
Sélectionner un jour donne tous ses rappels dans la même liste commune.
Le lien **+ X autres** ouvre aussi la liste entière de la journée dans une modale,
avec les filtres actifs et les mêmes lignes cliquables. **Fermer** ou **Échap**
la referment et rendent le focus au lien. Sur mobile, ce lien est abrégé **+ X**.
Le défilement de la page est bloqué pendant l'ouverture. La liste de la modale
reste défilable et la fermeture retrouve la position du calendrier.

### Conflit de modification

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

## Administration

Le rôle `admin` donne accès à `/admin`. La liste paginée combine recherche par
pseudo ou email et filtre par rôle. **Modifier** permet de changer le rôle et
l’état actif d’un compte. L’API vérifie à nouveau les droits. Si l’administrateur
modifie son propre compte, l’application relit sa session et retire les données
administratives du cache si nécessaire.

**Administration → CGU** permet de rédiger un brouillon et de publier une version.
Si la version publiée exige un nouvel accord, la demande précède l’accès au carnet.
Les textes restent accessibles depuis le pied de page et l’historique des accords
depuis **Mon compte**.

## Export et suppression du compte

**Mon compte → Exporter mes données** propose une archive ZIP JSON/CSV après
saisie du mot de passe actuel. **Supprimer mon compte** présente le récapitulatif
et exige une case explicite avant fermeture immédiate des accès. L'effacement
intervient après sept jours, avec rappel 24 heures avant et report exceptionnel
après une panne email. L'annulation par mail est traitée par le support depuis
l'administration. Les anciennes sessions restent fermées après réactivation.

Ces pages restent accessibles sans nouvel accord sur les CGU. La fermeture des
accès retire les données privées du cache. Le contact du support vient de l’API.
