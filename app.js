/* EJEM Carburant – page chauffeur : connexion, accueil, nouveau plein, historique, documents. */
(() => {
  const A = document.getElementById('app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (x, d = 0) => x == null || x === '' ? '–' : Number(x).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const fd = (s) => s ? s.split('-').reverse().join('/') : '';
  const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const nomMois = (m) => MOIS[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);
  const stock = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { } } };

  let jeton = stock.get('jeton'), data = null, mail = stock.get('mail') || '', pin = '', err = '';

  /** Appel au serveur Apps Script (texte brut = pas de pré-requête CORS). */
  async function api(action, q = {}) {
    if (!window.API_URL) throw new Error('Serveur non configuré : prévenir l\'administrateur');
    const r = await fetch(window.API_URL, { method: 'POST', body: JSON.stringify({ action, jeton, ...q }) });
    const j = await r.json();
    if (!j.ok) {
      if (j.erreur === 'SESSION') { jeton = null; stock.set('jeton', null); login(); throw new Error('Session expirée : reconnecte-toi'); }
      throw new Error(j.erreur);
    }
    return j;
  }
  async function attendre(texte, f) {
    const w = document.createElement('div'); w.className = 'wait'; w.textContent = texte; document.body.append(w);
    try { return await f(); } finally { w.remove(); }
  }

  /* ---------- Connexion ---------- */
  function login() {
    A.innerHTML = `<div class="login"><img src="logo.png" alt="EJEM"><b style="font-size:18px">EJEM Carburant</b>
      <input class="in" id="mail" type="email" autocomplete="username" placeholder="Ton e-mail" value="${esc(mail)}">
      <span class="mut">Puis ton code PIN</span>
      <div class="dots">${[0, 1, 2, 3, 4, 5].slice(0, Math.max(4, pin.length)).map((i) => `<span class="${i < pin.length ? 'f' : ''}"></span>`).join('')}</div>
      <div class="err">${esc(err)}</div>
      <div class="pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map((k) => `<button data-k="${k}" class="${k === 'OK' ? 'go' : ''}" aria-label="${k === '⌫' ? 'Effacer' : k === 'OK' ? 'Entrer' : k}">${k}</button>`).join('')}</div>
      <span class="mut" style="text-align:center">PIN oublié ? Demande-le à l'administrateur.</span></div>`;
    const m = document.getElementById('mail');
    m.oninput = () => { mail = m.value.trim().toLowerCase(); };
    A.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => touche(b.dataset.k));
  }
  async function touche(k) {
    err = '';
    if (k === '⌫') pin = pin.slice(0, -1);
    else if (k !== 'OK' && pin.length < 6) pin += k;
    if (k === 'OK') {
      if (!mail) err = 'Entre d\'abord ton e-mail';
      else if (pin.length < 4) err = 'Le PIN fait au moins 4 chiffres';
      else {
        try {
          data = await attendre('Connexion…', () => api('connexion', { email: mail, pin }));
          jeton = data.jeton; stock.set('jeton', jeton); stock.set('mail', mail); pin = '';
          return accueil();
        } catch (e) { err = e.message; }
        pin = '';
      }
    }
    login();
  }

  /* ---------- Cadre commun ---------- */
  function cadre(onglet, corps) {
    const v = data.vehicule;
    A.innerHTML = `<div class="top"><img src="logo.png" alt=""><div><b>Bonjour ${esc(data.chauffeur.prenom)}</b><small>${esc(v.nom)} · ${esc(v.immat)} · ${v.age < 1 ? 'moins d\'1 an' : v.age + (v.age > 1 ? ' ans' : ' an')}</small></div><button id="out">Se déconnecter</button></div>
      <div class="scr">${corps}</div>
      <nav class="tabs">${[['a', '▦', 'Accueil'], ['p', '＋', 'Nouveau plein'], ['h', '☰', 'Historique'], ['d', '▤', 'Documents' + (data.reste && data.reste.length ? ` (${data.reste.length})` : '')]].map(([k, i, t]) => `<button data-t="${k}" class="${k === onglet ? 'on' : ''}"><i>${i}</i>${t}</button>`).join('')}</nav>`;
    document.getElementById('out').onclick = () => { jeton = null; stock.set('jeton', null); data = null; login(); };
    A.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => ({ a: accueil, p: nouveau, h: historique, d: () => documents() })[b.dataset.t]());
    window.scrollTo(0, 0);
  }

  /* ---------- Accueil ---------- */
  async function accueil(recharger) {
    if (recharger || !data) {
      try { data = await attendre('Chargement…', () => api('accueil')); } catch (e) { if (jeton) { A.innerHTML = `<div class="c" style="margin:20px">${esc(e.message)}</div>`; } return; }
    }
    const v = data.vehicule, vd = data.vidange, m = data.mois, ch = v.type === 'chariot', u = ch ? 'h' : 'km';
    const photo = v.photo ? `<div class="c photo"><img src="${v.photo}" alt="${esc(v.nom)}"></div>` : '';
    const prof = profil();
    const vid = vd.etat !== 'ok' ? `<div class="alert ${vd.etat}">🔧 Vidange ${vd.reste < 0 ? 'dépassée de ' + nf(-vd.reste) : 'dans ' + nf(vd.reste)} ${u}. ${vd.etat === 'bad' ? 'À faire tout de suite.' : 'Préviens l\'administrateur.'}</div>` : '';
    const sc = m.score == null ? '' : `<div class="c"><h3>Mon score de ${nomMois(m.mois)}</h3><div class="row"><span class="big">${m.score}<small style="font-size:15px"> / 100</small></span><span class="pill ${m.score >= 80 ? 'ok' : m.score >= 60 ? 'warn' : 'bad'}">${m.score >= 80 ? 'Très bon' : m.score >= 60 ? 'À améliorer' : 'À revoir'}</span></div>${m.scorePrec != null ? `<div class="mut" style="margin-top:6px">${m.score >= m.scorePrec ? '▲' : '▼'} ${Math.abs(m.score - m.scorePrec)} points par rapport au mois dernier</div>` : ''}</div>`;
    const carte = `<div class="c"><h3>Ma carte Total …${esc(v.carte)}</h3><div class="row"><span class="big">${nf(v.solde, 3)}<small style="font-size:15px"> DT</small></span><span class="mut">${v.solde_date ? 'ticket du ' + fd(v.solde_date) : ''}</span></div><div class="mut">Dernier solde connu de la carte</div></div>`;
    const p = v.budget ? Math.round(m.depense / v.budget * 100) : 0, cb = p >= 100 ? 'bad' : p >= 80 ? 'warn' : 'ok';
    const budget = v.budget ? `<div class="c"><h3>Budget du mois</h3><div class="row"><span class="big">${nf(m.depense)}<small style="font-size:15px"> / ${nf(v.budget)} DT</small></span><span class="pill ${cb}">${p} %</span></div><div class="bar"><span style="width:${Math.min(p, 100)}%;background:var(--${cb === 'ok' ? 'sec' : cb})"></span></div><div class="mut">Reste ${nf(Math.max(v.budget - m.depense, 0))} DT</div></div>` : '';
    const conso = m.conso == null ? '' : `<div class="c"><h3>Ma consommation</h3><div class="row"><span class="big">${nf(m.conso, 1)}</span><span class="pill ${m.conso <= v.objectif ? 'ok' : m.conso <= v.objectif * 1.1 ? 'warn' : 'bad'}">Objectif ${nf(v.objectif, 1)}</span></div><div class="mut">${ch ? 'litres par heure' : 'L/100 km'} ce mois</div></div>`;
    const act = `<div class="c"><h3>Activité du mois</h3><div class="row"><span>${ch ? 'Heures' : 'Km parcourus'}</span><b>${nf(m.km)} ${u}</b></div><div class="row"><span>Pleins</span><b>${m.pleins}</b></div><div class="row"><span>Dernier relevé</span><b>${nf(v.compteur)} ${u}</b></div></div>`;
    const docs = `<div class="c"><h3>Mon ${ch ? 'chariot' : 'camion'}</h3><div class="doc">${data.docs.map((d) => `<span>${esc(d.nom)}</span><span class="pill ${d.etat === 'avalider' ? 'info' : d.jours < 0 ? 'bad' : d.jours <= 30 ? 'warn' : 'ok'}">${d.etat === 'avalider' ? 'à valider' : d.jours < 0 ? 'échue' : d.jours + ' j'}</span>`).join('')}<span>Prochaine vidange</span><span class="pill ${vd.etat}">${nf(vd.prochaine)} ${u}</span></div></div>`;
    const h = data.hist.filter((x) => x.conso != null), mx = Math.max(v.objectif, ...h.map((x) => x.conso)) * 1.15;
    const graph = ch || !h.length ? '' : `<div class="c"><h3>Mes L/100 km sur 6 mois</h3><div class="chart"><i class="obj" style="bottom:${v.objectif / mx * 92}px"></i>${data.hist.map((x) => `<div>${x.conso == null ? '' : `<b style="font-size:11px;color:var(--ink)">${nf(x.conso, 1)}</b><span style="height:${x.conso / mx * 92}px;${x.conso > v.objectif ? 'background:var(--warn)' : ''}"></span>`}${MOIS[+x.mois.slice(5, 7) - 1]}</div>`).join('')}</div><div class="mut">Ligne rouge : objectif</div></div>`;
    cadre('a', prof + photo + vid + sc + carte + budget + conso + act + docs + graph);
    const lien = document.getElementById('vers-docs'); if (lien) lien.onclick = () => documents();
  }

  /* ---------- Nouveau plein ---------- */
  const F = [['date', 'Date du ticket', 'date'], ['station', 'Station', 'text'], ['litres', 'Litres', 'decimal'], ['prix', 'Prix au litre', 'decimal'], ['montant', 'Montant TTC (DT)', 'decimal'], ['carte', 'Carte (4 derniers chiffres)', 'numeric'], ['solde', 'Solde restant carte', 'decimal'], ['compteur', 'Compteur', 'numeric']];
  let saisie = null;
  function nouveau() {
    saisie = { type: 'Carburant', ticket: null, compteur: null, valeurs: { date: new Date().toLocaleDateString('sv-SE') }, ia: null };
    formulaire();
  }
  function champs() {
    const t = saisie.type, ch = data.vehicule.type === 'chariot';
    return F.filter(([k]) => t === 'Carburant' || ['date', 'montant', 'compteur', 'station'].includes(k))
      .map(([k, l, m]) => [k, k === 'compteur' && ch ? 'Compteur (heures)' : k === 'station' && t !== 'Carburant' ? 'Fournisseur' : l, m]);
  }
  /** Ce que le serveur comprendra (virgule ou point décimal, espaces ignorés), affiché sous chaque chiffre. */
  const lu = (x) => { const n = parseFloat(String(x ?? '').replace(/\s/g, '').replace(',', '.')); return isNaN(n) ? '' : '= ' + n.toLocaleString('fr-FR', { maximumFractionDigits: 3 }); };
  function formulaire(msg = '', pb = []) {
    const s = saisie, t = s.type, photo1 = t === 'Vidange' ? 'Photo de la facture' : 'Photo du ticket';
    const modif = s.id ? 'Touche pour remplacer (facultatif)' : 'Touche pour photographier';
    const shot = (k, l) => `<label class="shot ${s[k] ? 'done' : ''}">${s[k] ? `<img src="data:image/jpeg;base64,${s[k]}" alt="">` : '<span style="font-size:28px">📷</span>'}<span><b>${l}</b><br><span class="mut">${s[k] ? 'Touche pour reprendre' : modif}</span></span><input type="file" accept="image/*" capture="environment" data-shot="${k}"></label>`;
    const corr = pb.filter((e) => e.propose != null);
    cadre('p', `${s.id ? '<div class="alert warn">Correction d\'un ticket déjà envoyé : il repassera « à vérifier ».</div>' : ''}<div class="seg">${['Carburant', 'Autre', 'Vidange'].map((x) => `<button data-ty="${x}" class="${x === t ? 'on' : ''}">${x === 'Autre' ? 'Autre achat' : x}</button>`).join('')}</div>
      ${shot('ticket', photo1)}${shot('compteur', 'Photo du compteur')}
      <button class="btn sec" id="lire" ${s.ticket ? '' : 'disabled'}>Lire les photos automatiquement</button>
      <div class="c" style="margin-top:12px"><h3>${s.ia ? 'Lu par l\'IA : vérifie et corrige si besoin' : 'Chiffres du ticket'}</h3><div class="f">${champs().map(([k, l, m]) => `<label style="${k === 'date' || k === 'station' ? 'grid-column:1/-1' : ''}">${l}<input data-v="${k}" ${m === 'date' ? 'type="date"' : `inputmode="${m}"`} class="${s.ia && s.ia[k] != null ? 'ia' : ''}" value="${esc(s.valeurs[k] ?? '')}">${m === 'decimal' || m === 'numeric' ? `<small data-n="${k}">${lu(s.valeurs[k])}</small>` : ''}</label>`).join('')}</div></div>
      ${pb.map((e) => `<div class="alert bad">${esc(e.texte)}</div>`).join('')}${corr.length ? '<button class="btn sec" id="corr">Appliquer les corrections proposées</button>' : ''}
      <div class="err">${esc(msg)}</div>
      <button class="btn" id="env">${s.id ? 'Enregistrer la correction' : 'Envoyer'}</button>${s.id ? '<button class="btn lite" id="abandon">Laisser le ticket tel quel</button>' : ''}`);
    if (corr.length) document.getElementById('corr').onclick = () => { corr.forEach((e) => { s.valeurs[e.champ] = String(e.propose); }); formulaire(); };
    if (s.id) document.getElementById('abandon').onclick = () => historique(s.mois);
    A.querySelectorAll('[data-ty]').forEach((b) => b.onclick = () => { s.type = b.dataset.ty; formulaire(); });
    A.querySelectorAll('[data-shot]').forEach((i) => i.onchange = async () => { if (i.files[0]) { s[i.dataset.shot] = await compresser(i.files[0]); formulaire(); } });
    A.querySelectorAll('[data-v]').forEach((i) => i.oninput = () => { s.valeurs[i.dataset.v] = i.value; const n = A.querySelector(`[data-n="${i.dataset.v}"]`); if (n) n.textContent = lu(i.value); });
    document.getElementById('lire').onclick = async () => {
      try {
        const r = await attendre('Lecture des photos…', () => api('lire', { ticket: s.ticket, compteur: s.compteur }));
        s.ia = r.lu;
        Object.keys(r.lu).forEach((k) => { if (r.lu[k] != null && r.lu[k] !== '') s.valeurs[k] = String(r.lu[k]); });
        formulaire();
      } catch (e) { formulaire(e.message); }
    };
    document.getElementById('env').onclick = envoyer;
  }
  /** Contrôle d'abord (chiffres impossibles, doublon), puis envoi ou correction. */
  async function envoyer(remplace) {
    const s = saisie, manque = champs().filter(([k]) => !['station', 'carte', 'solde'].includes(k) && !String(s.valeurs[k] ?? '').trim()).map(([, l]) => l);
    if (!s.id && (!s.ticket || !s.compteur)) return formulaire('Les deux photos sont obligatoires.');
    if (manque.length) return formulaire('À remplir : ' + manque.join(', '));
    try {
      if (typeof remplace !== 'string') {
        const c = await attendre('Vérification…', () => api('controler', { type: s.type, valeurs: s.valeurs, id: s.id }));
        if (c.problemes.length) return formulaire('Corrige les chiffres puis renvoie.', c.problemes);
        if (c.doublon) {
          if (!confirm(`Ce ticket a déjà été envoyé (${nf(c.doublon.montant, 3)} DT, ${c.doublon.statut}). Le remplacer par celui-ci ?`)) return formulaire('Ticket non envoyé : il existe déjà.');
          remplace = c.doublon.id;
        }
      }
      const q = { id: s.id, type: s.type, valeurs: s.valeurs, ia: s.ia, ticket: s.ticket, compteurPhoto: s.compteur, remplace: typeof remplace === 'string' ? remplace : undefined };
      const r = await attendre('Envoi…', () => api(s.id ? 'modifier' : 'enregistrer', q));
      cadre('p', `<div class="c" style="text-align:center;padding:24px"><div style="font-size:44px">${r.statut === 'Validé' ? '✅' : '🔎'}</div><h2 style="margin:6px 0">${s.id ? 'Correction enregistrée, à vérifier' : r.statut === 'Validé' ? 'Enregistré' : 'Enregistré, à vérifier'}</h2>
        ${r.alertes.length ? `<p class="mut">L'administrateur va regarder :</p>${r.alertes.map((a) => `<div class="alert warn" style="text-align:left">${esc(a)}</div>`).join('')}` : '<p class="mut">Tu reçois une copie par e-mail.</p>'}
        <button class="btn" id="ok">Retour au tableau de bord</button></div>`);
      document.getElementById('ok').onclick = () => accueil(true);
    } catch (e) { formulaire(e.message === 'DOUBLON' ? 'Ce ticket existe déjà.' : e.message); }
  }
  /** Photo réduite à 1600 px en JPEG : envoi rapide même en 3G. */
  async function compresser(f) {
    const img = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.75).split(',')[1];
  }

  /* ---------- Documents : visite, assurance, vignette, permis ---------- */
  /** Bandeau : ce qui reste à envoyer, ou profil complet. */
  function profil() {
    const r = data.reste || [];
    return r.length ? `<div class="alert warn" id="vers-docs" style="cursor:pointer">📄 Il te reste à envoyer : ${r.map((n) => esc(n.toLowerCase())).join(', ')}. Touche ici.</div>`
      : '<div class="alert ok">✓ Ton profil est complet.</div>';
  }
  const ETAT = { ok: ['À jour', 'ok'], bientot: ['', 'warn'], echu: ['Échu', 'bad'], manquant: ['Manquant', 'bad'], avalider: ['À valider', 'info'] };
  const CATS = ['B', 'C', 'C+E', 'D', 'Autre'];
  let docs = null, envoi = null;
  async function documents(msg = '') {
    try { docs = (await attendre('Chargement…', () => api('documents'))).docs; } catch (e) { return cadre('d', `<div class="c">${esc(e.message)}</div>`); }
    data.reste = docs.filter((d) => d.etat === 'manquant' || d.etat === 'echu').map((d) => d.nom);
    listeDocs(msg);
  }
  function listeDocs(msg = '') {
    envoi = null;
    cadre('d', profil() + (msg ? `<div class="alert ok">${esc(msg)}</div>` : '') + docs.map((d) => {
      const [t, cl] = ETAT[d.etat], sous = d.etat === 'manquant' ? 'Pas encore envoyé' : d.etat === 'avalider' ? `Date envoyée : ${fd(d.date)} · en attente de l'administrateur` : `Valable jusqu'au ${fd(d.date)}`;
      const btn = d.modifiable ? `<button class="btn ${d.etat === 'avalider' ? 'lite' : d.etat === 'manquant' ? '' : 'sec'}" data-env="${d.k}">${d.etat === 'manquant' ? 'Envoyer' : d.etat === 'avalider' ? 'Modifier mon envoi' : 'Envoyer le nouveau document'}</button>` : '<div class="mut" style="margin-top:6px">🔒 Validé par l\'administrateur : non modifiable</div>';
      return `<div class="c"><div class="row"><b>${esc(d.nom)}</b><span class="pill ${cl}">${t || 'Expire dans ' + d.jours + ' j'}</span></div><div class="mut">${sous}${d.categories ? ' · catégorie(s) ' + esc(d.categories) : ''}</div>${d.refus ? `<div class="alert bad" style="margin:8px 0 0">Refusé : ${esc(d.refus)}</div>` : ''}${btn}</div>`;
    }).join('') + '<p class="mut">Chaque envoi part par e-mail à l\'administrateur, avec une copie pour toi.</p>');
    A.querySelectorAll('[data-env]').forEach((b) => b.onclick = () => { const d = docs.find((x) => x.k === b.dataset.env); envoi = { d, photo: null, photo2: null, date: '', ia: null, cats: d.categories ? d.categories.split(', ') : [] }; formDoc(); });
  }
  function formDoc(msg = '') {
    const e = envoi, d = e.d, perm = d.k === 'permis';
    const shot = (k, l, s) => `<label class="shot ${e[k] ? 'done' : ''}">${e[k] ? `<img src="data:image/jpeg;base64,${e[k]}" alt="">` : '<span style="font-size:28px">📷</span>'}<span><b>${l}</b><br><span class="mut">${e[k] ? 'Touche pour reprendre' : s}</span></span><input type="file" accept="image/*" capture="environment" data-ph="${k}"></label>`;
    cadre('d', `<button class="btn lite" id="ret" style="margin:0 0 10px">‹ Documents</button><div class="c"><h3>${esc(d.nom)}</h3>
      ${shot('photo', perm ? 'Photo du recto' : 'Photo du document', 'Document à plat, bien lisible')}${perm ? shot('photo2', 'Photo du verso (facultatif)', 'Les catégories sont souvent au verso') : ''}
      <button class="btn sec" id="lire" ${e.photo ? '' : 'disabled'} style="margin:0 0 10px">Lire la date automatiquement</button>
      <div class="f"><label style="grid-column:1/-1">${perm ? 'Date d\'expiration' : d.k === 'visite' ? 'Date de la prochaine visite' : 'Fin de validité'}<input type="date" id="dd" class="${e.ia && e.ia.date ? 'ia' : ''}" value="${esc(e.date)}"></label></div>
      ${e.ia && e.ia.date ? '<div class="mut" style="color:var(--sec);margin-top:4px">Date lue sur la photo : vérifie-la.</div>' : ''}
      ${perm ? `<div class="mut" style="margin:10px 0 4px">Catégorie(s)</div><div class="cats">${CATS.map((c) => `<label><input type="checkbox" value="${c}" ${e.cats.includes(c) ? 'checked' : ''}> ${c}</label>`).join('')}</div>` : ''}
      <div class="err">${esc(msg)}</div><button class="btn" id="envd">Envoyer</button></div>
      <p class="mut">La date sert tout de suite aux rappels. Elle reste « à valider » jusqu'à la décision de l'administrateur.</p>`);
    const garder = () => { e.date = document.getElementById('dd').value; e.cats = [...A.querySelectorAll('.cats input:checked')].map((i) => i.value); };
    document.getElementById('ret').onclick = () => listeDocs();
    A.querySelectorAll('[data-ph]').forEach((i) => i.onchange = async () => { garder(); if (i.files[0]) { e[i.dataset.ph] = await compresser(i.files[0]); formDoc(); } });
    document.getElementById('lire').onclick = async () => {
      garder();
      try {
        const r = await attendre('Lecture du document…', () => api('lireDocument', { k: d.k, photo: e.photo, photo2: e.photo2 }));
        e.ia = r.lu; if (r.lu.date) e.date = r.lu.date; if (perm && r.lu.categories) e.cats = r.lu.categories.filter((c) => CATS.includes(c));
        formDoc(r.lu.date ? '' : 'Date non lue : saisis-la à la main.');
      } catch (er) { formDoc(er.message); }
    };
    document.getElementById('envd').onclick = async () => {
      garder();
      if (!e.photo) return formDoc('La photo est obligatoire.');
      if (!e.date) return formDoc('Indique la date.');
      if (perm && !e.cats.length) return formDoc('Coche au moins une catégorie.');
      try {
        const r = await attendre('Envoi…', () => api('envoyerDocument', { k: d.k, date: e.date, categories: e.cats, photo: e.photo, photo2: e.photo2, ia: e.ia }));
        docs = r.docs; data.reste = docs.filter((x) => x.etat === 'manquant' || x.etat === 'echu').map((x) => x.nom);
        listeDocs(d.nom + ' envoyé. L\'administrateur va le vérifier.');
      } catch (er) { formDoc(er.message); }
    };
  }

  /* ---------- Historique ---------- */
  let h12 = false;
  async function historique(mois) {
    let r;
    try { r = await attendre('Chargement…', () => api('historique', { mois })); } catch (e) { return cadre('h', `<div class="c">${esc(e.message)}</div>`); }
    const u = r.unite === 'h' ? 'h' : 'km';
    const tab = h12 ? `<div class="c"><h3>12 derniers mois</h3><table><thead><tr><th>Mois</th><th class="r">Pleins</th><th class="r">Litres</th><th class="r">${u}</th><th class="r">Conso</th><th class="r">DT</th></tr></thead><tbody>${r.resume.map((x) => `<tr data-m="${x.mois}" class="${x.mois === r.mois ? 'sel' : ''}" style="cursor:pointer"><td>${x.verrouille ? '🔒 ' : ''}${nomMois(x.mois)}</td><td class="r">${x.pleins}</td><td class="r">${nf(x.litres)}</td><td class="r">${nf(x.km)}</td><td class="r">${nf(x.conso, 1)}</td><td class="r">${nf(x.montant)}</td></tr>`).join('')}</tbody></table><div class="mut" style="margin-top:6px">Touche un mois pour voir ses opérations. 🔒 = mois verrouillé (après le 2 du mois suivant).</div></div>` : '';
    const ops = r.operations.length ? r.operations.map((o, i) => { const an = o.statut === 'Annulé' || o.statut === 'Rejeté';
      return `<div class="c${o.statut === 'Annulé' ? ' barre' : ''}"><div class="row"><b>${fd(o.date)} · ${esc(o.type)}</b><span class="pill ${o.statut === 'Validé' ? 'ok' : an ? 'bad' : 'warn'}">${esc(o.statut)}${o.modifie ? ' · modifié' : ''}</span></div><div class="row mut"><span>${o.type === 'Carburant' ? nf(o.litres, 2) + ' L · ' + nf(o.prix, 3) + ' DT/L · ' : ''}${nf(o.compteur)} ${u}</span><b style="color:var(--ink)">${nf(o.montant, 3)} DT</b></div>${o.motif ? `<div class="alert ${o.statut === 'Annulé' ? 'warn' : 'bad'}" style="margin:8px 0 0">${esc(o.motif)}</div>` : ''}
        ${o.modifiable ? `<div class="row" style="gap:8px;margin-top:8px"><button class="btn lite" data-mod="${i}" style="margin:0">Modifier</button><button class="btn lite" data-ann="${i}" style="margin:0">Annuler le ticket</button></div>` : ''}</div>`; }).join('') : '<div class="c mut">Aucune opération ce mois.</div>';
    cadre('h', `<button class="btn lite" id="b12" style="margin:0 0 10px">${h12 ? 'Masquer les 12 derniers mois' : '12 derniers mois'}</button>${tab}<h3 style="margin:14px 4px 8px">${r.verrouille ? '🔒 ' : ''}Opérations de ${nomMois(r.mois)}</h3>${ops}`);
    document.getElementById('b12').onclick = () => { h12 = !h12; historique(r.mois); };
    A.querySelectorAll('[data-m]').forEach((t) => t.onclick = () => historique(t.dataset.m));
    A.querySelectorAll('[data-mod]').forEach((b) => b.onclick = () => {
      const o = r.operations[+b.dataset.mod], v = {};
      ['date', 'station', 'litres', 'prix', 'montant', 'carte', 'compteur'].forEach((k) => { if (o[k] != null && o[k] !== '') v[k] = String(o[k]); });
      if (o.solde_lu !== '' && o.solde_lu != null) v.solde = String(o.solde_lu);
      saisie = { id: o.id, mois: r.mois, type: o.type, ticket: null, compteur: null, valeurs: v, ia: null };
      formulaire();
    });
    A.querySelectorAll('[data-ann]').forEach((b) => b.onclick = async () => {
      const o = r.operations[+b.dataset.ann];
      if (!confirm(`Annuler le ticket du ${fd(o.date)} (${nf(o.montant, 3)} DT) ? Il restera visible, barré, et sortira de tous les calculs.`)) return;
      try { await attendre('Annulation…', () => api('annuler', { id: o.id })); historique(r.mois); } catch (e) { alert(e.message); }
    });
  }

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  jeton ? accueil() : login();
})();
