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

  /*
   * Photo du véhicule gardée sur le téléphone : elle pèse plus que tout le reste de l'accueil.
   * Le téléphone dit quelle version il a ; le serveur ne renvoie la photo que si elle a changé.
   */
  const photoGardee = () => { try { return JSON.parse(stock.get('photo') || 'null') || {}; } catch { return {}; } };
  function rangerPhoto(d) {
    const v = d && d.vehicule;
    if (!v || !('photo_v' in v)) return d; // serveur d'avant : la photo arrive à chaque fois, rien à garder
    const g = photoGardee();
    if (v.photo) stock.set('photo', JSON.stringify({ v: v.photo_v, d: v.photo }));
    else if (v.photo_v && g.v === v.photo_v) v.photo = g.d;
    else if (!v.photo_v) stock.set('photo', null);
    return d;
  }

  /** Appel au serveur Apps Script (texte brut = pas de pré-requête CORS). */
  async function api(action, q = {}) {
    if (!window.API_URL) throw new Error('Serveur non configuré : prévenir l\'administrateur');
    let j;
    // Délai maximum : sans lui, un appel bloqué chez Google laisse le chauffeur devant « Envoi… » sans fin. Les envois de photos ont plus de temps.
    const ctl = new AbortController(), fin = setTimeout(() => ctl.abort(), window.DELAI_MAX || (['enregistrer', 'modifier', 'envoyerDocument', 'signaler', 'reparer'].includes(action) ? 120000 : 60000));
    try {
      const r = await fetch(window.API_URL, { method: 'POST', body: JSON.stringify({ action, jeton, ...q }), signal: ctl.signal });
      j = await r.json();
    } catch (e) {
      const lent = ctl.signal.aborted, x = new Error(lent ? 'Le serveur met trop de temps à répondre : réessaie dans un moment.' : 'Pas de réseau');
      x.horsLigne = true; x.lent = lent; throw x;
    } finally { clearTimeout(fin); }
    if (!j.ok) {
      // La même demande est encore en train de se faire chez Google : rien à refaire, on redemande un peu plus tard.
      if (j.erreur === 'ENCOURS') { const x = new Error('Ton envoi est en cours d\'enregistrement : attends une minute puis réessaie.'); x.horsLigne = true; x.lent = true; throw x; }
      if (j.erreur === 'SESSION') { jeton = null; stock.set('jeton', null); login(); throw new Error('Session expirée : reconnecte-toi'); }
      throw new Error(j.erreur);
    }
    return j;
  }
  /** Numéro d'un envoi : renvoyé tel quel si la réponse n'est pas arrivée, le serveur ne fait rien deux fois. */
  const numero = () => Date.now().toString(36) + '-' + [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
  /** Signalement, réparation, document : le même contenu renvoyé garde le même numéro jusqu'à la réponse. */
  const envois = {};
  async function envoyerUneFois(action, q) {
    const k = action + JSON.stringify(q), id = envois[k] || (envois[k] = numero());
    try { const r = await api(action, { ...q, envoi_id: id }); delete envois[k]; return r; }
    catch (e) { if (!e.horsLigne) delete envois[k]; throw e; }
  }
  const relancer = (e, sinon) => e.lent ? 'Le serveur met trop de temps à répondre. Touche encore le bouton : rien ne sera envoyé deux fois.' : e.horsLigne ? sinon : e.message;
  async function attendre(texte, f) {
    const w = document.createElement('div'); w.className = 'wait'; w.textContent = texte; document.body.append(w);
    try { return await f(); } finally { w.remove(); }
  }

  /* ---------- Connexion : on touche son visage, puis on tape son code (CIN). Pas d'e-mail ni de lien d'activation. ---------- */
  let gens = null, qui = null, visagesLe = 0, connexionEnCours = false;
  try { gens = JSON.parse(stock.get('visages') || 'null'); } catch { }
  const tete = (g) => g.photo ? `<img src="${esc(g.photo)}" alt="">` : `<span class="ini">${esc(g.nom.charAt(0))}</span>`;
  function login() {
    const g = (gens || []).find((x) => x.id === qui), marque = '<div class="marque"><img src="logo.png" alt="EJEM"><b>EJEM Carburant</b></div>';
    if (!g) {
      qui = null; pin = '';
      A.innerHTML = `<div class="login">${marque}<h1>Touche ton visage</h1>
        ${gens && gens.length ? `<div class="vis">${gens.map((x) => `<button data-v="${esc(x.id)}">${tete(x)}<b>${esc(x.nom)}</b><small>${esc(x.vehicule)}</small></button>`).join('')}</div>`
          : `<p class="mut">${gens ? 'Personne pour le moment.' : err ? '' : 'Chargement des visages…'}</p>`}
        <div class="err" role="alert">${esc(err)}</div>${err && !gens ? '<button class="btn sec" id="re">Réessayer</button>' : ''}
        <span class="mut">Un problème pour entrer ? Appelle le bureau.</span></div>`;
      A.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => { qui = b.dataset.v; pin = ''; err = ''; login(); window.scrollTo(0, 0); });
      if (document.getElementById('re')) document.getElementById('re').onclick = () => { err = ''; visagesLe = 0; login(); };
      majVisages();
      return;
    }
    const n = g.cin ? 8 : Math.max(4, pin.length);
    A.innerHTML = `<div class="login">${marque}<div class="un">${tete(g)}</div><b style="text-align:center">${esc(g.nom)}, tape ${g.cin ? 'ton numéro de carte d\'identité' : 'ton code'}</b>
      <div class="dots" role="img" aria-label="${pin.length} chiffres tapés">${Array.from({ length: n }, (_, i) => `<span class="${i < pin.length ? 'f' : ''}"></span>`).join('')}</div>
      <div class="err" role="alert">${esc(err)}</div>
      <div class="pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map((k) => `<button data-k="${k}" class="${k === 'OK' ? 'go' : ''}" aria-label="${k === '⌫' ? 'Effacer' : k === 'OK' ? 'Entrer' : k}">${k}</button>`).join('')}</div>
      <button class="btn sec" id="ret">‹ Retour aux visages</button></div>`;
    A.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => touche(b.dataset.k));
    document.getElementById('ret').onclick = () => { qui = null; err = ''; login(); };
  }
  /** Visages gardés sur le téléphone (affichage immédiat), relus au plus toutes les 10 minutes. */
  async function majVisages() {
    if (Date.now() - visagesLe < 600000) return;
    visagesLe = Date.now();
    try { gens = (await api('visages')).gens; stock.set('visages', JSON.stringify(gens)); }
    catch (e) { visagesLe = 0; if (gens) return; err = e.message; visagesLe = Date.now(); }
    // Le chauffeur a pu toucher son visage ou se connecter pendant la lecture : on ne redessine que l'écran des visages.
    if (!jeton && !qui) login();
  }
  async function touche(k) {
    if (connexionEnCours) return;
    const g = gens.find((x) => x.id === qui), max = 8;
    err = '';
    if (k === '⌫') pin = pin.slice(0, -1);
    else if (k !== 'OK' && pin.length < max) pin += k;
    if (k === 'OK' || (g.cin && k !== '⌫' && pin.length === 8)) {
      if (g.cin && pin.length < 8) err = 'Il faut 8 chiffres';
      else if (pin.length < 4) err = 'Le code fait au moins 4 chiffres';
      else {
        connexionEnCours = true;
        try {
          data = rangerPhoto(await attendre('Connexion…', () => api('connexion_visage', { id: qui, pin, photo: photoGardee().v || '' })));
          jeton = data.jeton; mail = data.mail; stock.set('jeton', jeton); stock.set('mail', mail); perime = ''; garderDonnees(); pin = ''; qui = null;
          return accueil();
        } catch (e) { err = e.message; visagesLe = 0; }
        finally { connexionEnCours = false; }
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
      <nav class="tabs">${[['a', '▦', 'Accueil'], ['p', '＋', 'Nouveau plein'], ['h', '☰', 'Historique'], ['d', '▤', 'Documents' + (data.reste && data.reste.length ? ` (${data.reste.length})` : '')], ['n', '🔔', 'Notifications']].map(([k, i, t]) => `<button data-t="${k}" class="${k === onglet ? 'on' : ''}"><i>${i}</i>${t}${k === 'n' && nonLus() ? `<em class="dot" aria-label="${nonLus()} non lus">${nonLus() > 99 ? '99+' : nonLus()}</em>` : ''}</button>`).join('')}</nav>`;
    document.getElementById('out').onclick = () => { jeton = null; stock.set('jeton', null); data = null; login(); };
    A.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => ({ a: accueil, p: nouveau, h: historique, d: () => documents(), n: () => notifications() })[b.dataset.t]());
    window.scrollTo(0, 0);
  }

  /* ---------- Accueil ---------- */
  // Chiffres affichés : '' = à jour, 'maj' = ceux du dernier passage pendant qu'on relit, sinon la raison pour laquelle ils n'ont pas pu être relus.
  let perime = '';
  /** Copie (sans la photo du véhicule) : l'appli s'ouvre tout de suite, même sans réseau. */
  const garderDonnees = () => stock.set('donnees', JSON.stringify({ mail, data: { ...data, jeton: undefined, vehicule: { ...data.vehicule, photo: null } } }));
  const donneesGardees = () => { try { const c = JSON.parse(stock.get('donnees') || 'null'); return c && c.mail === mail && c.data && c.data.vehicule ? c.data : null; } catch { return null; } };
  const lireAccueil = async () => { const j = jeton, d = await api('accueil', { photo: photoGardee().v || '' }); if (j !== jeton) throw new Error(''); data = rangerPhoto(d); perime = ''; garderDonnees(); };
  /** Relit l'accueil sans bloquer l'écran ; il n'est redessiné que si le chauffeur y est encore. */
  async function rafraichir() {
    try { await lireAccueil(); } catch (e) { if (!jeton || !data) return; perime = e.horsLigne && !e.lent ? 'reseau' : e.message || 'reseau'; }
    if (document.getElementById('perime')) { const y = window.scrollY; afficherAccueil(); window.scrollTo(0, y); }
    else if (!perime) vider();
  }
  async function accueil(recharger) {
    if (!data && !recharger) {
      const c = donneesGardees();
      if (c) { data = rangerPhoto(c); perime = 'maj'; afficherAccueil(); rafraichir(); return; }
    }
    if (recharger || !data) {
      try { await attendre('Chargement…', lireAccueil); } catch (e) {
        const c = e.horsLigne && donneesGardees();
        if (c) { data = rangerPhoto(c); perime = e.lent ? e.message : 'reseau'; }
        else { if (jeton) A.innerHTML = `<div class="c" style="margin:20px">${esc(e.message)}<button class="btn sec" id="re">Réessayer</button></div>`; const re = document.getElementById('re'); if (re) re.onclick = () => accueil(true); return; }
      }
    }
    afficherAccueil();
  }
  function afficherAccueil() {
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
    const hl = !perime ? '' : `<div class="alert ${perime === 'maj' ? 'info' : 'warn'}" id="perime">${perime === 'maj' ? 'Chiffres de ton dernier passage, mise à jour en cours…' : perime === 'reseau' ? '📵 Pas de réseau : chiffres du dernier chargement. Tu peux quand même préparer un plein.' : 'Chiffres du dernier chargement. ' + esc(perime)}</div>`;
    cadre('a', hl + bandeauAttente() + blocProblemes() + prof + photo + vid + sc + carte + budget + conso + act + docs + graph);
    const lien = document.getElementById('vers-docs'); if (lien) lien.onclick = () => documents();
    A.querySelectorAll('[data-att]').forEach((b) => b.onclick = () => reprendre(b.dataset.att));
    brancherProblemes();
    brancherPush(!!perime);
    if (!perime) vider();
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
      <button class="btn sec" id="lire" ${s.ticket ? '' : 'disabled'}>${s.ia ? 'Relire les photos' : 'Lire les photos automatiquement'}</button>
      <div class="c" style="margin-top:12px"><h3>${s.ia ? 'Lu par l\'IA : vérifie et corrige si besoin' : 'Chiffres du ticket'}</h3><div class="f">${champs().map(([k, l, m]) => `<label style="${(k === 'date' && t !== 'Carburant') || k === 'station' ? 'grid-column:1/-1' : ''}">${l}<input data-v="${k}" ${m === 'date' || m === 'time' ? `type="${m}"` : `inputmode="${m}"`} class="${s.ia && s.ia[k] != null ? 'ia' : ''}" value="${esc(s.valeurs[k] ?? '')}">${m === 'decimal' || m === 'numeric' ? `<small data-n="${k}">${lu(s.valeurs[k])}</small>` : ''}</label>`).join('')}</div></div>
      ${pb.map((e) => `<div class="alert bad">${esc(e.texte)}</div>`).join('')}${corr.length ? '<button class="btn sec" id="corr">Appliquer les corrections proposées</button>' : ''}
      <div class="err">${esc(msg)}</div>
      ${sansReseau ? '<div class="alert warn">📵 Pas de réseau : remplis les chiffres et touche Envoyer, le plein partira tout seul au retour du réseau. Sinon, garde-le pour plus tard.</div>' : ''}
      <button class="btn" id="env">${s.id ? 'Enregistrer la correction' : 'Envoyer'}</button>${sansReseau && (s.ticket || s.compteur) ? '<button class="btn lite" id="garder">Garder pour plus tard</button>' : ''}${s.id ? '<button class="btn lite" id="abandon">Laisser le ticket tel quel</button>' : ''}`);
    if (corr.length) document.getElementById('corr').onclick = () => { corr.forEach((e) => { s.valeurs[e.champ] = String(e.propose); }); formulaire(); };
    if (s.id) document.getElementById('abandon').onclick = () => historique(s.mois);
    A.querySelectorAll('[data-ty]').forEach((b) => b.onclick = () => { s.type = b.dataset.ty; formulaire(); });
    // Les deux photos prises : la lecture part toute seule (plein du chariot du 30/12/2026, bouton « Lire » jamais touché).
    const prendre = async (k, f, src) => { s[k] = await compresser(f); s.src[k] = src; s.emp[k] = await empreinte(f); formulaire(); lireAuto(); };
    A.querySelectorAll('[data-shot]').forEach((i) => i.onchange = () => { if (i.files[0]) prendre(i.dataset.shot, i.files[0], 'Photo'); });
    A.querySelectorAll('[data-gal]').forEach((i) => i.onchange = () => { if (i.files[0]) prendre(i.dataset.gal, i.files[0], 'Galerie'); });
    const g = document.getElementById('garder'); if (g) g.onclick = () => mettreEnAttente(true);
    A.querySelectorAll('[data-v]').forEach((i) => i.oninput = () => { s.valeurs[i.dataset.v] = i.value; const n = A.querySelector(`[data-n="${i.dataset.v}"]`); if (n) n.textContent = lu(i.value); });
    document.getElementById('lire').onclick = () => lire(false);
    document.getElementById('env').onclick = envoyer;
  }
  /** Lecture lancée seule quand le ticket et le compteur sont photographiés (pas en correction, pas sans réseau, une fois par paire de photos). */
  function lireAuto() {
    const s = saisie, cle = (s.emp.ticket || '') + '|' + (s.emp.compteur || '');
    if (s.id || !s.ticket || !s.compteur || !navigator.onLine || s.luPour === cle) return;
    s.luPour = cle;
    lire(true);
  }
  /** Lit les photos. En lecture automatique, ce que le chauffeur a déjà tapé n'est pas remplacé. */
  async function lire(auto) {
    const s = saisie, avant = s.ia || {};
    if (s.enLecture) return;
    s.enLecture = true;
      try {
        // Au-delà de 30 s (IA saturée, panne du 24/12/2026), on rend la main au chauffeur : la réponse tardive est ignorée.
        const r = await attendre('Lecture des photos…', () => Promise.race([
          api('lire', s.compteur ? { ticket: s.ticket, compteur: s.compteur } : { ticket: s.ticket }),
          new Promise((_, non) => setTimeout(() => non(new Error('Lecture trop longue : tape les chiffres du ticket à la main.')), window.DELAI_LECTURE || 30000))
        ]));
        s.ia = r.lu;
        if (r.lu.heure != null) { const h = /^(\d{1,2})[:hH.](\d{2})/.exec(String(r.lu.heure)); r.lu.heure = h ? h[1].padStart(2, '0') + ':' + h[2] : null; }
        Object.keys(r.lu).forEach((k) => {
          if (r.lu[k] == null || r.lu[k] === '') return;
          const tape = String(s.valeurs[k] ?? '').trim();
          if (auto && tape && !(k === 'date' && !avant.date) && tape !== String(avant[k] ?? '')) return;
          s.valeurs[k] = String(r.lu[k]);
        });
        if (saisie === s) formulaire();
      } catch (e) { if (saisie === s) formulaire(e.horsLigne ? 'Pas de réseau : saisis les chiffres à la main, ou garde le plein pour plus tard.' : e.message); }
      finally { s.enLecture = false; }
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
      const q = { envoi_id: s.id ? undefined : (s.envoi_id = s.envoi_id || numero()), id: s.id, type: s.type, valeurs: s.valeurs, ia: s.ia, ticket: s.ticket, compteurPhoto: s.compteur, sources: s.src, empreintes: s.emp, remplace: typeof remplace === 'string' ? remplace : undefined };
      const r = await attendre('Envoi…', () => api(s.id ? 'modifier' : 'enregistrer', q));
      if (s.att) majAttente(s.att, null);
      cadre('p', `<div class="c" style="text-align:center;padding:24px"><div class="bravo"><img class="mascotte" src="icon-192.png" alt=""><span class="coche">${r.statut === 'Validé' ? '✓' : '🔎'}</span></div><h2 style="margin:6px 0">${s.id ? 'Correction enregistrée, à vérifier' : r.statut === 'Validé' ? 'Enregistré' : 'Enregistré, à vérifier'}</h2>
        ${r.alertes.length ? `<p class="mut">L'administrateur va regarder :</p>${r.alertes.map((a) => `<div class="alert warn" style="text-align:left">${esc(a)}</div>`).join('')}` : '<p class="mut">Tu reçois une copie par e-mail.</p>'}
        <button class="btn" id="ok">Retour au tableau de bord</button></div>`);
      document.getElementById('ok').onclick = () => accueil(true);
      victoire();
    } catch (e) {
      if (e.horsLigne && !s.id) return mettreEnAttente(false, e.lent);
      formulaire(e.message === 'DOUBLON' ? 'Ce ticket existe déjà.' : e.lent ? 'Le serveur met trop de temps à répondre. Regarde dans Historique si ta correction est passée avant de recommencer.' : e.horsLigne ? 'Pas de réseau : réessaie plus tard.' : e.message);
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
  function mettreEnAttente(brouillon, lent) {
    const s = saisie, l = attente().filter((x) => x.cle !== s.att);
    l.push({ cle: s.att || Date.now().toString(36), envoi_id: s.envoi_id || numero(), mail, type: s.type, valeurs: s.valeurs, ia: s.ia, ticket: s.ticket, compteur: s.compteur, src: s.src, emp: s.emp, brouillon: !!brouillon, erreur: '' });
    if (!ecrireAttente(l)) return formulaire('Mémoire du téléphone pleine : envoie d\'abord les pleins en attente.');
    cadre('p', `<div class="c" style="text-align:center;padding:24px"><div style="font-size:44px">⏳</div><h2 style="margin:6px 0">${brouillon ? 'Plein gardé pour plus tard' : 'En attente d\'envoi'}</h2>
      <p class="mut">${brouillon ? 'Tes photos sont gardées. Termine-le depuis l\'accueil quand tu auras du réseau.' : lent ? 'Le serveur met du temps à répondre. Ton plein est gardé sur ce téléphone et l\'appli vérifie toute seule qu\'il est bien enregistré : ne le refais pas.' : 'Pas de réseau : il partira tout seul dès que le réseau revient, l\'appli ouverte.'}</p>
      <button class="btn" id="ok">Retour au tableau de bord</button></div>`);
    document.getElementById('ok').onclick = () => accueil();
  }
  /** Rouvre un plein gardé (brouillon ou refusé par le serveur) dans le formulaire. */
  function reprendre(cle) {
    const x = attente().find((y) => y.cle === cle);
    if (!x) return accueil();
    saisie = { att: x.cle, envoi_id: x.erreur ? undefined : x.envoi_id, type: x.type, ticket: x.ticket, compteur: x.compteur, valeurs: x.valeurs, ia: x.ia, src: x.src || {}, emp: x.emp || {} };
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
          await api('enregistrer', { envoi_id: x.envoi_id || undefined, type: x.type, valeurs: x.valeurs, ia: x.ia, ticket: x.ticket, compteurPhoto: x.compteur, sources: x.src, empreintes: x.emp });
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
        const r = await attendre('Envoi…', () => envoyerUneFois('envoyerDocument', { k: d.k, date: e.date, categories: e.cats, photo: e.photo, photo2: e.photo2, ia: e.ia }));
        docs = r.docs; data.reste = docs.filter((x) => x.etat === 'manquant' || x.etat === 'echu').map((x) => x.nom);
        listeDocs(d.nom + ' envoyé. L\'administrateur va le vérifier.');
      } catch (er) { formDoc(relancer(er, 'Pas de réseau : réessaie dans un moment.')); }
    };
  }

  /* ---------- Problèmes sur le véhicule : signalement, compte à rebours, réparation (facture) ou annulation ---------- */
  let ref = null, sig = null, rep = null, ann = null;
  const URG_CL = { panne: 'bad', urgent: 'warn', mois: 'info' };
  const s_ = (n) => (n > 1 ? 's' : '');
  /** Pastille du compte à rebours : reste N jours, aujourd'hui, ou retard. */
  function rebours(x) {
    const r = x.reste;
    return r < 0 ? ['En retard de ' + (-r) + ' jour' + s_(-r), 'bad'] : r === 0 ? ['À réparer aujourd\'hui', 'warn'] : ['Reste ' + r + ' jour' + s_(r), r <= 1 ? 'warn' : 'ok'];
  }
  function barre(x) {
    const [t, cl] = rebours(x), p = x.delai ? Math.min(100, Math.max(4, Math.round((x.delai - x.reste) / x.delai * 100))) : 100;
    return { t, cl, html: `<div class="bar"><span style="width:${p}%;background:var(--${cl === 'ok' ? 'sec' : cl})"></span></div>` };
  }
  function blocProblemes() {
    const L = data.problemes || [];
    const liste = L.map((x) => { const b = barre(x); return `<button class="pbo ${URG_CL[x.urgence] || ''}" data-pb="${esc(x.id)}"><div class="row"><b>${esc(x.problemes.join(', '))}</b><span class="pill ${b.cl}">${b.t}</span></div>${b.html}<span class="mut">Signalé le ${fd(x.signale_le.slice(0, 10))} · ${esc(x.urgence_nom)}</span></button>`; }).join('');
    return `<button class="sig" id="sig"><span>!</span><div><b>Signaler un problème</b><br><small>Panne, choc, voyant, pneu… avec photos</small></div></button>
      ${L.length ? `<div class="c"><h3>Mes problèmes en cours (${L.length})</h3>${liste}<div class="mut">Touche un problème quand il est réparé.</div></div>` : ''}
      <button class="btn lite" id="mespb" style="margin:0 0 10px">Tous mes signalements</button>`;
  }
  function brancherProblemes() {
    const b = document.getElementById('sig'); if (b) b.onclick = () => signaler();
    const m = document.getElementById('mespb'); if (m) m.onclick = () => mesProblemes();
    A.querySelectorAll('[data-pb]').forEach((x) => x.onclick = () => detailProbleme((data.problemes || []).find((p) => p.id === x.dataset.pb)));
  }
  async function chargerRef() {
    const r = await attendre('Chargement…', () => api('problemes'));
    ref = r; return r;
  }
  const retour = (t = 'Accueil') => `<button class="btn lite" id="ret" style="margin:0 0 10px">‹ ${t}</button>`;
  function brancherRetour(f) { const r = document.getElementById('ret'); if (r) r.onclick = f || (() => accueil()); }

  async function signaler() {
    if (!ref) { try { await chargerRef(); } catch (e) { return cadre('a', `${retour()}<div class="c">${esc(e.horsLigne ? 'Pas de réseau : le signalement a besoin du réseau. Appelle le bureau si c\'est urgent.' : e.message)}</div>`), brancherRetour(); } }
    sig = { urgence: '', pbs: [], photos: [], details: '', compteur: '' };
    formSignal();
  }
  function formSignal(msg = '') {
    const g = sig, u = data.vehicule.type === 'chariot' ? 'h' : 'km';
    cadre('a', `${retour()}<h2 style="margin:4px 4px 10px">Signaler un problème</h2>
      <div class="c"><h3>1. C'est grave ?</h3>${ref.urgences.map((x) => `<button class="urg ${URG_CL[x.k]} ${g.urgence === x.k ? 'on' : ''}" data-u="${x.k}"><b>${esc(x.nom)}</b><span class="mut">${esc(x.texte)}</span></button>`).join('')}</div>
      <div class="c"><h3>2. Quel problème ? (plusieurs choix possibles)</h3>${ref.liste.map(([t, l]) => `<div class="mut" style="margin:8px 0 4px;font-weight:700">${esc(t)}</div><div class="chips">${l.map((p) => `<button data-p="${esc(p)}" class="${g.pbs.includes(p) ? 'on' : ''}">${esc(p)}</button>`).join('')}</div>`).join('')}</div>
      <div class="c"><h3>3. Photos (jusqu'à 4)</h3><div class="vign">${g.photos.map((p, i) => `<button data-rm="${i}" title="Retirer"><img src="data:image/jpeg;base64,${p}" alt=""><i>✕</i></button>`).join('')}</div>
        ${g.photos.length < 4 ? `<div class="shotg"><label class="shot"><span style="font-size:28px">📷</span><span><b>Ajouter une photo</b><br><span class="mut">Le problème, le voyant, le pneu…</span></span><input type="file" accept="image/*" capture="environment" data-ph></label><label class="gal"><i>🖼️</i>Galerie<input type="file" accept="image/*" data-ph></label></div>` : ''}</div>
      <div class="c"><h3>4. Explique (facultatif)</h3><textarea id="det" rows="3" placeholder="Depuis quand, où, ce que tu entends ou vois…">${esc(g.details)}</textarea>
        <div class="f" style="margin-top:8px"><label style="grid-column:1/-1">Compteur (${u}, facultatif)<input id="cpt" inputmode="numeric" value="${esc(g.compteur)}" placeholder="${nf(data.vehicule.compteur)}"></label></div></div>
      <div class="err">${esc(msg)}</div>
      <button class="btn rouge" id="envsig">Envoyer le signalement</button>
      <p class="mut">Le bureau reçoit un e-mail avec tes photos, et toi une copie.</p>`);
    brancherRetour();
    const garder = () => { g.details = document.getElementById('det').value; g.compteur = document.getElementById('cpt').value; };
    A.querySelectorAll('[data-u]').forEach((b) => b.onclick = () => { garder(); g.urgence = b.dataset.u; formSignal(); });
    A.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => { const p = b.dataset.p; g.pbs = g.pbs.includes(p) ? g.pbs.filter((x) => x !== p) : [...g.pbs, p]; b.classList.toggle('on'); });
    A.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { garder(); g.photos.splice(+b.dataset.rm, 1); formSignal(); });
    A.querySelectorAll('[data-ph]').forEach((i) => i.onchange = async () => { garder(); if (i.files[0] && g.photos.length < 4) g.photos.push(await compresser(i.files[0])); formSignal(); });
    document.getElementById('envsig').onclick = async () => {
      garder();
      if (!g.urgence) return formSignal('Choisis d\'abord si c\'est grave (étape 1).');
      if (!g.pbs.length) return formSignal('Coche au moins un problème (étape 2).');
      if (g.pbs.includes('Autre') && !g.details.trim()) return formSignal('Tu as coché « Autre » : explique le problème (étape 4).');
      try {
        const r = await attendre('Envoi…', () => envoyerUneFois('signaler', { urgence: g.urgence, problemes: g.pbs, photos: g.photos, details: g.details, compteur: g.compteur }));
        data.problemes = [r.probleme, ...(data.problemes || [])];
        const x = r.probleme, b = barre(x);
        cadre('a', `<div class="c" style="text-align:center;padding:24px"><div style="font-size:44px">📨</div><h2 style="margin:6px 0">Signalement envoyé</h2>
          <p class="mut">Le bureau a reçu ton signalement « ${esc(x.urgence_nom)} »${x.nb_photos ? ' avec ' + x.nb_photos + ' photo' + s_(x.nb_photos) : ''}. Tu as une copie par e-mail.</p>
          <div class="c" style="text-align:left"><div class="row"><b>À réparer avant le ${fd(x.echeance)}</b><span class="pill ${b.cl}">${b.t}</span></div>${b.html}<div class="mut">Une fois réparé, reviens ici et touche « Réparation effectuée ».</div></div>
          <button class="btn" id="ok">Retour à l'accueil</button></div>`);
        document.getElementById('ok').onclick = () => accueil();
      } catch (e) { formSignal(relancer(e, 'Pas de réseau : réessaie dans un moment, ou appelle le bureau si c\'est urgent.')); }
    };
  }

  function detailProbleme(x) {
    if (!x) return accueil();
    const b = barre(x);
    cadre('a', `${retour()}<div class="c"><div class="row"><h3 style="margin:0">${esc(x.urgence_nom)}</h3><span class="pill ${b.cl}">${b.t}</span></div>
      <h2 style="margin:6px 0">${esc(x.problemes.join(', '))}</h2>${b.html}
      <div class="dl"><span class="mut">Signalé le</span><span>${fd(x.signale_le.slice(0, 10))}</span><span class="mut">À réparer avant le</span><span>${fd(x.echeance)}</span>
      ${x.details ? `<span class="mut">Détails</span><span>${esc(x.details)}</span>` : ''}<span class="mut">Photos</span><span>${x.nb_photos || 'aucune'}</span>${x.rappels ? `<span class="mut">Rappels envoyés</span><span>${x.rappels}</span>` : ''}</div></div>
      <button class="btn vert" id="rep">✓ Réparation effectuée</button>
      <button class="btn lite" id="ann">Annuler le signalement</button>
      <p class="mut">Après le délai, un rappel part au bureau chaque semaine tant que ce n'est pas réparé.</p>`);
    brancherRetour();
    document.getElementById('rep').onclick = () => { rep = { x, factures: [], montant: '', garage: '', travaux: '', compteur: '' }; formReparation(); };
    document.getElementById('ann').onclick = async () => { if (!ref) { try { await chargerRef(); } catch (e) { return alert(e.message); } } ann = { x, motif: '', texte: '' }; formAnnulation(); };
  }

  /** Facture : un PDF part tel quel (8 Mo au plus), une photo est réduite en JPEG. */
  async function fichier64(f) {
    if (f.type !== 'application/pdf') return { b64: await compresser(f), mime: 'image/jpeg', nom: 'Photo' };
    if (f.size > 8e6) throw new Error('PDF trop lourd (8 Mo au maximum) : prends plutôt une photo.');
    const u = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f); });
    return { b64: u.split(',')[1], mime: 'application/pdf', nom: f.name || 'facture.pdf' };
  }
  function formReparation(msg = '') {
    const r = rep, u = data.vehicule.type === 'chariot' ? 'h' : 'km';
    cadre('a', `${retour('Le problème')}<h2 style="margin:4px 4px 10px">Réparation effectuée</h2>
      <div class="c"><h3>${esc(r.x.problemes.join(', '))}</h3><div class="mut">Signalé le ${fd(r.x.signale_le.slice(0, 10))}</div></div>
      <div class="c"><h3>1. La facture (obligatoire)</h3><div class="vign">${r.factures.map((f, i) => `<button data-rm="${i}" title="Retirer">${f.mime === 'application/pdf' ? `<span class="pdf">PDF</span>` : `<img src="data:image/jpeg;base64,${f.b64}" alt="">`}<i>✕</i></button>`).join('')}</div>
        ${r.factures.length < 3 ? `<div class="shotg"><label class="shot ${r.factures.length ? 'done' : ''}"><span style="font-size:28px">🧾</span><span><b>${r.factures.length ? 'Ajouter une page' : 'Photographier la facture'}</b><br><span class="mut">À plat, bien lisible</span></span><input type="file" accept="image/*" capture="environment" data-fa></label><label class="gal"><i>📎</i>Photo ou PDF<input type="file" accept="image/*,application/pdf" data-fa></label></div>` : ''}</div>
      <div class="c"><h3>2. Les détails</h3><div class="f"><label>Montant TTC (DT)<input id="mt" inputmode="decimal" value="${esc(r.montant)}"><small id="mtl">${lu(r.montant)}</small></label><label>Compteur (${u})<input id="cpt" inputmode="numeric" value="${esc(r.compteur)}"></label>
        <label style="grid-column:1/-1">Garage<input id="gar" value="${esc(r.garage)}" placeholder="Nom du garage ou du mécanicien"></label></div>
        <label class="mut" style="display:block;margin-top:8px">Travaux faits<textarea id="trv" rows="2" placeholder="Plaquettes changées, pneu réparé…">${esc(r.travaux)}</textarea></label></div>
      <div class="err">${esc(msg)}</div><button class="btn vert" id="clore">Envoyer la facture et clôturer</button>
      <p class="mut">La facture part au bureau par e-mail et le signalement se ferme.</p>`);
    const garder = () => { r.montant = document.getElementById('mt').value; r.compteur = document.getElementById('cpt').value; r.garage = document.getElementById('gar').value; r.travaux = document.getElementById('trv').value; };
    brancherRetour(() => detailProbleme(r.x));
    document.getElementById('mt').oninput = (e) => { document.getElementById('mtl').textContent = lu(e.target.value); };
    A.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { garder(); r.factures.splice(+b.dataset.rm, 1); formReparation(); });
    A.querySelectorAll('[data-fa]').forEach((i) => i.onchange = async () => {
      garder();
      try { if (i.files[0] && r.factures.length < 3) r.factures.push(await fichier64(i.files[0])); formReparation(); } catch (e) { formReparation(e.message); }
    });
    document.getElementById('clore').onclick = async () => {
      garder();
      if (!r.factures.length) return formReparation('Ajoute la facture (photo ou PDF).');
      if (!(parseFloat(String(r.montant).replace(/\s/g, '').replace(',', '.')) > 0)) return formReparation('Indique le montant de la facture.');
      try {
        const x = await attendre('Envoi de la facture…', () => envoyerUneFois('reparer', { id: r.x.id, factures: r.factures.map(({ b64, mime }) => ({ b64, mime })), montant: r.montant, garage: r.garage, travaux: r.travaux, compteur: r.compteur }));
        data.problemes = x.problemes.filter((p) => p.statut === 'Ouvert');
        cadre('a', `<div class="c" style="text-align:center;padding:24px"><div class="bravo"><img class="mascotte" src="icon-192.png" alt=""><span class="coche">✓</span></div><h2 style="margin:6px 0">Problème résolu</h2>
          <p class="mut">Réparation enregistrée, facture envoyée au bureau. Le signalement est clôturé. Bravo !</p><button class="btn" id="ok">Retour à l'accueil</button></div>`);
        document.getElementById('ok').onclick = () => accueil(true);
        victoire();
      } catch (e) { formReparation(relancer(e, 'Pas de réseau : réessaie dans un moment.')); }
    };
  }

  function formAnnulation(msg = '') {
    const a = ann;
    cadre('a', `${retour('Le problème')}<h2 style="margin:4px 4px 10px">Annuler le signalement</h2>
      <div class="c"><h3>${esc(a.x.problemes.join(', '))}</h3><div class="mut">Signalé le ${fd(a.x.signale_le.slice(0, 10))}</div></div>
      <div class="c"><h3>Pourquoi ?</h3><div class="chips">${ref.motifs.map((m) => `<button data-m="${esc(m)}" class="${a.motif === m ? 'on' : ''}">${esc(m)}</button>`).join('')}</div>
        <textarea id="txt" rows="2" style="margin-top:8px" placeholder="${a.motif === 'Autre' ? 'Explique (obligatoire)' : 'Précision (facultatif)'}">${esc(a.texte)}</textarea></div>
      <div class="err">${esc(msg)}</div><button class="btn rouge" id="okann">Annuler le signalement</button>
      <p class="mut">Le bureau est prévenu par e-mail. Les rappels s'arrêtent.</p>`);
    brancherRetour(() => detailProbleme(a.x));
    const garder = () => { a.texte = document.getElementById('txt').value; };
    A.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => { garder(); a.motif = b.dataset.m; formAnnulation(); });
    document.getElementById('okann').onclick = async () => {
      garder();
      if (!a.motif) return formAnnulation('Choisis une raison.');
      if (a.motif === 'Autre' && !a.texte.trim()) return formAnnulation('Explique pourquoi tu annules.');
      try {
        const x = await attendre('Annulation…', () => envoyerUneFois('annulerProbleme', { id: a.x.id, motif: a.motif, texte: a.texte }));
        data.problemes = x.problemes.filter((p) => p.statut === 'Ouvert');
        accueil();
      } catch (e) { formAnnulation(relancer(e, 'Pas de réseau : réessaie dans un moment.')); }
    };
  }

  async function mesProblemes() {
    try { await chargerRef(); } catch (e) { return cadre('a', `${retour()}<div class="c">${esc(e.message)}</div>`), brancherRetour(); }
    const L = ref.problemes;
    cadre('a', `${retour()}<h2 style="margin:4px 4px 10px">Mes signalements</h2>${L.length ? L.map((x) => {
      const pill = x.statut === 'Ouvert' ? `<span class="pill ${rebours(x)[1]}">${rebours(x)[0]}</span>` : x.statut === 'Réparé' ? `<span class="pill ok">Réparé le ${fd(x.clos_le.slice(0, 10))}</span>` : `<span class="pill">Annulé</span>`;
      return `<div class="c${x.statut === 'Annulé' ? ' barre' : ''}" ${x.statut === 'Ouvert' ? `data-pb="${esc(x.id)}" style="cursor:pointer"` : ''}><div class="row"><b>${esc(x.problemes.join(', '))}</b>${pill}</div><div class="mut">Signalé le ${fd(x.signale_le.slice(0, 10))} · ${esc(x.urgence_nom)}${x.montant !== '' ? ' · ' + nf(x.montant, 3) + ' DT' : ''}${x.motif ? ' · ' + esc(x.motif) : ''}</div></div>`;
    }).join('') : '<div class="c mut">Aucun signalement pour l\'instant.</div>'}`);
    brancherRetour();
    A.querySelectorAll('[data-pb]').forEach((x) => x.onclick = () => detailProbleme(L.find((p) => p.id === x.dataset.pb)));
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

  /* ---------- Messages du bureau (notifications OneSignal) ----------
   * Le bandeau « Activer » est seulement dans la page Notifications ; il revient tant que ce n'est pas activé (choix de Fares, 20/12/2026).
   * L'accueil vérifie en silence l'abonnement (notifications coupées dans les réglages, nouveau téléphone).
   * Sur iPhone, Apple n'envoie de notifications qu'à l'appli ajoutée à l'écran d'accueil (iOS 16.4 ou plus récent). */
  const PUSH = { os: null, chargement: null, attente: false, msg: '' };
  const estIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installee = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  function etatPush() {
    const p = data && data.push;
    if (!p || !p.app) return '';
    if (estIos() && !installee()) return 'ios';
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return estIos() ? 'ios-maj' : 'impossible';
    if (Notification.permission === 'denied') return 'refus';
    if (Notification.permission === 'granted' && p.id) return 'ok';
    return 'activer';
  }
  function bandeauPush() {
    const e = etatPush(), m = PUSH.msg ? `<p class="err">${esc(PUSH.msg)}</p>` : '';
    if (e === 'ios') return `<div class="ban" id="ban-push"><b>🔔 Recevoir les messages du bureau</b><p>Sur iPhone, il faut d'abord mettre l'appli sur l'écran d'accueil :</p>
      <ol><li>Touche <span class="ios">⬆︎</span> (Partager) en bas de Safari.</li><li>Choisis <span class="ios">⊞</span> « Sur l'écran d'accueil », puis « Ajouter ».</li><li>Ferme Safari et ouvre l'appli depuis la nouvelle icône EJEM Carburant.</li></ol></div>`;
    if (e === 'ios-maj') return `<div class="ban" id="ban-push"><b>🔔 Messages du bureau</b><p>Ton iPhone est trop ancien pour recevoir les messages : fais la mise à jour (Réglages › Général › Mise à jour logicielle, iOS 16.4 ou plus).</p></div>`;
    if (e === 'impossible') return `<div class="ban" id="ban-push"><b>🔔 Messages du bureau</b><p>Ce navigateur ne reçoit pas les notifications. Ouvre l'appli avec Chrome (Android) ou depuis l'écran d'accueil (iPhone).</p></div>`;
    if (e === 'refus') return `<div class="ban bad" id="ban-push"><b>🔕 Messages du bureau bloqués</b><p>Tu as refusé les notifications. Pour les réactiver : ${estIos() ? 'Réglages › Notifications › EJEM Carburant › Autoriser' : 'appui long sur l\'icône de l\'appli › Infos sur l\'appli › Notifications › Autoriser'}, puis rouvre l'appli.</p></div>`;
    if (e === 'activer') return `<div class="ban" id="ban-push"><b>🔔 Activer les messages du bureau</b><p>Le bureau t'envoie ici les consignes importantes (routes, horaires, rappels).</p>${m}<button class="btn sec" id="push-act" style="margin-top:0" ${PUSH.attente ? 'disabled' : ''}>${PUSH.attente ? 'Un instant…' : 'Activer'}</button></div>`;
    return '';
  }
  /** Charge le programme OneSignal (une fois). Son fichier de service est dans push/onesignal/ pour ne pas gêner sw.js (appli hors ligne). */
  function chargerOneSignal() {
    if (PUSH.chargement) return PUSH.chargement;
    PUSH.chargement = new Promise((ok, ko) => {
      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(async (OS) => {
        try {
          const base = location.pathname.replace(/[^/]*$/, '');
          await OS.init({ appId: data.push.app, serviceWorkerPath: base.slice(1) + 'push/onesignal/OneSignalSDKWorker.js', serviceWorkerParam: { scope: base + 'push/onesignal/' } });
          PUSH.os = OS; ok(OS);
        } catch (e) { ko(e); }
      });
      const sc = document.createElement('script');
      sc.src = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js'; sc.defer = true;
      sc.onerror = () => ko(new Error('Notifications bloquées sur ce téléphone : vérifie le réseau, puis le « DNS privé » (Paramètres › Connexions) ou un bloqueur de pub. Tes messages restent dans l\'onglet Notifications.'));
      document.head.append(sc);
    });
    PUSH.chargement.catch(() => { PUSH.chargement = null; });
    return PUSH.chargement;
  }
  /** Dit au serveur quel abonnement a ce téléphone (vide = plus de notifications) : c'est ce qui donne le ✓ ou ✗ dans l'admin. */
  async function synchroPush(id) {
    id = id || '';
    if (id === (data.push.id || '')) return;
    await api('push', { id });
    data.push.id = id;
  }
  const abonnement = (OS) => OS.User.PushSubscription.optedIn && OS.User.PushSubscription.id ? OS.User.PushSubscription.id : '';
  function brancherPush(horsLigne) {
    const e = etatPush();
    if (!e || horsLigne) return;
    // Notifications coupées depuis les réglages : l'admin doit voir ✗.
    // (Pas sur l'état « ios » : Safari et l'appli de l'écran d'accueil sont deux mondes séparés sur le même iPhone.)
    if (data.push.id && (e === 'refus' || e === 'activer')) synchroPush('').catch(() => { });
    if (e === 'ok' || (e === 'activer' && Notification.permission === 'granted')) {
      // Déjà autorisé : on vérifie en silence que l'abonnement connu est toujours le bon (nouveau téléphone, jeton renouvelé).
      chargerOneSignal().then(async (OS) => { const id = abonnement(OS) || (await OS.User.PushSubscription.optIn(), abonnement(OS)); await synchroPush(id); if (etatPush() !== e) majBandeauPush(); }).catch(() => { });
    } else if (e === 'activer') chargerOneSignal().catch(() => { }); // prêt avant l'appui : iPhone exige la demande pendant l'appui
    const b = document.getElementById('push-act');
    if (b) b.onclick = () => activerPush();
  }
  function majBandeauPush() {
    const ban = document.getElementById('ban-push'), html = bandeauPush();
    if (ban) { if (html) ban.outerHTML = html; else ban.remove(); }
    const b = document.getElementById('push-act'); if (b) b.onclick = () => activerPush();
  }
  async function activerPush() {
    PUSH.msg = '';
    try {
      const OS = PUSH.os || await chargerOneSignal();
      const accord = await OS.Notifications.requestPermission();
      PUSH.attente = true; majBandeauPush();
      if (accord === false || Notification.permission !== 'granted') { PUSH.attente = false; return majBandeauPush(); }
      let id = abonnement(OS);
      for (let i = 0; !id && i < 20; i++) { await new Promise((r) => setTimeout(r, 500)); id = abonnement(OS); }
      if (!id) throw new Error('Activation pas terminée : réessaie dans un moment');
      await synchroPush(id);
      PUSH.attente = false; majBandeauPush();
      const t = document.createElement('div'); t.className = 'toast'; t.textContent = '✓ Messages du bureau activés'; document.body.append(t); setTimeout(() => t.remove(), 2200);
    } catch (e) { PUSH.attente = false; PUSH.msg = e.message; majBandeauPush(); }
  }

  /* ---------- Page Notifications : messages du bureau, nouvelles versions et rappels (3 mois), même sans notifications activées ---------- */
  const nonLus = () => (data && data.push && +data.push.nonLus) || 0;
  const TYPES_N = { bureau: ['Message du bureau', 'nb'], version: ['Nouvelle version', 'nv'], rappel: ['Rappel', 'nr'] };
  let filtreN = 'tout';
  async function notifications() {
    let r;
    try { r = await attendre('Chargement…', () => api('notifs')); }
    catch (e) { cadre('n', `<div class="alert warn">${esc(e.horsLigne ? '📵 Pas de réseau : les notifications s\'affichent quand le téléphone est connecté.' : e.message)}</div>`); return; }
    if (data.push) data.push.nonLus = 0;
    const dessiner = () => {
      const liste = r.notifs.filter((n) => filtreN === 'tout' || n.type === filtreN);
      cadre('n', `${bandeauPush()}<div class="seg filtre">${[['tout', 'Tout'], ['bureau', 'Bureau'], ['version', 'Versions'], ['rappel', 'Rappels']].map(([k, t]) => `<button data-fn="${k}" class="${k === filtreN ? 'on' : ''}">${t}</button>`).join('')}</div>
        ${liste.map((n) => { const [lib, k] = TYPES_N[n.type] || TYPES_N.bureau, neuf = n.le > r.vu; return `<div class="c nf ${k}${neuf ? ' neuf' : ''}"><div class="row"><b class="t">${lib}${neuf ? ' <span class="pill bad">nouveau</span>' : ''}</b><span class="mut">${esc(quandN(n.le))}</span></div><div>${esc(n.texte)}</div></div>`; }).join('') || '<div class="c mut">Rien pour l\'instant.</div>'}
        <div class="mut" style="text-align:center">On garde les 3 derniers mois.</div>`);
      A.querySelectorAll('[data-fn]').forEach((b) => b.onclick = () => { filtreN = b.dataset.fn; dessiner(); });
      brancherPush(false);
    };
    dessiner();
  }
  const quandN = (iso) => { const d = new Date(iso); if (isNaN(d)) return ''; const h = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }), j = d.toLocaleDateString('sv-SE'), auj = new Date().toLocaleDateString('sv-SE'); return j === auj ? 'aujourd\'hui, ' + h : d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + ', ' + h; };

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  // Une notification touchée ouvre l'appli sur #notifs : on montre directement la page Notifications.
  if (jeton) accueil().then(() => { if (location.hash === '#notifs' && data) { history.replaceState(null, '', location.pathname); notifications(); } });
  else login();
  window.addEventListener('hashchange', () => { if (location.hash === '#notifs' && data && jeton) { history.replaceState(null, '', location.pathname); notifications(); } });
})();
