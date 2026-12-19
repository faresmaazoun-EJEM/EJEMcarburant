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
    let j;
    try {
      const r = await fetch(window.API_URL, { method: 'POST', body: JSON.stringify({ action, jeton, ...q }) });
      j = await r.json();
    } catch (e) { const x = new Error('Pas de réseau'); x.horsLigne = true; throw x; }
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
    let horsLigne = false;
    if (recharger || !data) {
      try {
        data = await attendre('Chargement…', () => api('accueil'));
        // Copie (sans la photo du véhicule) pour ouvrir l'appli sans réseau.
        stock.set('donnees', JSON.stringify({ mail, data: { ...data, vehicule: { ...data.vehicule, photo: null } } }));
      } catch (e) {
        let c = null; try { c = JSON.parse(stock.get('donnees') || 'null'); } catch { }
        if (e.horsLigne && c && c.mail === mail) { data = c.data; horsLigne = true; }
        else { if (jeton) { A.innerHTML = `<div class="c" style="margin:20px">${esc(e.message)}</div>`; } return; }
      }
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
    const hl = horsLigne ? '<div class="alert warn">📵 Pas de réseau : chiffres du dernier chargement. Tu peux quand même préparer un plein.</div>' : '';
    cadre('a', hl + bandeauAttente() + prof + photo + vid + sc + carte + budget + conso + act + docs + graph);
    const lien = document.getElementById('vers-docs'); if (lien) lien.onclick = () => documents();
    A.querySelectorAll('[data-att]').forEach((b) => b.onclick = () => reprendre(b.dataset.att));
    if (!horsLigne) vider();
  }

  /* ---------- Nouveau plein ---------- */
  const F = [['date', 'Date du ticket', 'date'], ['heure', 'Heure du ticket', 'time'], ['station', 'Station', 'text'], ['litres', 'Litres', 'decimal'], ['prix', 'Prix au litre', 'decimal'], ['montant', 'Montant TTC (DT)', 'decimal'], ['solde', 'Solde restant carte', 'decimal'], ['compteur', 'Compteur', 'numeric']];
  let saisie = null;
  function nouveau() {
    saisie = { type: 'Carburant', ticket: null, compteur: null, valeurs: { date: new Date().toLocaleDateString('sv-SE') }, ia: null, src: {}, emp: {} };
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
    // Deux boutons : l'appareil photo (gros, par défaut) et la galerie du téléphone (petit). La source est notée sur le plein.
    const shot = (k, l) => `<div class="shotg"><label class="shot ${s[k] ? 'done' : ''}">${s[k] ? `<img src="data:image/jpeg;base64,${s[k]}" alt="">` : '<span style="font-size:28px">📷</span>'}<span><b>${l}</b><br><span class="mut">${s[k] ? 'Touche pour reprendre' + (s.src[k] === 'Galerie' ? ' · 🖼️ galerie' : '') : modif}</span></span><input type="file" accept="image/*" capture="environment" data-shot="${k}"></label><label class="gal"><i>🖼️</i>Galerie<input type="file" accept="image/*" data-gal="${k}"></label></div>`;
    const sansReseau = !navigator.onLine && !s.id;
    const corr = pb.filter((e) => e.propose != null);
    cadre('p', `${s.id ? '<div class="alert warn">Correction d\'un ticket déjà envoyé : il repassera « à vérifier ».</div>' : ''}<div class="seg">${['Carburant', 'Autre', 'Vidange'].map((x) => `<button data-ty="${x}" class="${x === t ? 'on' : ''}">${x === 'Autre' ? 'Autre achat' : x}</button>`).join('')}</div>
      ${shot('ticket', photo1)}${shot('compteur', 'Photo du compteur')}
      <button class="btn sec" id="lire" ${s.ticket ? '' : 'disabled'}>Lire les photos automatiquement</button>
      <div class="c" style="margin-top:12px"><h3>${s.ia ? 'Lu par l\'IA : vérifie et corrige si besoin' : 'Chiffres du ticket'}</h3><div class="f">${champs().map(([k, l, m]) => `<label style="${(k === 'date' && t !== 'Carburant') || k === 'station' ? 'grid-column:1/-1' : ''}">${l}<input data-v="${k}" ${m === 'date' || m === 'time' ? `type="${m}"` : `inputmode="${m}"`} class="${s.ia && s.ia[k] != null ? 'ia' : ''}" value="${esc(s.valeurs[k] ?? '')}">${m === 'decimal' || m === 'numeric' ? `<small data-n="${k}">${lu(s.valeurs[k])}</small>` : ''}</label>`).join('')}</div></div>
      ${pb.map((e) => `<div class="alert bad">${esc(e.texte)}</div>`).join('')}${corr.length ? '<button class="btn sec" id="corr">Appliquer les corrections proposées</button>' : ''}
      <div class="err">${esc(msg)}</div>
      ${sansReseau ? '<div class="alert warn">📵 Pas de réseau : remplis les chiffres et touche Envoyer, le plein partira tout seul au retour du réseau. Sinon, garde-le pour plus tard.</div>' : ''}
      <button class="btn" id="env">${s.id ? 'Enregistrer la correction' : 'Envoyer'}</button>${sansReseau && (s.ticket || s.compteur) ? '<button class="btn lite" id="garder">Garder pour plus tard</button>' : ''}${s.id ? '<button class="btn lite" id="abandon">Laisser le ticket tel quel</button>' : ''}`);
    if (corr.length) document.getElementById('corr').onclick = () => { corr.forEach((e) => { s.valeurs[e.champ] = String(e.propose); }); formulaire(); };
    if (s.id) document.getElementById('abandon').onclick = () => historique(s.mois);
    A.querySelectorAll('[data-ty]').forEach((b) => b.onclick = () => { s.type = b.dataset.ty; formulaire(); });
    const prendre = async (k, f, src) => { s[k] = await compresser(f); s.src[k] = src; s.emp[k] = await empreinte(f); formulaire(); };
    A.querySelectorAll('[data-shot]').forEach((i) => i.onchange = () => { if (i.files[0]) prendre(i.dataset.shot, i.files[0], 'Photo'); });
    A.querySelectorAll('[data-gal]').forEach((i) => i.onchange = () => { if (i.files[0]) prendre(i.dataset.gal, i.files[0], 'Galerie'); });
    const g = document.getElementById('garder'); if (g) g.onclick = () => mettreEnAttente(true);
    A.querySelectorAll('[data-v]').forEach((i) => i.oninput = () => { s.valeurs[i.dataset.v] = i.value; const n = A.querySelector(`[data-n="${i.dataset.v}"]`); if (n) n.textContent = lu(i.value); });
    document.getElementById('lire').onclick = async () => {
      try {
        const r = await attendre('Lecture des photos…', () => api('lire', s.compteur ? { ticket: s.ticket, compteur: s.compteur } : { ticket: s.ticket }));
        s.ia = r.lu;
        if (r.lu.heure != null) { const h = /^(\d{1,2})[:hH.](\d{2})/.exec(String(r.lu.heure)); r.lu.heure = h ? h[1].padStart(2, '0') + ':' + h[2] : null; }
        Object.keys(r.lu).forEach((k) => { if (r.lu[k] != null && r.lu[k] !== '') s.valeurs[k] = String(r.lu[k]); });
        formulaire();
      } catch (e) { formulaire(e.horsLigne ? 'Pas de réseau : saisis les chiffres à la main, ou garde le plein pour plus tard.' : e.message); }
    };
    document.getElementById('env').onclick = envoyer;
  }
  /** Contrôle d'abord (chiffres impossibles, doublon), puis envoi ou correction. */
  async function envoyer(remplace) {
    const s = saisie, manque = champs().filter(([k]) => !['station', 'solde', 'heure'].includes(k) && !String(s.valeurs[k] ?? '').trim()).map(([, l]) => l);
    if (!s.id && (!s.ticket || !s.compteur)) return formulaire('Les deux photos sont obligatoires.');
    if (manque.length) return formulaire('À remplir : ' + manque.join(', '));
    if (!s.id && !navigator.onLine) return mettreEnAttente(false);
    try {
      if (typeof remplace !== 'string') {
        const c = await attendre('Vérification…', () => api('controler', { type: s.type, valeurs: s.valeurs, id: s.id, empreintes: s.emp }));
        if (c.problemes.length) return formulaire('Corrige les chiffres puis renvoie.', c.problemes);
        if (c.doublon) {
          if (!confirm(`Ce ticket a déjà été envoyé (${nf(c.doublon.montant, 3)} DT, ${c.doublon.statut}). Le remplacer par celui-ci ?`)) return formulaire('Ticket non envoyé : il existe déjà.');
          remplace = c.doublon.id;
        }
      }
      const q = { id: s.id, type: s.type, valeurs: s.valeurs, ia: s.ia, ticket: s.ticket, compteurPhoto: s.compteur, sources: s.src, empreintes: s.emp, remplace: typeof remplace === 'string' ? remplace : undefined };
      const r = await attendre('Envoi…', () => api(s.id ? 'modifier' : 'enregistrer', q));
      if (s.att) majAttente(s.att, null);
      cadre('p', `<div class="c" style="text-align:center;padding:24px"><div class="bravo"><img class="mascotte" src="icon-192.png" alt=""><span class="coche">${r.statut === 'Validé' ? '✓' : '🔎'}</span></div><h2 style="margin:6px 0">${s.id ? 'Correction enregistrée, à vérifier' : r.statut === 'Validé' ? 'Enregistré' : 'Enregistré, à vérifier'}</h2>
        ${r.alertes.length ? `<p class="mut">L'administrateur va regarder :</p>${r.alertes.map((a) => `<div class="alert warn" style="text-align:left">${esc(a)}</div>`).join('')}` : '<p class="mut">Tu reçois une copie par e-mail.</p>'}
        <button class="btn" id="ok">Retour au tableau de bord</button></div>`);
      document.getElementById('ok').onclick = () => accueil(true);
      victoire();
    } catch (e) {
      if (e.horsLigne && !s.id) return mettreEnAttente(false);
      formulaire(e.message === 'DOUBLON' ? 'Ce ticket existe déjà.' : e.horsLigne ? 'Pas de réseau : réessaie plus tard.' : e.message);
    }
  }

  /* ---------- Envoi sans réseau : pleins gardés sur le téléphone, envoyés tout seuls au retour du réseau ---------- */
  const attente = () => { try { return JSON.parse(stock.get('attente') || '[]'); } catch { return []; } };
  const ecrireAttente = (l) => { try { localStorage.setItem('attente', JSON.stringify(l)); return true; } catch { return false; } };
  /** Change (ou retire, champs = null) un plein en attente. */
  function majAttente(cle, champs) {
    const l = attente(), i = l.findIndex((x) => x.cle === cle);
    if (i < 0) return;
    if (champs) Object.assign(l[i], champs); else l.splice(i, 1);
    ecrireAttente(l);
  }
  /** Garde le plein en cours sur le téléphone : à envoyer tout seul (chiffres remplis) ou brouillon à terminer. */
  function mettreEnAttente(brouillon) {
    const s = saisie, l = attente().filter((x) => x.cle !== s.att);
    l.push({ cle: s.att || Date.now().toString(36), mail, type: s.type, valeurs: s.valeurs, ia: s.ia, ticket: s.ticket, compteur: s.compteur, src: s.src, emp: s.emp, brouillon: !!brouillon, erreur: '' });
    if (!ecrireAttente(l)) return formulaire('Mémoire du téléphone pleine : envoie d\'abord les pleins en attente.');
    cadre('p', `<div class="c" style="text-align:center;padding:24px"><div style="font-size:44px">⏳</div><h2 style="margin:6px 0">${brouillon ? 'Plein gardé pour plus tard' : 'En attente d\'envoi'}</h2>
      <p class="mut">${brouillon ? 'Tes photos sont gardées. Termine-le depuis l\'accueil quand tu auras du réseau.' : 'Pas de réseau : il partira tout seul dès que le réseau revient, l\'appli ouverte.'}</p>
      <button class="btn" id="ok">Retour au tableau de bord</button></div>`);
    document.getElementById('ok').onclick = () => accueil();
  }
  /** Rouvre un plein gardé (brouillon ou refusé par le serveur) dans le formulaire. */
  function reprendre(cle) {
    const x = attente().find((y) => y.cle === cle);
    if (!x) return accueil();
    saisie = { att: x.cle, type: x.type, ticket: x.ticket, compteur: x.compteur, valeurs: x.valeurs, ia: x.ia, src: x.src || {}, emp: x.emp || {} };
    formulaire(x.erreur || '');
  }
  function bandeauAttente() {
    const l = attente().filter((x) => x.mail === mail), auto = l.filter((x) => !x.brouillon && !x.erreur).length;
    if (!l.length) return '';
    return `<div id="attente">${auto ? `<div class="alert warn">⏳ En attente d'envoi : ${auto} plein${auto > 1 ? 's' : ''}. ${navigator.onLine ? 'Envoi en cours…' : 'Envoi dès que le réseau revient.'}</div>` : ''}
      ${l.filter((x) => x.brouillon || x.erreur).map((x) => `<div class="alert ${x.erreur ? 'bad' : 'warn'}" data-att="${esc(x.cle)}" style="cursor:pointer">✏️ ${esc(x.type)} du ${fd(x.valeurs.date)} à terminer${x.erreur ? ' : ' + esc(x.erreur) : ''}. Touche ici.</div>`).join('')}</div>`;
  }
  let envoiEnCours = false;
  /** Envoie les pleins en attente ; un refus du serveur (doublon, chiffres) les rend au chauffeur à corriger. */
  async function vider() {
    if (envoiEnCours || !jeton || !navigator.onLine) return;
    const l = attente().filter((x) => x.mail === mail && !x.brouillon && !x.erreur);
    if (!l.length) return;
    envoiEnCours = true; let change = false;
    try {
      for (const x of l) {
        try {
          await api('enregistrer', { type: x.type, valeurs: x.valeurs, ia: x.ia, ticket: x.ticket, compteurPhoto: x.compteur, sources: x.src, empreintes: x.emp });
          majAttente(x.cle, null); change = true; victoire();
        } catch (e) {
          if (e.horsLigne) break;
          majAttente(x.cle, { erreur: e.message === 'DOUBLON' ? 'un ticket avec la même date et le même compteur existe déjà' : e.message }); change = true;
        }
      }
    } finally { envoiEnCours = false; }
    // Sur l'accueil : chiffres et bandeau à jour.
    if (change && document.getElementById('attente')) accueil(true);
  }
  window.addEventListener('online', () => vider());
  setInterval(() => vider(), 60000);

  /**
   * Fin d'envoi réussie : petite fête aux couleurs de l'icône (mascotte qui saute, pluie de gouttes de carburant,
   * jingle 8 bits joué par le téléphone, sans fichier son, et petite vibration).
   */
  let audio = null;
  function victoire() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      audio.resume();
      const t = audio.currentTime;
      [[523.25, 0], [659.25, 0.1], [783.99, 0.2], [1046.5, 0.3], [783.99, 0.45], [1046.5, 0.56]].forEach(([f, d], i) => {
        const o = audio.createOscillator(), g = audio.createGain(), fin = d + (i === 5 ? 0.5 : 0.12);
        o.type = 'square'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.1, t + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + fin);
        o.connect(g).connect(audio.destination); o.start(t + d); o.stop(t + fin + 0.05);
      });
    } catch { }
    try { if (navigator.vibrate) navigator.vibrate([40, 30, 40, 30, 120]); } catch { }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const z = document.createElement('div'), C = ['#e0694f', '#2a8c99', '#f0a830', '#1f3a5f'];
    z.className = 'fete';
    z.innerHTML = Array.from({ length: 30 }, (_, i) => `<span style="left:${Math.random() * 96}%;animation-delay:${(Math.random() * 0.7).toFixed(2)}s;animation-duration:${(1.4 + Math.random()).toFixed(2)}s"><i style="background:${C[i % 4]};width:${10 + Math.round(Math.random() * 10)}px"></i></span>`).join('');
    document.body.append(z);
    setTimeout(() => z.remove(), 3200);
  }

  /** Empreinte SHA-256 du fichier d'origine (avant réduction) : le même fichier renvoyé est reconnu par le serveur. */
  async function empreinte(f) {
    try { const h = await crypto.subtle.digest('SHA-256', await f.arrayBuffer()); return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join(''); } catch { return ''; }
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
      ['date', 'heure', 'station', 'litres', 'prix', 'montant', 'compteur'].forEach((k) => { if (o[k] != null && o[k] !== '') v[k] = String(o[k]); });
      if (o.solde_lu !== '' && o.solde_lu != null) v.solde = String(o.solde_lu);
      saisie = { id: o.id, mois: r.mois, type: o.type, ticket: null, compteur: null, valeurs: v, ia: null, src: {}, emp: {} };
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
