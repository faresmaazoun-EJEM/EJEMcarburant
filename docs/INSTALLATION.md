# EJEM Carburant : installation (7 étapes, environ 20 minutes)

Tout se fait avec le compte **contact@ejem.tn**, dans Chrome ou Edge.
Les clés d'IA ne se collent jamais dans une conversation : seulement dans Apps Script (étape 4).

## 1/7 · Créer le projet Apps Script (5 min)
Pourquoi : c'est le serveur gratuit qui reçoit les pleins, range les photos et envoie les e-mails.

1. Ouvre https://script.google.com › **Nouveau projet**. Renomme-le **EJEM Carburant**.
2. **Paramètres du projet** (roue dentée) › coche **Afficher le fichier manifeste "appsscript.json" dans l'éditeur**.
3. Dans **Éditeur**, crée ou remplace ces fichiers en collant leur contenu :
   - `appsscript.json` ← [apps-script/appsscript.json](../apps-script/appsscript.json)
   - `Code.gs` ← [apps-script/Code.gs](../apps-script/Code.gs)
   - `Logique.gs` (bouton **+** › Script, nom `Logique`) ← [apps-script/Logique.gs](../apps-script/Logique.gs)
   - `Donnees.gs` (bouton **+** › Script, nom `Donnees`) ← fichier privé fourni dans le fil du projet (pas sur GitHub)
4. **Enregistrer** (icône disquette).

## 2/7 · Créer le registre (2 min)
Pourquoi : le registre Google Sheet remplace l'Excel « Journal de bord LOGISTIQUE ».

1. En haut, choisis la fonction **installer** › **Exécuter** › accepte les autorisations (compte contact@ejem.tn).
2. Le **Journal d'exécution** affiche l'adresse du registre « EJEM Carburant – Registre » : garde-la.

## 3/7 · Charger les véhicules et les chauffeurs (3 min)
1. Dans `Donnees.gs`, remplis l'**e-mail** de chaque chauffeur (obligatoire, il reçoit la copie de ses pleins).
2. Exécute **chargerDonneesDepart**, puis **pinsDeDepart**.
3. Le journal affiche une fois le PIN de chaque chauffeur : note-les pour les leur donner de vive voix.
4. Dans le registre, onglet **Vehicules**, complète si tu les as : `doc_visite`, `doc_assurance`, `doc_vignette` (dates AAAA-MM-JJ), `vid_compteur` et `vid_date` (dernière vidange), `reservoir`.

## 4/7 · Clé de lecture automatique (3 min)
Pourquoi : l'IA lit le ticket et le compteur à la place du chauffeur. Gemini (Google AI Studio) a une offre gratuite.

1. Ouvre https://aistudio.google.com/apikey › **Create API key** › copie la clé.
2. Apps Script › **Paramètres du projet** › **Propriétés du script** › **Ajouter une propriété** : nom `GEMINI_KEY`, valeur = la clé › **Enregistrer**.
3. Facultatif, en secours : propriété `MISTRAL_KEY` avec ta clé Mistral.

Sans clé, l'appli marche quand même : le chauffeur tape les chiffres.

## 5/7 · Mettre le serveur en ligne (2 min)
1. **Déployer** › **Nouveau déploiement** › type **Application Web**.
2. **Exécuter en tant que** : Moi (contact@ejem.tn). **Qui a accès** : Tout le monde.
3. **Déployer** › copie l'**URL de l'application Web** (elle finit par `/exec`) et envoie-la dans le fil : je la mets dans la page chauffeur.

Si « Tout le monde » n'apparaît pas, l'administration Google Workspace d'ejem.tn le bloque : dis-le moi.

À chaque nouvelle version du code : **Déployer** › **Gérer les déploiements** › crayon › Version : **Nouvelle version** › **Déployer** (l'URL ne change pas).

## 6/7 · Activer la page chauffeur (1 min)
1. Sur GitHub, dépôt **EJEMcarburant** › **Settings** › **Pages**.
2. **Source** : Deploy from a branch · **Branch** : `main` / `(root)` › **Save**.
3. Après 1 à 2 minutes, la page est en ligne : https://faresmaazoun-ejem.github.io/EJEMcarburant/

## 7/7 · Donner l'appli aux chauffeurs (5 min)
1. Envoie à chaque chauffeur le lien de la page, son e-mail et son PIN.
2. Sur son téléphone : ouvrir le lien dans Chrome › menu ⋮ › **Ajouter à l'écran d'accueil** (iPhone : Safari › Partager › **Sur l'écran d'accueil**).
3. Il se connecte une fois avec e-mail + PIN ; le téléphone retient l'e-mail.

## Ce qui tourne tout seul
- Chaque opération envoie un e-mail à vehicule@ejem.tn avec copie au chauffeur et la photo du ticket ou de la facture.
- Chaque matin à 7 h : un e-mail si une vidange approche ou est dépassée, ou si une visite, une assurance ou une vignette arrive à J-30, J-7 ou est échue (un seul e-mail par seuil).
- Un mois se verrouille le 2 du mois suivant : plus aucun ticket de ce mois ne peut être envoyé par les chauffeurs.
