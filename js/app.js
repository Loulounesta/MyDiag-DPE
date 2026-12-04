/* ==========================================================================
   MyDiag Terrain — application (v10)
   Refonte autour de quatre usages de terrain : fenêtres, surfaces, plans
   (trois méthodes) et photos d'équipements, plus l'export.
   Un seul fichier, sans framework. Sections :
     0. Utilitaires (toast, dialogue, délégation d'événements)
     1. Couche plateforme (fichiers, appareil photo)
     2. Persistance (base + store médias, sauvegarde différée)
     3. Navigation (zones, sous-vues, historique)
     4. Listes de saisie (menuiseries, parois)
     5. Dossier (nom, référence) et documents
     6. Lots (facultatifs)
     7. Fenêtres et parois (formulaires, barre d'action, listes, croquis des murs)
     8. Surfaces habitables
     9. Totaux
    10. Calculatrice sous combles
    11. Photos d'équipements
    12. Export / import
    13. Démarrage
   ========================================================================== */
'use strict';

/* ==========================================================================
   0. UTILITAIRES
   ========================================================================== */
const $ = id => document.getElementById(id);
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function horodatage() { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; }
function dataURLtoBlob(dataURL) {
    const parts = dataURL.split(',');
    const mime = (parts[0].match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
    const bin = atob(parts[1] || ''); const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
}

// --- Toast (non bloquant, avec action optionnelle : annulation, confirmation légère) ---
let toastTimer = null;
function toast(msg, opts = {}) {
    const el = $('sys-toast'); if (!el) return;
    clearTimeout(toastTimer);
    el.innerHTML = `<span class="toast-msg">${esc(msg)}</span>`;
    if (opts.action) {
        const b = document.createElement('button');
        b.className = 'toast-btn'; b.type = 'button'; b.textContent = opts.action.label;
        b.onclick = () => { fermerToast(); opts.action.fn(); };
        el.appendChild(b);
    }
    el.classList.add('show');
    toastTimer = setTimeout(fermerToast, opts.duree || (opts.action ? 5000 : 2500));
}
function fermerToast() { const el = $('sys-toast'); if (el) el.classList.remove('show'); }
function toastAnnuler(msg, annuler) { toast(msg, { action: { label: 'Annuler', fn: annuler } }); }

// --- Dialogue natif <dialog> (remplace confirm/alert bloquants) ---
const Dialogue = {
    _supporte() { const d = $('dlg'); return !!(d && typeof d.showModal === 'function'); },
    _ouvrir(html) {
        return new Promise(resolve => {
            const dlg = $('dlg'); dlg.innerHTML = html;
            const onClose = () => { dlg.removeEventListener('close', onClose); resolve(false); };
            const fin = v => { dlg.removeEventListener('close', onClose); dlg.close(); resolve(v); };
            dlg.querySelectorAll('[data-val]').forEach(b => { b.onclick = () => fin(b.dataset.val === '1'); });
            dlg.showModal();
            // close() diffère son événement : on n'écoute qu'ensuite, sinon la fermeture
            // du dialogue précédent annulerait aussitôt celui-ci lors d'un enchaînement.
            setTimeout(() => { if (dlg.open) dlg.addEventListener('close', onClose); }, 0);
            const okBtn = dlg.querySelector('.dlg-ok'); if (okBtn) okBtn.focus();
        });
    },
    confirmer({ titre = 'Confirmation', message = '', ok = 'Confirmer', annuler = 'Annuler', danger = false } = {}) {
        if (!this._supporte()) return Promise.resolve(window.confirm((titre ? titre + '\n\n' : '') + message));
        return this._ouvrir(`
            <div class="dlg-body"><div class="dlg-title">${esc(titre)}</div><div class="dlg-msg">${esc(message)}</div></div>
            <div class="dlg-actions"><button type="button" class="dlg-cancel" data-val="0">${esc(annuler)}</button><button type="button" class="dlg-ok ${danger ? 'danger' : ''}" data-val="1">${esc(ok)}</button></div>`);
    },
    // Sélection d'une valeur dans une liste ; retourne la valeur choisie ou null.
    choisir({ titre = 'Choisir', message = '', options = [], valeur = '', ok = 'Valider', annuler = 'Annuler' } = {}) {
        if (!this._supporte()) { const r = window.prompt((message ? message + '\n' : '') + options.map((o, i) => `${i + 1}. ${o.label}`).join('\n')); const i = parseInt(r) - 1; return Promise.resolve(options[i] ? options[i].value : null); }
        const html = `
            <div class="dlg-body"><div class="dlg-title">${esc(titre)}</div>${message ? `<div class="dlg-msg">${esc(message)}</div>` : ''}
                <select class="dlg-select" id="dlg-choix">${options.map(o => `<option value="${esc(o.value)}" ${o.value === valeur ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div>
            <div class="dlg-actions"><button type="button" class="dlg-cancel" data-val="0">${esc(annuler)}</button><button type="button" class="dlg-ok" data-val="1">${esc(ok)}</button></div>`;
        const sel = () => { const e = $('dlg-choix'); return e ? e.value : null; };
        let choix = valeur;
        const p = this._ouvrir(html);
        const dlg = $('dlg'); const e = $('dlg-choix'); if (e) { choix = e.value; e.onchange = () => { choix = e.value; }; }
        return p.then(v => v ? (sel() ?? choix) : null);
    },
    // Plusieurs champs en une boîte ; retourne un objet {id: valeur} ou null.
    formulaire({ titre = 'Saisie', message = '', champs = [], ok = 'Valider', annuler = 'Annuler' } = {}) {
        if (!this._supporte()) {
            const res = {};
            for (const c of champs) {
                const r = window.prompt(c.label, c.valeur || '');
                if (r === null) return Promise.resolve(null);
                res[c.id] = c.type === 'number' ? String(r).replace(',', '.') : r;
            }
            return Promise.resolve(res);
        }
        const html = `
            <div class="dlg-body"><div class="dlg-title">${esc(titre)}</div>${message ? `<div class="dlg-msg">${esc(message)}</div>` : ''}
                ${champs.map(c => `<label class="dlg-label">${esc(c.label)}
                    <input class="dlg-select" id="dlg-c-${esc(c.id)}" type="${c.type === 'number' ? 'number' : 'text'}" ${c.type === 'number' ? 'inputmode="decimal" step="any"' : ''} value="${esc(c.valeur || '')}" placeholder="${esc(c.placeholder || '')}" enterkeyhint="done"></label>`).join('')}
            </div>
            <div class="dlg-actions"><button type="button" class="dlg-cancel" data-val="0">${esc(annuler)}</button><button type="button" class="dlg-ok" data-val="1">${esc(ok)}</button></div>`;
        const p = this._ouvrir(html);
        const premier = $(`dlg-c-${champs[0] && champs[0].id}`);
        if (premier) {
            premier.focus();
            $('dlg').querySelectorAll('input').forEach(i => { i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const b = $('dlg').querySelector('.dlg-ok'); if (b) b.click(); } }; });
        }
        const lire = () => { const r = {}; champs.forEach(c => { const el = $(`dlg-c-${c.id}`); r[c.id] = el ? (c.type === 'number' ? String(el.value).replace(',', '.') : el.value) : ''; }); return r; };
        let valeurs = lire();
        $('dlg').querySelectorAll('input').forEach(i => { i.oninput = () => { valeurs = lire(); }; });
        return p.then(v => v ? valeurs : null);
    },
    // Saisie d'une valeur numérique ; retourne la valeur ou null.
    saisir({ titre = 'Saisie', message = '', valeur = '', unite = '', ok = 'Valider', annuler = 'Annuler' } = {}) {
        if (!this._supporte()) { const r = window.prompt(message || titre, valeur); return Promise.resolve(r === null ? null : r.replace(',', '.')); }
        const html = `
            <div class="dlg-body"><div class="dlg-title">${esc(titre)}</div>${message ? `<div class="dlg-msg">${esc(message)}</div>` : ''}
                <input type="number" inputmode="decimal" step="any" id="dlg-saisie" class="dlg-select" value="${esc(valeur)}" placeholder="${esc(unite)}" enterkeyhint="done"></div>
            <div class="dlg-actions"><button type="button" class="dlg-cancel" data-val="0">${esc(annuler)}</button><button type="button" class="dlg-ok" data-val="1">${esc(ok)}</button></div>`;
        const p = this._ouvrir(html);
        const champ = $('dlg-saisie');
        if (champ) {
            champ.focus();
            champ.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const b = $('dlg').querySelector('.dlg-ok'); if (b) b.click(); } };
        }
        return p.then(v => { const val = champ ? champ.value : ''; return v && val ? String(val).replace(',', '.') : null; });
    },
    alerter(message, titre = 'Information') {
        if (!this._supporte()) { window.alert(message); return Promise.resolve(true); }
        return this._ouvrir(`
            <div class="dlg-body"><div class="dlg-title">${esc(titre)}</div><div class="dlg-msg">${esc(message)}</div></div>
            <div class="dlg-actions"><button type="button" class="dlg-ok" data-val="1">OK</button></div>`);
    }
};

// --- Délégation d'événements pour le HTML généré dynamiquement ---
// Les éléments portent data-act="nom" (clic) ou data-chg="nom" (changement)
// et leurs paramètres en data-*. Aucun gestionnaire inline n'est ré-attaché à chaque rendu.
const Actions = {};
const Changements = {};
document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const fn = Actions[el.dataset.act]; if (!fn) return;
    e.stopPropagation();
    fn(el.dataset, el, e);
});
document.addEventListener('change', e => {
    const el = e.target.closest('[data-chg]'); if (!el) return;
    const fn = Changements[el.dataset.chg]; if (fn) fn(el.dataset, el, e);
});
// Entrée dans un champ de dimension : passe au champ suivant (data-next) ou valide (data-submit).
document.addEventListener('input', e => { if (e.target && (e.target.id === 'pie-l' || e.target.id === 'pie-larg')) majApercuPiece(); if (e.target && e.target.id === 'pie-nom') renderChipsPieces(); });
document.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const el = e.target; if (!(el instanceof HTMLInputElement)) return;
    if (el.dataset.next) { e.preventDefault(); const n = $(el.dataset.next); if (n) n.focus(); }
    else if (el.dataset.submit) { e.preventDefault(); sauverParoi(el.dataset.submit); }
});

/* ==========================================================================
   1. COUCHE PLATEFORME — unique point de contact avec le système.
   Empaquetée en natif (Capacitor), ces trois fonctions sont les SEULES à remplacer.
   ========================================================================== */
const Plateforme = {
    estNatif() { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); },
    async enregistrerFichier(blob, nomFichier) {
        try {
            if (this.estNatif() && window.CapacitorPlugins && window.CapacitorPlugins.enregistrer) return await window.CapacitorPlugins.enregistrer(blob, nomFichier);
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a'); a.href = url; a.download = nomFichier;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 10000);
            return true;
        } catch (err) { console.error('Enregistrement du fichier impossible :', err); toast('⚠️ Enregistrement impossible : ' + nomFichier); return false; }
    },
    async ouvrirFichier(blob, nomFichier) {
        try {
            if (this.estNatif() && window.CapacitorPlugins && window.CapacitorPlugins.ouvrir) return await window.CapacitorPlugins.ouvrir(blob, nomFichier);
            const url = URL.createObjectURL(blob); window.open(url, '_blank');
            setTimeout(() => URL.revokeObjectURL(url), 60000);
            return true;
        } catch (err) { console.error('Ouverture du fichier impossible :', err); toast('⚠️ Ouverture impossible'); return false; }
    },
    demanderFichier(inputId) { const input = $(inputId); if (input) input.click(); }
};

/* ==========================================================================
   2. PERSISTANCE
   ========================================================================== */
const APP_VERSION = '10.0.0';
const CACHE_VERSION = 'mydiag-v10-0-0'; // doit rester égal à CACHE dans sw.js
const CLE_DB = 'mydiag_v9';
const CLE_DB_ANCIENNE = 'mydiag_v8_10';
const DELAI_SAUVEGARDE = 500;

let db = { copro: {}, docs: [], vmc: {}, chaufCol: {}, ecsCol: {}, appts: [], chaufs: [], ecss: [], murs: [], fens: [], modelesFens: [], portes: [], plfs: [], plas: [], pieces: [], calques: {}, croquis: {}, photos: [] };
let tempPhotos = { chauf: {}, ecs: {} };
let expAppts = {};
const accOuverts = new Set();
let curAppt = null;   // 'copro' ou identifiant de lot
let curNivInt = 0;
let editParoiId = null;
let currentUploadTarget = null;
let totauxSortCol = null; let totauxSortAsc = true;
let lastCalc = {};
let vueActive = 'accueil';
let swReady = false;

function normaliserDb() {
    const defauts = { copro: {}, docs: [], vmc: {}, chaufCol: {}, ecsCol: {}, appts: [], chaufs: [], ecss: [], murs: [], fens: [], modelesFens: [], portes: [], plfs: [], plas: [], pieces: [], calques: {}, croquis: {}, photos: [] };
    for (const k in defauts) if (db[k] == null) db[k] = defauts[k];
}

// --- Store médias : les photos et plans (base64) vivent dans un store séparé.
// La base texte reste minuscule, la sauvegarde instantanée ; les <img> reçoivent
// des URL d'objet plutôt que des data: URL de plusieurs Mo dans le DOM.
const Medias = {
    store: null, cache: new Map(), urls: new Map(),
    init() { this.store = localforage.createInstance({ name: 'mydiag-medias', storeName: 'medias' }); },
    async charger() { this.cache.clear(); try { await this.store.iterate((v, k) => { this.cache.set(k, v); }); } catch (e) { console.error('Store médias illisible', e); } },
    estId(v) { return typeof v === 'string' && v.startsWith('med_'); },
    estInline(v) { return typeof v === 'string' && v.startsWith('data:'); },
    async ajouter(dataURL) {
        const id = 'med_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
        this.cache.set(id, dataURL);
        try { await this.store.setItem(id, dataURL); }
        catch (e) { console.error('Média non enregistré', e); toast('⚠️ Photo non enregistrée — stockage saturé ? Exportez un backup.'); }
        return id;
    },
    get(v) { if (!v) return ''; return this.estId(v) ? (this.cache.get(v) || '') : v; },
    src(v) {
        if (!v) return '';
        if (!this.estId(v)) return v;
        if (this.urls.has(v)) return this.urls.get(v);
        const d = this.cache.get(v); if (!d) return '';
        const u = URL.createObjectURL(dataURLtoBlob(d)); this.urls.set(v, u); return u;
    },
    taille(v) { const d = this.get(v); return d ? d.length * 0.75 : 0; },
    async supprimer(id) {
        this.cache.delete(id);
        const u = this.urls.get(id); if (u) { URL.revokeObjectURL(u); this.urls.delete(id); }
        try { await this.store.removeItem(id); } catch (e) { /* ignoré */ }
    },
    // Tous les emplacements où la base référence un média. Le nettoyage ne garde que
    // ce qui est listé ici, et la sauvegarde JSON n'embarque que cela : un champ
    // oublié serait effacé au bout de 30 s et absent des backups (cas des calques en v9).
    _champs(cb, base = db) {
        (base.docs || []).forEach(d => cb(d, 'data'));
        if (base.chaufCol) cb(base.chaufCol, 'photo'); if (base.ecsCol) cb(base.ecsCol, 'photo');
        (base.chaufs || []).forEach(c => cb(c, 'photo')); (base.ecss || []).forEach(e => cb(e, 'photo'));
        (base.appts || []).forEach(a => { if (a.plans) Object.keys(a.plans).forEach(n => cb(a.plans, n)); });
        Object.values(base.calques || {}).forEach(c => cb(c, 'media'));
        Object.values(base.croquis || {}).forEach(c => cb(c, 'media'));
        (base.photos || []).forEach(p => cb(p, 'media'));
    },
    references() {
        const ids = new Set(); const add = v => { if (this.estId(v)) ids.add(v); };
        this._champs((o, k) => add(o[k]));
        Object.values(tempPhotos.chauf).forEach(add); Object.values(tempPhotos.ecs).forEach(add);
        return ids;
    },
    contientInline() { let r = false; this._champs((o, k) => { if (this.estInline(o[k])) r = true; }); return r; },
    // Déplace les data: URL inline (anciennes versions, backups) vers le store.
    async externaliser() {
        const taches = []; const dejaVus = new Map(); // même contenu (ex. plan présent en doc et sur le lot) => même média
        this._champs((o, k) => { if (this.estInline(o[k])) taches.push(async () => { const d = o[k]; if (!dejaVus.has(d)) dejaVus.set(d, await this.ajouter(d)); o[k] = dejaVus.get(d); }); });
        for (const t of taches) await t();
    },
    // Copie profonde de la base avec les médias ré-inlinés (format de backup compatible v8).
    inliner() {
        const copie = JSON.parse(JSON.stringify(db));
        this._champs((o, k) => { if (this.estId(o[k])) o[k] = this.get(o[k]) || ''; }, copie);
        return copie;
    },
    // Supprime les médias que plus rien ne référence. Un média récent (< 30 s) ou
    // tout juste orphelin est épargné : l'« Annuler » d'une suppression doit
    // retrouver sa photo. Il n'est effacé qu'orphelin depuis plus de 30 s.
    orphelins: new Map(),
    async nettoyer() {
        const refs = this.references(); const maintenant = Date.now(); const seuil = maintenant - 30000;
        for (const id of [...this.cache.keys()]) {
            if (refs.has(id)) { this.orphelins.delete(id); continue; }
            const t = parseInt(id.split('_')[1], 36); if (!isNaN(t) && t > seuil) continue;
            if (!this.orphelins.has(id)) { this.orphelins.set(id, maintenant); continue; }
            if (this.orphelins.get(id) > seuil) continue;
            this.orphelins.delete(id);
            await this.supprimer(id);
        }
    },
    async vider() { this.cache.clear(); this.urls.forEach(u => URL.revokeObjectURL(u)); this.urls.clear(); try { await this.store.clear(); } catch (e) { /* ignoré */ } }
};

// --- Sauvegarde différée : une écriture au plus toutes les 500 ms, forcée quand
// on quitte un champ, change d'onglet ou masque l'application.
let saveTimer = null, saveEnCours = false, saveRedemandee = false, saveEnAttente = false;
function sauvegarderLocal() {
    saveEnAttente = true;
    const v = $('voyant-save'); if (v) v.classList.add('attente');
    clearTimeout(saveTimer); saveTimer = setTimeout(sauvegarderMaintenant, DELAI_SAUVEGARDE);
}
async function sauvegarderMaintenant() {
    clearTimeout(saveTimer); saveTimer = null;
    if (saveEnCours) { saveRedemandee = true; return; }
    saveEnCours = true; saveEnAttente = false;
    const v = $('voyant-save');
    try {
        await localforage.setItem(CLE_DB, db);
        if (v) { v.classList.remove('erreur', 'saved-blink'); if (!saveEnAttente) v.classList.remove('attente'); void v.offsetWidth; v.classList.add('saved-blink'); }
        Medias.nettoyer();
    } catch (err) {
        console.error('Sauvegarde locale impossible :', err);
        if (v) { v.classList.remove('attente', 'saved-blink'); v.classList.add('erreur'); }
        toast('⚠️ SAUVEGARDE IMPOSSIBLE — stockage saturé ? Exportez un backup JSON !', { duree: 5000 });
    } finally {
        saveEnCours = false;
        if (saveRedemandee) { saveRedemandee = false; sauvegarderMaintenant(); }
    }
}
function flushSauvegarde() { if (saveEnAttente || saveTimer) sauvegarderMaintenant(); }
async function sauvegarderManuelle() { await sauvegarderMaintenant(); toast('Sauvegardé ✓'); }
document.addEventListener('focusout', () => { if (saveEnAttente) sauvegarderMaintenant(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSauvegarde(); });
window.addEventListener('pagehide', flushSauvegarde);

/* ==========================================================================
   3. NAVIGATION — 6 zones, sous-vues segmentées, historique navigateur.
   ========================================================================== */
const ZONES = [
    { id: 'dossier', ico: '📁', lbl: 'Dossier', vues: [{ id: 'accueil', lbl: 'Dossier' }] },
    { id: 'fenetres', ico: '🪟', lbl: 'Fenêtres', vues: [{ id: 'fen', lbl: '✏️ Saisie' }, { id: 'recapfen', lbl: '📋 Récapitulatif' }] },
    { id: 'surfaces', ico: '📏', lbl: 'Surfaces', vues: [{ id: 'surfhab', lbl: '🏠 Habitable' }, { id: 'murs', lbl: '🧱 Murs' }, { id: 'plafonds', lbl: '🔝 Plafonds' }, { id: 'planchers', lbl: '🔽 Planchers' }, { id: 'totaux', lbl: '🧮 Totaux' }] },
    { id: 'plans', ico: '📐', lbl: 'Plans', vues: [{ id: 'pieces', lbl: '🧩 Pièces' }, { id: 'calque', lbl: '📄 Calque' }, { id: 'croquis', lbl: '✏️ Croquis libre' }] },
    { id: 'photos', ico: '📷', lbl: 'Photos', vues: [{ id: 'photos', lbl: 'Photos' }] },
    { id: 'export', ico: '📤', lbl: 'Export', vues: [{ id: 'export', lbl: '📤 Export' }, { id: 'aide', lbl: '❓ Aide' }] }
];
const ZONE_PAR_VUE = {}; ZONES.forEach(z => z.vues.forEach(v => { ZONE_PAR_VUE[v.id] = z.id; }));
const derniereVueZone = {};
const VUES_PAROIS = ['murs', 'fen', 'plafonds', 'planchers', 'pieces'];
// Le croquis libre réutilise l'écran du calque : même canevas, mêmes outils de tracé.
const VUE_DOM = { croquis: 'calque' };

function construireNavigation() {
    $('nav-zones').innerHTML = ZONES.map(z => `<div class="nav-zone" data-zone="${z.id}" role="button"><span class="nz-ico">${z.ico}</span>${z.lbl}</div>`).join('');
    $('nav-zones').querySelectorAll('.nav-zone').forEach(el => { el.onclick = () => { const z = ZONES.find(x => x.id === el.dataset.zone); goTab(derniereVueZone[z.id] || z.vues[0].id); }; });
}
function majNavigation() {
    const zoneId = ZONE_PAR_VUE[vueActive];
    $('nav-zones').querySelectorAll('.nav-zone').forEach(el => el.classList.toggle('on', el.dataset.zone === zoneId));
    const zone = ZONES.find(z => z.id === zoneId);
    const nv = $('nav-vues');
    nv.innerHTML = zone.vues.length > 1 ? zone.vues.map(v => `<div class="nav-vue ${v.id === vueActive ? 'on' : ''}" data-vue="${v.id}" role="button">${v.lbl}</div>`).join('') : '';
    nv.querySelectorAll('.nav-vue').forEach(el => { el.onclick = () => goTab(el.dataset.vue); });
    const actif = nv.querySelector('.nav-vue.on');
    if (actif && actif.scrollIntoView) actif.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
}

function goTab(tabId, opts = {}) {
    if (!ZONE_PAR_VUE[tabId]) tabId = 'accueil';
    flushSauvegarde();
    document.querySelectorAll('.vw').forEach(v => v.classList.remove('on'));
    $('vw-' + (VUE_DOM[tabId] || tabId)).classList.add('on');
    vueActive = tabId; derniereVueZone[ZONE_PAR_VUE[tabId]] = tabId;
    majNavigation();
    if (opts.historique !== false && (!history.state || history.state.vue !== tabId)) history.pushState({ vue: tabId }, '', '#' + tabId);
    if (opts.scroll !== false) window.scrollTo({ top: 0, behavior: 'auto' });

    if (tabId === 'accueil') { renderLots(); updateDashboard(); }
    if (tabId === 'aide') majStatutHorsLigne();
    if (tabId === 'calque' || tabId === 'croquis') ouvrirCalque(tabId);
    if (tabId === 'recapfen') renderRecapFens();
    if (tabId === 'totaux') renderTotauxTable();
    if (tabId === 'surfhab') renderSurfaces();
    if (tabId === 'photos') renderPhotos();
    if (tabId === 'export') renderExport();
    if (VUES_PAROIS.includes(tabId)) {
        resetEditParoi(); verifierAptActif(tabId); renderElementsList(tabId);
        if (tabId === 'murs') { drawCroquis(); majResumeIso(); }
        if (tabId === 'fen') { peuplerMursDispo('f-mur', ''); peuplerPiecesDispo('f-piece', ''); }
        if (tabId === 'pieces') { renderChipsPieces(); majApercuPiece(); assemblerPieces(false); if (modePlan === 'gommettes') renderPaletteGommettes('pieces'); dessinerPlanPieces(); }
    }
    majBarreAction();
}
window.addEventListener('popstate', e => { goTab((e.state && e.state.vue) || location.hash.replace('#', '') || 'accueil', { historique: false }); });

// Cibles de saisie : « Général » (sans lot) puis les lots. L'identifiant 'copro'
// est conservé tel quel pour relire les dossiers v9, où il désignait les parties communes.
const LIBELLE_GENERAL = 'Général (sans lot)';
function nomCible(aid) {
    if (!aid || aid === 'copro') return LIBELLE_GENERAL;
    const a = db.appts.find(x => x.id === aid);
    return a ? a.num : 'Lot supprimé';
}
function optionsCibles(valeur) {
    let html = `<option value="copro">📋 ${LIBELLE_GENERAL}</option>`;
    db.appts.forEach(a => { const t = a.type === 2 ? ' · duplex' : a.type === 3 ? ' · triplex' : ''; html += `<option value="${esc(a.id)}">🚪 ${esc(a.num)}${t}</option>`; });
    return html;
}
const libelleNiv = (type, i) => i === 0 ? 'Niveau bas' : (i === 1 && type === 3) ? 'Niveau inter.' : 'Niveau haut';

function toggleAcc(id, el) {
    const body = $(id); if (!body) return;
    const ouvert = body.classList.toggle('open');
    if (ouvert) accOuverts.add(id); else accOuverts.delete(id);
    const hd = el || body.previousElementSibling; if (hd) hd.classList.toggle('open', ouvert);
}
function ouvrirAcc(id) { const body = $(id); if (!body) return; body.classList.add('open'); accOuverts.add(id); const hd = body.previousElementSibling; if (hd) hd.classList.add('open'); }
function scrollVers(id) { const el = $(id); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

/* ==========================================================================
   4. LISTES DE SAISIE
   Libellés issus de la nomenclature ADN, conservés comme listes de choix
   pratiques ; la refonte ne cherche plus à coller à l'import Analysimmo.
   ========================================================================== */
const ADN = {
    // Listes officielles ADN (fichier ADN_Nomenclature_PARFAITE1.xlsx).
    // Les 7 premiers types sont ceux de l'ADN ; les 2 derniers sont propres au relevé
    // terrain (le hublot bascule le formulaire en saisie de diamètre).
    FEN_TYPE: ['Fenêtres battantes', 'Fenêtres coulissantes', 'Portes-fenêtres coulissantes', 'Portes-fenêtres battantes sans soubassement', 'Portes-fenêtres battantes avec soubassement', 'Fenêtres sans ouverture possible', 'Portes-fenêtres sans ouverture possible', 'Fenêtre de toit (Velux)', 'Hublot'],
    FEN_VITRAGE: ['Simple vitrage vertical', 'Simple vitrage horizontal', 'Double vitrage vertical', 'Double vitrage horizontal', 'Survitrage vertical', 'Survitrage horizontal', 'Triple vitrage vertical', 'Triple vitrage horizontal', 'Brique de verre pleine', 'Brique de verre creuse', 'Polycarbonate'],
    FEN_MATIERE: ['Menuiserie métallique à rupture de pont thermique', 'Menuiserie métallique sans rupture de pont thermique', 'Menuiserie PVC', 'Menuiserie Bois', 'Menuiserie Bois / Métal'],
    FEN_FERMETURE: ['Absence', 'Jalousie accordéon, fermeture à lames orientables y compris les vénitiens extérieurs tout métal, volets battants ou persiennes avec ajours fixes', 'Fermeture sans ajours en position déployée, volets roulants Alu', 'Volet roulant PVC ou bois (épaisseur tablier ≤ 12mm)', 'Persienne coulissante et volet battant PVC ou bois (épaisseur tablier ≤ 22mm)', 'Persienne coulissante et volet battant PVC ou bois (épaisseur tablier ≥ 22mm)', 'Volet roulant PVC ou bois (épaisseur tablier > 12mm)'],
    MURS: ['Pierre de taille moellons constitués d\'un seul matériau / inconnu', 'Pierre de taille moellons avec remplissage tout venant', 'Pisé ou béton de terre stabilisée (à partir d\'argile crue)', 'Pans de bois sans remplissage tout venant', 'Pans de bois avec remplissage tout venant', 'Rondins bois', 'Briques pleines simples', 'Briques pleines doubles avec lame d\'air', 'Briques creuses', 'Blocs de béton pleins', 'Blocs de béton creux', 'Béton banché', 'Béton de mâchefer', 'Brique terre cuite alvéolaire', 'Béton cellulaire construit avant 2013', 'Béton cellulaire construit à partir de 2013', 'Sandwich béton / isolant / béton (sans isolation rapportée)', 'Ossature bois sans remplissage', 'Cloison de plâtre', 'Autre matériau traditionnel ancien', 'Autre matériau innovant récent', 'Autre matériau non répertorié', 'Inconnu'],
    DONNE_SUR_MURS: ['Extérieur', 'Local non chauffé (autre que véranda)', 'Local non chauffé et non accessible', 'Circulations communes', 'Local chauffé', 'Bâtiment ou espace autre qu\'habitation', 'Comble', 'Terre (paroi enterrée)', 'Véranda non chauffée, loggia fermée', 'Local tertiaire à l\'intérieur de l\'immeuble', 'Sous-sol non chauffé'],
    PLAFONDS: ['Inconnu', 'Inconnu avec ou sans remplissage', 'Bois sous solives bois', 'Bois sur solives bois', 'Bardeaux et remplissage', 'Entre solives bois avec ou sans remplissage', 'Bois sur solives métallique', 'Bois sous solives métallique', 'Entre solives métallique avec ou sans remplissage', 'Entrevous, terre-cuite, poutrelles béton', 'Dalle béton', 'Combles aménagés sous rampants', 'Toit de chaume', 'Plaques de plâtre', 'Autre type de plafond non répertorié', 'Toiture en bac acier'],
    DONNE_SUR_PLAFOND: ['Terrasse', 'Combles aménagés', 'Combles perdus', 'Local chauffé', 'Local non chauffé', 'Local non chauffé et non accessible', 'Circulations communes', 'Extérieur', 'Bâtiment autre qu\'habitation', 'Véranda non chauffée, loggia fermée', 'Local tertiaire à l\'intérieur de l\'immeuble'],
    PLANCHERS: ['Inconnu', 'Inconnu avec ou sans remplissage', 'Entre solives bois avec ou sans remplissage', 'Bardeaux et remplissage', 'Bois sur solives bois', 'Entre solives métallique avec ou sans remplissage', 'Bois sur solives métalliques', 'Voutains sur solives métallique', 'Entrevous, terre-cuite, poutrelles béton', 'Dalle béton', 'Voutains en brique ou moellons', 'Entrevous isolants', 'Autre type de plancher non répertorié'],
    DONNE_SUR_PLANCHER: ['Terre-plein', 'Vide sanitaire', 'Local non chauffé', 'Local non chauffé et non accessible', 'Bâtiment autre que d\'habitation', 'Local chauffé', 'Extérieur', 'Circulations communes', 'Terre (paroi enterrée)', 'Sous-sol non chauffé', 'Local tertiaire à l\'intérieur de l\'immeuble'],
    VENTILATION: ['VMC simple flux', 'VMC SF Hygro A < 2001', 'VMC SF Hygro A de 2001 à 2012', 'VMC SF Hygro A après 2012', 'VMC SF Hygro B < 2001', 'VMC SF Hygro B de 2001 à 2012', 'VMC SF Hygro B après 2012', 'VMC simple flux autoréglable < 1982', 'VMC simple flux autoréglable de 1982 à 2000', 'VMC simple flux autoréglable de 2001 à 2012', 'VMC simple flux autoréglable après 2012', 'VMC SF Gaz < 2001', 'VMC SF Gaz de 2001 à 2012', 'VMC SF Gaz après 2012', 'VMC double flux avec échangeur < 2012', 'VMC double flux avec échangeur après 2012', 'VMC double flux sans échangeur < 2012', 'VMC double flux sans échangeur après 2012', 'Ventilation hybride < 2001', 'Ventilation hybride de 2001 à 2012', 'Ventilation hybride après 2012', 'Ventilation naturelle par conduit', 'Ventilation naturelle par conduit avec entrées d\'air hygro', 'Ventilation par entrées d\'air hautes et basses', 'Ventilation par ouverture de fenêtres'],
    ECS_ELECTRIQUE: ['Chauffe eau thermodynamique à accumulation', 'Chauffe eau horizontal', 'Chauffe eau vertical', 'Pompe à chaleur Air/Eau', 'Pompe à chaleur Eau/Eau', 'Pompe à chaleur Eau glycolée/Eau', 'Pompe à chaleur Géothermie', 'Pompe à chaleur Air/Air', 'Chaudière électrique', 'Installation collective unique multi bâtiment']};

// Anciens libellés (avant reprise de la nomenclature ADN) vers les libellés officiels.
// Appliquée une fois au chargement ; toute valeur absente de cette table est conservée
// telle quelle et reste sélectionnable (voir setSelect).
const MIGRATIONS_ADN = {
    // Murs
    'Pisé ou béton de terre stabilisée': 'Pisé ou béton de terre stabilisée (à partir d\'argile crue)',
    'Pans de bois sans remplissage': 'Pans de bois sans remplissage tout venant',
    // Menuiseries
    'Menuiserie métallique avec rupture de pont thermique': 'Menuiserie métallique à rupture de pont thermique',
    'Menuiserie bois': 'Menuiserie Bois',
    'Menuiserie bois/métal': 'Menuiserie Bois / Métal',
    // Fermetures
    'Jalousie accordéon': 'Jalousie accordéon, fermeture à lames orientables y compris les vénitiens extérieurs tout métal, volets battants ou persiennes avec ajours fixes',
    'Fermeture sans ajours, volets roulants Alu': 'Fermeture sans ajours en position déployée, volets roulants Alu',
    'Persienne coulissante': 'Persienne coulissante et volet battant PVC ou bois (épaisseur tablier ≤ 22mm)',
    // Plafonds et planchers
    'Entre solives bois': 'Entre solives bois avec ou sans remplissage',
    'Entre solives métallique': 'Entre solives métallique avec ou sans remplissage',
    'Voutains en brique': 'Voutains en brique ou moellons',
    // Générateurs
    'Installation collective unique': 'Installation collective unique multi bâtiment',
    'Panneau rayonnant électrique': 'Panneau rayonnant électrique NFC',
    'Radiateur électrique': 'Radiateur électrique NFC',
    'Chaudière atmosphérique charbon': 'Chaudière atmosphérique charbon',
    // ECS
    'Chauffe eau thermodynamique': 'Chauffe eau thermodynamique à accumulation',
    'Chauffe-eau horizontal': 'Chauffe eau horizontal',
    'Chauffe-eau vertical': 'Chauffe eau vertical',
    // Ventilation (seuls les cas sans ambiguïté ; les autres restent à re-sélectionner)
    'Ventilation naturelle': 'Ventilation naturelle par conduit'
};
const VMC_AUTO_PAR_PERIODE = {
    'Avant 1982': 'VMC simple flux autoréglable < 1982',
    '1982 – 2000': 'VMC simple flux autoréglable de 1982 à 2000',
    '2001 – 2012': 'VMC simple flux autoréglable de 2001 à 2012',
    'Après 2012': 'VMC simple flux autoréglable après 2012'
};

// Reprend les libellés stockés dans le dossier. Retourne le nombre de valeurs converties.
function migrerVersADN() {
    let n = 0;
    const conv = (o, k) => { const v = o && o[k]; if (v && MIGRATIONS_ADN[v] && MIGRATIONS_ADN[v] !== v) { o[k] = MIGRATIONS_ADN[v]; n++; } };
    db.murs.forEach(m => { conv(m, 'mat'); conv(m, 'donne'); });
    db.fens.forEach(f => { conv(f, 'mat'); conv(f, 'vit'); conv(f, 'fer'); conv(f, 'type'); });
    db.modelesFens.forEach(f => { conv(f, 'mat'); conv(f, 'vit'); conv(f, 'fer'); conv(f, 'type'); });
    db.portes.forEach(p => conv(p, 'donne'));
    db.plfs.forEach(p => { conv(p, 'type'); conv(p, 'donne'); });
    db.plas.forEach(p => { conv(p, 'type'); conv(p, 'donne'); });
    db.chaufs.forEach(c => { conv(c, 'gen'); conv(c, 'emetteur'); });
    db.ecss.forEach(e => conv(e, 'type'));
    conv(db.chaufCol, 'gen'); conv(db.chaufCol, 'emetteur'); conv(db.ecsCol, 'type');
    // La VMC autoréglable ne devient précise qu'en combinant l'ancien type et l'ancienne période.
    if (db.vmc.type === 'VMC Auto-réglable' && VMC_AUTO_PAR_PERIODE[db.vmc.periode]) { db.vmc.type = VMC_AUTO_PAR_PERIODE[db.vmc.periode]; n++; }
    else conv(db.vmc, 'type');
    return n;
}


// Affecte une valeur à une liste déroulante sans jamais la perdre : si la valeur
// enregistrée ne figure plus dans la nomenclature, elle est ajoutée en tête et signalée.
function setSelect(id, val) {
    const el = $(id); if (!el) return;
    if (val && el.tagName === 'SELECT' && ![...el.options].some(o => o.value === val)) {
        const opt = document.createElement('option');
        opt.value = val; opt.textContent = val + ' (ancienne valeur)'; opt.dataset.horsNomenclature = '1';
        el.insertBefore(opt, el.firstChild);
    }
    el.value = val ?? '';
}

function peuplerSelects() {
    const fill = (id, arr) => { const el = $(id); if (el) el.innerHTML = arr.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join(''); };
    fill('m-mat', ADN.MURS); fill('m-donne', ADN.DONNE_SUR_MURS); fill('f-type', ADN.FEN_TYPE); fill('f-mat', ADN.FEN_MATIERE); fill('f-vit', ADN.FEN_VITRAGE); fill('f-fer', ADN.FEN_FERMETURE);
    fill('p-type', ADN.PLAFONDS); fill('p-donne', ADN.DONNE_SUR_PLAFOND); fill('s-type', ADN.PLANCHERS); fill('s-donne', ADN.DONNE_SUR_PLANCHER); fill('bur-mat', ADN.MURS); fill('bur-donne', ADN.DONNE_SUR_MURS);
    const vmc = $('vmc-type'); if (vmc) vmc.innerHTML = '<option value="">—</option>' + ADN.VENTILATION.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
}
/* ==========================================================================
   5. DOSSIER — nom, référence, adresse (tous facultatifs), tableau de bord, documents
   ========================================================================== */
const surfaceRetenue = aid => {
    if (aid === 'copro') return parseFloat(db.copro.surfcommuns) || 0;
    const a = db.appts.find(x => x.id === aid); return a ? (parseFloat(a.surf) || 0) : 0;
};
const nbPlans = () => Object.keys(db.calques).length + Object.keys(db.croquis).length
    + new Set(db.pieces.map(p => `${p.aid}_${p.nivInt || 0}`)).size;
function nomDossier() { return db.copro.nom || db.copro.ref || ''; }
function updateDashboard() {
    const titre = $('acc-titre'); if (!titre) return;
    titre.textContent = db.copro.nom || 'Nouveau dossier';
    const sous = [db.copro.ref ? 'Réf. ' + db.copro.ref : '', db.copro.adresse || '', db.appts.length ? `${db.appts.length} lot(s)` : 'Sans lot'].filter(Boolean);
    $('acc-sous-titre').textContent = sous.join(' · ');
    $('tdb-fens').textContent = db.fens.reduce((s, f) => s + (parseFloat(f.nb) || 1), 0);
    const surf = surfaceRetenue('copro') + db.appts.reduce((acc, a) => acc + (parseFloat(a.surf) || 0), 0);
    $('tdb-surf').textContent = surf ? surf.toFixed(1) : '0';
    $('tdb-plans').textContent = nbPlans();
    $('tdb-photos').textContent = db.photos.length;
}
const CHAMPS_COPRO = ['ref', 'nom', 'adresse'];
function saveCoproData() {
    CHAMPS_COPRO.forEach(k => { const el = $('copro-' + k); if (el) db.copro[k] = el.value; });
    updateDashboard(); sauvegarderLocal();
}
function chargerFormulaireCopro() {
    CHAMPS_COPRO.forEach(k => { const el = $('copro-' + k); if (el) el.value = db.copro[k] || ''; });
}
async function resetProjet() {
    if (await Dialogue.confirmer({ titre: 'Sauvegarde de sécurité', message: 'Voulez-vous télécharger une sauvegarde JSON avant d’effacer le dossier ?', ok: 'Télécharger', annuler: 'Ignorer' })) await exportData();
    if (await Dialogue.confirmer({ titre: '⚠️ Tout effacer ?', message: 'Cette action efface TOUTES les données du dossier sur cet appareil.\n\nÊtes-vous absolument sûr ?', ok: 'Tout supprimer', danger: true })) {
        clearTimeout(saveTimer); saveTimer = null; saveEnAttente = false;
        await Medias.vider(); await localforage.clear(); location.reload();
    }
}

// --- Fichiers : restauration de sauvegarde ; les documents des dossiers v9 restent lisibles ---
function brancherUploader() {
    $('json-uploader').onchange = function (e) {
        const file = e.target.files[0]; if (!file) return;
        const reader = new FileReader();
        reader.onload = ev => restaurerBackup(ev.target.result);
        reader.readAsText(file); e.target.value = '';
    };
}
// Range un dessin (croquis de murs, plan assemblé, calque) parmi les documents du dossier.
async function upsertDoc(filename, b64) {
    const mid = await Medias.ajouter(b64);
    const existing = db.docs.find(d => d.name === filename);
    if (existing) existing.data = mid; else db.docs.push({ id: Date.now(), name: filename, type: 'img', data: mid });
    return mid;
}
function viewImage(src) { if (!src) return; $('img-viewer-src').src = src; $('img-viewer').style.display = 'flex'; }
function renderDocs() { /* les documents ne s'affichent plus : ils partent dans l'export */ }
Actions.voir = (d, el) => viewImage(el.getAttribute('src'));

/* ==========================================================================
   6. LOTS — facultatifs : un nom libre et un nombre de niveaux suffisent
   ========================================================================== */
function prochainNomLot() {
    let n = db.appts.length + 1;
    while (db.appts.some(a => a.num === `Lot ${n}`)) n++;
    return `Lot ${n}`;
}
const OPTIONS_NIVEAUX = [{ value: '1', label: 'Plain-pied (1 niveau)' }, { value: '2', label: 'Duplex (2 niveaux)' }, { value: '3', label: 'Triplex (3 niveaux)' }];
async function ajouterLot() {
    const rep = await Dialogue.formulaire({
        titre: 'Nouveau lot', message: 'Le nom est libre : numéro de lot, d’échantillon, étage et porte…',
        champs: [{ id: 'nom', label: 'Nom du lot', valeur: prochainNomLot(), placeholder: 'ex : Lot 12, E03, 2e gauche' }], ok: 'Créer'
    });
    if (!rep) return;
    const nom = (rep.nom || '').trim() || prochainNomLot();
    const a = { id: String(Date.now()), num: nom, type: 1, surf: '' };
    db.appts.push(a); curAppt = a.id; curNivInt = 0;
    sauvegarderLocal(); renderLots(); updateDashboard();
    toast(`${nom} créé ✓ — il est sélectionné dans les onglets de saisie`);
}
async function renommerLot(id) {
    const a = db.appts.find(x => x.id === id); if (!a) return;
    const rep = await Dialogue.formulaire({ titre: 'Renommer le lot', champs: [{ id: 'nom', label: 'Nom du lot', valeur: a.num }], ok: 'Renommer' });
    if (!rep || !(rep.nom || '').trim()) return;
    a.num = rep.nom.trim(); sauvegarderLocal(); renderLots(); updateDashboard();
}
async function niveauxLot(id) {
    const a = db.appts.find(x => x.id === id); if (!a) return;
    const v = await Dialogue.choisir({ titre: `Niveaux de ${a.num}`, options: OPTIONS_NIVEAUX, valeur: String(a.type || 1), ok: 'Valider' });
    if (!v) return;
    const n = parseInt(v);
    const auDela = o => o.aid === id && (o.nivInt || 0) >= n;
    const perdus = ['fens', 'pieces', 'murs', 'plfs', 'plas'].reduce((s, k) => s + db[k].filter(auDela).length, 0);
    if (perdus && !await Dialogue.confirmer({ titre: 'Réduire les niveaux ?', message: `${perdus} élément(s) saisis sur les niveaux supprimés seront ramenés au niveau bas.`, ok: 'Continuer' })) return;
    ['fens', 'pieces', 'murs', 'plfs', 'plas'].forEach(k => db[k].filter(auDela).forEach(o => { o.nivInt = 0; }));
    a.type = n; sauvegarderLocal(); renderLots();
}
function dupAppt(id) {
    const src = db.appts.find(a => a.id === id); if (!src) return;
    const newId = String(Date.now());
    const nom = `${src.num} (copie)`;
    const newApt = { ...src, id: newId, num: nom };
    if (src.surfs) newApt.surfs = JSON.parse(JSON.stringify(src.surfs)); if (src.plans) newApt.plans = { ...src.plans };
    db.appts.push(newApt);
    const cloneItems = (arrName, fk) => { db[arrName].filter(x => x[fk] === id).forEach(item => db[arrName].push({ ...item, id: Date.now() + Math.random(), [fk]: newId })); };
    cloneItems('murs', 'aid'); cloneItems('fens', 'aid'); cloneItems('portes', 'aid'); cloneItems('plfs', 'aid'); cloneItems('plas', 'aid'); cloneItems('pieces', 'aid');
    curAppt = newId; curNivInt = 0; sauvegarderLocal(); renderLots(); updateDashboard(); toast(`Lot dupliqué sous « ${nom} » ✓`);
}
async function suppAppt(id) {
    const targetId = String(id); const apt = db.appts.find(a => String(a.id) === targetId); if (!apt) return;
    const nbPhotos = db.photos.filter(p => p.aid === targetId).length;
    if (!await Dialogue.confirmer({ titre: `Supprimer ${apt.num} ?`, message: `Le lot, ses fenêtres, pièces, surfaces et plans${nbPhotos ? `, ainsi que ${nbPhotos} photo(s),` : ''} seront définitivement supprimés.`, ok: 'Supprimer', danger: true })) return;
    db.docs = db.docs.filter(d => !d.name.includes(`_${apt.num}_`));
    db.appts = db.appts.filter(a => String(a.id) !== targetId);
    ['murs', 'fens', 'portes', 'plfs', 'plas', 'pieces', 'photos'].forEach(k => { db[k] = db[k].filter(m => String(m.aid) !== targetId); });
    ['calques', 'croquis'].forEach(k => Object.keys(db[k]).forEach(c => { if (c.startsWith(targetId + '_')) delete db[k][c]; }));
    db.chaufs = db.chaufs.filter(c => String(c.aptId) !== targetId); db.ecss = db.ecss.filter(e => String(e.aptId) !== targetId);
    if (curAppt === targetId) curAppt = 'copro';
    sauvegarderLocal(); renderLots(); updateDashboard(); toast(`${apt.num} supprimé`);
}
// Compteurs d'un lot (ou de « Général ») pour la liste du dossier.
function resumeCible(aid) {
    const nF = db.fens.filter(f => f.aid === aid).reduce((s, f) => s + (parseFloat(f.nb) || 1), 0);
    const nP = db.pieces.filter(p => p.aid === aid).length;
    const nPh = db.photos.filter(p => p.aid === aid).length;
    const surf = surfaceRetenue(aid);
    return [surf ? `${surf.toFixed(1)} m²` : '', nF ? `🪟 ${nF}` : '', nP ? `🧩 ${nP} pièce(s)` : '', nPh ? `📷 ${nPh}` : ''].filter(Boolean).join(' · ') || 'Rien de saisi';
}
function renderLots() {
    const cont = $('lots-liste'); if (!cont) return;
    const general = `<div class="lot-ligne lot-general">
        <div class="lot-info"><div class="lot-nom">📋 ${LIBELLE_GENERAL}</div><div class="lot-resume">${esc(resumeCible('copro'))}</div></div>
    </div>`;
    cont.innerHTML = general + db.appts.map(a => `
        <div class="lot-ligne ${curAppt === a.id ? 'cur' : ''}">
            <div class="lot-info" data-act="choisirLot" data-id="${esc(a.id)}">
                <div class="lot-nom">🚪 ${esc(a.num)}${a.type > 1 ? ` <span class="lot-niv">${a.type === 2 ? 'duplex' : 'triplex'}</span>` : ''}</div>
                <div class="lot-resume">${esc(resumeCible(a.id))}</div>
            </div>
            <div class="item-actions">
                <button class="ico-btn acc" title="Renommer" data-act="renommerLot" data-id="${esc(a.id)}">✏️</button>
                <button class="ico-btn gris" title="Niveaux" data-act="niveauxLot" data-id="${esc(a.id)}">⇅</button>
                <button class="ico-btn ok" title="Dupliquer" data-act="dupAppt" data-id="${esc(a.id)}">🔄</button>
                <button class="ico-btn dan" title="Supprimer" data-act="suppAppt" data-id="${esc(a.id)}">❌</button>
            </div>
        </div>`).join('');
}
// Compatibilité : plusieurs écrans repris de la v9 demandent le rafraîchissement des lots.
function renderApptsList() { renderLots(); }
function updateApptBadges() { /* les compteurs des lots se recalculent à l'affichage du dossier */ }
Object.assign(Actions, {
    choisirLot: d => { curAppt = d.id; curNivInt = 0; renderLots(); toast(`${nomCible(d.id)} sélectionné pour la saisie`); },
    renommerLot: d => renommerLot(d.id),
    niveauxLot: d => niveauxLot(d.id),
    dupAppt: d => dupAppt(d.id),
    suppAppt: d => suppAppt(d.id),
    toggleAcc: (d, el) => toggleAcc(d.id, el)
});

/* ==========================================================================
   7. PAROIS
   ========================================================================== */
const PAROIS = {
    murs:   { vue: 'murs',      list: 'list-murs',   sel: 'murs-target', niv: 'murs-niv-container', form: 'form-murs',      nom: 'ce mur',      nomF: 'Mur' },
    fens:   { vue: 'fen',       list: 'list-fens',   sel: 'fen-target',  niv: 'fen-niv-container',  form: 'form-fen',       nom: 'cette fenêtre', nomF: 'Fenêtre' },
    portes: { vue: 'portes',    list: 'list-portes', sel: 'por-target',  niv: 'por-niv-container',  form: 'form-portes',    nom: 'cette porte', nomF: 'Porte' },
    plfs:   { vue: 'plafonds',  list: 'list-plfs',   sel: 'plf-target',  niv: 'plf-niv-container',  form: 'form-plafonds',  nom: 'ce plafond',  nomF: 'Plafond' },
    plas:   { vue: 'planchers', list: 'list-plas',   sel: 'pla-target',  niv: 'pla-niv-container',  form: 'form-planchers', nom: 'ce plancher', nomF: 'Plancher' },
    pieces: { vue: 'pieces',    list: 'list-pieces', sel: 'pie-target',  niv: 'pie-niv-container',  form: 'form-pieces',    nom: 'cette pièce', nomF: 'Pièce' }
};
const TYPE_PAR_VUE = { murs: 'murs', fen: 'fens', fens: 'fens', portes: 'portes', plafonds: 'plfs', plfs: 'plfs', planchers: 'plas', plas: 'plas', pieces: 'pieces' };
function typeParoiActif() { return TYPE_PAR_VUE[vueActive] || null; }

function libelleCible() {
    if (!curAppt || curAppt === 'copro') return LIBELLE_GENERAL;
    const apt = db.appts.find(a => a.id === curAppt); if (!apt) return LIBELLE_GENERAL;
    let s = apt.num;
    if (apt.type > 1) s += ' · ' + (curNivInt === 0 ? 'Niveau bas' : (curNivInt === 1 && apt.type === 3) ? 'Niveau inter.' : 'Niveau haut');
    return s;
}
// Barre d'action collante : bouton principal toujours sous le pouce, rappel du lot et du niveau.
function majBarreAction() {
    const type = typeParoiActif(); const bar = $('action-bar');
    if (!type) { bar.classList.remove('on'); document.body.classList.remove('has-ab'); return; }
    const cfg = PAROIS[type]; const ctx = $('ab-ctx'); const save = $('ab-save'); const cancel = $('ab-cancel');
    bar.classList.add('on'); document.body.classList.add('has-ab');
    const edition = !!editParoiId;
    ctx.innerHTML = edition ? `<span>✏️ Modification en cours</span><b>${esc(cfg.nomF)} · ${esc(libelleCible())}</b>` : `<span>Enregistrement dans</span><b>${esc(libelleCible())}</b>`;
    ctx.classList.toggle('editing', edition);
    save.textContent = edition ? `Modifier ${cfg.nom}` : `Enregistrer ${cfg.nom}`;
    save.classList.toggle('editing', edition);
    cancel.hidden = !edition;
}
function sauverParoiActive() { const t = typeParoiActif(); if (t) sauverParoi(t); }
function annulerEdition() { resetEditParoi(); majBarreAction(); toast('Modification annulée'); }
function resetEditParoi() { editParoiId = null; }
function majResumeIso() {
    const el = $('acc-iso-murs-resume'); if (!el) return;
    const iso = $('m-iso').value; const ep = $('m-iso-ep').value; const doub = $('m-doub').value;
    const parts = []; if (iso && iso !== 'Non') parts.push(iso + (ep ? ' ' + ep + 'cm' : '')); if (doub && doub !== 'ABSENT') parts.push('doublage ' + doub);
    el.textContent = parts.length ? '· ' + parts.join(' · ') : '· aucune';
}

function verifierAptActif(tab) {
    const type = TYPE_PAR_VUE[tab]; const cfg = PAROIS[type]; const sel = $(cfg.sel); const nivContainer = $(cfg.niv);
    if (sel) {
        sel.innerHTML = optionsCibles();
        if (!curAppt || (curAppt !== 'copro' && !db.appts.some(a => a.id === curAppt))) curAppt = 'copro';
        sel.value = curAppt;
    }
    if (curAppt === 'copro' || !curAppt) {
        curAppt = 'copro'; curNivInt = 0; if (nivContainer) nivContainer.innerHTML = '';
        if (type === 'murs' && !editParoiId) $('m-h').value = '';
    } else {
        const apt = db.appts.find(a => a.id === curAppt);
        if (apt && apt.type && apt.type > 1) {
            let html = '<div class="niv-row">';
            for (let i = 0; i < apt.type; i++) { const lbl = i === 0 ? 'Niveau Bas' : i === 1 ? (apt.type === 3 ? 'Niveau Inter.' : 'Niveau Haut') : 'Niveau Haut'; html += `<button class="niv-btn ${curNivInt === i ? 'niv-on' : 'niv-off'}" data-act="setNiv" data-i="${i}" data-tab="${tab}">${lbl}</button>`; }
            html += '</div>'; if (nivContainer) nivContainer.innerHTML = html;
        } else { curNivInt = 0; if (nivContainer) nivContainer.innerHTML = ''; }
        if (type === 'murs' && !editParoiId && apt) $('m-h').value = apt.hsp || '';
    }
}
function changeTargetApt(val, tab) {
    resetEditParoi(); curAppt = val; curNivInt = 0;
    verifierAptActif(tab); renderElementsList(tab);
    if (tab === 'murs') drawCroquis();
    if (tab === 'fen') { peuplerMursDispo('f-mur', ''); peuplerPiecesDispo('f-piece', ''); }
    if (tab === 'pieces') { pieceSel = null; gomArmee = null; gomSel = null; renderChipsPieces(); assemblerPieces(false); if (modePlan === 'gommettes') renderPaletteGommettes('pieces'); dessinerPlanPieces(); }
    majBarreAction();
}
function setNivInt(i, tab) {
    resetEditParoi(); curNivInt = i;
    verifierAptActif(tab); renderElementsList(tab);
    if (tab === 'murs') drawCroquis();
    if (tab === 'fen') { peuplerMursDispo('f-mur', ''); peuplerPiecesDispo('f-piece', ''); }
    if (tab === 'pieces') { pieceSel = null; gomArmee = null; gomSel = null; renderChipsPieces(); assemblerPieces(false); if (modePlan === 'gommettes') renderPaletteGommettes('pieces'); dessinerPlanPieces(); }
    majBarreAction();
}
Actions.setNiv = d => setNivInt(parseInt(d.i), d.tab);

function sauverParoi(type) {
    if (!curAppt) curAppt = 'copro';
    let avertissement = '';   // remplace le message d'enregistrement s'il est renseigné
    let el = editParoiId ? db[type].find(x => x.id === editParoiId) : null;
    if (!el) { el = { id: Date.now(), aid: curAppt }; editParoiId = null; }
    el.nivInt = curNivInt;
    const v = id => $(id).value;
    if (type === 'murs') {
        if (!v('m-l') || !v('m-h')) { toast('⚠️ Longueur et hauteur requises'); $(v('m-l') ? 'm-h' : 'm-l').focus(); return; }
        const oldOri = el.ori; el.ori = v('m-ori'); el.donne = v('m-donne'); el.mat = v('m-mat'); el.l = v('m-l'); el.h = v('m-h'); el.ep = v('m-ep'); el.doub = v('m-doub'); el.iso = v('m-iso'); el.isoEp = v('m-iso-ep');
        if (el.vectX !== undefined && oldOri !== el.ori) { delete el.vectX; delete el.vectY; }
    } else if (type === 'fens') {
        const fori = v('f-ori'), ftype = v('f-type'), fmat = v('f-mat'), fvit = v('f-vit'), fep = v('f-ep'), ffer = v('f-fer'), fmotifs = v('f-motifs');
        let fl = v('f-l'), fh = v('f-h'), fdiam = v('f-diam'), fsurf = 0;
        if (ftype === 'Hublot') { if (!fdiam) { toast('⚠️ Diamètre requis'); $('f-diam').focus(); return; } fl = ''; fh = ''; fsurf = (Math.PI * Math.pow((parseFloat(fdiam) || 0) / 2, 2) / 10000).toFixed(3); }
        else { if (!fl || !fh) { toast('⚠️ Largeur et hauteur requises'); $(fl ? 'f-h' : 'f-l').focus(); return; } fdiam = ''; fsurf = (((parseFloat(fl) || 0) * (parseFloat(fh) || 0)) / 10000).toFixed(3); }
        const dimStr = ftype === 'Hublot' ? `Ø${fdiam}` : `${fl}x${fh}`;
        const shortFer = ffer.length > 15 ? ffer.substring(0, 15) + '...' : (ffer || 'Sans fermeture');
        let existingMod = db.modelesFens.find(m => m.type === ftype && m.mat === fmat && m.vit === fvit && m.ep === fep && m.fer === ffer && m.l === fl && m.h === fh && m.diam === fdiam && m.ori === fori && m.motifs === fmotifs);
        if (!existingMod) { existingMod = { id: 'mod_' + Date.now(), nom: `[${fori}] ${dimStr} | ${shortFer} (${fmotifs} motif(s))`, type: ftype, mat: fmat, vit: fvit, ep: fep, fer: ffer, l: fl, h: fh, diam: fdiam, ori: fori, motifs: fmotifs }; db.modelesFens.push(existingMod); renderBibliFens(); }
        if (!editParoiId) el.nom = 'F' + (db.modelesFens.indexOf(existingMod) + 1);
        el.ori = fori; el.type = ftype; el.mat = fmat; el.vit = fvit; el.ep = fep; el.fer = ffer; el.l = fl; el.h = fh; el.diam = fdiam; el.surf = fsurf; el.nb = v('f-nb'); el.motifs = fmotifs;
        el.murId = v('f-mur') || ''; el.pieceId = v('f-piece') || '';
        const excesF = verifierPercement(murDe(el), parseFloat(fsurf) * (parseFloat(el.nb) || 1), el.id);
        if (excesF) avertissement = `Enregistré, mais les ouvrants de ce mur totalisent ${excesF.total.toFixed(2)} m² pour une façade de ${excesF.surfMur.toFixed(2)} m²`;
    } else if (type === 'plfs') {
        if (!v('p-s') && !(v('p-l') && v('p-larg'))) { toast('⚠️ Dimensions ou surface requises'); $('p-l').focus(); return; }
        el.type = v('p-type'); el.donne = v('p-donne'); el.l = v('p-l'); el.larg = v('p-larg'); el.s = v('p-s'); el.iso = v('p-iso'); el.isoEp = v('p-iso-ep');
    } else if (type === 'pieces') {
        if (!v('pie-l') || !v('pie-larg')) { toast('⚠️ Longueur et largeur requises'); $(v('pie-l') ? 'pie-larg' : 'pie-l').focus(); return; }
        el.nom = v('pie-nom').trim() || ('Pièce ' + (db.pieces.filter(p => p.aid === curAppt && (p.nivInt || 0) === curNivInt).length + 1));
        el.l = v('pie-l'); el.larg = v('pie-larg');
        if (el.rot === undefined) el.rot = 0;
    } else if (type === 'plas') {
        if (!v('s-s') && !(v('s-l') && v('s-larg'))) { toast('⚠️ Dimensions ou surface requises'); $('s-l').focus(); return; }
        el.type = v('s-type'); el.donne = v('s-donne'); el.l = v('s-l'); el.larg = v('s-larg'); el.s = v('s-s'); el.iso = v('s-iso'); el.isoEp = v('s-iso-ep');
    }
    const etaitEdition = !!editParoiId;
    if (!editParoiId) db[type].push(el);
    editParoiId = null;
    sauvegarderLocal(); renderElementsList(type); majBarreAction();
    if (type === 'fens') renderRecapFens();
    if (curAppt !== 'copro') updateApptBadges(curAppt);
    // Mémoire de saisie : on ne vide que les dimensions, les propriétés restent pour l'élément suivant.
    if (type === 'murs') { $('m-l').value = ''; drawCroquis(); $('m-l').focus(); }
    else if (type === 'fens') { $('f-l').value = ''; $('f-h').value = ''; $('f-diam').value = ''; }   // le mur associé reste choisi
    else if (type === 'plfs') { $('p-l').value = ''; $('p-larg').value = ''; $('p-s').value = ''; }
    else if (type === 'plas') { $('s-l').value = ''; $('s-larg').value = ''; $('s-s').value = ''; }
    else if (type === 'pieces') {
        assemblerPieces(false);
        $('pie-nom').value = ''; $('pie-l').value = ''; $('pie-larg').value = '';
        renderChipsPieces(); majApercuPiece(); dessinerPlanPieces(); $('pie-nom').focus();
    }
    if (avertissement) toast('⚠️ ' + avertissement, { duree: 6000 });
    else toast(etaitEdition ? 'Modification enregistrée ✓' : 'Enregistré ✓ Propriétés conservées.');
}
function editerParoi(type, id) {
    const p = db[type].find(x => String(x.id) === String(id)); if (!p) return;
    editParoiId = p.id; const set = (i, val) => setSelect(i, val);
    if (type === 'murs') {
        set('m-ori', p.ori); set('m-donne', p.donne); set('m-mat', p.mat); set('m-l', p.l); set('m-h', p.h); set('m-ep', p.ep || ''); set('m-doub', p.doub || 'ABSENT'); set('m-iso', p.iso || 'Non'); set('m-iso-ep', p.isoEp || '');
        if ((p.iso && p.iso !== 'Non') || (p.doub && p.doub !== 'ABSENT')) ouvrirAcc('acc-iso-murs'); majResumeIso();
    } else if (type === 'fens') {
        set('f-ori', p.ori || 'Nord'); set('f-type', p.type); toggleFenType(); set('f-mat', p.mat); set('f-vit', p.vit); set('f-ep', p.ep || ''); set('f-fer', p.fer); set('f-l', p.l || ''); set('f-h', p.h || ''); set('f-diam', p.diam || ''); set('f-nb', p.nb || '1'); set('f-motifs', p.motifs || '1');
        peuplerMursDispo('f-mur', p.murId); peuplerPiecesDispo('f-piece', p.pieceId);
    } else if (type === 'plfs') {
        set('p-type', p.type); set('p-donne', p.donne); set('p-l', p.l || ''); set('p-larg', p.larg || ''); set('p-s', p.s || ''); set('p-iso', p.iso || 'Non'); set('p-iso-ep', p.isoEp || '');
    } else if (type === 'pieces') {
        $('pie-nom').value = p.nom || ''; $('pie-l').value = p.l || ''; $('pie-larg').value = p.larg || '';
        renderChipsPieces(); majApercuPiece();
    } else if (type === 'plas') {
        set('s-type', p.type); set('s-donne', p.donne); set('s-l', p.l || ''); set('s-larg', p.larg || ''); set('s-s', p.s || ''); set('s-iso', p.iso || 'Non'); set('s-iso-ep', p.isoEp || '');
    }
    majBarreAction(); scrollVers(PAROIS[type].form);
}
function clonerParoi(type, id) {
    const src = db[type].find(x => String(x.id) === String(id)); if (!src) return;
    const clone = { ...src, id: Date.now() + Math.random(), nivInt: curNivInt };
    if (type === 'pieces') { delete clone.x; delete clone.y; }   // la copie se place à côté, pas dessus
    db[type].push(clone);
    sauvegarderLocal(); renderElementsList(type);
    if (type === 'murs') drawCroquis();
    if (type === 'pieces') assemblerPieces(false);
    if (curAppt !== 'copro') updateApptBadges(curAppt);
    toast('Élément cloné ✓');
}
function suppElement(type, id) {
    const idx = db[type].findIndex(x => String(x.id) === String(id)); if (idx < 0) return;
    const item = db[type][idx]; db[type].splice(idx, 1);
    if (editParoiId === item.id) { editParoiId = null; majBarreAction(); }
    const apres = () => { sauvegarderLocal(); renderElementsList(type); if (type === 'murs') drawCroquis(); if (type === 'pieces') { pieceSel = null; dessinerPlanPieces(); } if (curAppt !== 'copro') updateApptBadges(curAppt); updateDashboard(); };
    apres();
    toastAnnuler('Élément supprimé', () => { db[type].splice(idx, 0, item); apres(); });
}
Actions.clonerParoi = d => clonerParoi(d.type, d.id);
Actions.editerParoi = d => editerParoi(d.type, d.id);
Actions.suppElement = d => suppElement(d.type, d.id);

function renderElementsList(tabId) {
    if (!curAppt) curAppt = 'copro';
    const type = TYPE_PAR_VUE[tabId]; if (!type) return; const cont = $(PAROIS[type].list); const data = db[type];
    if (type === 'pieces') return renderListePieces(cont);
    cont.innerHTML = data.filter(x => x.aid === curAppt && (x.nivInt || 0) === curNivInt).map(x => {
        let dimText = ''; let titleText = x.mat || x.type;
        if (type === 'fens') {
            dimText = x.type === 'Hublot' ? `Ø: ${esc(x.diam || '?')}cm (Surf: ${esc(x.surf || '?')}m²) | Lame: ${esc(x.ep || '?')}mm | Qté: ${esc(x.nb || 1)} (Motifs: ${esc(x.motifs || 1)})` : `Dim: ${esc(x.l || '?')}x${esc(x.h || '?')}cm | Lame: ${esc(x.ep || '?')}mm | Qté: ${esc(x.nb || 1)} (Motifs: ${esc(x.motifs || 1)})`;
            titleText = `${x.nom ? esc(x.nom) + ' - ' : ''}${esc(x.type || '')}`;
            const murF = murDe(x);
            const pieceF = pieceDe(x);
            dimText = `${esc(x.mat || '')} | ${esc(x.vit || '')}<br>Fermeture : ${esc(x.fer || 'Absence')}<br>` + dimText
                + (murF ? `<br>🧱 Mur ${esc(murF.ori || '')} ${esc(murF.l || '')}×${esc(murF.h || '')} m` : '') + (pieceF ? `${murF ? ' · ' : '<br>'}🏠 ${esc(pieceF.nom || 'Pièce')}` : '');
        } else if (type === 'plfs' || type === 'plas') {
            dimText = x.s ? `Surf: ${esc(x.s)}m²` : `Dim: ${esc(x.l || '?')} x ${esc(x.larg || '?')}m`;
            if (x.iso && x.iso !== 'Non') dimText += ` | Iso: ${esc(x.iso)}${x.isoEp ? ' ' + esc(x.isoEp) + 'cm' : ''}`; titleText = esc(titleText);
        } else if (type === 'murs') {
            dimText = `Dim: ${esc(x.l || '?')} x ${esc(x.h || '?')}m`; if (x.ep) dimText += ` | Ep: ${esc(x.ep)}cm`;
            if (x.iso && x.iso !== 'Non') dimText += ` | Iso: ${esc(x.iso)}${x.isoEp ? ' ' + esc(x.isoEp) + 'cm' : ''}`;
            titleText = (x.vectX !== undefined) ? 'Mur (Fermeture auto)' : esc(titleText);
        } else if (type === 'portes') {
            dimText = `Dim: ${esc(x.l || '?')} x ${esc(x.h || '?')}m | Iso: ${esc(x.iso || 'Non')} | Sas: ${esc(x.sas || 'Non')}`;
            const murP = murDe(x); if (murP) dimText += `<br>🧱 Mur ${esc(murP.ori || '')} ${esc(murP.l || '')}×${esc(murP.h || '')} m`;
            const pieceP = pieceDe(x); if (pieceP) dimText += `${murP ? ' · ' : '<br>'}🏠 ${esc(pieceP.nom || 'Pièce')}`;
            titleText = `${esc(x.type)} (${esc(x.mat || '?')})`;
        }
        const badgeText = type === 'fens' ? esc(x.ori || 'N/A') : (type === 'portes' ? 'Porte' : esc(x.ori || 'Surf.'));
        const enEdition = editParoiId === x.id ? 'border-color:#D97706; box-shadow:0 0 0 2px #FDE68A;' : '';
        return `
        <div class="item-row" style="${enEdition}">
            <div style="flex:1; padding-right:12px; min-width:0;">
                <div style="margin-bottom: 6px;"><span class="badge">${badgeText}</span> <b style="font-size:14px; color:var(--tx);">${titleText}</b></div>
                <div style="color:var(--tx2); font-size:12px; line-height:1.5; word-wrap: break-word;">${dimText}</div>
            </div>
            <div class="item-actions">
                <button class="ico-btn ok" data-act="clonerParoi" data-type="${type}" data-id="${x.id}">🔄</button>
                <button class="ico-btn acc" data-act="editerParoi" data-type="${type}" data-id="${x.id}">✏️</button>
                <button class="ico-btn dan" data-act="suppElement" data-type="${type}" data-id="${x.id}">❌</button>
            </div>
        </div>`;
    }).join('');
}
function toggleFenType() {
    const type = $('f-type'); const lh = $('f-dim-lh'); const diam = $('f-dim-diam');
    if (type && lh && diam) { const hublot = type.value === 'Hublot'; lh.style.display = hublot ? 'none' : 'block'; diam.style.display = hublot ? 'block' : 'none'; }
}

// --- Bibliothèque de modèles de fenêtres ---
function chargerModeleFen(id) {
    if (!id) { editParoiId = null; $('f-l').value = ''; $('f-h').value = ''; $('f-diam').value = ''; majBarreAction(); return; }
    const m = db.modelesFens.find(x => x.id === id); if (!m) return;
    setSelect('f-ori', m.ori || 'Nord'); setSelect('f-type', m.type); toggleFenType(); setSelect('f-mat', m.mat); setSelect('f-vit', m.vit); $('f-ep').value = m.ep || ''; setSelect('f-fer', m.fer);
    $('f-l').value = m.l || ''; $('f-h').value = m.h || ''; $('f-diam').value = m.diam || ''; $('f-motifs').value = m.motifs || '1';
    toast('Modèle chargé ✓');
}
Actions.chargerModele = d => chargerModeleFen(d.id || '');
function renderBibliFens() {
    const cont = $('f-bibli-container'); if (!cont) return;
    let html = `<div class="bibli-scroll"><div class="bibli-new" data-act="chargerModele" data-id=""><div style="font-size:24px; margin-bottom:4px;">✨</div><div style="font-size:13px; font-weight:900; color:var(--tx2);">Nouvelle</div></div>`;
    (db.modelesFens || []).forEach((m, index) => {
        const dimStr = m.type === 'Hublot' ? `Ø${esc(m.diam)}` : `${esc(m.l)}x${esc(m.h)}`;
        const shortFer = m.fer && m.fer !== 'Absence' ? esc(m.fer.substring(0, 14)) + '...' : 'Sans volet';
        html += `<div class="bibli-mod" data-act="chargerModele" data-id="${esc(m.id)}">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;"><span class="bibli-rep">F${index + 1}</span><span class="bibli-ori">${m.ori ? esc(m.ori.substring(0, 1)) : '-'}</span></div>
            <div style="font-size:14px; color:var(--tx); font-weight:900; margin-bottom:4px;">${dimStr} cm</div>
            <div style="font-size:11px; font-weight:700; color:var(--tx2);">${shortFer}</div>
        </div>`;
    });
    cont.innerHTML = html + '</div>';
}

/* --- Récapitulatif des fenêtres : vue d'ensemble, duplication et correction rapides --- */
let recapFiltreLot = '', recapFiltreOri = '';

function surfaceFen(f) {
    let u = parseFloat(f.surf);
    if (isNaN(u)) u = f.type === 'Hublot' ? (Math.PI * Math.pow((parseFloat(f.diam) || 0) / 2, 2) / 10000) : ((parseFloat(f.l) || 0) * (parseFloat(f.h) || 0)) / 10000;
    return u * (parseFloat(f.nb) || 1);
}
function nomLot(aid) {
    if (aid === 'copro') return '📋 Général';
    const a = db.appts.find(x => x.id === aid);
    return a ? `🚪 ${a.num}` : '⚠️ Lot supprimé';
}
function libelleNiveau(f) {
    const a = db.appts.find(x => x.id === f.aid);
    if (!a || !a.type || a.type < 2) return '';
    const n = f.nivInt || 0;
    return ' · ' + (n === 0 ? 'Niv. bas' : (n === 1 && a.type === 3) ? 'Niv. inter.' : 'Niv. haut');
}

function renderRecapFens() {
    const selLot = $('recap-lot');
    if (selLot) {
        // Reprendre le choix affiché avant de reconstruire la liste, sinon un changement
        // de filtre serait annulé par son propre rendu.
        if (selLot.options.length) recapFiltreLot = selLot.value;
        selLot.innerHTML = '<option value="">Tous les lots</option>' + optionsCibles();
        selLot.value = [...selLot.options].some(o => o.value === recapFiltreLot) ? recapFiltreLot : '';
        recapFiltreLot = selLot.value;
    }
    const selOri = $('recap-ori'); if (selOri) recapFiltreOri = selOri.value;

    const liste = db.fens.filter(f => (!recapFiltreLot || f.aid === recapFiltreLot) && (!recapFiltreOri || f.ori === recapFiltreOri));
    const nb = liste.reduce((s, f) => s + (parseFloat(f.nb) || 1), 0);
    const surf = liste.reduce((s, f) => s + surfaceFen(f), 0);
    const resume = $('recap-resume');
    if (resume) resume.innerHTML = `<span>${nb}</span> menuiserie(s) · <span>${surf.toFixed(2)} m²</span> de surface vitrée · <span>${liste.length}</span> ligne(s)`;

    const cont = $('recap-contenu'); if (!cont) return;
    if (!liste.length) {
        cont.innerHTML = `<div class="recap-groupe"><div class="recap-vide">${db.fens.length ? 'Aucune fenêtre ne correspond à ce filtre.' : 'Aucune fenêtre saisie pour le moment.'}</div></div>`;
        return;
    }
    // Regroupement par lot, « Général » d'abord puis ordre de création des lots
    const ordre = ['copro', ...db.appts.map(a => a.id)];
    const groupes = new Map();
    liste.forEach(f => { if (!groupes.has(f.aid)) groupes.set(f.aid, []); groupes.get(f.aid).push(f); });
    const cles = [...groupes.keys()].sort((a, b) => { const ia = ordre.indexOf(a), ib = ordre.indexOf(b); return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib); });

    cont.innerHTML = cles.map(aid => {
        const items = groupes.get(aid);
        const sg = items.reduce((s, f) => s + surfaceFen(f), 0);
        const ng = items.reduce((s, f) => s + (parseFloat(f.nb) || 1), 0);
        return `<div class="recap-groupe">
            <div class="recap-groupe-hd"><span>${esc(nomLot(aid))}</span><small>${ng} menuiserie(s) · ${sg.toFixed(2)} m²</small></div>
            ${items.map(f => {
                const dim = f.type === 'Hublot' ? `Ø ${esc(f.diam || '?')} cm` : `${esc(f.l || '?')} × ${esc(f.h || '?')} cm`;
                const fer = f.fer && f.fer !== 'Absence' ? esc(f.fer) : 'Sans fermeture';
                return `<div class="recap-ligne ${editParoiId === f.id ? 'encours' : ''}">
                    <div class="recap-rep">${esc(f.nom || 'F?')}</div>
                    <div class="recap-info">
                        <div class="recap-titre">${esc(f.type || '')} · ${esc(f.ori || '')}${esc(libelleNiveau(f))}</div>
                        <div class="recap-detail">${dim} — ${esc(f.mat || '')}<br>${esc(f.vit || '')}${f.ep ? ' (lame ' + esc(f.ep) + ' mm)' : ''}<br>Fermeture : ${fer}${murDe(f) ? `<br>🧱 Mur ${esc(murDe(f).ori || '')} ${esc(murDe(f).l || '')}×${esc(murDe(f).h || '')} m` : ''}${pieceDe(f) ? `${murDe(f) ? ' · ' : '<br>'}🏠 ${esc(pieceDe(f).nom || '')}` : ''}</div>
                        <div class="recap-chiffres">Qté ${esc(f.nb || 1)} · ${esc(f.motifs || 1)} motif(s) · ${surfaceFen(f).toFixed(2)} m²${f.posPlan || f.posCal ? ' · 📍 repérée sur plan' : ''}</div>
                    </div>
                    <div class="recap-actions">
                        <button class="ico-btn ok" title="Quantité +1" data-act="recapPlus" data-id="${f.id}">➕</button>
                        <button class="ico-btn ok" title="Dupliquer dans ce lot" data-act="recapCloner" data-id="${f.id}">🔄</button>
                        <button class="ico-btn gris" title="Copier vers un autre lot" data-act="recapCopier" data-id="${f.id}">↗️</button>
                        <button class="ico-btn acc" title="Modifier" data-act="recapEditer" data-id="${f.id}">✏️</button>
                        <button class="ico-btn dan" title="Supprimer" data-act="recapSupp" data-id="${f.id}">❌</button>
                    </div>
                </div>`;
            }).join('')}
        </div>`;
    }).join('');
}

const trouverFen = id => db.fens.find(f => String(f.id) === String(id));
Object.assign(Actions, {
    recapPlus: d => {
        const f = trouverFen(d.id); if (!f) return;
        const avant = parseFloat(f.nb) || 1; f.nb = String(avant + 1);
        sauvegarderLocal(); renderRecapFens(); updateDashboard();
        toastAnnuler(`${f.nom || 'Fenêtre'} : quantité ${avant + 1}`, () => { f.nb = String(avant); sauvegarderLocal(); renderRecapFens(); updateDashboard(); });
    },
    recapCloner: d => {
        const f = trouverFen(d.id); if (!f) return;
        const clone = { ...f, id: Date.now() + Math.random() };
        db.fens.push(clone); sauvegarderLocal(); renderRecapFens(); updateDashboard();
        if (f.aid !== 'copro') updateApptBadges(f.aid);
        toastAnnuler(`${f.nom || 'Fenêtre'} dupliquée dans ${nomLot(f.aid)}`, () => { db.fens = db.fens.filter(x => x.id !== clone.id); sauvegarderLocal(); renderRecapFens(); updateDashboard(); });
    },
    recapCopier: async d => {
        const f = trouverFen(d.id); if (!f) return;
        const options = [{ value: 'copro', label: '📋 ' + LIBELLE_GENERAL }];
        db.appts.forEach(a => {
            const nivs = (a.type && a.type > 1) ? a.type : 1;
            for (let n = 0; n < nivs; n++) options.push({ value: `${a.id}|${n}`, label: `🚪 ${a.num}${nivs > 1 ? ' · ' + libelleNiv(nivs, n) : ''}` });
        });
        const cible = await Dialogue.choisir({ titre: 'Copier la menuiserie', message: `${f.nom || 'Fenêtre'} — ${f.type || ''} ${f.l && f.h ? f.l + '×' + f.h + ' cm' : ''}`, options, ok: 'Copier' });
        if (!cible) return;
        const [aid, niv] = cible.split('|');
        const clone = { ...f, id: Date.now() + Math.random(), aid, nivInt: parseInt(niv) || 0 };
        db.fens.push(clone); sauvegarderLocal(); renderRecapFens(); updateDashboard();
        if (aid !== 'copro') updateApptBadges(aid);
        toastAnnuler(`Copiée vers ${nomLot(aid)}`, () => { db.fens = db.fens.filter(x => x.id !== clone.id); sauvegarderLocal(); renderRecapFens(); updateDashboard(); });
    },
    recapEditer: d => {
        const f = trouverFen(d.id); if (!f) return;
        curAppt = f.aid; curNivInt = f.nivInt || 0;
        goTab('fen');
        editerParoi('fens', f.id);
        toast(`Modification de ${f.nom || 'la fenêtre'} — ${nomLot(f.aid)}`);
    },
    recapSupp: d => {
        const idx = db.fens.findIndex(f => String(f.id) === String(d.id)); if (idx < 0) return;
        const item = db.fens[idx]; db.fens.splice(idx, 1);
        if (editParoiId === item.id) { editParoiId = null; majBarreAction(); }
        const apres = () => { sauvegarderLocal(); renderRecapFens(); updateDashboard(); if (item.aid !== 'copro') updateApptBadges(item.aid); };
        apres();
        toastAnnuler(`${item.nom || 'Fenêtre'} supprimée`, () => { db.fens.splice(idx, 0, item); apres(); });
    }
});

// --- Croquis du niveau (canvas) ---
function getShortMat(mat) {
    if (!mat) return ''; if (mat.includes('Pierre')) return 'Pierre'; if (mat.includes('Béton banché')) return 'Béton'; if (mat.includes('Blocs de béton')) return 'Parpaing';
    if (mat.includes('Briques pleines')) return 'Brique pl.'; if (mat.includes('Briques creuses') || mat.includes('alvéolaire')) return 'Brique cr.'; if (mat.includes('Pisé')) return 'Pisé'; if (mat.includes('bois')) return 'Bois'; return 'Inc.';
}
function drawCroquis() {
    const canvas = $('croquis-canvas'); if (!canvas) return;
    const container = $('croquis-container'); const msg = $('croquis-msg');
    if (!curAppt) { container.style.display = 'none'; return; }
    const mursApt = db.murs.filter(m => m.aid === curAppt && (m.nivInt || 0) === curNivInt);
    if (mursApt.length === 0) { container.style.display = 'none'; return; }
    container.style.display = 'block';
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const rect = canvas.getBoundingClientRect(); const cw = rect.width || 400; const ch = rect.height || 260;
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cw, ch);

    const points = [{ x: 0, y: 0 }]; let curX = 0, curY = 0;
    mursApt.forEach(m => {
        const l = parseFloat(m.l) || 0;
        if (m.vectX !== undefined && m.vectY !== undefined) { const origL = Math.hypot(m.vectX, m.vectY); if (origL > 0) { curX += m.vectX * (l / origL); curY += m.vectY * (l / origL); } else { curX += m.vectX; curY += m.vectY; } }
        else { if (m.ori === 'Nord') curX += l; else if (m.ori === 'Est') curY += l; else if (m.ori === 'Sud') curX -= l; else if (m.ori === 'Ouest') curY -= l; }
        points.push({ x: curX, y: curY });
    });
    let area = 0;
    for (let i = 0; i < points.length - 1; i++) area += points[i].x * points[i + 1].y - points[i + 1].x * points[i].y;
    area += points[points.length - 1].x * points[0].y - points[0].x * points[points.length - 1].y; area = Math.abs(area) / 2;

    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const width = Math.max(maxX - minX, 0.1), height = Math.max(maxY - minY, 0.1);
    const padding = 45; const scale = Math.min((cw - padding * 2) / width, (ch - padding * 2) / height);
    const offsetX = (cw - width * scale) / 2, offsetY = (ch - height * scale) / 2;
    const px = p => offsetX + (p.x - minX) * scale, py = p => offsetY + (p.y - minY) * scale;

    ctx.beginPath(); ctx.strokeStyle = '#2563EB'; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    points.forEach((p, i) => { if (i === 0) ctx.moveTo(px(p), py(p)); else ctx.lineTo(px(p), py(p)); }); ctx.stroke();

    ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i], p2 = points[i + 1]; const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        const dx = p2.x - p1.x, dy = p2.y - p1.y, len = Math.hypot(dx, dy) || 1; const nx = -dy / len, ny = dx / len;
        const textPx = px(mid) + nx * 14, textPy = py(mid) + ny * 14;
        const text = mursApt[i].l + 'm ' + getShortMat(mursApt[i].mat) + (mursApt[i].ep ? ` (${mursApt[i].ep}cm)` : '');
        const tw = ctx.measureText(text).width;
        ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillRect(textPx - tw / 2 - 4, textPy - 10, tw + 8, 20); ctx.fillStyle = '#0F172A'; ctx.fillText(text, textPx, textPy);
    }
    const compX = 25, compY = 30;
    ctx.beginPath(); ctx.moveTo(compX, compY - 10); ctx.lineTo(compX, compY + 10); ctx.moveTo(compX - 10, compY); ctx.lineTo(compX + 10, compY); ctx.strokeStyle = '#94A3B8'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(compX, compY - 12); ctx.lineTo(compX - 4, compY - 2); ctx.lineTo(compX + 4, compY - 2); ctx.fillStyle = '#EF4444'; ctx.fill();
    ctx.fillStyle = '#1E293B'; ctx.font = 'bold 12px sans-serif'; ctx.fillText('N', compX, compY - 18);

    const startP = points[0], endP = points[points.length - 1];
    ctx.beginPath(); ctx.arc(px(startP), py(startP), 6, 0, 2 * Math.PI); ctx.fillStyle = '#16A34A'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(px(endP), py(endP), 6, 0, 2 * Math.PI); ctx.fillStyle = '#EF4444'; ctx.fill(); ctx.stroke();

    const err = Math.hypot(curX, curY); let txt = '';
    if (mursApt.length < 2) txt = '<span style="color:#94A3B8;">Tracez au moins 2 murs pour pouvoir fermer le polygone...</span>';
    else if (err > 0.15) {
        txt = `<span style="color:var(--dan); font-weight:800;">⚠️ Écart fermeture : ${err.toFixed(2)} m</span><br><span style="color:var(--ok); font-weight:800;">Surface estimée : ${area.toFixed(1)} m²</span><br><button class="btn-xs" style="margin-top:12px; padding:10px 16px; background:var(--warn-l); color:var(--warn); border:1px solid #FDE68A;" data-act="fermerPolygone" data-cx="${curX}" data-cy="${curY}">🔗 Fermer automatiquement</button>`;
        ctx.beginPath(); ctx.setLineDash([5, 5]); ctx.moveTo(px(endP), py(endP)); ctx.lineTo(px(startP), py(startP)); ctx.strokeStyle = '#EF4444'; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
    } else {
        const opts = optionsCibles().replace(`value="${esc(curAppt)}"`, `value="${esc(curAppt)}" selected`);
        txt = `<span style="color:var(--ok); font-size:14px; font-weight:800;">✅ Périmètre fermé</span><br><span style="font-size:15px; color:var(--tx);">Surface (Niveau ${curNivInt}) : <b>${area.toFixed(1)} m²</b></span>
            <div style="display:flex; gap:8px; margin-top:12px; align-items:center; justify-content:center; flex-wrap:wrap;">
                <select id="croquis-apply-target" style="padding:10px; border-radius:8px; border:1px solid var(--bor); font-weight:700; color:var(--tx); background:#fff; max-width:100%;">${opts}</select>
                <button class="btn-xs" style="background:var(--ok); color:#fff; padding:10px 14px;" data-act="appliquerCroquis" data-area="${area.toFixed(1)}">✔️ Appliquer surface + plan</button>
            </div>`;
        ctx.beginPath(); ctx.moveTo(px(endP), py(endP)); ctx.lineTo(px(startP), py(startP)); ctx.strokeStyle = '#16A34A'; ctx.lineWidth = 2; ctx.stroke();
    }
    msg.innerHTML = txt; if (curAppt !== 'copro') updateApptBadges(curAppt);
}
window.addEventListener('resize', debounce(() => { if (vueActive === 'murs') drawCroquis(); }, 150));
window.addEventListener('orientationchange', () => setTimeout(() => { if (vueActive === 'murs') drawCroquis(); }, 300));

function fermerPolygone(cX, cY) {
    const dx = -cX, dy = -cY; const l = Math.hypot(dx, dy).toFixed(2);
    const ori = orientationSegment(dx, dy);
    const m = { id: Date.now(), aid: curAppt, nivInt: curNivInt, ori, donne: $('m-donne').value || 'Extérieur', mat: $('m-mat').value || 'Inconnu', l: String(l), h: $('m-h').value || '', ep: $('m-ep').value || '', iso: $('m-iso').value || 'Non', isoEp: $('m-iso-ep').value || '', doub: $('m-doub').value || 'ABSENT', vectX: dx, vectY: dy };
    db.murs.push(m); sauvegarderLocal(); renderElementsList('murs'); drawCroquis(); toast('Mur de fermeture (' + l + 'm) généré ✓');
}
Actions.fermerPolygone = d => fermerPolygone(parseFloat(d.cx), parseFloat(d.cy));
async function appliquerCroquis(area) {
    const target = $('croquis-apply-target').value; const canvas = $('croquis-canvas'); if (!canvas) return;
    const b64 = canvas.toDataURL('image/png');
    if (target === 'copro') {
        db.copro.surfcommuns = area; const input = $('copro-surfcommuns'); if (input) input.value = area;
        await upsertDoc('Croquis_Copro_PartiesCommunes.png', b64);
        toast(`Surface (${area} m²) + plan affectés à « Général » ✓`);
    } else {
        const apt = db.appts.find(a => a.id === target); if (!apt) return;
        apt.surfs = apt.surfs || {}; apt.surfs[curNivInt] = parseFloat(area);
        apt.surf = Object.values(apt.surfs).reduce((s, v) => s + v, 0).toFixed(1);
        apt.plans = apt.plans || {}; apt.plans[curNivInt] = await upsertDoc(`Croquis_${apt.num}_N${curNivInt}.png`, b64);
        toast(`Surface N${curNivInt} (${area} m²) + plan affectés à ${apt.num} ✓`);
    }
    sauvegarderLocal(); renderDocs(); updateDashboard();
}
Actions.appliquerCroquis = d => appliquerCroquis(parseFloat(d.area));
async function exporterCroquis() {
    const canvas = $('croquis-canvas'); if (!canvas || $('croquis-container').style.display === 'none') return;
    const b64 = canvas.toDataURL('image/png'); let filename = 'Croquis_Copro_PartiesCommunes.png';
    if (curAppt !== 'copro') { const aptObj = db.appts.find(a => a.id === curAppt); filename = `Croquis_${aptObj ? aptObj.num : 'Lot'}_N${curNivInt}.png`; }
    await upsertDoc(filename, b64); sauvegarderLocal(); renderDocs(); toast('Plan ajouté au dossier Copro 📁');
}

/* ==========================================================================
   7 bis. SAISIE PAR PIÈCES ET PLAN ASSEMBLÉ
   On mesure une pièce (longueur × largeur), pas un mur : la surface habitable
   s'additionne toute seule et les pièces sont assemblées en un plan de lot,
   ajustable au doigt. Coordonnées et dimensions sont en mètres.
   ========================================================================== */
const PIECES_COURANTES = ['Séjour', 'Cuisine', 'Chambre', 'Salle de bains', 'WC', 'Dégagement', 'Entrée', 'Bureau', 'Cellier'];
let pieceSel = null;              // pièce sélectionnée sur le plan
let planDrag = null;              // déplacement en cours

const dimsPiece = p => { const L = parseFloat(p.l) || 0, la = parseFloat(p.larg) || 0; return p.rot ? { w: la, h: L } : { w: L, h: la }; };
const surfacePiece = p => (parseFloat(p.l) || 0) * (parseFloat(p.larg) || 0);
const piecesCourantes = () => db.pieces.filter(p => p.aid === curAppt && (p.nivInt || 0) === curNivInt);

function renderChipsPieces() {
    const cont = $('piece-chips'); if (!cont) return;
    const actuel = ($('pie-nom').value || '').trim().toLowerCase();
    // Les chambres se numérotent d'elles-mêmes : Chambre, Chambre 2, Chambre 3…
    const suivant = nom => {
        const memes = piecesCourantes().filter(p => (p.nom || '').startsWith(nom));
        return memes.length ? `${nom} ${memes.length + 1}` : nom;
    };
    cont.innerHTML = PIECES_COURANTES.map(n => {
        const propose = suivant(n);
        return `<button type="button" class="piece-chip ${actuel === propose.toLowerCase() ? 'on' : ''}" data-act="chipPiece" data-nom="${esc(propose)}">${esc(propose)}</button>`;
    }).join('');
}
Actions.chipPiece = d => { $('pie-nom').value = d.nom; renderChipsPieces(); $('pie-l').focus(); };

function majApercuPiece() {
    const el = $('pie-apercu'); if (!el) return;
    const L = parseFloat($('pie-l').value) || 0, la = parseFloat($('pie-larg').value) || 0;
    el.innerHTML = (L > 0 && la > 0) ? `Surface de la pièce : <b>${(L * la).toFixed(2)} m²</b>` : '';
}

function renderListePieces(cont) {
    const liste = piecesCourantes();
    const total = liste.reduce((s, p) => s + surfacePiece(p), 0);
    const info = $('pie-total');
    if (info) info.textContent = liste.length ? `${liste.length} pièce(s) · ${total.toFixed(2)} m²` : '';
    cont.innerHTML = liste.map(p => `
        <div class="item-row ${pieceSel === p.id ? 'piece-row-sel' : ''}">
            <div style="flex:1; padding-right:12px; min-width:0;">
                <div style="margin-bottom:4px;"><b style="font-size:15px; color:var(--tx);">${esc(p.nom || 'Pièce')}</b></div>
                <div style="color:var(--tx2); font-size:12px; line-height:1.5;">${esc(p.l)} × ${esc(p.larg)} m${p.rot ? ' · pivotée' : ''}</div>
                <div style="color:var(--acc); font-size:13px; font-weight:800; margin-top:3px;">${surfacePiece(p).toFixed(2)} m²${(() => {
                    const nf = db.fens.filter(f => String(f.pieceId) === String(p.id)).length;
                    const np = db.portes.filter(x => String(x.pieceId) === String(p.id)).length;
                    const sv = surfaceVitreePiece(p.id);
                    if (!nf && !np) return '';
                    return ` <span style="color:var(--tx2); font-weight:700;">· ${nf ? `🪟 ${nf} (${sv.toFixed(2)} m²)` : ''}${nf && np ? ' · ' : ''}${np ? `🚪 ${np}` : ''}</span>`;
                })()}</div>
            </div>
            <div class="item-actions">
                <button class="ico-btn ok" title="Dupliquer" data-act="clonerParoi" data-type="pieces" data-id="${p.id}">🔄</button>
                <button class="ico-btn acc" title="Modifier" data-act="editerParoi" data-type="pieces" data-id="${p.id}">✏️</button>
                <button class="ico-btn dan" title="Supprimer" data-act="suppElement" data-type="pieces" data-id="${p.id}">❌</button>
            </div>
        </div>`).join('');
}

/* --- Assemblage : rangées successives, largeur cible proche d'un carré --- */
function assemblerPieces(tout) {
    const liste = piecesCourantes(); if (!liste.length) return;
    const aPlacer = tout ? [...liste].sort((a, b) => surfacePiece(b) - surfacePiece(a)) : liste.filter(p => p.x === undefined || p.y === undefined);
    if (!aPlacer.length) { dessinerPlanPieces(); return; }
    const total = liste.reduce((s, p) => s + surfacePiece(p), 0);
    const maxW = Math.max(...aPlacer.map(p => dimsPiece(p).w), 1);
    const cible = Math.max(Math.sqrt(total * 1.3), maxW);

    let x0 = 0, y0 = 0;
    if (!tout) {
        // Les nouvelles pièces se posent sous l'assemblage existant, sans le déranger.
        const placees = liste.filter(p => p.x !== undefined && p.y !== undefined);
        if (placees.length) {
            x0 = Math.min(...placees.map(p => p.x));
            y0 = Math.max(...placees.map(p => p.y + dimsPiece(p).h));
        }
    }
    let x = x0, y = y0, hRangee = 0;
    aPlacer.forEach(p => {
        const d = dimsPiece(p);
        if (x > x0 && (x - x0) + d.w > cible) { x = x0; y += hRangee; hRangee = 0; }
        p.x = Math.round(x * 100) / 100; p.y = Math.round(y * 100) / 100;
        x += d.w; hRangee = Math.max(hRangee, d.h);
    });
    sauvegarderLocal(); dessinerPlanPieces();
    if (tout) toast('Pièces réassemblées ✓');
}

function pivoterPieceSel() {
    const liste = piecesCourantes();
    const p = liste.find(x => x.id === pieceSel) || liste[liste.length - 1];
    if (!p) { toast('Aucune pièce à pivoter'); return; }
    p.rot = p.rot ? 0 : 1; pieceSel = p.id;
    sauvegarderLocal(); dessinerPlanPieces(); renderElementsList('pieces');
    toast(`${p.nom || 'Pièce'} pivotée`);
}

/* --- Dessin du plan assemblé --- */
let planVue = null;   // repère courant (échelle et décalage) pour la conversion écran ↔ mètres
let modePlan = 'pieces';   // 'pieces' : agencer les pièces · 'gommettes' : repérer les fenêtres
function basculerGommettesPlan() {
    modePlan = modePlan === 'gommettes' ? 'pieces' : 'gommettes';
    gomArmee = null; gomSel = null;
    const b = $('plan-btn-gom'); if (b) b.classList.toggle('on', modePlan === 'gommettes');
    const pal = $('plan-gommettes'); if (pal) pal.hidden = modePlan !== 'gommettes';
    if (modePlan === 'gommettes') renderPaletteGommettes('pieces');
    dessinerPlanPieces();
    toast(modePlan === 'gommettes' ? 'Touchez une fenêtre puis le plan pour la repérer' : 'Retour à l’agencement des pièces');
}
// `canvasCible` permet de produire le même dessin hors écran, pour l'export PDF.
function dessinerPlanPieces(canvasCible) {
    const horsEcran = !!canvasCible;
    const canvas = canvasCible || $('plan-canvas'); const cont = $('plan-container');
    if (!canvas || (!cont && !horsEcran)) return;
    const liste = piecesCourantes();
    if (!liste.length) { if (!horsEcran) { cont.style.display = 'none'; planVue = null; } return; }
    if (!horsEcran) cont.style.display = 'block';

    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const rect = canvas.getBoundingClientRect();
    const cw = rect.width || 340, ch = rect.height || 300;
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cw, ch);

    const placees = liste.filter(p => p.x !== undefined && p.y !== undefined);
    if (!placees.length) { assemblerPieces(false); return; }
    const minX = Math.min(...placees.map(p => p.x)), minY = Math.min(...placees.map(p => p.y));
    const maxX = Math.max(...placees.map(p => p.x + dimsPiece(p).w)), maxY = Math.max(...placees.map(p => p.y + dimsPiece(p).h));
    const pad = 26;
    const ech = Math.min((cw - pad * 2) / Math.max(maxX - minX, 0.5), (ch - pad * 2) / Math.max(maxY - minY, 0.5));
    const dx = (cw - (maxX - minX) * ech) / 2, dy = (ch - (maxY - minY) * ech) / 2;
    if (!horsEcran) planVue = { ech, dx, dy, minX, minY };
    const px = mx => dx + (mx - minX) * ech, py = my => dy + (my - minY) * ech;

    // Contour extérieur du logement, tracé sous les pièces
    const contour = contourPieces(placees);
    if (contour.length > 2) {
        ctx.beginPath();
        contour.forEach((p, i) => { const X = px(p.x), Y = py(p.y); i === 0 ? ctx.moveTo(X, Y) : ctx.lineTo(X, Y); });
        ctx.closePath(); ctx.fillStyle = 'rgba(37,99,235,0.06)'; ctx.fill();
        ctx.lineWidth = 5; ctx.strokeStyle = '#1E293B'; ctx.lineJoin = 'round'; ctx.stroke();
    }

    placees.forEach(p => {
        const d = dimsPiece(p);
        const X = px(p.x), Y = py(p.y), W = d.w * ech, H = d.h * ech;
        const actif = pieceSel === p.id;
        ctx.fillStyle = actif ? '#DBEAFE' : '#FFFFFF';
        ctx.fillRect(X, Y, W, H);
        ctx.lineWidth = actif ? 3 : 1.5; ctx.strokeStyle = actif ? '#2563EB' : '#94A3B8';
        ctx.strokeRect(X, Y, W, H);
        // Nom et surface, seulement si la case est assez grande
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#0F172A';
        if (W > 46 && H > 30) {
            ctx.font = 'bold 11px sans-serif';
            const nom = String(p.nom || 'Pièce');
            const court = ctx.measureText(nom).width > W - 8 ? nom.slice(0, Math.max(3, Math.floor((W - 8) / 6))) + '…' : nom;
            ctx.fillText(court, X + W / 2, Y + H / 2 - 7);
            ctx.font = '10px sans-serif'; ctx.fillStyle = '#2563EB';
            ctx.fillText(surfacePiece(p).toFixed(1) + ' m²', X + W / 2, Y + H / 2 + 7);
        } else if (W > 24 && H > 16) {
            ctx.font = 'bold 10px sans-serif';
            ctx.fillText(surfacePiece(p).toFixed(1), X + W / 2, Y + H / 2);
        }
    });

    dessinerMursTraces(ctx, 'pieces', p => ({ x: px(p.x), y: py(p.y) }));
    dessinerGommettes(ctx, 'pieces', p => ({ x: px(p.x), y: py(p.y) }));

    const total = liste.reduce((s, p) => s + surfacePiece(p), 0);
    const emprise = (maxX - minX).toFixed(1) + ' × ' + (maxY - minY).toFixed(1) + ' m';
    if (horsEcran) return;
    const conseil = modePlan === 'gommettes' ? 'touchez une fenêtre dans la liste puis le plan' : 'glissez une pièce pour l’ajuster';
    $('plan-msg').innerHTML = `Surface des pièces : <b>${total.toFixed(2)} m²</b><br><span style="font-size:12px;">Emprise ${emprise} · ${conseil}</span>`;
}
window.addEventListener('resize', debounce(() => { if (vueActive === 'pieces') dessinerPlanPieces(); }, 150));

/* --- Déplacement des pièces au doigt, avec aimantation --- */
function pointPlan(e) {
    const canvas = $('plan-canvas'); const r = canvas.getBoundingClientRect();
    if (!planVue) return null;
    return { x: planVue.minX + (e.clientX - r.left - planVue.dx) / planVue.ech, y: planVue.minY + (e.clientY - r.top - planVue.dy) / planVue.ech };
}
function brancherPlanPieces() {
    const canvas = $('plan-canvas'); if (!canvas) return;
    canvas.addEventListener('pointerdown', e => {
        const pt = pointPlan(e); if (!pt) return;
        if (modePlan === 'gommettes') {
            const unite = 1 / (planVue ? planVue.ech : 1);
            const sousLeDoigt = gommetteSous('pieces', pt, unite);
            if (sousLeDoigt) {
                gomSel = sousLeDoigt.id; gomArmee = null;
                gomDrag = { id: sousLeDoigt.id, dx: pt.x - sousLeDoigt.posPlan.x, dy: pt.y - sousLeDoigt.posPlan.y };
                canvas.setPointerCapture(e.pointerId);
                rafraichirGommettes('pieces');
            } else if (!poserGommette('pieces', pt)) { gomSel = null; rafraichirGommettes('pieces'); }
            return;
        }
        const trouvee = [...piecesCourantes()].reverse().find(p => { const d = dimsPiece(p); return pt.x >= p.x && pt.x <= p.x + d.w && pt.y >= p.y && pt.y <= p.y + d.h; });
        pieceSel = trouvee ? trouvee.id : null;
        if (trouvee) { planDrag = { id: trouvee.id, dx: pt.x - trouvee.x, dy: pt.y - trouvee.y }; canvas.setPointerCapture(e.pointerId); }
        dessinerPlanPieces(); renderElementsList('pieces');
    });
    canvas.addEventListener('pointermove', e => {
        const pt = pointPlan(e); if (!pt) return;
        if (gomDrag) {
            const o = trouverOuvrant(gomDrag.id); if (!o) return;
            o.posPlan = { x: pt.x - gomDrag.dx, y: pt.y - gomDrag.dy }; dessinerPlanPieces();
            return;
        }
        if (!planDrag) return;
        const p = piecesCourantes().find(x => x.id === planDrag.id); if (!p) return;
        p.x = aimanter(pt.x - planDrag.dx, p, 'x'); p.y = aimanter(pt.y - planDrag.dy, p, 'y');
        dessinerPlanPieces();
    });
    const fin = () => {
        if (gomDrag) {
            const o = trouverOuvrant(gomDrag.id);
            if (o && o.posPlan) rattacherOuvrant(o, o.posPlan, 'pieces');   // mur et pièce suivent le déplacement
            gomDrag = null; sauvegarderLocal(); rafraichirGommettes('pieces');
            renderElementsList('pieces');
            return;
        }
        if (planDrag) { planDrag = null; sauvegarderLocal(); dessinerPlanPieces(); }
    };
    canvas.addEventListener('pointerup', fin);
    canvas.addEventListener('pointercancel', fin);
}
// Aimante le bord de la pièce déplacée sur les bords des autres, sinon sur une trame de 5 cm.
function aimanter(valeur, piece, axe) {
    const SEUIL = 0.3;
    const d = dimsPiece(piece); const taille = axe === 'x' ? d.w : d.h;
    const bords = [];
    piecesCourantes().forEach(p => {
        if (p.id === piece.id) return;
        const dp = dimsPiece(p);
        bords.push(axe === 'x' ? p.x : p.y, axe === 'x' ? p.x + dp.w : p.y + dp.h);
    });
    let meilleur = null, ecart = SEUIL;
    bords.forEach(b => {
        [b, b - taille].forEach(cand => { const e = Math.abs(cand - valeur); if (e < ecart) { ecart = e; meilleur = cand; } });
    });
    return Math.round((meilleur !== null ? meilleur : valeur) * 20) / 20;
}

/* --- Rattachement d'un ouvrant à sa pièce ---
   Situer une fenêtre dans le séjour parle davantage que de la rattacher au mur
   nord. Poser sa gommette sur le plan suffit : la pièce sous le doigt est
   reconnue et retenue. Un identifiant devenu orphelin (pièce supprimée) est
   simplement ignoré, ce qui laisse l'annulation faire son travail. */
const pieceDe = o => o && o.pieceId ? db.pieces.find(p => String(p.id) === String(o.pieceId)) : null;
function peuplerPiecesDispo(selectId, valeur) {
    const sel = $(selectId); if (!sel) return;
    const liste = piecesCourantes();
    if (!liste.length) { sel.innerHTML = '<option value="">Aucune pièce saisie pour ce lot et ce niveau</option>'; return; }
    sel.innerHTML = '<option value="">— Aucune pièce associée —</option>' +
        liste.map(p => `<option value="${p.id}">${esc(p.nom || 'Pièce')} · ${surfacePiece(p).toFixed(1)} m²</option>`).join('');
    setSelect(selectId, valeur || '');
}
// Pièce contenant un point du plan assemblé (coordonnées en mètres).
function pieceSous(pt) {
    return [...piecesCourantes()].reverse().find(p => {
        if (p.x === undefined || p.y === undefined) return false;
        const d = dimsPiece(p);
        return pt.x >= p.x && pt.x <= p.x + d.w && pt.y >= p.y && pt.y <= p.y + d.h;
    }) || null;
}
// Surface vitrée d'une pièce : utile pour juger l'éclairement au regard du sol.
function surfaceVitreePiece(pieceId) {
    return db.fens.filter(f => String(f.pieceId) === String(pieceId)).reduce((s, f) => s + surfaceFen(f), 0);
}

/* --- Rattachement d'un ouvrant à son mur ---
   Une fenêtre ou une porte perce un mur : le lien permet de vérifier que les
   surfaces vitrées tiennent dans la façade, et de le rappeler à l'export. */
const mursCourants = () => db.murs.filter(m => m.aid === curAppt && (m.nivInt || 0) === curNivInt);
function libelleMur(m) {
    const surf = ((parseFloat(m.l) || 0) * (parseFloat(m.h) || 0)).toFixed(1);
    return `${m.ori || 'Sans orientation'} · ${m.l || '?'}×${m.h || '?'} m (${surf} m²) · ${getShortMat(m.mat)}`;
}
function peuplerMursDispo(selectId, valeur) {
    const sel = $(selectId); if (!sel) return;
    const liste = mursCourants();
    // 📐 : mur reconnu sur le plan des pièces, une gommette posée le long de sa
    // façade s'y rattache toute seule.
    const situes = new Set(facadesDuPlan('pieces').filter(f => f.mur).map(f => String(f.mur.id)));
    sel.innerHTML = '<option value="">— Aucun mur associé —</option>' +
        liste.map(m => `<option value="${m.id}">${(situes.has(String(m.id)) || m.seg) ? '📐 ' : ''}${esc(libelleMur(m))}</option>`).join('');
    setSelect(selectId, valeur || '');
    if (!liste.length) sel.innerHTML = '<option value="">Aucun mur saisi pour ce lot et ce niveau</option>';
}
const murDe = o => o && o.murId ? db.murs.find(m => String(m.id) === String(o.murId)) : null;
// Surface des ouvrants rattachés à un mur, pour signaler un percement impossible.
function surfaceOuvrantsDuMur(murId, sauf) {
    let s = 0;
    db.fens.forEach(f => { if (String(f.murId) === String(murId) && f.id !== sauf) s += surfaceFen(f); });
    db.portes.forEach(p => { if (String(p.murId) === String(murId) && p.id !== sauf) s += (parseFloat(p.l) || 0) * (parseFloat(p.h) || 0); });
    return s;
}
function verifierPercement(mur, surfaceAjoutee, sauf) {
    if (!mur) return null;
    const surfMur = (parseFloat(mur.l) || 0) * (parseFloat(mur.h) || 0);
    if (surfMur <= 0) return null;
    const total = surfaceOuvrantsDuMur(mur.id, sauf) + surfaceAjoutee;
    return total > surfMur ? { total, surfMur } : null;
}

/* --- Repérer le mur sous une gommette ---
   Une fenêtre perce une façade avant d'appartenir à une pièce. Le contour du
   plan (assemblage des pièces ou tracé du calque) donne les façades ; chacune
   est rapprochée d'un mur déjà saisi, par orientation puis par longueur la plus
   proche, un mur ne servant qu'une fois. Les murs saisis à la main comptent donc
   autant que ceux générés depuis un contour : eux seuls gardent leur segment,
   qui prend le relais si le contour a disparu. */
const orientationSegment = (dx, dy) => Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'Nord' : 'Sud') : (dy >= 0 ? 'Est' : 'Ouest');
const mursTraces = repere => mursCourants().filter(m => m.seg && m.repere === repere);
const SEUIL_MUR = 1.2;   // mètres : au-delà, la gommette n'est plus « sur » cette façade
function distancePointSegment(pt, s) {
    const vx = s.bx - s.ax, vy = s.by - s.ay;
    const long2 = vx * vx + vy * vy;
    const t = long2 ? Math.max(0, Math.min(1, ((pt.x - s.ax) * vx + (pt.y - s.ay) * vy) / long2)) : 0;
    return Math.hypot(pt.x - (s.ax + t * vx), pt.y - (s.ay + t * vy));
}
// Contour du support, en mètres : celui des pièces assemblées, ou celui relevé
// sur le calque une fois l'échelle connue.
function contourDuSupport(repere) {
    if (repere === 'calque') {
        if (!cal.echelle || cal.pts.length < 3) return [];
        return cal.pts.map(p => ({ x: p.x * cal.echelle, y: p.y * cal.echelle }));
    }
    return contourPieces(piecesCourantes().filter(p => p.x !== undefined && p.y !== undefined));
}
// Façades du plan : segment, et mur saisi correspondant quand il y en a un.
function facadesDuPlan(repere) {
    const contour = contourDuSupport(repere);
    if (contour.length < 3) return mursTraces(repere).map(m => ({ seg: m.seg, mur: m, ori: m.ori, longueur: parseFloat(m.l) || 0 }));
    const libres = mursCourants().slice();
    const pris = new Set();
    const ecart = (m, l) => Math.abs((parseFloat(m.l) || 0) - l);
    return contour.map((a, i) => {
        const b = contour[(i + 1) % contour.length];
        const seg = { ax: a.x, ay: a.y, bx: b.x, by: b.y };
        const ori = orientationSegment(b.x - a.x, b.y - a.y);
        const longueur = Math.hypot(b.x - a.x, b.y - a.y);
        const candidats = libres.filter(m => (m.ori || '') === ori && !pris.has(m.id));
        const mur = candidats.length ? candidats.reduce((meilleur, m) => ecart(m, longueur) < ecart(meilleur, longueur) ? m : meilleur) : null;
        if (mur) pris.add(mur.id);
        return { seg, mur, ori, longueur };
    });
}
// Façade la plus proche du point, et son mur : c'est elle que la gommette désigne.
function facadeSousPoint(pt, repere) {
    let meilleure = null, ecart = SEUIL_MUR;
    facadesDuPlan(repere).forEach(f => {
        const d = distancePointSegment(pt, f.seg);
        if (d < ecart) { ecart = d; meilleure = f; }
    });
    return meilleure;
}
function murSousPoint(pt, repere) {
    const f = facadeSousPoint(pt, repere);
    return f ? f.mur : null;
}
// Aucun mur sous le doigt : le choix fait à la main dans le formulaire est gardé,
// on n'efface jamais un rattachement que l'utilisateur a posé lui-même.
function rattacherAMurSous(o, pt, repere) {
    const facade = facadeSousPoint(pt, repere);
    if (facade && facade.mur) o.murId = facade.mur.id;
    return facade;
}
const surfaceOuvrant = o => genreOuvrant(o) === 'porte'
    ? (parseFloat(o.l) || 0) * (parseFloat(o.h) || 0)
    : surfaceFen(o);

/* --- Gommettes : repérer les fenêtres sur un plan ---
   Chaque fenêtre peut porter deux repères, l'un sur le plan assemblé des pièces
   (en mètres), l'autre sur le plan décalqué (en pixels de l'image). Ils sont
   indépendants : un même lot peut être documenté sur les deux supports. */
let gomArmee = null;   // fenêtre en attente de pose
let gomSel = null;     // gommette sélectionnée
let gomDrag = null;
const CHAMP_GOM = { pieces: 'posPlan', calque: 'posCal' };

const fensCourantes = () => db.fens.filter(f => f.aid === curAppt && (f.nivInt || 0) === curNivInt);
const portesCourantes = () => db.portes.filter(p => p.aid === curAppt && (p.nivInt || 0) === curNivInt);
// Fenêtres et portes se repèrent de la même façon ; seul le libellé et la couleur diffèrent.
const ouvrantsCourants = () => [
    ...fensCourantes().map(f => ({ o: f, genre: 'fen' })),
    ...portesCourantes().map(p => ({ o: p, genre: 'porte' }))
];
const libelleOuvrant = (o, genre) => {
    if (genre === 'porte') return `${o.l || '?'}×${o.h || '?'} m${o.donne ? ' · ' + o.donne : ''}`;
    const dim = o.type === 'Hublot' ? `Ø${o.diam || '?'}` : `${o.l || '?'}×${o.h || '?'}`;
    return `${dim} cm${o.ori ? ' · ' + o.ori : ''}`;
};
const repereOuvrant = (o, genre) => o.nom || (genre === 'porte' ? 'P' + (db.portes.indexOf(o) + 1) : 'F?');
const trouverOuvrant = id => db.fens.find(f => String(f.id) === String(id)) || db.portes.find(p => String(p.id) === String(id)) || null;
const genreOuvrant = o => db.portes.includes(o) ? 'porte' : 'fen';

function renderPaletteGommettes(support) {
    const cont = $(support === 'pieces' ? 'plan-gommettes' : 'cal-gommettes'); if (!cont) return;
    const champ = CHAMP_GOM[support];
    const liste = ouvrantsCourants();
    if (!liste.length) {
        cont.innerHTML = `<div class="gom-aide">Aucune fenêtre ni porte saisie pour ce lot et ce niveau. Ajoutez-les dans Parois, elles apparaîtront ici.</div>`;
        return;
    }
    const posees = liste.filter(x => x.o[champ]).length;
    const reliees = facadesDuPlan(support).filter(f => f.mur).length;
    const aide = reliees
        ? `posez la gommette le long d'une façade : le mur se rattache tout seul (${reliees} façade${reliees > 1 ? 's' : ''} reconnue${reliees > 1 ? 's' : ''} 📐)`
        : 'touchez un ouvrant puis le plan';
    cont.innerHTML = `<div class="gom-aide" style="flex:0 0 100%;">${posees} / ${liste.length} posée(s) · ${aide}${gomSel ? ' · <b>gommette sélectionnée : glissez-la ou retirez-la</b>' : ''}</div>` +
        liste.map(({ o, genre }) => {
            const etat = gomArmee === o.id ? 'armee' : (o[champ] ? 'posee' : '');
            return `<button type="button" class="gom-chip ${etat} ${genre === 'porte' ? 'porte' : ''}" data-act="gomChip" data-id="${o.id}" data-support="${support}">
                <span class="gom-rep">${esc(repereOuvrant(o, genre))}</span>${genre === 'porte' ? '🚪 ' : '🪟 '}${esc(libelleOuvrant(o, genre))}${o[champ] ? ' ✓' : ''}</button>`;
        }).join('') +
        (gomSel ? `<button type="button" class="gom-chip" style="border-color:#FECACA; background:var(--dan-l); color:var(--dan);" data-act="gomRetirer" data-support="${support}">❌ Retirer la gommette</button>` : '');
}
Actions.gomChip = d => {
    const support = d.support; const champ = CHAMP_GOM[support];
    const o = trouverOuvrant(d.id); if (!o) return;
    const rep = repereOuvrant(o, genreOuvrant(o));
    if (gomArmee === o.id) { gomArmee = null; }
    else if (o[champ]) { gomSel = o.id; gomArmee = null; toast(`${rep} sélectionné — glissez-le sur le plan`); }
    else { gomArmee = o.id; gomSel = null; toast(`Touchez le plan pour poser ${rep}`); }
    rafraichirGommettes(support);
};
Actions.gomRetirer = d => {
    const support = d.support; const champ = CHAMP_GOM[support];
    const o = trouverOuvrant(gomSel); if (!o) return;
    const ancienne = o[champ]; delete o[champ]; gomSel = null;
    sauvegarderLocal(); rafraichirGommettes(support);
    toastAnnuler(`Gommette ${repereOuvrant(o, genreOuvrant(o))} retirée`, () => { o[champ] = ancienne; sauvegarderLocal(); rafraichirGommettes(support); });
};
function rafraichirGommettes(support) {
    renderPaletteGommettes(support);
    if (support === 'pieces') dessinerPlanPieces(); else dessinerCalque();
}
// Pose ou déplacement, dans le repère du support (mètres ou pixels d'image)
function poserGommette(support, pt) {
    const champ = CHAMP_GOM[support];
    if (!gomArmee) return false;
    const o = trouverOuvrant(gomArmee); if (!o) return false;
    o[champ] = { x: pt.x, y: pt.y };
    gomSel = o.id; gomArmee = null;
    const { facade, mur, piece } = rattacherOuvrant(o, pt, support);
    sauvegarderLocal(); rafraichirGommettes(support);
    const exces = verifierPercement(mur, surfaceOuvrant(o), o.id);
    const rep = repereOuvrant(o, genreOuvrant(o));
    // Trois issues : le percement est impossible, la façade n'a pas de mur saisi, ou tout va bien.
    if (exces) toast(`⚠️ ${rep} posé${phraseRattachement(facade, piece)}, mais les ouvrants de ce mur totalisent ${exces.total.toFixed(2)} m² pour une façade de ${exces.surfMur.toFixed(2)} m²`, { duree: 6000 });
    else if (facade && !mur) toast(`${rep} posé${phraseRattachement(facade, piece)}`, { duree: 5000 });
    else toast(`${rep} posé${phraseRattachement(facade, piece)} ✓`);
    return true;
}
// La pastille est dessinée 24 px au-dessus de son point d'ancrage : c'est elle que
// le doigt vise, la zone sensible doit donc suivre le dessin. `unite` convertit un
// pixel écran dans le repère du support (mètres ou pixels d'image).
const DECALAGE_GOM = 24, RAYON_GOM = 20;
// Sur le plan des pièces, la gommette dit d'elle-même dans quelle pièce elle tombe.
// Hors de toute pièce (une façade n'est pas toujours bordée d'une pièce relevée),
// le lien existant est conservé : la pièce est un complément, pas une obligation.
function rattacherAPieceSous(o, pt) {
    const piece = pieceSous(pt);
    if (piece) o.pieceId = piece.id;
    return piece;
}
// Un point du support ramené en mètres : le plan des pièces y est déjà, le plan
// décalqué se compte en pixels d'image et passe par l'échelle.
const pointMetres = (pt, support) => support === 'calque'
    ? (cal.echelle ? { x: pt.x * cal.echelle, y: pt.y * cal.echelle } : null)
    : pt;
// Pose et déplacement partagent le même rattachement : le mur d'abord, la pièce ensuite.
function rattacherOuvrant(o, pt, support) {
    const enMetres = pointMetres(pt, support);
    const facade = enMetres ? rattacherAMurSous(o, enMetres, support) : null;
    const piece = support === 'pieces' ? rattacherAPieceSous(o, pt) : null;
    return { facade, mur: facade && facade.mur, piece };
}
// Le long d'une façade sans mur saisi, le message le dit plutôt que de rester muet.
const phraseRattachement = (facade, piece) => {
    const mur = facade && facade.mur;
    const lieu = piece ? ` dans « ${piece.nom || 'Pièce'} »` : '';
    if (mur) return ` sur le mur ${mur.ori || ''} (${mur.l || '?'} m)${lieu}`;
    if (facade) return `${lieu} — façade ${facade.ori} de ${facade.longueur.toFixed(2)} m, aucun mur ${facade.ori} saisi à cette longueur`;
    return lieu;
};
function gommetteSous(support, pt, unite) {
    const champ = CHAMP_GOM[support];
    return ouvrantsCourants().map(x => x.o).filter(o => o[champ]).reverse().find(o => {
        const p = o[champ];
        const surPastille = Math.hypot(p.x - pt.x, p.y - DECALAGE_GOM * unite - pt.y) < RAYON_GOM * unite;
        const surPointe = Math.hypot(p.x - pt.x, p.y - pt.y) < 12 * unite;
        return surPastille || surPointe;
    }) || null;
}
/* Chaque façade du plan porte une pastille d'orientation, et la façade entière
   est soulignée quand elle porte la gommette sélectionnée. On voit ainsi où poser
   une fenêtre pour qu'elle se rattache au bon mur. Une façade sans mur saisi
   reste en gris clair : le plan montre alors ce qu'il manque dans Parois › Murs.
   `versEcranFn` reçoit des mètres du plan. */
function dessinerMursTraces(ctx, repere, versEcranFn) {
    const selection = gomSel ? murDe(trouverOuvrant(gomSel)) : null;
    facadesDuPlan(repere).forEach(f => {
        const m = f.mur;
        const a = versEcranFn({ x: f.seg.ax, y: f.seg.ay }), b = versEcranFn({ x: f.seg.bx, y: f.seg.by });
        const actif = m && selection && String(selection.id) === String(m.id);
        if (actif) {
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
            ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(217,119,6,0.85)'; ctx.stroke();
        }
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        if (Math.hypot(b.x - a.x, b.y - a.y) < 34) return;   // façade trop courte pour une pastille lisible
        ctx.beginPath(); ctx.arc(mx, my, 8, 0, 7);
        ctx.fillStyle = actif ? '#D97706' : '#FFFFFF';
        ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = actif ? '#B45309' : (m ? '#94A3B8' : '#E2E8F0'); ctx.stroke();
        ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = actif ? '#FFFFFF' : (m ? '#475569' : '#CBD5E1');
        ctx.fillText(String((m ? m.ori : f.ori) || '?').slice(0, 1), mx, my);
    });
}
// Dessin commun aux deux plans : versEcran convertit du repère du support vers l'écran.
function dessinerGommettes(ctx, support, versEcranFn) {
    const champ = CHAMP_GOM[support];
    ouvrantsCourants().forEach(({ o, genre }) => {
        const p = o[champ]; if (!p) return;
        const e = versEcranFn(p);
        const actif = gomSel === o.id;
        // Bleu pour les fenêtres, violet pour les portes ; orange quand sélectionné.
        const couleur = actif ? '#D97706' : (genre === 'porte' ? '#7C3AED' : '#2563EB');
        ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.x - 5, e.y - 13); ctx.lineTo(e.x + 5, e.y - 13); ctx.closePath();
        ctx.fillStyle = couleur; ctx.fill();
        ctx.beginPath(); ctx.arc(e.x, e.y - 24, 14, 0, 7);
        ctx.fillStyle = couleur; ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff'; ctx.fillText(String(repereOuvrant(o, genre)).slice(0, 4), e.x, e.y - 24);
    });
}

/* --- Contour extérieur de l'ensemble des pièces ---
   Grille non uniforme bâtie sur les arêtes des pièces : exacte, et petite.
   Chaque cellule occupée fournit ses arêtes de bord, que l'on chaîne en boucle. */
function contourPieces(pieces) {
    const placees = pieces.filter(p => p.x !== undefined && p.y !== undefined);
    if (!placees.length) return [];
    const xs = [...new Set(placees.flatMap(p => [p.x, p.x + dimsPiece(p).w]))].sort((a, b) => a - b);
    const ys = [...new Set(placees.flatMap(p => [p.y, p.y + dimsPiece(p).h]))].sort((a, b) => a - b);
    const nx = xs.length - 1, ny = ys.length - 1;
    if (nx < 1 || ny < 1) return [];
    const couvert = (i, j) => {
        if (i < 0 || j < 0 || i >= nx || j >= ny) return false;
        const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
        return placees.some(p => { const d = dimsPiece(p); return cx > p.x && cx < p.x + d.w && cy > p.y && cy < p.y + d.h; });
    };
    const cle = p => p.x.toFixed(3) + ';' + p.y.toFixed(3);
    const depuis = new Map();
    const ajouter = (a, b) => { const k = cle(a); if (!depuis.has(k)) depuis.set(k, []); depuis.get(k).push(b); };
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        if (!couvert(i, j)) continue;
        const x0 = xs[i], x1 = xs[i + 1], y0 = ys[j], y1 = ys[j + 1];
        if (!couvert(i, j - 1)) ajouter({ x: x0, y: y0 }, { x: x1, y: y0 });
        if (!couvert(i + 1, j)) ajouter({ x: x1, y: y0 }, { x: x1, y: y1 });
        if (!couvert(i, j + 1)) ajouter({ x: x1, y: y1 }, { x: x0, y: y1 });
        if (!couvert(i - 1, j)) ajouter({ x: x0, y: y1 }, { x: x0, y: y0 });
    }
    // Chaînage en boucles ; on garde la plus longue (le contour extérieur).
    const boucles = [];
    const restant = new Map([...depuis].map(([k, v]) => [k, [...v]]));
    for (const depart of [...restant.keys()]) {
        while ((restant.get(depart) || []).length) {
            const boucle = []; let courant = depart; let garde = 0;
            while (garde++ < 20000) {
                const suites = restant.get(courant);
                if (!suites || !suites.length) break;
                const suivant = suites.shift();
                boucle.push(suivant);
                courant = cle(suivant);
                if (courant === depart) break;
            }
            if (boucle.length > 2) boucles.push(boucle);
        }
    }
    if (!boucles.length) return [];
    const perim = b => b.reduce((s, p, i) => s + Math.hypot(p.x - b[(i + 1) % b.length].x, p.y - b[(i + 1) % b.length].y), 0);
    const boucle = boucles.sort((a, b) => perim(b) - perim(a))[0];
    // Suppression des points alignés
    const simple = [];
    for (let i = 0; i < boucle.length; i++) {
        const a = boucle[(i - 1 + boucle.length) % boucle.length], b = boucle[i], c = boucle[(i + 1) % boucle.length];
        const colineaire = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) < 1e-6;
        if (!colineaire) simple.push(b);
    }
    return simple.length > 2 ? simple : boucle;
}

/* --- Actions du plan --- */
function appliquerSurfacePieces() {
    const liste = piecesCourantes();
    if (!liste.length) { toast('Aucune pièce saisie'); return; }
    const total = liste.reduce((s, p) => s + surfacePiece(p), 0);
    if (curAppt === 'copro') {
        db.copro.surfcommuns = total.toFixed(2);
        const input = $('copro-surfcommuns'); if (input) input.value = db.copro.surfcommuns;
        sauvegarderLocal(); updateDashboard(); toast(`Surface (${total.toFixed(2)} m²) affectée à « Général » ✓`);
        return;
    }
    const apt = db.appts.find(a => a.id === curAppt); if (!apt) return;
    apt.surfs = apt.surfs || {}; apt.surfs[curNivInt] = total;
    apt.surf = Object.values(apt.surfs).reduce((s, v) => s + v, 0).toFixed(1);
    sauvegarderLocal(); renderApptsList(); updateDashboard();
    toast(`Surface N${curNivInt} (${total.toFixed(2)} m²) appliquée à ${apt.num} · total ${apt.surf} m²`);
}
async function enregistrerPlanPieces() {
    const canvas = $('plan-canvas');
    if (!canvas || !piecesCourantes().length) { toast('Aucun plan à enregistrer'); return; }
    const b64 = canvas.toDataURL('image/png');
    if (curAppt === 'copro') {
        await upsertDoc('Plan_Copro_PartiesCommunes.png', b64);
        sauvegarderLocal(); renderDocs(); toast('Plan de « Général » enregistré 📁'); return;
    }
    const apt = db.appts.find(a => a.id === curAppt); if (!apt) return;
    apt.plans = apt.plans || {};
    apt.plans[curNivInt] = await upsertDoc(`Plan_${apt.num}_N${curNivInt}.png`, b64);
    sauvegarderLocal(); renderDocs(); renderApptsList();
    toast(`Plan de ${apt.num} enregistré 📁`);
}
async function genererMursDepuisPieces() {
    const liste = piecesCourantes();
    const contour = contourPieces(liste);
    if (contour.length < 3) { toast('Assemblez au moins deux pièces pour tracer un contour'); return; }
    const apt = db.appts.find(a => a.id === curAppt);
    const hauteur = (apt && apt.hsp) || $('m-h').value || '';
    if (!await Dialogue.confirmer({
        titre: 'Générer les murs de façade',
        message: `${contour.length} mur(s) seront créés à partir du contour extérieur des pièces${hauteur ? `, avec une hauteur de ${hauteur} m` : ''}.\n\nLeur matériau et leur isolation restent à compléter.`,
        ok: 'Générer'
    })) return;
    const crees = creerMursDepuisContour(contour, hauteur, 'pieces');
    toast(`${crees} mur(s) de façade générés — posez-y vos fenêtres, complétez matériau et isolation ✏️`);
}
// Fabrique un mur par segment du contour, en conservant le vecteur pour que
// le croquis redessine exactement la forme relevée.
function creerMursDepuisContour(contour, hauteur, repere) {
    let n = 0;
    for (let i = 0; i < contour.length; i++) {
        const a = contour[i], b = contour[(i + 1) % contour.length];
        const dx = b.x - a.x, dy = b.y - a.y;
        const l = Math.hypot(dx, dy);
        if (l < 0.05) continue;
        const ori = orientationSegment(dx, dy);
        // `seg` situe le mur sur le plan dont il est issu : c'est ce qui permet
        // ensuite de rattacher une fenêtre au mur qu'elle perce, d'un simple appui.
        db.murs.push({ id: Date.now() + Math.random(), aid: curAppt, nivInt: curNivInt, ori, donne: 'Extérieur', mat: 'Inconnu', l: l.toFixed(2), h: String(hauteur || ''), ep: '', iso: 'Non', isoEp: '', doub: 'ABSENT', vectX: dx, vectY: dy, repere: repere || '', seg: { ax: a.x, ay: a.y, bx: b.x, by: b.y } });
        n++;
    }
    sauvegarderLocal(); updateDashboard();
    if (curAppt !== 'copro') updateApptBadges(curAppt);
    return n;
}

/* ==========================================================================
   7 ter. CALQUE SUR UN PLAN EXISTANT
   Le plan du syndic (PDF ou photo) sert de fond : on donne l'échelle en
   pointant une cote connue, puis on suit le contour au doigt. Surface,
   périmètre et murs de façade en découlent.
   Les points sont stockés en pixels de l'image ; l'échelle est en mètres/pixel.
   ========================================================================== */
let cal = { media: null, img: null, echelle: 0, pts: [], mesures: [], calib: [], ref: null, gabarit: null, mode: 'tracer', zoom: 1, ox: 0, oy: 0, pdfDoc: null, page: 1, nbPages: 1 };
let calGab = null;   // déplacement ou redimensionnement du gabarit en cours
let calPointers = new Map(), calDrag = null, calPinch = null;

const cleCalque = () => `${curAppt || 'copro'}_${curNivInt}`;

/* Le croquis libre partage ce moteur : le fond est une grille générée à une
   échelle connue (pas de calibrage), et le contour se trace au doigt, aimanté
   à la grille, ou segment par segment à partir des cotes relevées.
   Calques et croquis sont rangés séparément : un lot peut avoir les deux. */
let calSupport = 'calque';            // 'calque' | 'croquis'
const enCroquis = () => calSupport === 'croquis';
const calStore = () => enCroquis() ? db.croquis : db.calques;
const ECH_CROQUIS = 0.02;             // mètres par pixel de la grille : 1 500 px = 30 m
const COTE_GRILLE = 1500;
let aimantGrille = true;

function ouvrirCalque(vue) {
    calSupport = vue === 'croquis' ? 'croquis' : 'calque';
    majTextesCalque();
    renderCibleCalque();
    chargerEtatCalque();
}
function majTextesCalque() {
    const c = enCroquis();
    const t = (id, txt) => { const el = $(id); if (el) el.textContent = txt; };
    t('cal-titre', c ? 'Croquis libre sur grille' : 'Décalquer un plan existant');
    t('cal-sous-titre', c ? 'Tracez au doigt sur une grille à l’échelle (1 carreau = 1 m), ou enchaînez des segments cotés.' : 'Chargez le plan du syndic (PDF ou photo), donnez l’échelle, suivez les murs.');
    t('cal-badge', c ? '✏️ Croquis' : '📄 Calque');
    t('cal-etapes-hint', c ? 'Ouvrez la grille, tracez le contour au doigt ou par segments cotés, puis relevez vos cotes.' : 'Chargez, calibrez sur une cote connue, puis suivez le contour.');
    t('cal-vide-ico', c ? '✏️' : '📄');
    t('cal-vide-titre', c ? 'Aucun croquis pour ce niveau' : 'Aucun plan chargé');
    const txt = $('cal-vide-txt'); if (txt) txt.innerHTML = c ? 'Une grille de 30 × 30 m s’ouvre :<br>pas d’échelle à régler.' : 'Chargez le plan de l’immeuble ou du lot,<br>en PDF ou en photo.';
    const vc = $('cal-vide-calque'), vk = $('cal-vide-croquis'); if (vc) vc.hidden = c; if (vk) vk.hidden = !c;
    document.querySelectorAll('.cal-seul-calque').forEach(el => { el.hidden = c; });
    document.querySelectorAll('.cal-seul-croquis').forEach(el => { el.hidden = !c; });
    const ba = $('cal-btn-aimant'); if (ba) ba.classList.toggle('on', aimantGrille);
}
function imageGrille() {
    const c = document.createElement('canvas'); c.width = COTE_GRILLE; c.height = COTE_GRILLE;
    const g = c.getContext('2d'); const pas = 1 / ECH_CROQUIS;   // pixels par mètre
    g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, c.width, c.height);
    const ligne = (pos, couleur, epaisseur) => {
        g.strokeStyle = couleur; g.lineWidth = epaisseur;
        g.beginPath(); g.moveTo(pos, 0); g.lineTo(pos, c.height); g.moveTo(0, pos); g.lineTo(c.width, pos); g.stroke();
    };
    for (let m = 0; m <= 30; m += 0.5) {
        const x = Math.round(m * pas) + 0.5;
        if (m % 5 === 0) ligne(x, '#94A3B8', 2); else if (m % 1 === 0) ligne(x, '#CBD5E1', 1); else ligne(x, '#EEF2F7', 1);
    }
    return c.toDataURL('image/png');
}
async function demarrerCroquisLibre() {
    await poserImageCalque(imageGrille());
    cal.echelle = ECH_CROQUIS; cal.mode = 'tracer';
    cal.ref = { grille: true, libelle: 'grille du croquis (1 carreau = 1 m)', date: new Date().toISOString().slice(0, 10) };
    cadrerCroquis(); sauverEtatCalque(); majInterfaceCalque(); dessinerCalque();
    toast('Touchez les angles du lot, ou utilisez « Segment coté » ✏️', { duree: 3500 });
}
// Cadrage de départ : environ 12 m de large, centré sur la grille.
function cadrerCroquis() {
    if (!cal.img) return;
    const { w, h } = tailleCalque();
    cal.zoom = w / (12 / ECH_CROQUIS);
    const centre = cal.pts.length ? cal.pts.reduce((a, p) => ({ x: a.x + p.x / cal.pts.length, y: a.y + p.y / cal.pts.length }), { x: 0, y: 0 }) : { x: cal.img.width / 2, y: cal.img.height / 2 };
    cal.ox = w / 2 - centre.x * cal.zoom; cal.oy = h / 2 - centre.y * cal.zoom;
}
// Aimantation : 10 cm, et alignement sur l'horizontale ou la verticale du point précédent.
function aimanterPointCroquis(p) {
    if (!aimantGrille) return p;
    const pas = 0.1 / ECH_CROQUIS;
    let q = { x: Math.round(p.x / pas) * pas, y: Math.round(p.y / pas) * pas };
    const prec = cal.pts[cal.pts.length - 1];
    if (prec) {
        const dx = q.x - prec.x, dy = q.y - prec.y;
        const ang = Math.abs(Math.atan2(dy, dx) * 180 / Math.PI);
        if (ang < 8 || ang > 172) q.y = prec.y;
        else if (Math.abs(ang - 90) < 8) q.x = prec.x;
    }
    return q;
}
function basculerAimantGrille() {
    aimantGrille = !aimantGrille;
    const b = $('cal-btn-aimant'); if (b) b.classList.toggle('on', aimantGrille);
    toast(aimantGrille ? 'Aimantation activée : 10 cm et angles droits' : 'Aimantation désactivée : tracé libre');
}
const DIRECTIONS = { d: [1, 0], b: [0, 1], g: [-1, 0], h: [0, -1] };
let derniereDirection = 'd';
async function ajouterSegmentCote() {
    if (!cal.img) return;
    if (!cal.pts.length) {
        cal.pts.push({ x: cal.img.width / 2, y: cal.img.height / 2 });
        toast('Point de départ posé au centre de la grille');
    }
    const dir = await Dialogue.choisir({
        titre: 'Segment coté', message: 'Direction du mur à partir du dernier point.',
        options: [{ value: 'd', label: '→ Vers la droite' }, { value: 'b', label: '↓ Vers le bas' }, { value: 'g', label: '← Vers la gauche' }, { value: 'h', label: '↑ Vers le haut' }, { value: 'a', label: '↗ Autre angle…' }],
        valeur: derniereDirection, ok: 'Continuer'
    });
    if (!dir) { sauverEtatCalque(); majInterfaceCalque(); dessinerCalque(); return; }
    let vx, vy;
    if (dir === 'a') {
        const a = await Dialogue.saisir({ titre: 'Angle du segment', message: '0° = vers la droite, 90° = vers le bas, 180° = vers la gauche, 270° = vers le haut.', unite: 'degrés' });
        if (a === null) return;
        const r = parseFloat(a) * Math.PI / 180; vx = Math.cos(r); vy = Math.sin(r);
    } else { [vx, vy] = DIRECTIONS[dir]; derniereDirection = dir; }
    const l = await Dialogue.saisir({ titre: 'Longueur du segment', message: 'Longueur relevée sur le terrain.', unite: 'mètres' });
    const m = parseFloat(l);
    if (!(m > 0)) { sauverEtatCalque(); majInterfaceCalque(); dessinerCalque(); return; }
    const prec = cal.pts[cal.pts.length - 1];
    const nouveau = { x: prec.x + vx * m / ECH_CROQUIS, y: prec.y + vy * m / ECH_CROQUIS };
    // Revenir au point de départ ferme le contour : on ne double pas le premier point.
    const ferme = cal.pts.length > 2 && Math.hypot(nouveau.x - cal.pts[0].x, nouveau.y - cal.pts[0].y) * ECH_CROQUIS < 0.05;
    if (!ferme) cal.pts.push(nouveau);
    sauverEtatCalque(); majInterfaceCalque(); dessinerCalque();
    const ecart = cal.pts.length > 2 ? Math.hypot(cal.pts[0].x - nouveau.x, cal.pts[0].y - nouveau.y) * ECH_CROQUIS : null;
    toast(ferme ? `Contour refermé ✓ · ${surfaceCalque().toFixed(2)} m²` : `Segment de ${m.toFixed(2)} m ajouté${ecart !== null ? ` · ${ecart.toFixed(2)} m jusqu’au départ` : ''}`);
}
async function effacerCroquis() {
    if (!await Dialogue.confirmer({ titre: 'Nouveau croquis ?', message: 'Le croquis de ce niveau (tracé et cotes) sera effacé.', ok: 'Effacer', danger: true })) return;
    if (cal.media) await Medias.supprimer(cal.media);
    cal.media = null; cal.img = null; cal.pts = []; cal.mesures = [];
    sauverEtatCalque(); majInterfaceCalque(); dessinerCalque();
}
function renderCibleCalque() {
    const sel = $('cal-target'); if (!sel) return;
    sel.innerHTML = optionsCibles();
    if (!curAppt || (curAppt !== 'copro' && !db.appts.some(a => a.id === curAppt))) curAppt = 'copro';
    sel.value = curAppt;
    const nivCont = $('cal-niv-container'); if (!nivCont) return;
    const apt = db.appts.find(a => a.id === curAppt);
    if (apt && apt.type > 1) {
        let html2 = '<div class="niv-row">';
        for (let i = 0; i < apt.type; i++) {
            const lbl = i === 0 ? 'Niveau Bas' : i === 1 ? (apt.type === 3 ? 'Niveau Inter.' : 'Niveau Haut') : 'Niveau Haut';
            html2 += `<button class="niv-btn ${curNivInt === i ? 'niv-on' : 'niv-off'}" data-act="calNiv" data-i="${i}">${lbl}</button>`;
        }
        nivCont.innerHTML = html2 + '</div>';
    } else { curNivInt = 0; nivCont.innerHTML = ''; }
}
Actions.calNiv = d => { curNivInt = parseInt(d.i); renderCibleCalque(); chargerEtatCalque(); };
function changerCibleCalque(val) { curAppt = val; curNivInt = 0; renderCibleCalque(); chargerEtatCalque(); }

function chargerEtatCalque() {
    const etat = calStore()[cleCalque()];
    cal.pts = []; cal.mesures = []; cal.calib = []; cal.ref = null; cal.gabarit = null; cal.echelle = 0; cal.img = null; cal.media = null; cal.mode = 'tracer';
    cal.zoom = 1; cal.ox = 0; cal.oy = 0; cal.pdfDoc = null; cal.page = 1; cal.nbPages = 1; cal.chargement = false;
    if (etat && etat.media) {
        cal.media = etat.media; cal.echelle = etat.echelle || 0; cal.pts = (etat.pts || []).map(p => ({ ...p }));
        cal.mesures = (etat.mesures || []).map(m => ({ ...m })); cal.ref = etat.ref || null; cal.gabarit = etat.gabarit ? migrerGabarit({ ...etat.gabarit }) : null;
        const src = Medias.src(etat.media);
        if (src) {
            // Le décodage de l'image est asynchrone : on l'annonce, sinon l'écran
            // afficherait « aucun plan » alors que l'échelle et le tracé sont là.
            cal.chargement = true;
            const img = new Image();
            img.onload = () => { cal.img = img; cal.chargement = false; if (enCroquis()) { cadrerCroquis(); dessinerCalque(); } else recentrerCalque(); majInterfaceCalque(); };
            img.onerror = () => { cal.chargement = false; majInterfaceCalque(); toast('⚠️ Plan introuvable'); };
            img.src = src;
        }
    }
    majInterfaceCalque(); dessinerCalque();
}
function sauverEtatCalque() {
    if (!cal.media) { delete calStore()[cleCalque()]; }
    else calStore()[cleCalque()] = { media: cal.media, echelle: cal.echelle, ref: cal.ref, gabarit: cal.gabarit ? { ...cal.gabarit } : null, pts: cal.pts.map(p => ({ ...p })), mesures: cal.mesures.map(m => ({ ...m })) };
    sauvegarderLocal();
}

/* --- Chargement d'un plan : PDF (via pdf.js) ou photo --- */
function chargerPlanCalque() { Plateforme.demanderFichier('calque-uploader'); }
function brancherCalque() {
    const input = $('calque-uploader');
    if (input) input.onchange = async e => {
        const file = e.target.files[0]; e.target.value = '';
        if (!file) return;
        try {
            if (file.type === 'application/pdf') await chargerPdfCalque(file);
            else await chargerImageCalque(file);
        } catch (err) {
            console.error('Plan illisible', err);
            toast('⚠️ Plan illisible : ' + (err.message || 'format non pris en charge'), { duree: 5000 });
        }
    };
    const canvas = $('calque-canvas'); if (!canvas) return;
    canvas.addEventListener('pointerdown', calPointerDown);
    canvas.addEventListener('pointermove', calPointerMove);
    canvas.addEventListener('pointerup', calPointerUp);
    canvas.addEventListener('pointercancel', calPointerUp);
    window.addEventListener('resize', debounce(() => { if (vueActive === 'calque') dessinerCalque(); }, 150));
}
async function chargerImageCalque(file) {
    const dataURL = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataURL; });
    // Redimensionnement : au-delà de 2000 px, le confort de tracé ne gagne rien et la mémoire souffre.
    const MAX = 2000; const ech = Math.min(1, MAX / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * ech); c.height = Math.round(img.height * ech);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    await poserImageCalque(c.toDataURL('image/jpeg', 0.85));
    toast('Plan chargé — calibrez sur une cote connue 📏');
}
async function chargerPdfCalque(file) {
    if (!await assurerLib('pdfjsLib', 'lib/pdf.min.js')) return;
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
    const buf = await file.arrayBuffer();
    cal.pdfDoc = await pdfjsLib.getDocument({ data: buf }).promise;
    cal.nbPages = cal.pdfDoc.numPages; cal.page = 1;
    await rendrePagePdf();
    toast(cal.nbPages > 1 ? `Plan chargé (page 1 sur ${cal.nbPages}) — calibrez 📏` : 'Plan chargé — calibrez sur une cote connue 📏');
}
async function rendrePagePdf() {
    const page = await cal.pdfDoc.getPage(cal.page);
    const base = page.getViewport({ scale: 1 });
    const ech = Math.min(2200 / Math.max(base.width, base.height), 3);
    const viewport = page.getViewport({ scale: ech });
    const c = document.createElement('canvas');
    c.width = Math.round(viewport.width); c.height = Math.round(viewport.height);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    await poserImageCalque(c.toDataURL('image/jpeg', 0.9));
}
async function poserImageCalque(dataURL) {
    if (cal.media) await Medias.supprimer(cal.media);
    cal.media = await Medias.ajouter(dataURL);
    cal.pts = []; cal.mesures = []; cal.calib = []; cal.ref = null; cal.gabarit = null; cal.echelle = 0; cal.mode = 'calibrer';
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = Medias.src(cal.media); });
    cal.img = img;
    recentrerCalque(); sauverEtatCalque(); majInterfaceCalque();
}
async function pageSuivanteCalque() {
    if (!cal.pdfDoc) { toast('Rechargez le PDF pour changer de page'); return; }
    cal.page = cal.page % cal.nbPages + 1;
    await rendrePagePdf();
    toast(`Page ${cal.page} sur ${cal.nbPages}`);
}

/* --- Repère : conversion écran ↔ pixels de l'image --- */
function tailleCalque() { const c = $('calque-canvas'); const r = c.getBoundingClientRect(); return { w: r.width || 340, h: r.height || 380, r }; }
function recentrerCalque() {
    if (!cal.img) return;
    const { w, h } = tailleCalque();
    cal.zoom = Math.min(w / cal.img.width, h / cal.img.height);
    cal.ox = (w - cal.img.width * cal.zoom) / 2;
    cal.oy = (h - cal.img.height * cal.zoom) / 2;
    dessinerCalque();
}
function zoomCalque(facteur, cx, cy) {
    if (!cal.img) return;
    const { w, h } = tailleCalque();
    if (cx === undefined) { cx = w / 2; cy = h / 2; }
    const avant = cal.zoom;
    cal.zoom = Math.max(0.05, Math.min(cal.zoom * facteur, 30));
    const k = cal.zoom / avant;
    cal.ox = cx - (cx - cal.ox) * k; cal.oy = cy - (cy - cal.oy) * k;
    dessinerCalque();
}
const versImage = (sx, sy) => ({ x: (sx - cal.ox) / cal.zoom, y: (sy - cal.oy) / cal.zoom });
const versEcran = p => ({ x: p.x * cal.zoom + cal.ox, y: p.y * cal.zoom + cal.oy });

function calPointerDown(e) {
    if (!cal.img) return;
    const { r } = tailleCalque();
    calPointers.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top });
    $('calque-canvas').setPointerCapture(e.pointerId);
    if (calPointers.size === 2) {
        const [a, b] = [...calPointers.values()];
        calPinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) };
        calDrag = null;
    } else if (calPointers.size === 1) {
        const pos = { x: e.clientX - r.left, y: e.clientY - r.top };
        if (cal.mode === 'gommettes') {
            const p = versImage(pos.x, pos.y);
            const sousLeDoigt = gommetteSous('calque', p, 1 / cal.zoom);
            if (sousLeDoigt) {
                gomSel = sousLeDoigt.id; gomArmee = null;
                gomDrag = { id: sousLeDoigt.id, dx: p.x - sousLeDoigt.posCal.x, dy: p.y - sousLeDoigt.posCal.y };
                calDrag = null;
                rafraichirGommettes('calque');
                return;
            }
        }
        if (cal.mode === 'caler' && cal.gabarit) {
            const p = versImage(pos.x, pos.y); const d = dimsGabarit(); const g = cal.gabarit;
            const tol = 26 / cal.zoom;
            const l = gabaritVersLocal(p);
            if (Math.hypot(l.x, l.y + d.h / 2 + 36 / cal.zoom) < tol) { calGab = { type: 'tourner' }; calDrag = null; return; }
            if (Math.hypot(l.x - d.w / 2, l.y - d.h / 2) < tol) { calGab = { type: 'coin', ancre: gabaritVersImage(-d.w / 2, -d.h / 2) }; calDrag = null; return; }
            if (Math.abs(l.x) <= d.w / 2 && Math.abs(l.y) <= d.h / 2) { calGab = { type: 'deplacer', dx: p.x - g.cx, dy: p.y - g.cy }; calDrag = null; return; }
        }
        calDrag = { depart: pos, bouge: false, ox: cal.ox, oy: cal.oy };
    }
}
function calPointerMove(e) {
    if (!cal.img || !calPointers.has(e.pointerId)) return;
    const { r } = tailleCalque();
    const pos = { x: e.clientX - r.left, y: e.clientY - r.top };
    calPointers.set(e.pointerId, pos);
    if (calPinch && calPointers.size === 2) {
        const [a, b] = [...calPointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (calPinch.dist > 4) zoomCalque(d / calPinch.dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
        calPinch.dist = d;
        return;
    }
    if (gomDrag) {
        const o = trouverOuvrant(gomDrag.id);
        if (o) { const p = versImage(pos.x, pos.y); o.posCal = { x: p.x - gomDrag.dx, y: p.y - gomDrag.dy }; dessinerCalque(); }
        return;
    }
    if (calGab && cal.gabarit) {
        const p = versImage(pos.x, pos.y); const g = cal.gabarit;
        if (calGab.type === 'deplacer') { g.cx = p.x - calGab.dx; g.cy = p.y - calGab.dy; }
        else if (calGab.type === 'tourner') {
            // La poignée se tient au-dessus du rectangle : d'où le quart de tour ajouté.
            let a = Math.atan2(p.y - g.cy, p.x - g.cx) / RAD + 90;
            a = (a % 360 + 360) % 360;
            const droit = Math.round(a / 90) * 90;
            if (Math.abs(a - droit) < 2.5) a = droit % 360;   // aimantation sur les axes du plan
            g.ang = Math.round(a * 2) / 2;
        } else {
            // Coin tiré : l'angle opposé reste fixe, les proportions suivent le relevé.
            const { ux, uy, vx, vy } = axesGabarit();
            const nw = Math.max(12 / cal.zoom, (p.x - calGab.ancre.x) * ux + (p.y - calGab.ancre.y) * uy);
            const nh = nw * (+g.larg / +g.l);
            g.w = nw;
            g.cx = calGab.ancre.x + (nw / 2) * ux + (nh / 2) * vx;
            g.cy = calGab.ancre.y + (nw / 2) * uy + (nh / 2) * vy;
        }
        majInterfaceCalque(); dessinerCalque();
        return;
    }
    if (!calDrag) return;
    const dx = pos.x - calDrag.depart.x, dy = pos.y - calDrag.depart.y;
    // Au-delà de 8 px, le geste est un déplacement, pas un pointage.
    if (!calDrag.bouge && Math.hypot(dx, dy) > 8) calDrag.bouge = true;
    if (calDrag.bouge) { cal.ox = calDrag.ox + dx; cal.oy = calDrag.oy + dy; dessinerCalque(); }
}
function calPointerUp(e) {
    calPointers.delete(e.pointerId);
    if (calPointers.size < 2) calPinch = null;
    if (gomDrag) {
        const o = trouverOuvrant(gomDrag.id);
        if (o && o.posCal) rattacherOuvrant(o, o.posCal, 'calque');   // le mur suit le déplacement
        gomDrag = null; sauvegarderLocal(); rafraichirGommettes('calque'); return;
    }
    if (calGab) { calGab = null; sauverEtatCalque(); return; }
    if (!calDrag) return;
    const drag = calDrag; calDrag = null;
    if (drag.bouge || !cal.img) return;
    poserPointCalque(versImage(drag.depart.x, drag.depart.y));
}
async function poserPointCalque(p) {
    if (cal.mode === 'gommettes') {
        if (!poserGommette('calque', p)) { gomSel = null; rafraichirGommettes('calque'); }
        return;
    }
    if (cal.mode === 'calibrer') {
        cal.calib.push(p);
        dessinerCalque();
        if (cal.calib.length === 2) {
            const pix = Math.hypot(cal.calib[1].x - cal.calib[0].x, cal.calib[1].y - cal.calib[0].y);
            const rep = await Dialogue.formulaire({
                titre: 'Calibrer le plan',
                message: 'Saisissez la longueur relevée sur le terrain entre les deux points pointés. Cette échelle sera conservée avec le plan.',
                champs: [
                    { id: 'm', label: 'Longueur mesurée (m)', type: 'number', placeholder: 'ex : 12.45' },
                    { id: 'lib', label: 'Sur quoi (facultatif)', type: 'text', placeholder: 'ex : façade sud au télémètre' }
                ], ok: 'Enregistrer l’échelle'
            });
            const m = rep && parseFloat(rep.m);
            if (m > 0 && pix > 2) {
                cal.echelle = m / pix;
                cal.ref = { metres: m, pixels: pix, libelle: (rep.lib || '').trim(), date: new Date().toISOString().slice(0, 10) };
                cal.mode = 'tracer';
                toast(`Échelle enregistrée sur ${m} m ✓`, { duree: 3500 });
                sauverEtatCalque();
            } else { toast('Calibrage abandonné'); }
            cal.calib = [];
            majInterfaceCalque();
        }
        dessinerCalque();
        return;
    }
    if (cal.mode === 'mesurer') {
        cal.calib.push(p);
        dessinerCalque();
        if (cal.calib.length === 2) {
            const pix = Math.hypot(cal.calib[1].x - cal.calib[0].x, cal.calib[1].y - cal.calib[0].y);
            const longueur = pix * cal.echelle;
            const rep = await Dialogue.formulaire({
                titre: `Cote relevée : ${longueur.toFixed(2)} m`,
                message: 'Donnez-lui un nom pour la retrouver au bureau.',
                champs: [{ id: 'nom', label: 'Nom de la cote', type: 'text', placeholder: 'ex : façade nord' }],
                ok: 'Enregistrer la cote'
            });
            if (rep) {
                cal.mesures.push({ id: Date.now() + Math.random(), a: { ...cal.calib[0] }, b: { ...cal.calib[1] }, nom: (rep.nom || '').trim() || `Cote ${cal.mesures.length + 1}`, m: +longueur.toFixed(3) });
                sauverEtatCalque();
                toast(`Cote enregistrée : ${longueur.toFixed(2)} m ✓`);
            }
            cal.calib = [];
            majInterfaceCalque();
        }
        dessinerCalque();
        return;
    }
    cal.pts.push(enCroquis() ? aimanterPointCroquis(p) : p);
    sauverEtatCalque(); majInterfaceCalque(); dessinerCalque();
}
async function lancerCalibrage() {
    if (enCroquis()) { toast('La grille du croquis est déjà à l’échelle : 1 carreau = 1 m'); return; }
    if (!cal.img) { toast('Chargez d’abord un plan'); return; }
    const pieces = piecesCourantes();
    if (pieces.length) {
        const methode = await Dialogue.choisir({
            titre: 'Calibrer le plan',
            message: 'Caler une pièce déjà mesurée vérifie du même coup le plan et votre relevé : si le rectangle épouse la pièce, les deux concordent.',
            options: [
                { value: 'piece', label: '🔲 Caler une pièce mesurée' },
                { value: 'deux', label: '📏 Pointer deux points' }
            ], valeur: 'piece', ok: 'Continuer'
        });
        if (!methode) return;
        if (methode === 'piece') return demarrerGabarit();
    }
    calibrageDeuxPoints();
}
function calibrageDeuxPoints() {
    cal.mode = 'calibrer'; cal.calib = [];
    toast('Pointez les deux extrémités de la cote mesurée sur le terrain', { duree: 4500 });
    majInterfaceCalque(); dessinerCalque();
}

/* --- Gabarit : le rectangle coté d'une pièce relevée, posé sur le plan ---
   Ses proportions sont figées par les cotes du terrain ; le redimensionner
   revient à régler l'échelle du plan, et son ajustement vaut vérification. */
const RAD = Math.PI / 180;
const dimsGabarit = () => {
    const g = cal.gabarit; if (!g) return null;
    // Le rectangle porte toujours la longueur sur son axe local x : l'incliner ne
    // change donc pas l'échelle, seulement son orientation sur le plan.
    return { w: g.w, h: g.w * (+g.larg / +g.l), mL: +g.l, mH: +g.larg };
};
const echelleGabarit = () => { const d = dimsGabarit(); return d && d.w > 0 ? d.mL / d.w : 0; };
// Repère propre au rectangle : origine au centre, axe x le long de la longueur.
const gabaritVersLocal = p => {
    const g = cal.gabarit; const a = -(g.ang || 0) * RAD;
    const dx = p.x - g.cx, dy = p.y - g.cy;
    return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
};
const gabaritVersImage = (lx, ly) => {
    const g = cal.gabarit; const a = (g.ang || 0) * RAD;
    return { x: g.cx + lx * Math.cos(a) - ly * Math.sin(a), y: g.cy + lx * Math.sin(a) + ly * Math.cos(a) };
};
const axesGabarit = () => { const a = (cal.gabarit.ang || 0) * RAD; return { ux: Math.cos(a), uy: Math.sin(a), vx: -Math.sin(a), vy: Math.cos(a) }; };
// Gabarits enregistrés avant la rotation libre : coin haut-gauche et bascule 0/90.
function migrerGabarit(g) {
    if (!g || g.cx !== undefined) return g;
    const mL = g.rot ? +g.larg : +g.l, mH = g.rot ? +g.l : +g.larg;
    const h = g.w * (mH / mL);
    return { pieceId: g.pieceId, nom: g.nom, l: +g.l, larg: +g.larg, ang: g.rot ? 90 : 0,
             w: g.rot ? g.w * (+g.l / +g.larg) : g.w, cx: g.x + g.w / 2, cy: g.y + h / 2 };
}

async function demarrerGabarit() {
    const pieces = piecesCourantes();
    if (!pieces.length) { toast('Saisissez d’abord les pièces du lot (Dossier › Pièces)', { duree: 4000 }); return; }
    const choix = await Dialogue.choisir({
        titre: 'Quelle pièce caler ?',
        message: 'Son rectangle apparaîtra sur le plan : posez-le sur la pièce correspondante, puis ajustez le coin.',
        options: pieces.map(p => ({ value: String(p.id), label: `${p.nom} — ${(+p.l).toFixed(2)} × ${(+p.larg).toFixed(2)} m` })),
        ok: 'Poser le rectangle'
    });
    if (!choix) return;
    const p = pieces.find(x => String(x.id) === choix); if (!p) return;
    const { w, h } = tailleCalque();
    const centre = versImage(w / 2, h / 2);
    const largeurPx = (w * 0.45) / cal.zoom;
    cal.gabarit = { pieceId: p.id, nom: p.nom, l: +p.l, larg: +p.larg, ang: 0, w: largeurPx, cx: centre.x, cy: centre.y };
    cal.mode = 'caler'; cal.calib = [];
    majInterfaceCalque(); dessinerCalque();
    toast('Glissez le rectangle, tirez son coin pour l’ajuster, sa poignée haute pour l’incliner', { duree: 5500 });
}
function pivoterGabarit() {
    if (!cal.gabarit) return;
    cal.gabarit.ang = ((cal.gabarit.ang || 0) + 90) % 360;
    sauverEtatCalque(); majInterfaceCalque(); dessinerCalque();
}
function redresserGabarit() {
    if (!cal.gabarit) return;
    cal.gabarit.ang = Math.round((cal.gabarit.ang || 0) / 90) * 90 % 360;
    sauverEtatCalque(); majInterfaceCalque(); dessinerCalque();
    toast('Rectangle redressé sur les axes du plan');
}
function annulerGabarit() {
    cal.gabarit = null; cal.mode = cal.echelle ? 'tracer' : 'calibrer';
    sauverEtatCalque(); majInterfaceCalque(); dessinerCalque();
    toast('Calage abandonné');
}
function validerGabarit() {
    const ech = echelleGabarit();
    if (!ech) { toast('Posez d’abord un rectangle'); return; }
    const g = cal.gabarit;
    const avant = cal.echelle;
    cal.echelle = ech;
    cal.ref = { metres: +g.l, pixels: dimsGabarit().w, libelle: `la pièce ${g.nom} (${(+g.l).toFixed(2)} × ${(+g.larg).toFixed(2)} m)`, piece: g.pieceId, date: new Date().toISOString().slice(0, 10) };
    cal.mode = 'tracer';
    sauverEtatCalque(); majInterfaceCalque(); dessinerCalque();
    // Comparer à l'échelle précédente met en évidence un plan ou un relevé douteux.
    if (avant > 0) {
        const ecart = (ech - avant) / avant * 100;
        toast(`Échelle calée sur ${g.nom} ✓ ${Math.abs(ecart) < 0.5 ? 'identique à la précédente' : `écart de ${ecart > 0 ? '+' : ''}${ecart.toFixed(1)} % avec la précédente`}`, { duree: 5000 });
    } else {
        toast(`Échelle calée sur la pièce ${g.nom} ✓`, { duree: 4000 });
    }
}
function basculerModeCalque(mode) {
    if (!cal.img) { toast('Chargez d’abord un plan'); return; }
    if (mode === 'mesurer' && !cal.echelle) { toast('Calibrez d’abord le plan 📏'); lancerCalibrage(); return; }
    cal.mode = mode; cal.calib = []; gomArmee = null; gomSel = null;
    const messages = {
        mesurer: 'Pointez les deux extrémités de la cote à relever',
        tracer: 'Touchez les angles du lot pour tracer son contour',
        gommettes: 'Touchez une fenêtre dans la liste puis le plan pour la repérer'
    };
    toast(messages[mode] || '', { duree: 3000 });
    majInterfaceCalque(); dessinerCalque();
}
function renderMesuresCalque() {
    const cont = $('cal-mesures'); const card = $('cal-mesures-card'); if (!cont || !card) return;
    card.hidden = !cal.mesures.length;
    const info = $('cal-mesures-info');
    if (info) info.textContent = cal.mesures.length ? `${cal.mesures.length} cote(s)` : '';
    cont.innerHTML = cal.mesures.map(m => `
        <div class="cal-mesure-ligne">
            <span class="cal-mesure-nom">${esc(m.nom)}</span>
            <span class="cal-mesure-val">${(+m.m).toFixed(2)} m</span>
            <button class="ico-btn dan" title="Supprimer" data-act="suppMesure" data-id="${m.id}">❌</button>
        </div>`).join('');
}
Actions.suppMesure = d => {
    const idx = cal.mesures.findIndex(m => String(m.id) === String(d.id)); if (idx < 0) return;
    const item = cal.mesures[idx]; cal.mesures.splice(idx, 1);
    sauverEtatCalque(); majInterfaceCalque(); dessinerCalque();
    toastAnnuler(`Cote « ${item.nom} » supprimée`, () => { cal.mesures.splice(idx, 0, item); sauverEtatCalque(); majInterfaceCalque(); dessinerCalque(); });
};
// Le même plan sert souvent à plusieurs lots : on le reprend avec son échelle.
async function reprendrePlanExistant() {
    const options = [];
    Object.entries(db.calques).forEach(([cle, etat]) => {
        if (!etat.media || cle === cleCalque()) return;
        if (options.some(o => o.media === etat.media)) return;
        const [aid, niv] = cle.split('_');
        const apt = db.appts.find(a => a.id === aid);
        const ou = aid === 'copro' ? 'Général' : (apt ? apt.num : 'lot supprimé');
        const ech = etat.echelle ? `échelle réglée${etat.ref && etat.ref.libelle ? ' sur ' + etat.ref.libelle : ''}` : 'sans échelle';
        options.push({ value: cle, media: etat.media, label: `Plan de ${ou} · N${niv} — ${ech}` });
    });
    if (!options.length) { toast('Aucun autre plan chargé dans ce dossier'); return; }
    const choix = await Dialogue.choisir({ titre: 'Reprendre un plan', message: 'Le plan et son échelle seront repris pour la cible en cours. Votre tracé reste propre à chaque lot.', options: options.map(o => ({ value: o.value, label: o.label })), ok: 'Reprendre' });
    if (!choix) return;
    const src = db.calques[choix]; if (!src) return;
    cal.media = src.media; cal.echelle = src.echelle || 0; cal.ref = src.ref || null;
    cal.pts = []; cal.mesures = []; cal.calib = []; cal.mode = cal.echelle ? 'tracer' : 'calibrer';
    cal.chargement = true; majInterfaceCalque();
    const img = new Image();
    img.onload = () => { cal.img = img; cal.chargement = false; recentrerCalque(); majInterfaceCalque(); };
    img.onerror = () => { cal.chargement = false; majInterfaceCalque(); toast('⚠️ Plan introuvable'); };
    img.src = Medias.src(cal.media);
    sauverEtatCalque();
    toast(cal.echelle ? 'Plan et échelle repris ✓' : 'Plan repris — il reste à calibrer');
}
function annulerDernierPoint() {
    if (cal.mode === 'calibrer' && cal.calib.length) { cal.calib.pop(); dessinerCalque(); return; }
    if (!cal.pts.length) { toast('Aucun point à annuler'); return; }
    cal.pts.pop(); sauverEtatCalque(); majInterfaceCalque(); dessinerCalque();
}
async function effacerTrace() {
    if (!cal.pts.length) return;
    if (!await Dialogue.confirmer({ titre: 'Effacer le tracé ?', message: 'Les points du contour seront supprimés. Le plan et l’échelle sont conservés.', ok: 'Effacer', danger: true })) return;
    cal.pts = []; sauverEtatCalque(); majInterfaceCalque(); dessinerCalque();
}

/* --- Mesures --- */
function surfaceCalque() {
    if (cal.pts.length < 3 || !cal.echelle) return 0;
    let a = 0;
    for (let i = 0; i < cal.pts.length; i++) {
        const p = cal.pts[i], q = cal.pts[(i + 1) % cal.pts.length];
        a += p.x * q.y - q.x * p.y;
    }
    return Math.abs(a) / 2 * cal.echelle * cal.echelle;
}
function perimetreCalque() {
    if (cal.pts.length < 2 || !cal.echelle) return 0;
    let l = 0;
    for (let i = 0; i < cal.pts.length; i++) {
        const p = cal.pts[i], q = cal.pts[(i + 1) % cal.pts.length];
        if (i === cal.pts.length - 1 && cal.pts.length < 3) break;
        l += Math.hypot(q.x - p.x, q.y - p.y);
    }
    return l * cal.echelle;
}

function majInterfaceCalque() {
    const aPlan = !!cal.img;
    const etapes = enCroquis() ? [
        { n: '1', lbl: 'Ouvrir la grille', faite: aPlan },
        { n: '2', lbl: 'Tracer', faite: cal.pts.length > 2, active: aPlan && cal.mode === 'tracer' },
        { n: '3', lbl: 'Coter', faite: cal.mesures.length > 0, active: aPlan && cal.mode === 'mesurer' }
    ] : [
        { n: '1', lbl: 'Charger', faite: aPlan },
        { n: '2', lbl: 'Calibrer', faite: !!cal.echelle, active: aPlan && cal.mode === 'calibrer' },
        { n: '3', lbl: 'Tracer', faite: cal.pts.length > 2, active: aPlan && !!cal.echelle && cal.mode === 'tracer' }
    ];
    const cont = $('cal-etapes');
    if (cont) cont.innerHTML = etapes.map(e => `<div class="cal-etape ${e.active ? 'active' : e.faite ? 'faite' : ''}"><b>${e.faite && !e.active ? '✓' : e.n}</b>${e.lbl}</div>`).join('');
    const vide = $('cal-vide');
    if (vide) {
        vide.hidden = aPlan;
        const titre = $('cal-vide-titre');
        if (titre) titre.textContent = cal.chargement ? 'Chargement…' : (enCroquis() ? 'Aucun croquis pour ce niveau' : 'Aucun plan chargé');
    }
    const barre = $('cal-barre'); if (barre) barre.hidden = !aPlan;
    const zoom = $('cal-zoom'); if (zoom) zoom.hidden = !aPlan;
    const btnPage = $('cal-btn-page'); if (btnPage) btnPage.hidden = !(cal.pdfDoc && cal.nbPages > 1);

    // Bandeau d'échelle : ce qu'elle vaut, et sur quoi elle a été calibrée.
    const bandeau = $('cal-echelle');
    if (bandeau) {
        bandeau.hidden = !aPlan;
        bandeau.classList.toggle('absente', !cal.echelle);
        if (aPlan && enCroquis()) {
            bandeau.innerHTML = `<div class="cal-ech-txt"><b>Grille à l’échelle</b><small>1 carreau = 1 m · trait fort tous les 5 m · aimantation ${aimantGrille ? '10 cm et angles droits' : 'désactivée'}</small></div>`;
        } else if (aPlan) {
            if (cal.echelle) {
                const r = cal.ref;
                const quand = r && r.date ? ' le ' + r.date.split('-').reverse().join('/') : '';
                const origine = !r ? 'calibrage enregistré'
                    : r.piece ? `calée sur ${esc(r.libelle)}${quand}`
                    : `d’après ${r.metres} m relevés${r.libelle ? ' sur ' + esc(r.libelle) : ''}${quand}`;
                // Largeur totale du plan : un repère vérifiable d'un coup d'œil,
                // qui trahit tout de suite un calibrage faux d'un facteur dix.
                const largeur = cal.img ? ` · le plan couvre ${(cal.img.width * cal.echelle).toFixed(1)} m de large` : '';
                bandeau.innerHTML = `<div class="cal-ech-txt"><b>Échelle conservée</b><small>${origine}${largeur}</small></div><button onclick="lancerCalibrage()">Recalibrer</button>`;
            } else {
                bandeau.innerHTML = `<div class="cal-ech-txt"><b>Échelle à régler</b><small>Pointez une cote mesurée sur le terrain : l’échelle restera attachée à ce plan.</small></div><button onclick="lancerCalibrage()">Calibrer</button>`;
            }
        }
    }
    const gb = $('cal-gabarit-barre');
    if (gb) gb.hidden = !(aPlan && cal.mode === 'caler' && cal.gabarit);
    const modes = $('cal-modes');
    if (modes) {
        modes.hidden = !aPlan || cal.mode === 'caler';
        const bm = $('cal-mode-mesurer'), bt = $('cal-mode-tracer'), bg = $('cal-mode-gommettes');
        if (bm) bm.classList.toggle('on', cal.mode === 'mesurer');
        if (bt) bt.classList.toggle('on', cal.mode === 'tracer');
        if (bg) bg.classList.toggle('on', cal.mode === 'gommettes');
    }
    const palGom = $('cal-gommettes');
    if (palGom) {
        palGom.hidden = !(aPlan && cal.mode === 'gommettes');
        if (!palGom.hidden) renderPaletteGommettes('calque');
    }
    renderMesuresCalque();

    const res = $('cal-resultat'); const act = $('cal-actions');
    // Le plan s'enregistre dès qu'il y a quelque chose à conserver : une cote suffit.
    const pret = aPlan && (cal.pts.length > 2 || cal.mesures.length > 0);
    if (res) {
        res.hidden = !aPlan;
        if (aPlan) {
            // Le repérage des fenêtres ne dépend pas de l'échelle : il passe en premier.
            if (cal.mode === 'gommettes') {
                const champ = CHAMP_GOM.calque; const liste = ouvrantsCourants();
                const reliees = facadesDuPlan('calque').filter(f => f.mur).length;
                const conseil = reliees
                    ? `Posez la gommette le long d’une façade : elle se rattache au mur percé (${reliees} façade(s) reconnue(s) 📐).`
                    : 'Touchez une fenêtre dans la liste puis l’endroit du plan. Une gommette posée se déplace au doigt.';
                res.innerHTML = `📍 <b>Repérage des ouvrants</b> — ${liste.filter(x => x.o[champ]).length} / ${liste.length} posée(s)<br><span style="font-size:12px;">${conseil}</span>`;
            }
            else if (cal.mode === 'caler' && cal.gabarit) {
                const d = dimsGabarit(); const ech = echelleGabarit();
                const largeur = cal.img ? (cal.img.width * ech) : 0;
                let comparaison = '';
                if (cal.echelle > 0) {
                    const ecart = (ech - cal.echelle) / cal.echelle * 100;
                    comparaison = `<br><span style="font-size:12px; color:${Math.abs(ecart) < 2 ? 'var(--ok)' : '#B45309'};">Écart avec l’échelle actuelle : ${ecart > 0 ? '+' : ''}${ecart.toFixed(1)} %${Math.abs(ecart) < 2 ? ' — les deux concordent' : ' — vérifiez le plan ou le relevé'}</span>`;
                }
                const ang = ((cal.gabarit.ang || 0) % 360 + 360) % 360;
                const incl = ang % 90 === 0 ? (ang === 0 ? 'aligné sur le plan' : `pivoté de ${ang}°`) : `incliné de ${ang.toFixed(1)}°`;
                res.innerHTML = `🔲 <b>Calage sur ${esc(cal.gabarit.nom)}</b> — ${d.mL.toFixed(2)} × ${d.mH.toFixed(2)} m · ${incl}<br><span style="font-size:12px;">Le plan couvrirait <b>${largeur.toFixed(1)} m</b> de large. Glissez le rectangle, tirez son coin, inclinez-le par la poignée haute, puis validez.</span>${comparaison}`;
            }
            else if (!cal.echelle) res.innerHTML = '📏 <b>Échelle à régler</b><br><span style="font-size:12px;">Touchez « Calibrer » : calez une pièce mesurée, ou pointez les deux bouts d’une cote connue.</span>';
            else if (cal.mode === 'mesurer') res.innerHTML = `📐 <b>Relevé de cotes</b><br><span style="font-size:12px;">Pointez deux extrémités : la cote est enregistrée avec son nom. ${cal.calib.length === 1 ? 'Premier point posé…' : ''}</span>`;
            else if (cal.pts.length < 3 && enCroquis()) res.innerHTML = `✏️ <b>Tracez le contour</b><br><span style="font-size:12px;">Touchez les angles, ou « Segment coté » pour enchaîner les longueurs relevées (${cal.pts.length} point(s)). Glissez pour déplacer, pincez pour zoomer.</span>`;
            else if (cal.pts.length < 3) res.innerHTML = `✅ Échelle réglée<br><span style="font-size:12px;">Touchez les angles du lot pour tracer son contour (${cal.pts.length} point(s) posé(s)). Glissez pour déplacer, pincez pour zoomer.</span>`;
            else res.innerHTML = `Surface relevée : <span class="cal-surf">${surfaceCalque().toFixed(2)} m²</span><br>Périmètre <b>${perimetreCalque().toFixed(2)} m</b> · ${cal.pts.length} points`;
        }
    }
    if (act) act.hidden = !pret;
    // Surface et murs supposent un contour fermé ; l'enregistrement du plan, non.
    const contourPret = !!(cal.echelle && cal.pts.length > 2);
    const bs = $('cal-btn-surface'), bmu = $('cal-btn-murs');
    if (bs) bs.hidden = !contourPret;
    if (bmu) bmu.hidden = !contourPret || enCroquis();
}

function dessinerCalque(canvasCible) {
    const canvas = canvasCible || $('calque-canvas'); if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = canvasCible ? 1 : Math.min(window.devicePixelRatio || 1, 3);
    const r0 = canvas.getBoundingClientRect();
    const { w, h } = canvasCible ? { w: r0.width || canvas.width, h: r0.height || canvas.height } : tailleCalque();
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!cal.img) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cal.img, cal.ox, cal.oy, cal.img.width * cal.zoom, cal.img.height * cal.zoom);

    // Cote de calibrage
    if (cal.calib.length) {
        ctx.strokeStyle = '#D97706'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]);
        ctx.beginPath();
        cal.calib.forEach((p, i) => { const e = versEcran(p); i === 0 ? ctx.moveTo(e.x, e.y) : ctx.lineTo(e.x, e.y); });
        ctx.stroke(); ctx.setLineDash([]);
        cal.calib.forEach(p => { const e = versEcran(p); ctx.beginPath(); ctx.arc(e.x, e.y, 7, 0, 7); ctx.fillStyle = '#D97706'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); });
    }
    // Gabarit de pièce : rectangle aux cotes du terrain, posé et incliné sur le plan
    if (cal.gabarit) {
        const d = dimsGabarit(); const g = cal.gabarit;
        const c = versEcran({ x: g.cx, y: g.cy });
        const W = d.w * cal.zoom, H = d.h * cal.zoom;
        const actif = cal.mode === 'caler';
        ctx.save();
        ctx.translate(c.x, c.y); ctx.rotate((g.ang || 0) * RAD);
        ctx.fillStyle = actif ? 'rgba(217,119,6,0.16)' : 'rgba(217,119,6,0.06)';
        ctx.fillRect(-W / 2, -H / 2, W, H);
        ctx.strokeStyle = '#D97706'; ctx.lineWidth = actif ? 3 : 2;
        ctx.setLineDash(actif ? [] : [6, 4]);
        ctx.strokeRect(-W / 2, -H / 2, W, H);
        ctx.setLineDash([]);
        if (actif) {
            // Poignée de rotation, reliée au bord haut ; poignée d'échelle au coin
            const yr = -H / 2 - 36;   // 36 px à l'écran, comme la zone sensible
            ctx.beginPath(); ctx.moveTo(0, -H / 2); ctx.lineTo(0, yr); ctx.strokeStyle = '#D97706'; ctx.lineWidth = 2; ctx.stroke();
            ctx.beginPath(); ctx.arc(0, yr, 11, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#D97706'; ctx.lineWidth = 3; ctx.stroke();
            ctx.beginPath(); ctx.arc(W / 2, H / 2, 11, 0, 7); ctx.fillStyle = '#D97706'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
        }
        ctx.restore();

        // Cotes et nom, tenus à l'horizontale pour rester lisibles quelle que soit l'inclinaison
        ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const etiquette = (txt, lx, ly) => {
            const e = versEcran(gabaritVersImage(lx, ly));
            const tw = ctx.measureText(txt).width;
            ctx.fillStyle = 'rgba(255,251,235,0.96)'; ctx.fillRect(e.x - tw / 2 - 5, e.y - 10, tw + 10, 20);
            ctx.strokeStyle = '#FDE68A'; ctx.lineWidth = 1; ctx.strokeRect(e.x - tw / 2 - 5, e.y - 10, tw + 10, 20);
            ctx.fillStyle = '#B45309'; ctx.fillText(txt, e.x, e.y);
        };
        const grand = Math.min(W, H);
        if (Math.max(W, H) > 54) etiquette(d.mL.toFixed(2) + ' m', 0, -d.h / 2);
        if (grand > 40) etiquette(d.mH.toFixed(2) + ' m', -d.w / 2, 0);
        if (grand > 46) { ctx.font = 'bold 11px sans-serif'; etiquette(g.nom, 0, 0); }
    }

    // Les murs du calque sont mémorisés en mètres : l'échelle les ramène aux pixels de l'image.
    // Murs et gommettes sont repérés sur le calque : le croquis libre a son propre repère.
    if (!enCroquis()) {
        if (cal.echelle) dessinerMursTraces(ctx, 'calque', p => versEcran({ x: p.x / cal.echelle, y: p.y / cal.echelle }));
        dessinerGommettes(ctx, 'calque', p => versEcran(p));
    }

    // Cotes enregistrées
    cal.mesures.forEach(m => {
        const a = versEcran(m.a), b = versEcran(m.b);
        ctx.strokeStyle = '#16A34A'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        [a, b].forEach(e => { ctx.beginPath(); ctx.arc(e.x, e.y, 5, 0, 7); ctx.fillStyle = '#16A34A'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); });
        const txt = `${m.nom} · ${(+m.m).toFixed(2)} m`;
        ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const tw = ctx.measureText(txt).width;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        ctx.fillStyle = 'rgba(240,253,244,0.95)'; ctx.fillRect(mx - tw / 2 - 5, my - 10, tw + 10, 20);
        ctx.strokeStyle = '#BBF7D0'; ctx.lineWidth = 1; ctx.strokeRect(mx - tw / 2 - 5, my - 10, tw + 10, 20);
        ctx.fillStyle = '#166534'; ctx.fillText(txt, mx, my);
    });

    // Contour tracé
    if (cal.pts.length) {
        ctx.beginPath();
        cal.pts.forEach((p, i) => { const e = versEcran(p); i === 0 ? ctx.moveTo(e.x, e.y) : ctx.lineTo(e.x, e.y); });
        if (cal.pts.length > 2) {
            ctx.closePath();
            ctx.fillStyle = 'rgba(37,99,235,0.16)'; ctx.fill();
        }
        ctx.strokeStyle = '#2563EB'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.stroke();
        // Longueur de chaque segment
        if (cal.echelle) {
            ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            const n = cal.pts.length;
            for (let i = 0; i < (n > 2 ? n : n - 1); i++) {
                const p = cal.pts[i], q = cal.pts[(i + 1) % n];
                const a = versEcran(p), b = versEcran(q);
                const lm = Math.hypot(q.x - p.x, q.y - p.y) * cal.echelle;
                if (lm < 0.05) continue;
                const txt = lm.toFixed(2) + ' m';
                const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
                const tw = ctx.measureText(txt).width;
                ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fillRect(mx - tw / 2 - 4, my - 9, tw + 8, 18);
                ctx.fillStyle = '#0F172A'; ctx.fillText(txt, mx, my);
            }
        }
        cal.pts.forEach((p, i) => {
            const e = versEcran(p);
            ctx.beginPath(); ctx.arc(e.x, e.y, i === 0 ? 7 : 5, 0, 7);
            ctx.fillStyle = i === 0 ? '#16A34A' : '#2563EB'; ctx.fill();
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
        });
    }
}

/* --- Actions du calque --- */
function appliquerSurfaceCalque() {
    const s = surfaceCalque();
    if (!s) { toast('Tracez au moins trois points pour obtenir une surface'); return; }
    if (curAppt === 'copro') {
        db.copro.surfcommuns = s.toFixed(2);
        const input = $('copro-surfcommuns'); if (input) input.value = db.copro.surfcommuns;
        sauvegarderLocal(); updateDashboard(); toast(`Surface (${s.toFixed(2)} m²) affectée à « Général » ✓`);
        return;
    }
    const apt = db.appts.find(a => a.id === curAppt); if (!apt) return;
    apt.surfs = apt.surfs || {}; apt.surfs[curNivInt] = s;
    apt.surf = Object.values(apt.surfs).reduce((x, v) => x + v, 0).toFixed(1);
    sauvegarderLocal(); renderApptsList(); updateDashboard();
    toast(`Surface N${curNivInt} (${s.toFixed(2)} m²) appliquée à ${apt.num} · total ${apt.surf} m²`);
}
async function enregistrerPlanCalque() {
    const canvas = $('calque-canvas');
    if (!canvas || !cal.img) { toast('Aucun plan à enregistrer'); return; }
    const b64 = canvas.toDataURL('image/png');
    const prefixe = enCroquis() ? 'Croquis' : 'Calque';
    if (curAppt === 'copro') {
        await upsertDoc(`${prefixe}_General.png`, b64);
        sauvegarderLocal(); toast('Plan enregistré 📁'); return;
    }
    const apt = db.appts.find(a => a.id === curAppt); if (!apt) return;
    apt.plans = apt.plans || {};
    apt.plans[curNivInt] = await upsertDoc(`${prefixe}_${apt.num}_N${curNivInt}.png`, b64);
    sauvegarderLocal(); renderDocs(); renderApptsList();
    toast(`Plan de ${apt.num} enregistré 📁`);
}
async function genererMursDepuisCalque() {
    if (cal.pts.length < 3 || !cal.echelle) { toast('Calibrez puis tracez au moins trois points'); return; }
    const apt = db.appts.find(a => a.id === curAppt);
    const hauteur = (apt && apt.hsp) || '';
    if (!await Dialogue.confirmer({
        titre: 'Générer les murs de façade',
        message: `${cal.pts.length} mur(s) seront créés d’après le contour relevé${hauteur ? `, avec une hauteur de ${hauteur} m` : ''}.\n\nLeur matériau et leur isolation restent à compléter.`,
        ok: 'Générer'
    })) return;
    // Passage des pixels de l'image aux mètres du plan, avec le même repère que le croquis.
    const contour = cal.pts.map(p => ({ x: p.x * cal.echelle, y: p.y * cal.echelle }));
    const crees = creerMursDepuisContour(contour, hauteur, 'calque');
    toast(`${crees} mur(s) de façade générés — complétez matériau et isolation ✏️`);
}

/* ==========================================================================
   8. SURFACES HABITABLES
   Une surface retenue par lot et par niveau (apt.surfs, total dans apt.surf ;
   « Général » dans copro.surfcommuns). Elle se reprend d'une source mesurée
   ou se saisit, et le choix reste visible à côté des autres sources.
   ========================================================================== */
const surfacePiecesNiveau = (aid, niv) => db.pieces.filter(p => p.aid === aid && (p.nivInt || 0) === niv).reduce((s, p) => s + surfacePiece(p), 0);
function surfaceContour(etat) {
    if (!etat || !etat.echelle || !etat.pts || etat.pts.length < 3) return 0;
    let a = 0;
    for (let i = 0; i < etat.pts.length; i++) { const p = etat.pts[i], q = etat.pts[(i + 1) % etat.pts.length]; a += p.x * q.y - q.x * p.y; }
    return Math.abs(a) / 2 * etat.echelle * etat.echelle;
}
function sourcesSurface(aid, niv) {
    const cle = `${aid}_${niv}`;
    return [
        { id: 'pieces', lbl: '🧩 Pièces mesurées', v: surfacePiecesNiveau(aid, niv) },
        { id: 'calque', lbl: '📄 Contour du calque', v: surfaceContour(db.calques[cle]) },
        { id: 'croquis', lbl: '✏️ Contour du croquis', v: surfaceContour(db.croquis[cle]) }
    ].filter(x => x.v > 0);
}
function surfaceNiveauRetenue(aid, niv) {
    if (aid === 'copro') return parseFloat(db.copro.surfcommuns) || 0;
    const a = db.appts.find(x => x.id === aid); if (!a) return 0;
    if (a.surfs && a.surfs[niv] !== undefined) return parseFloat(a.surfs[niv]) || 0;
    return niv === 0 && (!a.type || a.type < 2) ? (parseFloat(a.surf) || 0) : 0;
}
function retenirSurface(aid, niv, valeur) {
    const v = Math.round((parseFloat(valeur) || 0) * 100) / 100;
    if (aid === 'copro') db.copro.surfcommuns = v ? v.toFixed(2) : '';
    else {
        const a = db.appts.find(x => x.id === aid); if (!a) return;
        a.surfs = a.surfs || {}; a.surfs[niv] = v;
        a.surf = Object.values(a.surfs).reduce((s, x) => s + (parseFloat(x) || 0), 0).toFixed(2);
    }
    sauvegarderLocal(); renderSurfaces(); updateDashboard();
}
function renderSurfaces() {
    const cont = $('sh-liste'); if (!cont) return;
    const cibles = [{ id: 'copro', nom: '📋 ' + LIBELLE_GENERAL, niv: 1 }, ...db.appts.map(a => ({ id: a.id, nom: '🚪 ' + a.num, niv: a.type > 1 ? a.type : 1, type: a.type }))];
    let total = 0;
    cont.innerHTML = cibles.map(c => {
        const lignes = [];
        for (let n = 0; n < c.niv; n++) {
            const ret = surfaceNiveauRetenue(c.id, n); total += ret;
            const sources = sourcesSurface(c.id, n);
            if (c.id === 'copro' && !ret && !sources.length) continue;
            lignes.push(`<div class="sh-niveau">
                ${c.niv > 1 ? `<div class="sh-niv-lbl">${libelleNiv(c.type, n)}</div>` : ''}
                <div class="sh-retenue"><span>Surface retenue</span><b>${ret ? ret.toFixed(2) + ' m²' : '—'}</b>
                    <button class="ico-btn acc" title="Saisir" data-act="saisirSurface" data-id="${esc(c.id)}" data-niv="${n}">✏️</button></div>
                ${sources.map(s => `<div class="sh-source ${Math.abs(s.v - ret) < 0.005 ? 'retenue' : ''}">
                    <span>${s.lbl}</span><b>${s.v.toFixed(2)} m²</b>
                    ${Math.abs(s.v - ret) < 0.005 ? '<span class="sh-ok">✓ retenue</span>' : `<button class="btn-xs btn-soft" data-act="retenirSource" data-id="${esc(c.id)}" data-niv="${n}" data-v="${s.v.toFixed(4)}">Retenir</button>`}
                </div>`).join('')}
            </div>`);
        }
        if (!lignes.length) return '';
        return `<div class="sh-carte"><div class="sh-carte-hd">${esc(c.nom)}</div>${lignes.join('')}</div>`;
    }).join('') || '<div class="recap-vide">Aucune surface pour l’instant. Mesurez des pièces, tracez un contour ou saisissez une surface.</div>';
    const t = $('sh-total'); if (t) t.innerHTML = `Total retenu : <b>${total.toFixed(2)} m²</b>`;
    renderCibleSurfaces();
}
function renderCibleSurfaces() {
    const sel = $('sh-target'); if (!sel) return;
    sel.innerHTML = optionsCibles();
    if (!curAppt || (curAppt !== 'copro' && !db.appts.some(a => a.id === curAppt))) curAppt = 'copro';
    sel.value = curAppt;
    const nc = $('sh-niv-container'); if (!nc) return;
    const apt = db.appts.find(a => a.id === curAppt);
    if (apt && apt.type > 1) {
        if (curNivInt >= apt.type) curNivInt = 0;
        nc.innerHTML = '<div class="niv-row">' + Array.from({ length: apt.type }, (_, i) => `<button class="niv-btn ${curNivInt === i ? 'niv-on' : 'niv-off'}" data-act="shNiv" data-i="${i}">${libelleNiv(apt.type, i)}</button>`).join('') + '</div>';
    } else { curNivInt = 0; nc.innerHTML = ''; }
}
function changerCibleSurfaces(val) { curAppt = val; curNivInt = 0; renderCibleSurfaces(); }
Object.assign(Actions, {
    shNiv: d => { curNivInt = parseInt(d.i); renderCibleSurfaces(); },
    retenirSource: d => { retenirSurface(d.id, parseInt(d.niv), d.v); toast(`Surface retenue : ${parseFloat(d.v).toFixed(2)} m² ✓`); },
    saisirSurface: async d => {
        const niv = parseInt(d.niv); const actuelle = surfaceNiveauRetenue(d.id, niv);
        const v = await Dialogue.saisir({ titre: 'Surface habitable', message: `${nomCible(d.id)} — saisie directe (m²).`, valeur: actuelle ? actuelle.toFixed(2) : '', unite: 'm²' });
        if (v === null) return;
        retenirSurface(d.id, niv, v); toast('Surface enregistrée ✓');
    }
});

/* ==========================================================================
   9. TOTAUX — tableau triable des murs, plafonds, planchers et fenêtres
   ========================================================================== */
function renderTotauxTable() {
    const cat = $('totaux-category').value; const cont = $('totaux-table-container');
    if (!db[cat] || db[cat].length === 0) { cont.innerHTML = '<div style="padding:24px; text-align:center; color:var(--tx2); font-weight:600;">Aucune donnée pour cette catégorie.</div>'; return; }
    const data = db[cat].map(item => {
        const aptNum = item.aid === 'copro' ? 'Général' : nomCible(item.aid); let surf = 0;
        if (cat === 'murs' || cat === 'portes') surf = (parseFloat(item.l) || 0) * (parseFloat(item.h) || 0);
        else if (cat === 'fens') { let fSurf = parseFloat(item.surf); if (isNaN(fSurf)) fSurf = item.type === 'Hublot' ? (Math.PI * Math.pow((parseFloat(item.diam) || 0) / 2, 2) / 10000) : ((parseFloat(item.l) || 0) * (parseFloat(item.h) || 0)) / 10000; surf = fSurf * (parseFloat(item.nb) || 1); }
        else if (cat === 'plfs' || cat === 'plas') surf = item.s ? parseFloat(item.s) : (parseFloat(item.l) || 0) * (parseFloat(item.larg) || 0);
        return { ...item, aptNum, surf: surf.toFixed(2) };
    });
    if (totauxSortCol) data.sort((a, b) => {
        let valA = a[totauxSortCol] || '', valB = b[totauxSortCol] || '';
        if (!isNaN(parseFloat(valA)) && !isNaN(parseFloat(valB))) { valA = parseFloat(valA); valB = parseFloat(valB); }
        return valA < valB ? (totauxSortAsc ? -1 : 1) : valA > valB ? (totauxSortAsc ? 1 : -1) : 0;
    });
    const th = (label, col) => `<th data-act="sortTotaux" data-col="${col}">${label}${totauxSortCol === col ? (totauxSortAsc ? ' ▲' : ' ▼') : ''}</th>`;
    let html = '<table class="tbl"><thead><tr>' + th('Lot', 'aptNum');
    if (cat === 'murs') html += th('Ori.', 'ori') + th('Matériau', 'mat') + th('L (m)', 'l') + th('H (m)', 'h');
    else if (cat === 'fens') html += th('Ori.', 'ori') + th('Type', 'type') + th('Matériau', 'mat') + th('Dim/Diam', 'l') + th('Qté', 'nb');
    else if (cat === 'portes') html += th('Type', 'type') + th('Matériau', 'mat') + th('L (m)', 'l') + th('H (m)', 'h');
    else html += th('Type', 'type') + th('Donne sur', 'donne') + th('L (m)', 'l') + th('larg (m)', 'larg');
    html += th('Surf. (m²)', 'surf') + '</tr></thead><tbody>';
    let totalSurf = 0;
    data.forEach(d => {
        totalSurf += parseFloat(d.surf); html += `<tr><td><strong>${esc(d.aptNum)}</strong></td>`;
        if (cat === 'murs') html += `<td>${esc(d.ori || '')}</td><td>${esc(d.mat || '')}</td><td>${esc(d.l || '')}</td><td>${esc(d.h || '')}</td>`;
        else if (cat === 'fens') html += `<td>${esc(d.ori || '')}</td><td>${esc(d.type || '')}</td><td>${esc(d.mat || '')}</td><td>${d.type === 'Hublot' ? `Ø${esc(d.diam)}cm` : `${esc(d.l)}x${esc(d.h)}cm`}</td><td>${esc(d.nb || '1')}</td>`;
        else if (cat === 'portes') html += `<td>${esc(d.type || '')}</td><td>${esc(d.mat || '')}</td><td>${esc(d.l || '')}</td><td>${esc(d.h || '')}</td>`;
        else html += `<td>${esc(d.type || '')}</td><td>${esc(d.donne || '')}</td><td>${esc(d.l || '')}</td><td>${esc(d.larg || '')}</td>`;
        html += `<td style="font-weight:900; color:var(--acc);">${d.surf}</td></tr>`;
    });
    const colSpan = cat === 'fens' ? 6 : 5;
    html += `</tbody><tfoot><tr><td colspan="${colSpan}" style="text-align:right;">TOTAL SURFACES :</td><td>${totalSurf.toFixed(2)} m²</td></tr></tfoot></table>`;
    cont.innerHTML = html;
}
function sortTotaux(col) { if (totauxSortCol === col) totauxSortAsc = !totauxSortAsc; else { totauxSortCol = col; totauxSortAsc = true; } renderTotauxTable(); }
Actions.sortTotaux = d => sortTotaux(d.col);

/* ==========================================================================
   10. CALCULATRICE SOUS COMBLES (pignon, rampant, surface habitable)
   ========================================================================== */
function runCalc() {
    const L = parseFloat($('calc-L').value), l = parseFloat($('calc-l').value), h = parseFloat($('calc-h').value), H = parseFloat($('calc-H').value), proj = parseFloat($('calc-proj').value) || 0;
    const resDiv = $('calc-res'), alerte = $('calc-alerte');
    // Des cotes qui ne tiennent pas ensemble font disparaître les résultats : autant
    // dire laquelle, sinon l'écran se vide et l'outil paraît cassé.
    const refuser = motif => {
        if (alerte) { alerte.innerHTML = motif; alerte.style.display = motif ? 'block' : 'none'; }
        resDiv.style.display = 'none';
    };
    if (isNaN(L) || isNaN(l) || isNaN(h) || isNaN(H)) return refuser('');   // saisie en cours
    if (L <= 0 || l <= 0 || h < 0 || H <= 0 || proj < 0) return refuser('Toutes les cotes doivent être positives.');
    if (H < h) return refuser(`La hauteur maximale <b>H = ${H} m</b> ne peut pas être inférieure à la sablière <b>h = ${h} m</b>.`);
    if (proj * 2 > l) return refuser(`Deux pentes de <b>${proj} m</b> de projection demandent au moins <b>${(proj * 2).toFixed(2)} m</b> de pignon, or vous avez saisi <b>l = ${l} m</b>.<br>Soit la projection est trop grande, soit la largeur du pignon est à corriger. Si les deux pentes se rejoignent en faîtage, sans plafond plat, la projection vaut la moitié du pignon : <b>${(l / 2).toFixed(2)} m</b>.`);
    refuser('');
    const l_plat = Math.max(l - 2 * proj, 0);
    const sMur = L * h, sPig = (l * h) + (((l + l_plat) / 2) * (H - h)), hyp = Math.hypot(H - h, proj), sRamp = L * hyp, sPlat = L * l_plat;
    let sHabitable = 0;
    if (H < 1.80) sHabitable = 0; else if (h >= 1.80) sHabitable = L * l; else { const x_180 = (1.80 - h) * (proj / (H - h)); sHabitable = L * (l - 2 * x_180); }
    lastCalc = { sMur: sMur.toFixed(2), sPig: sPig.toFixed(2), sRamp: sRamp.toFixed(2), sPlat: sPlat.toFixed(2), sHab: sHabitable.toFixed(2) };
    $('res-sol').textContent = (L * l).toFixed(2) + ' m²';
    $('res-mur').textContent = lastCalc.sMur + ' m²'; $('res-pig').textContent = lastCalc.sPig + ' m²'; $('res-ramp').textContent = lastCalc.sRamp + ' m²'; $('res-plat').textContent = lastCalc.sPlat + ' m²'; $('res-shab').textContent = lastCalc.sHab + ' m²';
    $('row-calc-plat').style.display = l_plat > 0 ? 'flex' : 'none'; resDiv.style.display = 'block';
}
function applyHabSurface() {
    if (!lastCalc.sHab) return;
    if (!curAppt) curAppt = 'copro';
    retenirSurface(curAppt, curNivInt, lastCalc.sHab);
    toast(`Surface habitable (${lastCalc.sHab} m²) retenue pour ${nomCible(curAppt)} ✓`);
}
function addCalc(type) {
    if (!curAppt) curAppt = 'copro';
    const el = { id: Date.now(), aid: curAppt, nivInt: curNivInt };
    if (type === 'mur') { Object.assign(el, { mat: 'Inconnu', ori: '', donne: 'Extérieur', l: $('calc-L').value, h: $('calc-h').value, ep: '', isoEp: '', doub: 'ABSENT', iso: 'Non' }); db.murs.push(el); toast('Mur de façade ajouté dans Surfaces › Murs ✏️'); }
    else if (type === 'pig') { const l = $('calc-l').value; Object.assign(el, { mat: 'Inconnu', ori: '', donne: 'Extérieur', l, h: (parseFloat(lastCalc.sPig) / parseFloat(l)).toFixed(3), ep: '', isoEp: '', doub: 'ABSENT', iso: 'Non' }); db.murs.push(el); toast('Mur pignon ajouté dans Surfaces › Murs ✏️'); }
    else if (type === 'ramp') { Object.assign(el, { type: 'Combles aménagés sous rampants', donne: 'Extérieur', s: lastCalc.sRamp, iso: 'Non', isoEp: '' }); db.plfs.push(el); toast('Plafond rampant ajouté dans Surfaces › Plafonds ✏️'); }
    else if (type === 'plat') { Object.assign(el, { type: 'Inconnu', donne: 'Combles perdus', s: lastCalc.sPlat, iso: 'Non', isoEp: '' }); db.plfs.push(el); toast('Plafond plat ajouté dans Surfaces › Plafonds ✏️'); }
    sauvegarderLocal(); renderElementsList(type === 'mur' || type === 'pig' ? 'murs' : 'plfs');
    if (type === 'mur' || type === 'pig') drawCroquis();
    if (curAppt !== 'copro') updateApptBadges(curAppt); updateDashboard();
}

/* ==========================================================================
   11. PHOTOS D'ÉQUIPEMENTS
   Chaque photo est rangée à la prise : lot, type d'équipement, numéro de
   l'appareil (Chaudière 1, Chaudière 2…) et vue (ensemble ou plaque).
   Un appareil = un dossier dans le ZIP, prêt pour une analyse au bureau.
   ========================================================================== */
const TYPES_EQUIPEMENT = [
    { id: 'chaudiere', lbl: 'Chaudière', ico: '🔥' },
    { id: 'chauffe-eau', lbl: 'Chauffe-eau', ico: '🚿' },
    { id: 'pac', lbl: 'Pompe à chaleur', ico: '🌀' },
    { id: 'radiateur', lbl: 'Radiateur', ico: '♨️' },
    { id: 'ventilation', lbl: 'Ventilation', ico: '💨' },
    { id: 'regulation', lbl: 'Régulation', ico: '🎛️' },
    { id: 'autre', lbl: 'Autre', ico: '📎' }
];
const VUES_PHOTO = { ensemble: 'Vue d’ensemble', plaque: 'Plaque signalétique' };
const typeEquip = id => TYPES_EQUIPEMENT.find(t => t.id === id) || TYPES_EQUIPEMENT[TYPES_EQUIPEMENT.length - 1];
let phType = 'chaudiere', phVue = 'ensemble', phNum = null;
const numsEquip = (aid, type) => db.photos.filter(p => p.aid === aid && p.type === type).map(p => p.n || 1);
const dernierNum = (aid, type) => Math.max(0, ...numsEquip(aid, type));

function changerCiblePhotos(val) { curAppt = val; phNum = null; renderPhotos(); }
function renderPhotos() {
    const sel = $('ph-target'); if (!sel) return;
    if (!curAppt || (curAppt !== 'copro' && !db.appts.some(a => a.id === curAppt))) curAppt = 'copro';
    sel.innerHTML = optionsCibles(); sel.value = curAppt;
    if (phNum === null) phNum = Math.max(1, dernierNum(curAppt, phType));
    const t = typeEquip(phType);
    $('ph-types').innerHTML = `
        <div class="ph-chips">${TYPES_EQUIPEMENT.map(x => `<button type="button" class="piece-chip ${x.id === phType ? 'on' : ''}" data-act="phType" data-id="${x.id}">${x.ico} ${esc(x.lbl)}</button>`).join('')}</div>
        <div class="ph-equip">
            <span>Appareil : <b>${t.ico} ${esc(t.lbl)} ${phNum}</b>${numsEquip(curAppt, phType).includes(phNum) ? '' : ' <small>(nouveau)</small>'}</span>
            <span class="ph-equip-btns">
                ${phNum > 1 ? `<button class="btn-xs btn-soft" data-act="phNum" data-d="-1">◀</button>` : ''}
                ${phNum <= dernierNum(curAppt, phType) ? `<button class="btn-xs btn-soft" data-act="phNum" data-d="1">${phNum === dernierNum(curAppt, phType) ? '＋ Autre appareil' : '▶'}</button>` : ''}
            </span>
        </div>
        <div class="niv-row">${Object.entries(VUES_PHOTO).map(([k, v]) => `<button class="niv-btn ${phVue === k ? 'niv-on' : 'niv-off'}" data-act="phVue" data-v="${k}">${k === 'plaque' ? '🏷️' : '🖼️'} ${v}</button>`).join('')}</div>`;
    renderListePhotos();
}
function renderListePhotos() {
    const cont = $('ph-liste'); if (!cont) return;
    const info = $('ph-info'); if (info) info.textContent = db.photos.length ? `${db.photos.length} photo(s)` : '';
    if (!db.photos.length) { cont.innerHTML = '<div class="recap-vide">Aucune photo pour l’instant.</div>'; return; }
    const ordre = ['copro', ...db.appts.map(a => a.id)];
    const cles = [...new Set(db.photos.map(p => p.aid))].sort((a, b) => ordre.indexOf(a) - ordre.indexOf(b));
    cont.innerHTML = cles.map(aid => {
        const duLot = db.photos.filter(p => p.aid === aid);
        const equips = [...new Set(duLot.map(p => `${p.type}|${p.n || 1}`))];
        return `<div class="ph-lot"><div class="ph-lot-hd">${esc(nomLot(aid))} <small>${duLot.length} photo(s)</small></div>
            ${equips.map(k => {
                const [type, n] = k.split('|'); const t = typeEquip(type);
                const ph = duLot.filter(p => p.type === type && String(p.n || 1) === n);
                return `<div class="ph-equip-bloc"><div class="ph-equip-titre">${t.ico} ${esc(t.lbl)} ${esc(n)}</div>
                    <div class="ph-vignettes">${ph.map(p => `<div class="ph-vignette">
                        <img src="${Medias.src(p.media)}" alt="" data-act="voir">
                        ${p.vue === 'plaque' ? '<span class="ph-badge">🏷️</span>' : ''}
                        <button class="ph-supp" title="Supprimer" data-act="suppPhoto" data-id="${esc(p.id)}">×</button>
                        ${p.note ? `<div class="ph-note">${esc(p.note)}</div>` : ''}
                    </div>`).join('')}</div></div>`;
            }).join('')}</div>`;
    }).join('');
}
function prendrePhoto() { Plateforme.demanderFichier('photo-uploader'); }
function choisirPhotosGalerie() { Plateforme.demanderFichier('photo-galerie'); }
// Les plaques signalétiques se lisent mal en petit : on garde 2 400 px de côté.
function reduirePhoto(file) {
    return new Promise((res, rej) => {
        const r = new FileReader();
        r.onerror = rej;
        r.onload = ev => {
            const img = new Image();
            img.onerror = rej;
            img.onload = () => {
                const MAX = 2400; const k = Math.min(1, MAX / Math.max(img.width, img.height));
                const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                res(c.toDataURL('image/jpeg', 0.85));
            };
            img.src = ev.target.result;
        };
        r.readAsDataURL(file);
    });
}
async function enregistrerPhotos(files) {
    if (!files.length) return;
    if (!curAppt) curAppt = 'copro';
    const note = ($('ph-note') && $('ph-note').value.trim()) || '';
    let n = 0;
    for (const f of files) {
        try {
            const media = await Medias.ajouter(await reduirePhoto(f));
            db.photos.push({ id: 'ph_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), aid: curAppt, type: phType, n: phNum || 1, vue: phVue, note, date: new Date().toISOString(), media });
            n++;
        } catch (e) { console.error('Photo illisible', e); }
    }
    sauvegarderLocal(); renderPhotos(); updateDashboard();
    toast(n ? `${n} photo(s) : ${typeEquip(phType).lbl} ${phNum} · ${nomCible(curAppt)} ✓` : '⚠️ Photo illisible');
}
function brancherPhotos() {
    ['photo-uploader', 'photo-galerie'].forEach(id => {
        const input = $(id); if (!input) return;
        input.onchange = e => { const files = [...e.target.files]; e.target.value = ''; enregistrerPhotos(files); };
    });
}
Object.assign(Actions, {
    phType: d => { phType = d.id; phNum = null; phVue = 'ensemble'; renderPhotos(); },
    phVue: d => { phVue = d.v; renderPhotos(); },
    phNum: d => { phNum = Math.max(1, (phNum || 1) + parseInt(d.d)); phVue = 'ensemble'; renderPhotos(); },
    suppPhoto: d => {
        const idx = db.photos.findIndex(p => p.id === d.id); if (idx < 0) return;
        const item = db.photos[idx]; db.photos.splice(idx, 1);
        sauvegarderLocal(); renderPhotos(); updateDashboard();
        toastAnnuler('Photo supprimée', () => { db.photos.splice(idx, 0, item); sauvegarderLocal(); renderPhotos(); updateDashboard(); });
    }
});

/* ==========================================================================
   12. EXPORT / IMPORT
   ========================================================================== */
// Chargement à la demande des bibliothèques lourdes (XLSX ≈ 880 Ko, JSZip ≈ 100 Ko).
const libsChargees = {};
function chargerScript(src) {
    if (libsChargees[src]) return libsChargees[src];
    libsChargees[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => { delete libsChargees[src]; rej(new Error(src)); }; document.head.appendChild(s); });
    return libsChargees[src];
}
async function assurerLib(globalName, src) {
    if (window[globalName]) return true;
    toast('Chargement du module…', { duree: 1500 });
    try { await chargerScript(src); } catch (e) { /* ignoré */ }
    if (!window[globalName]) { toast('⚠️ Module indisponible : ' + src + ' (vérifiez la connexion)', { duree: 5000 }); return false; }
    return true;
}
async function exportData() {
    const payload = { ...Medias.inliner(), _meta: { app: 'MyDiag-DPE', schemaVersion: 1, appVersion: APP_VERSION, exportDate: new Date().toISOString() } };
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    if (await Plateforme.enregistrerFichier(blob, `${baseNomExport()}_Sauvegarde_${horodatage()}.json`)) toast('Sauvegarde enregistrée ✓');
}
function importData() { Plateforme.demanderFichier('json-uploader'); }
async function restaurerBackup(texte) {
    let data;
    try { data = JSON.parse(texte); } catch (e) { Dialogue.alerter('Impossible de lire ce fichier : JSON illisible ou corrompu.', 'Restauration impossible'); return; }
    if (data && data._meta && data._meta.app && data._meta.app !== 'MyDiag-DPE') { Dialogue.alerter("Ce fichier provient d'une autre application (" + data._meta.app + ').', 'Restauration impossible'); return; }
    if (!data || typeof data !== 'object' || !Array.isArray(data.appts) || !Array.isArray(data.murs)) { Dialogue.alerter("Fichier invalide : ce n'est pas un backup MyDiag.", 'Restauration impossible'); return; }
    const nomProjet = (data.copro && (data.copro.nom || data.copro.ref)) || 'Dossier sans nom';
    const dateInfo = data._meta && data._meta.exportDate ? '\nExporté le : ' + data._meta.exportDate.substring(0, 10) : '';
    if (!await Dialogue.confirmer({ titre: 'Restaurer ce backup ?', message: `📁 ${nomProjet} — ${data.appts.length} lot(s), ${(data.fens || []).length} fenêtre(s), ${(data.photos || []).length} photo(s)${dateInfo}\n\n⚠️ Les données actuellement sur cet appareil seront remplacées.`, ok: 'Restaurer', danger: true })) return;
    delete data._meta;
    clearTimeout(saveTimer); saveTimer = null; saveEnAttente = false;
    // Capturer les IDs des médias actuels avant tout changement.
    // On écrit d'abord les nouvelles données, puis on supprime les anciens médias
    // seulement après succès complet : une interruption préserve l'état précédent.
    const anciensIds = new Set(Medias.cache.keys());
    db = data; normaliserDb(); await Medias.externaliser();
    await localforage.setItem(CLE_DB, db);
    // Ne supprimer que les anciens IDs absents de la nouvelle base
    // (évite d'effacer un ID partagé si le JSON importé en contenait déjà).
    const nouvellesRefs = Medias.references();
    for (const id of anciensIds) {
        if (!nouvellesRefs.has(id)) await Medias.supprimer(id);
    }
    location.reload();
}
function genererCodeFen(f) {
    const contient = (v, ...mots) => { const t = String(v || '').toLowerCase(); return mots.some(m => t.includes(m.toLowerCase())); };
    const rep = f.nom || 'F?';
    let typeAbr = '';
    if (f.type) {
        if (f.type === 'Fenêtres battantes') typeAbr = 'FB';
        else if (f.type === 'Fenêtres coulissantes') typeAbr = 'FC';
        else if (f.type === 'Portes-fenêtres coulissantes') typeAbr = 'PFC';
        else if (contient(f.type, 'Portes-fenêtres battantes')) typeAbr = 'PFB';
        else if (contient(f.type, 'sans ouverture')) typeAbr = 'Fixe';
        else if (contient(f.type, 'toit')) typeAbr = 'Velux';
        else if (f.type === 'Hublot') typeAbr = 'Hublot';
    }
    const dim = f.type === 'Hublot' ? `Ø${f.diam}` : `${f.l}x${f.h}`;
    // Libellés ADN : « Menuiserie métallique à rupture de pont thermique », « Menuiserie Bois / Métal »…
    let matAbr = '';
    if (f.mat) {
        if (contient(f.mat, 'PVC')) matAbr = 'PVC';
        else if (contient(f.mat, 'bois / métal', 'bois/métal')) matAbr = 'Bois/Métal';
        else if (contient(f.mat, 'sans rupture')) matAbr = 'Métal';
        else if (contient(f.mat, 'à rupture', 'avec rupture')) matAbr = 'Métal RPT';
        else if (contient(f.mat, 'bois')) matAbr = 'Bois';
    }
    // L'ADN distingue vitrage vertical et horizontal : le suffixe H conserve l'information.
    let vitAbr = '';
    if (f.vit) {
        const h = contient(f.vit, 'horizontal') ? ' H' : '';
        if (contient(f.vit, 'Simple')) vitAbr = 'SV' + h;
        else if (contient(f.vit, 'Double')) vitAbr = 'DV' + (f.ep ? ` 4/${f.ep}/4` : '') + h;
        else if (contient(f.vit, 'Triple')) vitAbr = 'TV' + (f.ep ? ` 4/${f.ep}/4/${f.ep}/4` : '') + h;
        else if (contient(f.vit, 'Survitrage')) vitAbr = 'Surv.' + h;
        else if (contient(f.vit, 'Brique')) vitAbr = 'Brique';
        else if (contient(f.vit, 'Polycarbonate')) vitAbr = 'Poly.';
    }
    let ferAbr = '';
    if (f.fer) {
        if (f.fer === 'Absence') ferAbr = 'sFerm';
        else if (contient(f.fer, 'volets roulants Alu')) ferAbr = 'aVR Alu';
        else if (contient(f.fer, 'Volet roulant')) ferAbr = 'aVR';
        // La jalousie est testée avant la persienne : son libellé ADN contient aussi
        // « persiennes avec ajours fixes ».
        else if (contient(f.fer, 'Jalousie')) ferAbr = 'aJalousie';
        else if (contient(f.fer, 'Persienne')) ferAbr = 'aPers.';
    }
    return `${rep} ${typeAbr} ${f.ori || ''} ${dim} ${matAbr} ${vitAbr} ${ferAbr}`.trim().replace(/\s+/g, ' ');
}

/* --- Export PDF du dossier de plans ---
   Les plans sont redessinés au moment de l'export, à partir des données du jour :
   le PDF reflète donc toujours les cotes et les gommettes en cours, et non une
   ancienne capture enregistrée dans les documents. */
function canvasHorsEcran(largeur, hauteur) {
    const c = document.createElement('canvas');
    c.width = largeur; c.height = hauteur;
    // Rattaché hors champ : les fonctions de dessin lisent la taille CSS réelle.
    c.style.cssText = `position:absolute; left:-99999px; top:0; width:${largeur}px; height:${hauteur}px;`;
    document.body.appendChild(c);
    return c;
}
// Exécute une fonction dans le contexte d'un autre lot ou niveau, puis remet tout en place.
async function avecContexte(aid, niv, fn) {
    const sAppt = curAppt, sNiv = curNivInt, sCal = cal, sGom = gomSel, sPiece = pieceSel, sMode = modePlan, sSup = calSupport;
    curAppt = aid; curNivInt = niv; gomSel = null; pieceSel = null; modePlan = 'pieces';
    try { return await fn(); }
    finally { curAppt = sAppt; curNivInt = sNiv; cal = sCal; gomSel = sGom; pieceSel = sPiece; modePlan = sMode; calSupport = sSup; }
}
async function imagePlanPieces(aid, niv, L, H) {
    return avecContexte(aid, niv, () => {
        if (!piecesCourantes().length) return null;
        const c = canvasHorsEcran(L, H);
        try { dessinerPlanPieces(c); return c.toDataURL('image/png'); }
        finally { c.remove(); }
    });
}
async function imageCalque(aid, niv, L, H, genre = 'calque') {
    const etat = (genre === 'croquis' ? db.croquis : db.calques)[`${aid}_${niv}`];
    if (!etat || !etat.media) return null;
    const src = Medias.src(etat.media); if (!src) return null;
    let img;
    try { img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }
    catch (e) { return null; }
    return avecContexte(aid, niv, () => {
        calSupport = genre;
        // Le croquis se cadre sur son contour, pas sur toute la grille de 30 m.
        let cadre = { x: 0, y: 0, w: img.width, h: img.height };
        if (genre === 'croquis' && etat.pts && etat.pts.length) {
            const pts = [...etat.pts, ...(etat.mesures || []).flatMap(m => [m.a, m.b])];
            const xs = pts.map(p => p.x), ys = pts.map(p => p.y), marge = 1.5 / ECH_CROQUIS;
            cadre = { x: Math.min(...xs) - marge, y: Math.min(...ys) - marge, w: Math.max(...xs) - Math.min(...xs) + 2 * marge, h: Math.max(...ys) - Math.min(...ys) + 2 * marge };
        }
        const zoom = Math.min(L / cadre.w, H / cadre.h);
        cal = { media: etat.media, img, echelle: etat.echelle || 0, pts: (etat.pts || []).map(p => ({ ...p })),
                mesures: (etat.mesures || []).map(m => ({ ...m })), calib: [], ref: etat.ref || null,
                gabarit: etat.gabarit ? migrerGabarit({ ...etat.gabarit }) : null,
                mode: 'apercu', zoom, ox: (L - cadre.w * zoom) / 2 - cadre.x * zoom, oy: (H - cadre.h * zoom) / 2 - cadre.y * zoom,
                pdfDoc: null, page: 1, nbPages: 1 };
        const c = canvasHorsEcran(L, H);
        try { dessinerCalque(c); return c.toDataURL('image/png'); }
        finally { c.remove(); }
    });
}
// Ouvrants repérés et cotes d'un lot et d'un niveau, pour la légende de la page.
function legendePlan(aid, niv, genre = 'calque') {
    const dansCible = o => o.aid === aid && (o.nivInt || 0) === niv;
    const lignes = [];
    db.fens.filter(dansCible).forEach(f => {
        const m = murDe(f), pc = pieceDe(f);
        lignes.push({ rep: f.nom || 'F?', genre: 'Fenêtre', desc: `${f.type || ''} ${f.type === 'Hublot' ? 'Ø' + (f.diam || '?') : (f.l || '?') + '×' + (f.h || '?')} cm`.trim(),
                      piece: pc ? (pc.nom || 'Pièce') : '—',
                      mur: m ? `${m.ori || ''} ${m.l || ''}×${m.h || ''} m` : '—', repere: !!(f.posPlan || f.posCal) });
    });
    db.portes.filter(dansCible).forEach((p, i) => {
        const m = murDe(p), pc = pieceDe(p);
        lignes.push({ rep: p.nom || 'P' + (i + 1), genre: 'Porte', desc: `${p.type || ''} ${p.l || '?'}×${p.h || '?'} m`.trim(),
                      piece: pc ? (pc.nom || 'Pièce') : '—',
                      mur: m ? `${m.ori || ''} ${m.l || ''}×${m.h || ''} m` : '—', repere: !!(p.posPlan || p.posCal) });
    });
    const etat = (genre === 'croquis' ? db.croquis : genre === 'calque' ? db.calques : {})[`${aid}_${niv}`];
    const cotes = (etat && etat.mesures ? etat.mesures : []).map(m => ({ nom: m.nom, m: +m.m }));
    const pieces = db.pieces.filter(dansCible).map(p => ({
        nom: p.nom || 'Pièce', surf: surfacePiece(p), vitree: surfaceVitreePiece(p.id),
        nb: db.fens.filter(f => String(f.pieceId) === String(p.id)).length
    }));
    return { lignes, cotes, pieces, echelle: etat ? etat.echelle : 0, ref: etat ? etat.ref : null };
}

/* --- Exports : Excel pour les tableaux, PDF pour les plans, ZIP pour les photos ---
   Chaque constructeur rend un fichier (ou rien) pour un périmètre : tous les lots
   (aid vide), « Général » ('copro') ou un lot. La livraison regroupe plusieurs
   fichiers dans un seul ZIP : un téléphone n'accepte qu'un téléchargement à la fois. */
// Noms de fichiers en ASCII : accents et signes typographiques sont mal relus
// dans les ZIP sous Windows et par certaines messageries.
const nomFichierSur = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9.-]+/g, '_').replace(/_+/g, '_').replace(/^[-_.]+|[-_.]+$/g, '').slice(0, 60);
const baseNomExport = () => nomFichierSur(nomDossier()) || 'Dossier';
const dansPerimetre = (aid, filtre) => !filtre || aid === filtre;
function ciblesPerimetre(filtre) {
    const toutes = [{ id: 'copro', nom: LIBELLE_GENERAL, niv: 1, type: 1 }, ...db.appts.map(a => ({ id: a.id, nom: a.num, niv: a.type > 1 ? a.type : 1, type: a.type || 1 }))];
    return toutes.filter(c => dansPerimetre(c.id, filtre));
}
const surfaceParoi = (cat, x) => cat === 'murs' ? (parseFloat(x.l) || 0) * (parseFloat(x.h) || 0) : (x.s ? parseFloat(x.s) || 0 : (parseFloat(x.l) || 0) * (parseFloat(x.larg) || 0));
const r2 = v => Math.round(v * 100) / 100;

async function construireExcel({ filtre = '', fens = true, surfs = true } = {}) {
    if (!await assurerLib('XLSX', 'lib/xlsx.full.min.js')) return null;
    const wb = XLSX.utils.book_new();
    const feuille = (rows, nom, largeurs) => {
        if (!rows.length) return;
        const ws = XLSX.utils.json_to_sheet(rows);
        ws['!cols'] = (largeurs || Object.keys(rows[0]).map(k => Math.max(10, k.length + 2))).map(w => ({ wch: w }));
        XLSX.utils.book_append_sheet(wb, ws, nom);
    };
    const dansF = o => dansPerimetre(o.aid, filtre);
    const niveau = o => { const a = db.appts.find(x => x.id === o.aid); return a && a.type > 1 ? libelleNiv(a.type, o.nivInt || 0) : ''; };
    const cibles = ciblesPerimetre(filtre);

    feuille([
        { 'Rubrique': 'Copropriété', 'Valeur': db.copro.nom || '' },
        { 'Rubrique': 'Référence', 'Valeur': db.copro.ref || '' },
        { 'Rubrique': 'Adresse', 'Valeur': db.copro.adresse || '' },
        { 'Rubrique': 'Périmètre', 'Valeur': filtre ? nomCible(filtre) : 'Tout le dossier' },
        { 'Rubrique': 'Exporté le', 'Valeur': new Date().toLocaleString('fr-FR') },
        { 'Rubrique': 'Application', 'Valeur': 'MyDiag v' + APP_VERSION }
    ], 'Dossier', [16, 40]);

    // Synthèse : une ligne par lot ayant au moins une donnée
    const synthese = cibles.map(c => {
        const f = db.fens.filter(x => x.aid === c.id);
        const ligne = { 'Lot': c.nom };
        if (surfs) {
            ligne['Surface habitable (m²)'] = r2(Array.from({ length: c.niv }, (_, n) => surfaceNiveauRetenue(c.id, n)).reduce((a, b) => a + b, 0));
            ligne['Pièces'] = db.pieces.filter(p => p.aid === c.id).length;
        }
        if (fens) {
            ligne['Fenêtres (qté)'] = f.reduce((s, x) => s + (parseFloat(x.nb) || 1), 0);
            ligne['Surface vitrée (m²)'] = r2(f.reduce((s, x) => s + surfaceFen(x), 0));
        }
        if (surfs) ['murs', 'plfs', 'plas'].forEach(cat => {
            ligne[{ murs: 'Murs (m²)', plfs: 'Plafonds (m²)', plas: 'Planchers (m²)' }[cat]] = r2(db[cat].filter(x => x.aid === c.id).reduce((s, x) => s + surfaceParoi(cat, x), 0));
        });
        ligne['Photos'] = db.photos.filter(p => p.aid === c.id).length;
        return ligne;
    }).filter(l => Object.entries(l).some(([k, v]) => k !== 'Lot' && v));
    if (synthese.length > 1) {
        const tot = { 'Lot': 'TOTAL' };
        Object.keys(synthese[0]).filter(k => k !== 'Lot').forEach(k => { tot[k] = r2(synthese.reduce((s, l) => s + (l[k] || 0), 0)); });
        synthese.push(tot);
    }
    feuille(synthese, 'Synthèse');

    if (fens) {
        feuille(db.fens.filter(dansF).map(f => ({
            'Lot': nomCible(f.aid), 'Niveau': niveau(f), 'Repère': f.nom || '', 'Code abrégé': genererCodeFen(f),
            'Orientation': f.ori || '', 'Type': f.type || '', 'Matériau': f.mat || '', 'Vitrage': f.vit || '', 'Lame (mm)': f.ep || '', 'Fermeture': f.fer || '',
            'Largeur (cm)': f.l || '', 'Hauteur (cm)': f.h || '', 'Diamètre (cm)': f.diam || '', 'Quantité': parseFloat(f.nb) || 1, 'Motifs': parseFloat(f.motifs) || 1,
            'Surface unitaire (m²)': r2(surfaceFen(f) / (parseFloat(f.nb) || 1)), 'Surface totale (m²)': r2(surfaceFen(f)),
            'Pièce': pieceDe(f) ? (pieceDe(f).nom || '') : '', 'Mur': murDe(f) ? libelleMur(murDe(f)) : ''
        })), 'Fenêtres');
    }
    if (surfs) {
        const hab = [];
        cibles.forEach(c => {
            for (let n = 0; n < c.niv; n++) {
                const sources = sourcesSurface(c.id, n); const ret = surfaceNiveauRetenue(c.id, n);
                if (!ret && !sources.length) continue;
                const src = id => { const s = sources.find(x => x.id === id); return s ? r2(s.v) : ''; };
                hab.push({ 'Lot': c.nom, 'Niveau': c.niv > 1 ? libelleNiv(c.type, n) : '', 'Surface retenue (m²)': r2(ret), 'Pièces mesurées (m²)': src('pieces'), 'Contour du calque (m²)': src('calque'), 'Contour du croquis (m²)': src('croquis') });
            }
        });
        feuille(hab, 'Surfaces habitables');
        feuille(db.pieces.filter(dansF).map(p => ({ 'Lot': nomCible(p.aid), 'Niveau': niveau(p), 'Pièce': p.nom || '', 'Longueur (m)': parseFloat(p.l) || '', 'Largeur (m)': parseFloat(p.larg) || '', 'Surface (m²)': r2(surfacePiece(p)) })), 'Pièces');
        feuille(db.murs.filter(dansF).map(m => ({ 'Lot': nomCible(m.aid), 'Niveau': niveau(m), 'Orientation': m.ori || '', 'Donne sur': m.donne || '', 'Matériau': m.mat || '', 'Longueur (m)': parseFloat(m.l) || '', 'Hauteur (m)': parseFloat(m.h) || '', 'Surface (m²)': r2(surfaceParoi('murs', m)), 'Épaisseur (cm)': m.ep || '', 'Isolation': m.iso && m.iso !== 'Non' ? `${m.iso}${m.isoEp ? ' ' + m.isoEp + ' cm' : ''}` : '' })), 'Murs');
        feuille(db.plfs.filter(dansF).map(p => ({ 'Lot': nomCible(p.aid), 'Niveau': niveau(p), 'Type': p.type || '', 'Donne sur': p.donne || '', 'Longueur (m)': parseFloat(p.l) || '', 'Largeur (m)': parseFloat(p.larg) || '', 'Surface (m²)': r2(surfaceParoi('plfs', p)), 'Isolation': p.iso && p.iso !== 'Non' ? `${p.iso}${p.isoEp ? ' ' + p.isoEp + ' cm' : ''}` : '' })), 'Plafonds');
        feuille(db.plas.filter(dansF).map(p => ({ 'Lot': nomCible(p.aid), 'Niveau': niveau(p), 'Type': p.type || '', 'Donne sur': p.donne || '', 'Longueur (m)': parseFloat(p.l) || '', 'Largeur (m)': parseFloat(p.larg) || '', 'Surface (m²)': r2(surfaceParoi('plas', p)), 'Isolation': p.iso && p.iso !== 'Non' ? `${p.iso}${p.isoEp ? ' ' + p.isoEp + ' cm' : ''}` : '' })), 'Planchers');
        const cotes = [];
        [['calques', 'Calque'], ['croquis', 'Croquis']].forEach(([cle, lib]) => Object.entries(db[cle]).forEach(([k, etat]) => {
            const [aid, niv] = k.split('_'); if (!dansPerimetre(aid, filtre)) return;
            (etat.mesures || []).forEach(m => cotes.push({ 'Lot': nomCible(aid), 'Niveau': niv, 'Plan': lib, 'Cote': m.nom || '', 'Longueur (m)': r2(+m.m) }));
        }));
        feuille(cotes, 'Cotes relevées');
    }
    if (!wb.SheetNames.length) return null;
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

async function construirePdfPlans({ filtre = '' } = {}) {
    const supports = [];
    ciblesPerimetre(filtre).forEach(c => {
        const libelle = c.id === 'copro' ? LIBELLE_GENERAL : c.nom;
        for (let n = 0; n < c.niv; n++) {
            const nivLbl = c.niv > 1 ? ` · ${libelleNiv(c.type, n).toLowerCase()}` : '';
            if (db.pieces.some(p => p.aid === c.id && (p.nivInt || 0) === n)) supports.push({ aid: c.id, niv: n, titre: libelle + nivLbl, type: 'Plan par pièces assemblées', genre: 'pieces' });
            if (db.calques[`${c.id}_${n}`]) supports.push({ aid: c.id, niv: n, titre: libelle + nivLbl, type: 'Plan décalqué', genre: 'calque' });
            if (db.croquis[`${c.id}_${n}`]) supports.push({ aid: c.id, niv: n, titre: libelle + nivLbl, type: 'Croquis libre', genre: 'croquis' });
        }
    });
    if (!supports.length) return null;
    if (!await assurerLib('jspdf', 'lib/jspdf.umd.min.js')) return null;
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const LARGEUR = 210, MARGE = 14, UTILE = LARGEUR - MARGE * 2;
    const gris = () => pdf.setTextColor(100, 116, 139);
    const noir = () => pdf.setTextColor(15, 23, 42);

    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(22); noir();
    pdf.text('Dossier de plans', MARGE, 40);
    pdf.setFontSize(13); gris();
    pdf.text(db.copro.nom || (filtre ? nomCible(filtre) : 'Relevé terrain'), MARGE, 50);
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(11);
    let y = 60;
    const ligneInfo = (etiquette, valeur) => { if (!valeur) return; gris(); pdf.text(etiquette, MARGE, y); noir(); pdf.text(String(valeur), MARGE + 45, y); y += 7; };
    ligneInfo('Référence', db.copro.ref);
    // cp et ville : champs séparés des dossiers v9, encore relus
    ligneInfo('Adresse', [db.copro.adresse, [db.copro.cp, db.copro.ville].filter(Boolean).join(' ')].filter(Boolean).join(', '));
    ligneInfo('Périmètre', filtre ? nomCible(filtre) : (db.appts.length ? `${db.appts.length} lot(s)` : ''));
    ligneInfo('Plans', supports.length);
    ligneInfo('Édité le', new Date().toLocaleDateString('fr-FR'));
    gris(); pdf.setFontSize(9);
    pdf.text('Plans redessinés à la date d’édition : cotes et repères reflètent le relevé en cours.', MARGE, 285);

    for (const sup of supports) {
        pdf.addPage();
        const img = sup.genre === 'pieces' ? await imagePlanPieces(sup.aid, sup.niv, 1240, 900) : await imageCalque(sup.aid, sup.niv, 1240, 900, sup.genre);
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(15); noir();
        pdf.text(sup.titre, MARGE, 20);
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10); gris();
        pdf.text(sup.type, MARGE, 26);
        let yy = 32;
        if (img) {
            const hImg = UTILE * 900 / 1240;
            pdf.addImage(img, 'PNG', MARGE, yy, UTILE, hImg);
            pdf.setDrawColor(203, 213, 225); pdf.rect(MARGE, yy, UTILE, hImg);
            yy += hImg + 8;
        } else { gris(); pdf.text('Plan indisponible.', MARGE, yy); yy += 8; }

        const leg = legendePlan(sup.aid, sup.niv, sup.genre);
        if (sup.genre !== 'pieces') {
            const s = surfaceContour(sup.genre === 'croquis' ? db.croquis[`${sup.aid}_${sup.niv}`] : db.calques[`${sup.aid}_${sup.niv}`]);
            if (s) { noir(); pdf.setFontSize(10); pdf.text(`Surface du contour : ${s.toFixed(2)} m²`, MARGE, yy); yy += 6; }
        }
        if (leg.echelle && sup.genre === 'calque') {
            gris(); pdf.setFontSize(9);
            const orig = leg.ref ? (leg.ref.piece ? `calée sur ${leg.ref.libelle}` : `d’après ${leg.ref.metres} m relevés${leg.ref.libelle ? ' sur ' + leg.ref.libelle : ''}`) : 'calibrage enregistré';
            pdf.text(`Échelle : ${orig}`, MARGE, yy); yy += 6;
        }
        if (sup.genre === 'croquis') { gris(); pdf.setFontSize(9); pdf.text('Croquis sur grille : 1 carreau = 1 m.', MARGE, yy); yy += 6; }
        // Les ouvrants sont repérés sur les pièces et le calque ; le croquis n'en porte pas.
        // Les portes ne se saisissent plus, mais celles des dossiers v9 restent listées.
        if (leg.lignes.length && sup.genre !== 'croquis') {
            pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); noir();
            pdf.text(leg.lignes.some(l => l.genre === 'Porte') ? 'Ouvrants' : 'Fenêtres', MARGE, yy); yy += 5;
            pdf.setFontSize(8); gris();
            pdf.text('Repère', MARGE, yy); pdf.text('Type', MARGE + 16, yy); pdf.text('Dimensions', MARGE + 36, yy);
            pdf.text('Mur', MARGE + 84, yy); pdf.text('Pièce', MARGE + 132, yy); pdf.text('Repéré', MARGE + 162, yy); yy += 4;
            pdf.setDrawColor(226, 232, 240); pdf.line(MARGE, yy - 2, LARGEUR - MARGE, yy - 2);
            pdf.setFont('helvetica', 'normal'); noir();
            leg.lignes.forEach(l => {
                if (yy > 280) { pdf.addPage(); yy = 20; }
                pdf.text(String(l.rep), MARGE, yy);
                pdf.text(l.genre, MARGE + 16, yy);
                pdf.text(pdf.splitTextToSize(l.desc, 46)[0] || '', MARGE + 36, yy);
                pdf.text(pdf.splitTextToSize(l.mur, 46)[0] || '', MARGE + 84, yy);
                pdf.text(pdf.splitTextToSize(l.piece, 28)[0] || '', MARGE + 132, yy);
                pdf.text(l.repere ? 'oui' : '—', MARGE + 162, yy);
                yy += 5;
            });
            yy += 4;
        }
        if (leg.pieces.length && sup.genre === 'pieces') {
            if (yy > 260) { pdf.addPage(); yy = 20; }
            pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); noir();
            pdf.text('Pièces relevées', MARGE, yy); yy += 5;
            pdf.setFontSize(8); gris();
            pdf.text('Pièce', MARGE, yy); pdf.text('Surface au sol', MARGE + 60, yy); pdf.text('Surface vitrée', MARGE + 110, yy); pdf.text('Fenêtres', MARGE + 162, yy); yy += 4;
            pdf.setDrawColor(226, 232, 240); pdf.line(MARGE, yy - 2, LARGEUR - MARGE, yy - 2);
            pdf.setFont('helvetica', 'normal'); noir();
            leg.pieces.forEach(p => {
                if (yy > 280) { pdf.addPage(); yy = 20; }
                pdf.text(pdf.splitTextToSize(p.nom, 55)[0] || '', MARGE, yy);
                pdf.text(p.surf.toFixed(2) + ' m²', MARGE + 60, yy);
                pdf.text(p.vitree > 0 ? p.vitree.toFixed(2) + ' m²' : '—', MARGE + 110, yy);
                pdf.text(String(p.nb), MARGE + 162, yy);
                yy += 5;
            });
            yy += 4;
        }
        if (leg.cotes.length) {
            if (yy > 265) { pdf.addPage(); yy = 20; }
            pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); noir();
            pdf.text('Cotes relevées', MARGE, yy); yy += 5;
            pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8);
            leg.cotes.forEach(c => {
                if (yy > 280) { pdf.addPage(); yy = 20; }
                noir(); pdf.text(String(c.nom), MARGE, yy);
                pdf.text(c.m.toFixed(2) + ' m', MARGE + 100, yy);
                yy += 5;
            });
        }
    }
    const total = pdf.getNumberOfPages();
    for (let i = 1; i <= total; i++) {
        pdf.setPage(i); pdf.setFontSize(8); gris();
        pdf.text(`${db.copro.ref || db.copro.nom || 'MyDiag'} — page ${i} / ${total}`, LARGEUR - MARGE, 290, { align: 'right' });
    }
    return pdf.output('blob');
}

// Consignes jointes au ZIP des photos, à donner telles quelles à une IA au bureau.
function consignesIA(filtre) {
    const dossier = [db.copro.nom, db.copro.ref ? 'réf. ' + db.copro.ref : ''].filter(Boolean).join(' — ') || 'dossier sans nom';
    return `ANALYSE DES ÉQUIPEMENTS PHOTOGRAPHIÉS
Dossier : ${dossier}${filtre ? '\nPérimètre : ' + nomCible(filtre) : ''}
Exporté le ${new Date().toLocaleString('fr-FR')} depuis MyDiag v${APP_VERSION}

Organisation du dossier
- Un dossier par lot, puis un dossier par appareil (ex. « Chaudiere_1 »).
- Dans chaque appareil : les vues d'ensemble et, si prises, les plaques signalétiques.
- Le fichier index.csv liste chaque photo avec son lot, son appareil, sa vue et la note du technicien.

Ce qui est demandé
Pour chaque appareil, à partir de ses photos uniquement, indiquer :
- le type d'appareil et l'énergie ;
- la marque et le modèle ;
- l'année ou la période de fabrication ;
- la puissance nominale (kW) ;
- la production d'eau chaude sanitaire et, pour un ballon, son volume ;
- la technologie (condensation, basse température, standard, thermodynamique…).

Pour chaque information, préciser son niveau de certitude :
- CERTAIN : lu sur la plaque ou sur l'appareil ;
- PROBABLE : déduit d'indices (design, gamme, logo, code de série) — dire lesquels ;
- INDÉTERMINÉ : pas assez d'éléments. Ne rien inventer.

Rendre un tableau : Lot | Appareil | Type | Énergie | Marque | Modèle | Année | Puissance (kW) | ECS | Technologie | Certitude | Remarques.
`;
}
function ajouterPhotosAuZip(zip, filtre, racine = '') {
    const photos = db.photos.filter(p => dansPerimetre(p.aid, filtre));
    if (!photos.length) return 0;
    const lignes = [['Lot', 'Appareil', 'Vue', 'Fichier', 'Note', 'Date'].join(';')];
    const compteurs = {};
    photos.forEach(p => {
        const data = Medias.get(p.media); if (!data || !data.includes('base64,')) return;
        const t = typeEquip(p.type);
        const lot = nomFichierSur(nomCible(p.aid)) || 'Lot';
        const appareil = nomFichierSur(`${t.lbl}_${p.n || 1}`);
        const cle = `${lot}/${appareil}/${p.vue}`; compteurs[cle] = (compteurs[cle] || 0) + 1;
        const fichier = `${lot}/${appareil}/${p.vue === 'plaque' ? 'plaque' : 'vue'}_${compteurs[cle]}.jpg`;
        zip.file(racine + fichier, data.split(',')[1], { base64: true });
        const champ = v => `"${String(v || '').replace(/"/g, '""')}"`;
        lignes.push([nomCible(p.aid), `${t.lbl} ${p.n || 1}`, VUES_PHOTO[p.vue] || p.vue, fichier, p.note, (p.date || '').slice(0, 16).replace('T', ' ')].map(champ).join(';'));
    });
    zip.file(racine + 'index.csv', '﻿' + lignes.join('\r\n'));
    zip.file(racine + 'CONSIGNES_IA.txt', consignesIA(filtre));
    return photos.length;
}
// Un fichier : téléchargé tel quel. Plusieurs : réunis dans un ZIP.
async function livrer(fichiers, nomZip) {
    fichiers = fichiers.filter(f => f && f.blob);
    if (!fichiers.length) return false;
    if (fichiers.length === 1 && !fichiers[0].dossier) return Plateforme.enregistrerFichier(fichiers[0].blob, fichiers[0].nom);
    if (!await assurerLib('JSZip', 'lib/jszip.min.js')) return false;
    const zip = new JSZip();
    for (const f of fichiers) { if (f.dossier) f.remplir(zip); else zip.file(f.nom, f.blob); }
    return Plateforme.enregistrerFichier(await zip.generateAsync({ type: 'blob' }), nomZip);
}
async function exporter({ filtre = '', fens = true, surfs = true, plans = true, photos = true, total = false }) {
    const base = baseNomExport() + (filtre ? '_' + (nomFichierSur(nomCible(filtre)) || 'Lot') : '');
    const date = horodatage();
    const fichiers = [];
    toast('Préparation de l’export…', { duree: 2500 });
    try {
        if (fens || surfs) { const b = await construireExcel({ filtre, fens, surfs }); if (b) fichiers.push({ blob: b, nom: `${base}_Tableaux_${date}.xlsx` }); }
        if (plans) { const b = await construirePdfPlans({ filtre }); if (b) fichiers.push({ blob: b, nom: `${base}_Plans_${date}.pdf` }); }
        if (photos && db.photos.some(p => dansPerimetre(p.aid, filtre))) {
            fichiers.push({ blob: true, dossier: true, remplir: zip => ajouterPhotosAuZip(zip, filtre, 'Photos/') });
        }
    } catch (e) {
        console.error('Export impossible', e);
        toast('⚠️ Export interrompu : ' + (e.message || e), { duree: 6000 }); return;
    }
    if (!fichiers.length) { toast('Rien à exporter pour cette sélection'); return; }
    const ok = await livrer(fichiers, `${base}_${total ? 'Export_complet' : 'Export'}_${date}.zip`);
    if (ok) toast(fichiers.length > 1 || fichiers[0].dossier ? `Export prêt : ${fichiers.length} élément(s) réunis dans un ZIP ✓` : 'Export enregistré ✓');
}
function exportTotal() { return exporter({ total: true }); }
function exportDetaille() {
    const v = id => { const el = $(id); return !!(el && el.checked); };
    return exporter({ filtre: ($('exp-lot') && $('exp-lot').value) || '', fens: v('exp-fens'), surfs: v('exp-surfs'), plans: v('exp-plans'), photos: v('exp-photos') });
}
// Compatibilité avec les tests et habitudes v9 : exports unitaires du dossier complet.
async function exportExcel() { const b = await construireExcel({}); if (b && await Plateforme.enregistrerFichier(b, `${baseNomExport()}_Tableaux_${horodatage()}.xlsx`)) toast('Fichier Excel enregistré ✓'); }
async function exportPdfPlans() { const b = await construirePdfPlans({}); if (!b) { toast('Aucun plan à exporter : saisissez des pièces, un calque ou un croquis'); return; } if (await Plateforme.enregistrerFichier(b, `${baseNomExport()}_Plans_${horodatage()}.pdf`)) toast('Dossier de plans PDF enregistré ✓'); }
async function exportZip() { if (!db.photos.length) { toast('Aucune photo à exporter.'); return; } return exporter({ fens: false, surfs: false, plans: false, photos: true }); }
function renderExport() {
    const sel = $('exp-lot');
    if (sel) { const v = sel.value; sel.innerHTML = '<option value="">Tous les lots</option>' + optionsCibles(); sel.value = [...sel.options].some(o => o.value === v) ? v : ''; }
    const res = $('exp-resume');
    if (res) {
        const nF = db.fens.reduce((s, f) => s + (parseFloat(f.nb) || 1), 0);
        res.innerHTML = [`🪟 ${nF} fenêtre(s)`, `📐 ${nbPlans()} plan(s)`, `📷 ${db.photos.length} photo(s)`, db.appts.length ? `🚪 ${db.appts.length} lot(s)` : '📋 sans lot'].map(x => `<span>${x}</span>`).join('');
    }
}

/* ==========================================================================
   13. DÉMARRAGE — service worker, statut hors ligne, initialisation
   ========================================================================== */
async function majStatutHorsLigne() {
    const el = $('statut-horsligne'); if (!el) return;
    let stockage = '';
    try { if (navigator.storage && navigator.storage.estimate) { const est = await navigator.storage.estimate(); stockage = `<div>💾 Stockage utilisé : <b>${(est.usage / 1048576).toFixed(0)} Mo</b> / ~${(est.quota / 1048576).toFixed(0)} Mo</div>`; } } catch (e) { /* ignoré */ }
    el.innerHTML = `<div>${navigator.onLine ? '🟢 En ligne' : '✈️ Hors ligne'}</div>
        <div>${swReady ? '✅ Mode hors ligne prêt' : '⏳ Cache en préparation (ouvrez l\'app une fois avec Internet)'}</div>
        <div>📦 Version cache : <b>${CACHE_VERSION}</b> · App v${APP_VERSION}</div>${stockage}`;
}
window.addEventListener('online', majStatutHorsLigne); window.addEventListener('offline', majStatutHorsLigne);
function enregistrerServiceWorker() {
    if (!('serviceWorker' in navigator)) { majStatutHorsLigne(); return; }
    // Le bandeau « Nouvelle version disponible » ne s'affiche que si le service worker
    // actif porte une version différente de celle de la page (poignée de main par message).
    // Une simple ré-activation du même worker (iOS relance, re-enregistrement) ne l'affiche pas,
    // et il disparaît de lui-même dès que la page et le worker sont à la même version.
    const versionDuWorker = w => new Promise(res => {
        if (!w) return res(null);
        const ch = new MessageChannel(); const t = setTimeout(() => res(null), 1500);
        ch.port1.onmessage = ev => { clearTimeout(t); res((ev.data && ev.data.cache) || null); };
        try { w.postMessage({ type: 'VERSION?' }, [ch.port2]); } catch (err) { clearTimeout(t); res(null); }
    });
    const verifier = async w => {
        const v = await versionDuWorker(w); const b = $('maj-banner');
        if (!b || !v) return; // worker muet (ancienne version) : ne rien affirmer
        b.hidden = (v === CACHE_VERSION);
    };
    navigator.serviceWorker.register('sw.js')
        .then(reg => {
            swReady = true; majStatutHorsLigne(); if (!reg) return;
            if (reg.active) verifier(reg.active);
            const surveiller = w => { if (w) w.addEventListener('statechange', () => { if (w.state === 'activated') verifier(w); }); };
            surveiller(reg.installing); surveiller(reg.waiting);
            reg.addEventListener('updatefound', () => surveiller(reg.installing));
            if (reg.update) reg.update().catch(() => {});
        })
        .catch(err => { console.error('Service worker indisponible', err); majStatutHorsLigne(); });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (navigator.serviceWorker.controller) verifier(navigator.serviceWorker.controller); });
}

async function init() {
    Medias.init();
    let data = null, migration = false;
    try { data = await localforage.getItem(CLE_DB); } catch (e) { console.error('Base illisible', e); }
    if (!data) { try { const ancien = await localforage.getItem(CLE_DB_ANCIENNE); if (ancien) { data = ancien; migration = true; } } catch (e) { /* ignoré */ } }
    await Medias.charger();
    if (data) db = data; normaliserDb();
    const nbMigres = migrerVersADN();
    if (migration || Medias.contientInline()) {
        await Medias.externaliser(); await localforage.setItem(CLE_DB, db);
        if (migration) { try { await localforage.removeItem(CLE_DB_ANCIENNE); } catch (e) { /* ignoré */ } }
    }
    $('hd-version').textContent = 'v' + APP_VERSION; const av = $('aide-version'); if (av) av.textContent = APP_VERSION;
    construireNavigation(); brancherUploader(); brancherPlanPieces(); brancherCalque(); brancherPhotos(); peuplerSelects(); chargerFormulaireCopro();
    renderLots(); renderBibliFens(); updateDashboard();
    if (nbMigres) sauvegarderLocal();
    const vueInitiale = location.hash.replace('#', '');
    history.replaceState({ vue: ZONE_PAR_VUE[vueInitiale] ? vueInitiale : 'accueil' }, '', location.pathname + location.search + (ZONE_PAR_VUE[vueInitiale] ? '#' + vueInitiale : ''));
    goTab(ZONE_PAR_VUE[vueInitiale] ? vueInitiale : 'accueil', { historique: false });
    enregistrerServiceWorker();
}
document.addEventListener('DOMContentLoaded', () => { init().catch(err => { console.error('Initialisation impossible', err); toast('⚠️ Erreur au démarrage : ' + err.message, { duree: 8000 }); }); });
