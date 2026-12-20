# EJEM Carburant

Suivi gratuit du carburant de la flotte EJEM : les chauffeurs photographient le ticket Total et le compteur, l'IA lit les chiffres, les anomalies remontent à l'administrateur.

- **Page chauffeur** (ce dépôt, GitHub Pages) : `index.html`, `app.js`, `style.css`. Appli installable sur le téléphone.
- **Serveur** (`apps-script/`) : Google Apps Script sur le compte contact@ejem.tn, registre Google Sheet, photos dans Google Drive, e-mails à vehicule@ejem.tn, notifications aux chauffeurs via OneSignal (gratuit).
- **Installation** : [docs/INSTALLATION.md](docs/INSTALLATION.md).
- **Tests** : `npm test` (règles de calcul, serveur avec Google simulé, parcours chauffeur dans Chromium).

Aucune donnée de l'entreprise n'est dans ce dépôt public : véhicules, chauffeurs, cartes et photos restent dans le registre et le Drive d'ejem.tn.
