# EJEM Carburant : installation (8 étapes, environ 25 minutes)

Tout se fait avec le compte **contact@ejem.tn**, dans Chrome ou Edge.
Les clés d'IA ne se collent jamais dans une conversation : seulement dans Apps Script (étape 4).

## 1/8 · Créer le projet Apps Script (5 min)
Pourquoi : c'est le serveur gratuit qui reçoit les pleins, range les photos et envoie les e-mails.

1. Ouvre https://script.google.com › **Nouveau projet**. Renomme-le **EJEM Carburant**.
2. **Paramètres du projet** (roue dentée) › coche **Afficher le fichier manifeste "appsscript.json" dans l'éditeur**.
3. Dans **Éditeur**, crée ou remplace ces fichiers en collant leur contenu :
   - `appsscript.json` ← [apps-script/appsscript.json](../apps-script/appsscript.json)
   - `Code.gs` ← [apps-script/Code.gs](../apps-script/Code.gs)
   - `Logique.gs` (bouton **+** › Script, nom `Logique`) ← [apps-script/Logique.gs](../apps-script/Logique.gs)
   - `Gestion.gs` (bouton **+** › Script, nom `Gestion` : Google refuse un .gs et un .html de même nom) ← [apps-script/Admin.gs](../apps-script/Admin.gs)
   - `Admin.html` (bouton **+** › HTML, nom `Admin`) ← [apps-script/Admin.html](../apps-script/Admin.html)
   - `Push.gs` (bouton **+** › Script, nom `Push`) ← [apps-script/Push.gs](../apps-script/Push.gs)
   - `Personnel.gs` (bouton **+** › Script, nom `Personnel`) ← [apps-script/Personnel.gs](../apps-script/Personnel.gs)
   - `Kilometrage.gs` (bouton **+** › Script, nom `Kilometrage`) ← [apps-script/Kilometrage.gs](../apps-script/Kilometrage.gs)
   - `Donnees.gs` (bouton **+** › Script, nom `Donnees`) ← fichier privé fourni dans le fil du projet (pas sur GitHub)
4. **Enregistrer** (icône disquette).

## 2/8 · Créer le registre (2 min)
Pourquoi : le registre Google Sheet remplace l'Excel « Journal de bord LOGISTIQUE ».

1. En haut, choisis la fonction **installer** › **Exécuter** › accepte les autorisations (compte contact@ejem.tn).
2. Le **Journal d'exécution** affiche l'adresse du registre « EJEM Carburant – Registre » : garde-la.

## 3/8 · Charger les véhicules et les chauffeurs (3 min)
1. Dans `Donnees.gs`, remplis l'**e-mail** de chaque chauffeur (obligatoire, il reçoit la copie de ses pleins).
2. Exécute **chargerDonneesDepart**, puis **pinsDeDepart**.
3. Le journal affiche une fois le PIN de chaque chauffeur : note-les pour les leur donner de vive voix.
4. Dans le registre, onglet **Vehicules**, complète si tu les as : `doc_visite`, `doc_assurance`, `doc_vignette` (dates AAAA-MM-JJ), `vid_compteur` et `vid_date` (dernière vidange), `reservoir`.

## 4/8 · Clé de lecture automatique (3 min)
Pourquoi : l'IA lit le ticket et le compteur à la place du chauffeur. Gemini (Google AI Studio) a une offre gratuite.

1. Ouvre https://aistudio.google.com/apikey › **Create API key** › copie la clé.
2. Apps Script › **Paramètres du projet** › **Propriétés du script** › **Ajouter une propriété** : nom `GEMINI_KEY`, valeur = la clé › **Enregistrer**.
3. Facultatif, en secours : propriété `MISTRAL_KEY` avec ta clé Mistral.
4. Recommandé : propriété `CLAUDE_API_KEY` avec une clé de https://platform.claude.com. Claude lit alors en premier, puis Mistral, puis Gemini. Pour l'arrêter, supprime cette propriété : rien d'autre à changer.

Sans clé, l'appli marche quand même : le chauffeur tape les chiffres.

## 5/8 · Mettre le serveur en ligne (2 min)
1. **Déployer** › **Nouveau déploiement** › type **Application Web**.
2. **Exécuter en tant que** : Moi (contact@ejem.tn). **Qui a accès** : Tout le monde.
3. **Déployer** › copie l'**URL de l'application Web** (elle finit par `/exec`) et envoie-la dans le fil : je la mets dans la page chauffeur.

Si « Tout le monde » n'apparaît pas, l'administration Google Workspace d'ejem.tn le bloque : dis-le moi.

À chaque nouvelle version du code : **Déployer** › **Gérer les déploiements** › crayon › Version : **Nouvelle version** › **Déployer**, pour chacun des 2 déploiements (les URL ne changent pas).

## 6/8 · Ouvrir l'administration (2 min)
Pourquoi : les écrans Véhicules, Chauffeurs, Pleins à vérifier, Tableau de bord et Recharges, réservés aux comptes ejem.tn.

1. **Déployer** › **Nouveau déploiement** › **Application Web**, description « Admin ».
2. **Exécuter en tant que** : Moi. **Qui a accès** : **Toute personne de ejem.tn** › **Déployer**.
3. Ouvre l'URL : c'est l'admin. Ajoute ce lien dans le menu d'EJEM TooLs, ou installe-la sur le PC : Chrome/Edge › ⋮ › **Caster, enregistrer et partager** › **Installer la page en tant qu'application**.
4. Onglet **Paramètres** : nom et e-mail de la commerciale Total (pour l'ordre de recharge).

L'admin vérifie elle-même le compte : même par l'URL publique des chauffeurs, un compte hors ejem.tn ne voit rien.

**Odoo** : chaque dimanche vers 7 h, le kilométrage validé part dans l'odomètre du véhicule (Parc automobile), par le relais de la trésorerie. Rien d'autre n'est envoyé, et Odoo ne modifie jamais l'appli. Le champ « Id Odoo » de la fiche véhicule est obligatoire pour les véhicules en km. Le chariot est exclu.

Mise en service du kilométrage :
1. Projet « EJEM Trésorerie – relais » : `Code.gs` et `Kilometrage.gs` déployés, puis exécuter `relierKilometrage`.
2. Dans les 15 minutes, ici : exécuter `lierKilometrage`. Le secret passe tout seul, il n'y a rien à copier.
3. Admin › **Paramètres** : e-mail d'alerte, et mode **Essai**. Admin › **Tableau de bord** › **Synchroniser avec Odoo (essai)** : rien n'est écrit dans Odoo.
4. Après accord : exécuter `autoriserEcritureKilometrage` dans le projet Trésorerie, passer le mode à **Envoi**, puis **Envoyer ce km** pour chaque véhicule.

Le bouton **Synchroniser avec Odoo** (admin › Tableau de bord) lance le même envoi à tout moment, sans attendre dimanche.

Pour tout couper : Paramètres › mode **Arrêt**.

**Documents** : le chauffeur envoie depuis l'onglet Documents la visite technique, l'assurance et la vignette de son véhicule (assurance seule pour le chariot) et son permis. Ils arrivent dans l'onglet « À vérifier » de l'admin. L'onglet Documents du registre est créé tout seul au premier envoi.

## 7/8 · Activer la page chauffeur (1 min)
1. Sur GitHub, dépôt **EJEMcarburant** › **Settings** › **Pages**.
2. **Source** : Deploy from a branch · **Branch** : `main` / `(root)` › **Save**.
3. Après 1 à 2 minutes, la page est en ligne : https://faresmaazoun-ejem.github.io/EJEMcarburant/

## 8/8 · Donner l'appli aux chauffeurs (5 min)
1. Propriétés du script : `STOCK_SHEET_ID` (identifiant de la feuille « EJEM Inventaire – données ») et `STOCK_TEL` (le lien d'activation d'EJEM Stock, entier : admin Stock › Magasin Lac › Zones et accès › Copier). Puis admin › Chauffeurs › « Reprendre d'Odoo » : les CIN (empreintes) et les photos arrivent. Envoie ensuite le lien de la page.
2. Sur son téléphone : ouvrir le lien dans Chrome › menu ⋮ › **Ajouter à l'écran d'accueil** (iPhone : Safari › Partager › **Sur l'écran d'accueil**).
3. Il touche son visage puis tape son numéro de CIN ; le téléphone reste connecté 30 jours. Les prénoms et les photos sont visibles par toute personne qui a l'adresse (choix de Fares).

## Ce qui tourne tout seul
- Chaque opération envoie un e-mail à vehicule@ejem.tn avec copie au chauffeur et la photo du ticket ou de la facture.
- Chaque matin à 7 h : un e-mail si une vidange approche ou est dépassée, ou si une visite, une assurance ou une vignette arrive à J-30, J-7 ou est échue (un seul e-mail par seuil).
- Un mois se verrouille le 2 du mois suivant, ou dès que tu cliques « Clôturer et recharger » : plus aucun ticket de ce mois ne peut être envoyé.

## Messages du bureau en notification (OneSignal, gratuit, 10 min)
Pourquoi : dans l'admin, onglet **Messages**, tu écris un texte et il arrive en notification sur le téléphone de tous les chauffeurs. Les rappels « document à renouveler » et « réparation en retard » partent aussi en notification.

1. Crée un compte gratuit sur https://onesignal.com avec **contact@ejem.tn**.
2. **New App/Website** › nom **EJEM Carburant** › plateforme **Web**.
3. Type d'intégration : **Custom Code**. Site URL : `https://faresmaazoun-ejem.github.io` (sans rien après). Icône : le logo EJEM. Enregistre.
4. **Settings › Keys & IDs** : copie l'**App ID** et crée une **App API Key** (Add Key).
5. Apps Script › **Paramètres du projet** › **Propriétés du script** : ajoute `ONESIGNAL_APP_ID` (l'App ID) et `ONESIGNAL_KEY` (l'App API Key). Ne les colle jamais dans une conversation.
6. Nouvelle version sur les 2 déploiements.
7. Chaque chauffeur ouvre l'appli et ouvre la page **Notifications** (menu du bas) et appuie sur **Activer** (le bandeau n'est que là). Sur iPhone, il faut d'abord **Partager › Sur l'écran d'accueil** puis ouvrir l'appli depuis l'icône (iOS 16.4 ou plus).

Le fichier `push/onesignal/OneSignalSDKWorker.js` de ce dépôt est le service de notifications : il est séparé de `sw.js` (appli hors ligne).

### Page Notifications et nouvelles versions (v4.10)
- Chaque chauffeur a une entrée **Notifications** dans le menu du bas, avec une pastille rouge pour les non lus. Elle garde 3 mois de messages du bureau, de nouvelles versions et de ses propres rappels, **même s'il n'a pas activé les notifications**.
- À chaque mise en ligne, mettre à jour `VERSION_APPLI` et `VERSION_NOTES` en haut de `Push.gs` (2-3 lignes simples, 300 caractères au plus). L'admin retrouve ce texte dans l'onglet **Messages**, le corrige si besoin et appuie sur **Annoncer à tous**. Rien ne part tout seul ; une version ne s'annonce qu'une fois.
- Si OneSignal échoue ou si personne n'a activé, le message est quand même gardé dans la page Notifications ; l'admin voit « dans la page seulement ».

### Copies de secours et pannes (v4.17)

- Chaque matin à 7 h, le registre est copié dans le dossier Drive « EJEM Carburant – Copies (privé) » : 14 jours, et la première copie de chaque mois 12 mois. Pour revenir en arrière : ouvrir la copie du jour voulu, et recopier l'onglet abîmé dans le registre.
- Une panne (Google, programme, e-mail refusé) est écrite dans l'onglet Journal et envoyée à l'adresse des notifications, une fois par heure au plus.
- Ajouter un site extérieur (image, script) à la page du chauffeur demande de l'ajouter aussi à la ligne `Content-Security-Policy` d'`index.html`.
