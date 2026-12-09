# EJEM Primes : installation (8 étapes, environ 30 minutes)

Tout se fait avec **votre compte Google personnel**, dans Chrome ou Edge.
**Jamais avec contact@ejem.tn** : ce compte est partagé, le registre et la clé Odoo ne doivent pas y être visibles.

Règles de sécurité :
- La clé API Odoo et les codes ne se collent **jamais** dans une conversation ni dans GitHub : seulement dans les Propriétés du script (étapes 3 et 4).
- Odoo est lu en **lecture seule** : le code refuse toute méthode d'écriture, même si la clé en aurait le droit.

## 1/8 · Créer le projet Apps Script (5 min)
Pourquoi : c'est le serveur gratuit qui garde le registre, vérifie les codes et fabrique les PDF.

1. Ouvrez https://script.google.com (compte personnel) › **Nouveau projet**. Renommez-le **EJEM Primes**.
2. **Paramètres du projet** (roue dentée) › cochez **Afficher le fichier manifeste "appsscript.json" dans l'éditeur**.
3. Dans **Éditeur**, créez ou remplacez ces fichiers en collant leur contenu (bouton **+** › Script pour chaque `.gs`) :
   - `appsscript.json` ← [apps-script/appsscript.json](../apps-script/appsscript.json)
   - `Code.gs` ← [apps-script/Code.gs](../apps-script/Code.gs)
   - `Logique.gs` ← [apps-script/Logique.gs](../apps-script/Logique.gs)
   - `Odoo.gs` ← [apps-script/Odoo.gs](../apps-script/Odoo.gs)
   - `Metier.gs` ← [apps-script/Metier.gs](../apps-script/Metier.gs)
   - `Pdf.gs` ← [apps-script/Pdf.gs](../apps-script/Pdf.gs)
   - `Logo.gs` ← [apps-script/Logo.gs](../apps-script/Logo.gs)
4. **Enregistrer** (icône disquette).

## 2/8 · Créer le registre (2 min)
1. En haut, choisissez la fonction **installer** › **Exécuter** › acceptez les autorisations (votre compte).
2. Le **Journal d'exécution** affiche l'adresse du registre « EJEM Primes – Registre (privé) » : gardez-la, ne la partagez pas.
   Un dossier Drive « EJEM Primes – Justificatifs » est créé aussi.

## 3/8 · Choisir les deux codes (2 min)
1. **Paramètres du projet** › **Propriétés du script** › **Ajouter une propriété** :
   - `NOUVEAU_CODE_DIRECTION` = votre code (6 à 12 chiffres)
   - `NOUVEAU_CODE_SAISIE` = le code du profil Saisie (6 à 12 chiffres, différent du vôtre)
2. **Enregistrer**, puis revenez dans l'Éditeur, choisissez la fonction **appliquerCodes** › **Exécuter**.
3. Les codes sont enregistrés chiffrés et les deux propriétés en clair sont **effacées** automatiquement.

Ensuite, les codes se changent dans l'appli : **Paramètres › Codes**.

## 4/8 · Brancher Odoo en lecture seule (5 min)
1. Dans Odoo : votre avatar › **Mon profil** › onglet **Sécurité du compte** › **Nouvelle clé API**.
   Nom : **Appli primes**. Durée : la plus longue proposée (notez la date de fin pour la renouveler). Copiez la clé : Odoo ne la montre qu'une fois.
2. Apps Script › **Propriétés du script** › ajoutez :
   - `ODOO_URL` = l'adresse de votre Odoo (ex. `https://votre-societe.odoo.com`, sans rien après)
   - `ODOO_DB` = le nom de la base Odoo.sh (visible dans Odoo.sh, onglet de la branche de production)
   - `ODOO_CLE` = la clé copiée
3. **Enregistrer**. La clé n'apparaît nulle part ailleurs.

## 5/8 · Mettre le serveur en ligne (2 min)
1. **Déployer** › **Nouveau déploiement** › type **Application Web**.
2. **Exécuter en tant que** : Moi. **Qui a accès** : Tout le monde.
3. **Déployer** › copiez l'**URL de l'application Web** (elle finit par `/exec`) et envoyez-la dans le fil : je la mets dans `primes/config.js`.
   Cette adresse seule ne donne accès à rien : le code est exigé à chaque connexion, et 5 codes faux bloquent l'accès 15 minutes.

À chaque nouvelle version du code : collez les fichiers modifiés, puis **Déployer** › **Gérer les déploiements** › crayon › Version : **Nouvelle version** › **Déployer** (l'URL ne change pas).

## 6/8 · Ouvrir l'appli et importer les salariés (5 min)
1. Ouvrez https://faresmaazoun-ejem.github.io/ejemcarburant/primes/ et entrez **votre** code.
2. **Paramètres › Odoo › Tester la connexion** : le nombre de salariés lus s'affiche.
3. **Paramètres › Salariés › Importer depuis Odoo** : vérifiez l'aperçu, puis **Confirmer l'import**.
4. Vérifiez les exclusions du récap (par défaut, les employés n° 1 et 15 d'Odoo sont exclus) : bouton **exclure / réintégrer** sur chaque ligne.
5. Dans le registre Google Sheet, onglet **Parametres**, vérifiez si besoin :
   `departement_depot` (n° du département Dépôt dans Odoo, pour « Toute l'équipe dépôt »), `type_conges` (n° du type « Congés payés »).

## 7/8 · Reprendre les primes déjà saisies dans Odoo (facultatif, 3 min)
**Paramètres › Odoo › Aperçu de la reprise** puis **Confirmer la reprise**.
Les fiches et les mois d'Odoo Studio sont copiés une seule fois ; relancer ne crée pas de doublon, et un mois déjà créé dans l'appli n'est jamais écrasé.

## 8/8 · Essai du profil Saisie (5 min)
1. Sur le téléphone ou le PC de la personne qui saisit, ouvrez la même adresse et entrez le code **Saisie**.
2. Ce profil voit : Journal, Mois (jours, évaluations, congés), Vue croisée, Historique. **Aucun montant, aucune commission, aucun prêt** : le serveur ne les envoie pas.
3. Sur iPhone : Partager › **Sur l'écran d'accueil** ; sur Android : menu › **Ajouter à l'écran d'accueil**.

Le code est redemandé après 30 minutes sans activité.

## Ensuite
Quand l'appli a servi un mois complet sans souci, on retire les personnalisations Odoo listées au cahier des charges (§12, fiche F2 du registre des modifications Odoo).
