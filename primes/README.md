# EJEM Primes

Appli des primes et malus du personnel, hors Odoo : journal des primes et des malus, fiche du mois, vue croisée, historique, prêts aux salariés, rapports PDF.

- Page : `index.html`, `app.js`, `style.css` (GitHub Pages, aucune bibliothèque externe).
- Serveur : `apps-script/` (Google Apps Script sur le compte personnel du dirigeant, registre Google Sheet privé).
- Odoo 19 est lu en **lecture seule** (salariés, congés, commissions) : voir `apps-script/Odoo.gs`.
- Deux profils protégés par code : Direction (tout) et Saisie (jours seulement, jamais de montant).
- Installation : [docs/INSTALLATION.md](docs/INSTALLATION.md). Tests : `npm test` à la racine du dépôt.

Aucune donnée réelle dans ce dépôt public : ni nom, ni montant, ni code, ni clé.
