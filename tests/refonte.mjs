/* Scénario de bout en bout de la refonte v10 (Playwright + Chromium).
   Prérequis : npm i -D playwright && npx playwright install chromium
   Lancement : python3 -m http.server 8765  (à la racine du dépôt)
              node tests/refonte.mjs
   Couvre : navigation en 6 zones, saisie sans lot, lots facultatifs, fenêtres,
   pièces et surface retenue, croquis libre par segments cotés, photos classées,
   export total (ZIP) et détaillé, persistance des médias (calque, croquis, photos),
   annulation d'une suppression de photo, sauvegarde/restauration, dossier v9. */
import { chromium } from 'playwright';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const SP = fs.mkdtempSync(path.join(os.tmpdir(), 'mydiag-v10-'));
const URL = process.env.MYDIAG_URL || 'http://127.0.0.1:8765/index.html';
const erreurs = []; let ok = 0, ko = 0;
const check = (c, m) => { c ? ok++ : ko++; console.log(c ? '  ✓' : '  ✗', m); };
const liste = f => execSync(`unzip -Z1 "${f}"`).toString().trim().split('\n');

// Photo de test : un vrai JPEG produit par le navigateur plus bas.
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true, serviceWorkers: 'block' });
const page = await ctx.newPage();
page.on('console', m => { if (m.type() === 'error') erreurs.push('console: ' + m.text()); });
page.on('pageerror', e => erreurs.push('pageerror: ' + e.message));
const dlg = {
    texte: async (id, val) => { await page.waitForSelector('#dlg[open]'); await page.fill(`#dlg-c-${id}`, val); await page.click('#dlg .dlg-ok'); await page.waitForTimeout(80); },
    choix: async val => { await page.waitForSelector('#dlg[open] #dlg-choix'); await page.selectOption('#dlg-choix', val); await page.click('#dlg .dlg-ok'); await page.waitForTimeout(80); },
    nombre: async val => { await page.waitForSelector('#dlg[open] #dlg-saisie'); await page.fill('#dlg-saisie', String(val)); await page.click('#dlg .dlg-ok'); await page.waitForTimeout(80); },
    ok: async () => { await page.waitForSelector('#dlg[open]'); await page.click('#dlg .dlg-ok'); await page.waitForTimeout(80); }
};
const telecharger = async action => { const [d] = await Promise.all([page.waitForEvent('download'), action()]); const f = path.join(SP, d.suggestedFilename()); await d.saveAs(f); return f; };

console.log('1. Navigation');
await page.goto(URL);
await page.waitForFunction(() => document.querySelectorAll('.nav-zone').length === 6);
check(await page.locator('.nav-zone.on').innerText() === '📁\nDossier', 'zone Dossier active au démarrage');
check((await page.locator('.nav-zone').allInnerTexts()).map(t => t.split('\n')[1]).join(',') === 'Dossier,Fenêtres,Surfaces,Plans,Photos,Export', 'six zones dans l’ordre');
await page.click('.nav-zone[data-zone="plans"]');
check((await page.locator('.nav-vue').allInnerTexts()).join('|') === '🧩 Pièces|📄 Calque|✏️ Croquis libre', 'Plans : trois méthodes');
await page.click('.nav-zone[data-zone="surfaces"]');
check(await page.locator('#vw-surfhab').isVisible(), 'Surfaces ouvre la vue Habitable');
for (const id of ['copro-batiments', 'vmc-type', 'col-chauf-energie', 'po-type', 'bur-target']) check(await page.locator('#' + id).count() === 0, `écran retiré : ${id}`);

console.log('2. Fenêtre sans lot ni nom de copro');
await page.click('.nav-zone[data-zone="fenetres"]');
check(await page.locator('#fen-target option:checked').innerText() === '📋 Général (sans lot)', 'cible par défaut : Général');
await page.fill('#f-l', '120'); await page.fill('#f-h', '135');
await page.click('#ab-save');
check(await page.evaluate(() => db.fens.length === 1 && db.fens[0].aid === 'copro'), 'fenêtre enregistrée dans Général');

console.log('3. Lot facultatif, nom libre');
await page.click('.nav-zone[data-zone="dossier"]');
await page.click('text=+ Ajouter un lot');
await dlg.texte('nom', 'E01 – 2e gauche');
const lot = await page.evaluate(() => db.appts[0]);
check(lot && lot.num === 'E01 – 2e gauche', 'lot créé avec un nom libre');
check(await page.evaluate(id => curAppt === id, lot.id), 'le nouveau lot devient la cible de saisie');
await page.fill('#copro-nom', 'Les Lilas');
await page.waitForTimeout(700);
check(await page.locator('#acc-titre').innerText() === 'Les Lilas', 'titre du dossier mis à jour');

console.log('4. Fenêtres dans le lot');
await page.click('.nav-zone[data-zone="fenetres"]');
check(await page.locator('#fen-target').inputValue() === lot.id, 'le lot est présélectionné');
await page.fill('#f-l', '100'); await page.fill('#f-h', '215'); await page.fill('#f-nb', '2');
await page.click('#ab-save');
check(await page.evaluate(id => db.fens.filter(f => f.aid === id).length === 1, lot.id), 'fenêtre enregistrée dans le lot');
await page.click('.nav-vue[data-vue="recapfen"]');
check((await page.locator('.recap-groupe-hd').allInnerTexts()).some(t => t.includes('Général')) && (await page.locator('.recap-groupe-hd').allInnerTexts()).some(t => t.includes('E01')), 'récapitulatif groupé : Général et lot');

console.log('5. Pièces puis surface retenue');
await page.click('.nav-zone[data-zone="plans"]'); await page.click('.nav-vue[data-vue="pieces"]');
await page.selectOption('#pie-target', lot.id);
await page.fill('#pie-nom', 'Séjour'); await page.fill('#pie-l', '5'); await page.fill('#pie-larg', '4'); await page.press('#pie-larg', 'Enter');
await page.fill('#pie-nom', 'Chambre'); await page.fill('#pie-l', '3'); await page.fill('#pie-larg', '3.5'); await page.press('#pie-larg', 'Enter');
check(await page.evaluate(() => db.pieces.length === 2), 'deux pièces saisies');
await page.click('.nav-zone[data-zone="surfaces"]');
const source = page.locator('.sh-source', { hasText: 'Pièces mesurées' });
check((await source.innerText()).includes('30.50 m²'), 'source « pièces » : 30,50 m²');
await source.locator('button').click();
check(await page.evaluate(id => db.appts.find(a => a.id === id).surf === '30.50', lot.id), 'surface retenue pour le lot');
check((await page.locator('#sh-total').innerText()).includes('30.50'), 'total retenu affiché');
await page.click('.sh-carte:has-text("E01") [data-act="saisirSurface"]');
await dlg.nombre('31.2');
check(await page.evaluate(id => db.appts.find(a => a.id === id).surf === '31.20', lot.id), 'saisie directe de la surface');

console.log('6. Calcul sous combles appliqué au lot');
await page.selectOption('#sh-target', lot.id);
await page.fill('#calc-L', '8'); await page.fill('#calc-l', '6'); await page.fill('#calc-h', '1'); await page.fill('#calc-H', '3'); await page.fill('#calc-proj', '2');
await page.click('#calc-res button:has-text("Appliquer")');
const hab = await page.evaluate(id => db.appts.find(a => a.id === id).surf, lot.id);
check(Math.abs(parseFloat(hab) - 35.2) < 0.01, `surface habitable sous combles retenue (${hab} m²)`);

console.log('7. Croquis libre par segments cotés');
await page.click('.nav-zone[data-zone="plans"]'); await page.click('.nav-vue[data-vue="croquis"]');
await page.selectOption('#cal-target', lot.id);
check(await page.locator('#cal-titre').innerText() === 'Croquis libre sur grille', 'écran en mode croquis');
check(await page.locator('button:has-text("Calibrer")').first().isHidden(), 'pas de calibrage en croquis');
await page.click('text=Commencer le croquis');
await page.waitForFunction(() => cal.img && cal.echelle === 0.02);
for (const [d, m] of [['d', 6], ['b', 4], ['g', 6], ['h', 4]]) { await page.click('button:has-text("Segment coté")'); await dlg.choix(d); await dlg.nombre(m); }
const cro = await page.evaluate(() => ({ n: cal.pts.length, s: surfaceCalque() }));
check(cro.n === 4 && Math.abs(cro.s - 24) < 0.01, `contour refermé de 4 points, 24 m² (${cro.n} pts, ${cro.s.toFixed(2)} m²)`);
check(await page.evaluate(id => !!db.croquis[`${id}_0`] && !db.calques[`${id}_0`], lot.id), 'croquis rangé à part des calques');
await page.click('.nav-vue[data-vue="calque"]');
check(await page.locator('#cal-titre').innerText() === 'Décalquer un plan existant' && await page.locator('#cal-vide').isVisible(), 'le calque du même lot reste vide');
await page.setInputFiles('#calque-uploader', path.join(ICI, 'fixtures/plan-test.pdf'));
await page.waitForFunction(() => !!cal.img, null, { timeout: 15000 });
check(await page.evaluate(id => !!db.calques[`${id}_0`] && !!db.croquis[`${id}_0`], lot.id), 'calque et croquis coexistent pour le lot');
await page.click('.nav-zone[data-zone="surfaces"]');
check((await page.locator('.sh-source', { hasText: 'croquis' }).innerText()).includes('24.00 m²'), 'surface du croquis proposée comme source');

console.log('8. Photos classées par lot et appareil');
const jpeg = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 64; c.height = 48; const g = c.getContext('2d'); g.fillStyle = '#c00'; g.fillRect(0, 0, 64, 48); return c.toDataURL('image/jpeg', 0.9).split(',')[1]; });
fs.writeFileSync(path.join(SP, 'plaque.jpg'), Buffer.from(jpeg, 'base64'));
await page.click('.nav-zone[data-zone="photos"]');
await page.selectOption('#ph-target', lot.id);
await page.setInputFiles('#photo-uploader', path.join(SP, 'plaque.jpg'));
await page.waitForFunction(() => db.photos.length === 1);
await page.click('[data-act="phVue"][data-v="plaque"]');
await page.fill('#ph-note', 'chaudière murale cuisine');
await page.setInputFiles('#photo-uploader', path.join(SP, 'plaque.jpg'));
await page.waitForFunction(() => db.photos.length === 2);
await page.click('[data-act="phNum"][data-d="1"]');
await page.setInputFiles('#photo-galerie', [path.join(SP, 'plaque.jpg'), path.join(SP, 'plaque.jpg')]);
await page.waitForFunction(() => db.photos.length === 4);
await page.click('[data-act="phType"][data-id="chauffe-eau"]');
await page.selectOption('#ph-target', 'copro');
await page.setInputFiles('#photo-uploader', path.join(SP, 'plaque.jpg'));
await page.waitForFunction(() => db.photos.length === 5);
const ph = await page.evaluate(() => db.photos.map(p => `${p.aid === 'copro' ? 'G' : 'L'}:${p.type}:${p.n}:${p.vue}`));
check(ph.join(' ') === 'L:chaudiere:1:ensemble L:chaudiere:1:plaque L:chaudiere:2:ensemble L:chaudiere:2:ensemble G:chauffe-eau:1:ensemble', 'lot, appareil, numéro et vue enregistrés : ' + ph.join(' '));
check(await page.locator('.ph-equip-bloc').count() === 3, 'trois appareils affichés');

console.log('9. Suppression de photo annulée : l’image survit au nettoyage');
const mediaSupp = await page.evaluate(() => db.photos[0].media);
await page.locator('.ph-supp').first().click();
await page.waitForTimeout(700);
await page.evaluate(async () => { const v = Date.now; Date.now = () => v() + 60000; await Medias.nettoyer(); Date.now = v; });
await page.click('#sys-toast .toast-btn');
await page.waitForTimeout(700);
await page.evaluate(async () => { const v = Date.now; Date.now = () => v() + 200000; await Medias.nettoyer(); Date.now = v; });
check(await page.evaluate(m => db.photos.some(p => p.media === m) && Medias.cache.has(m), mediaSupp), 'photo restaurée avec son image');

console.log('10. Médias protégés : calque, croquis et photos après nettoyage et rechargement');
await page.evaluate(async () => { const v = Date.now; Date.now = () => v() + 300000; await Medias.nettoyer(); await Medias.nettoyer(); Date.now = v; await sauvegarderMaintenant(); });
await page.reload(); await page.waitForFunction(() => document.querySelectorAll('.nav-zone').length === 6);
const medias = await page.evaluate(id => ({ calque: Medias.cache.has(db.calques[`${id}_0`].media), croquis: Medias.cache.has(db.croquis[`${id}_0`].media), photos: db.photos.every(p => Medias.cache.has(p.media)) }), lot.id);
check(medias.calque, 'image du calque conservée (corrige la perte de la v9)');
check(medias.croquis && medias.photos, 'grille du croquis et photos conservées');

console.log('11. Export total : un seul ZIP');
await page.click('.nav-zone[data-zone="export"]');
check((await page.locator('#exp-resume').innerText()).includes('5 photo(s)'), 'résumé de l’export');
const zipTotal = await telecharger(() => page.click('text=Tout exporter'));
const contenu = liste(zipTotal);
check(/^Les_Lilas_Export_complet_\d{8}\.zip$/.test(path.basename(zipTotal)), 'nom du ZIP : ' + path.basename(zipTotal));
check(contenu.some(f => /_Tableaux_\d{8}\.xlsx$/.test(f)) && contenu.some(f => /_Plans_\d{8}\.pdf$/.test(f)), 'Excel et PDF dans le ZIP');
check(contenu.includes('Photos/E01_2e_gauche/Chaudiere_1/vue_1.jpg') && contenu.includes('Photos/E01_2e_gauche/Chaudiere_1/plaque_1.jpg'), 'photos rangées par lot et appareil');
check(contenu.includes('Photos/General_sans_lot/Chauffe-eau_1/vue_1.jpg'), 'photos de Général rangées à part');
check(contenu.includes('Photos/index.csv') && contenu.includes('Photos/CONSIGNES_IA.txt'), 'index et consignes IA présents');
execSync(`cd "${SP}" && rm -rf x && mkdir x && cd x && unzip -q "${zipTotal}"`);
const consignes = fs.readFileSync(path.join(SP, 'x/Photos/CONSIGNES_IA.txt'), 'utf8');
check(consignes.includes('CERTAIN') && consignes.includes('INDÉTERMINÉ') && consignes.includes('Les Lilas'), 'consignes : niveaux de certitude et dossier');
const csv = fs.readFileSync(path.join(SP, 'x/Photos/index.csv'), 'utf8');
check(csv.includes('chaudière murale cuisine') && csv.split('\r\n').length === 6, 'index.csv : 5 photos et la note');
const xlsx = fs.readdirSync(path.join(SP, 'x')).find(f => f.endsWith('.xlsx'));
const classeur = execSync(`unzip -p "${path.join(SP, 'x', xlsx)}" xl/workbook.xml`).toString();
const feuilles = [...classeur.matchAll(/<sheet [^>]*name="([^"]+)"/g)].map(m => m[1]);
check(feuilles.join(',') === 'Dossier,Synthèse,Fenêtres,Surfaces habitables,Pièces', 'feuilles Excel : ' + feuilles.join(', '));
const pdf = fs.readdirSync(path.join(SP, 'x')).find(f => f.endsWith('.pdf'));
const pages = (fs.readFileSync(path.join(SP, 'x', pdf), 'latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
check(pages === 4, `PDF : couverture + pièces + calque + croquis (${pages} pages)`);

console.log('12. Export détaillé');
await page.selectOption('#exp-lot', lot.id);
const zipLot = await telecharger(() => page.click('text=Exporter la sélection'));
const cLot = liste(zipLot);
check(/^Les_Lilas_E01_2e_gauche_Export_\d{8}\.zip$/.test(path.basename(zipLot)) && cLot.length === 2, 'lot seul : Excel + PDF (' + cLot.join(', ') + ')');
await page.uncheck('#exp-surfs'); await page.uncheck('#exp-plans');
const seul = await telecharger(() => page.click('text=Exporter la sélection'));
check(/^Les_Lilas_E01_2e_gauche_Tableaux_\d{8}\.xlsx$/.test(path.basename(seul)), 'un seul fichier : téléchargé sans ZIP');
await page.selectOption('#exp-lot', 'copro'); await page.uncheck('#exp-fens'); await page.check('#exp-photos');
const zPh = await telecharger(() => page.click('text=Exporter la sélection'));
check(liste(zPh).filter(f => f.endsWith('.jpg')).length === 1, 'photos de Général seules');

console.log('13. Sauvegarde et restauration');
const json = await telecharger(() => page.click('text=Sauvegarder le dossier'));
const sauvegarde = JSON.parse(fs.readFileSync(json, 'utf8'));
check(sauvegarde.photos.length === 5 && sauvegarde.photos.every(p => p.media.startsWith('data:image')), 'photos embarquées dans la sauvegarde');
check(Object.values(sauvegarde.calques)[0].media.startsWith('data:image') && Object.values(sauvegarde.croquis)[0].media.startsWith('data:image'), 'calque et croquis embarqués (absents en v9)');
await page.evaluate(async () => { await Medias.vider(); await localforage.clear(); });
await page.reload(); await page.waitForFunction(() => document.querySelectorAll('.nav-zone').length === 6);
check(await page.evaluate(() => db.photos.length === 0 && db.fens.length === 0), 'appareil vidé');
await page.click('.nav-zone[data-zone="export"]');
await page.setInputFiles('#json-uploader', json);
await dlg.ok();
await page.waitForLoadState('load'); await page.waitForFunction(() => document.querySelectorAll('.nav-zone').length === 6);
const rest = await page.evaluate(id => ({ ph: db.photos.length, imgs: db.photos.every(p => Medias.cache.has(p.media)), cro: Medias.cache.has(db.croquis[`${id}_0`].media), cal: Medias.cache.has(db.calques[`${id}_0`].media), fens: db.fens.length }), lot.id);
check(rest.ph === 5 && rest.imgs && rest.fens === 2, 'photos et fenêtres restaurées');
check(rest.cro && rest.cal, 'croquis et calque restaurés avec leurs images');

console.log('14. Dossier v9 relu sans perte');
await page.evaluate(async () => {
    await localforage.setItem('mydiag_v9', { copro: { ref: '42', nom: 'Ancien', surfcommuns: '80' }, docs: [], vmc: { type: 'VMC simple flux' }, chaufCol: { energie: 'Gaz naturel' }, ecsCol: {},
        appts: [{ id: 'a1', num: 'E05', type: 2, surf: '70', surfs: { 0: 40, 1: 30 } }], chaufs: [{ id: 'c1', aptId: 'a1', energie: 'Gaz naturel', gen: 'Chaudière condensation' }], ecss: [],
        murs: [{ id: 1, aid: 'a1', nivInt: 0, ori: 'Nord', mat: 'Inconnu', l: '5', h: '2.5' }], fens: [{ id: 2, aid: 'a1', nivInt: 1, type: 'Fenêtres battantes', l: '100', h: '120', nb: '1', ori: 'Sud' }],
        modelesFens: [], portes: [{ id: 3, aid: 'a1', l: '0.9', h: '2.1' }], plfs: [], plas: [], pieces: [], calques: {} });
});
await page.reload(); await page.waitForFunction(() => document.querySelectorAll('.nav-zone').length === 6);
check((await page.locator('#lots-liste').innerText()).includes('E05') && (await page.locator('#acc-titre').innerText()) === 'Ancien', 'lot et nom repris');
check(await page.evaluate(() => db.chaufs.length === 1 && db.portes.length === 1 && Array.isArray(db.photos) && typeof db.croquis === 'object'), 'données v9 conservées, nouvelles rubriques créées');
await page.click('.nav-zone[data-zone="surfaces"]');
check((await page.locator('#sh-total').innerText()).includes('150.00'), 'surfaces v9 reprises (80 + 40 + 30)');
await page.click('.nav-zone[data-zone="fenetres"]'); await page.click('.nav-vue[data-vue="recapfen"]');
check((await page.locator('.recap-ligne').count()) === 1, 'fenêtre v9 visible dans le récapitulatif');

console.log('15. Historique du navigateur');
await page.click('.nav-zone[data-zone="surfaces"]'); await page.click('.nav-vue[data-vue="murs"]');
await page.click('.nav-zone[data-zone="plans"]'); await page.click('.nav-vue[data-vue="croquis"]');
await page.goBack(); await page.waitForTimeout(200);
check(await page.locator('#vw-pieces').isVisible() || await page.locator('#vw-calque').isVisible(), 'retour arrière : vue précédente des Plans');
await page.goBack(); await page.waitForTimeout(200);
check(await page.locator('#vw-murs').isVisible(), 'retour arrière : Murs');
await page.goForward(); await page.waitForTimeout(200); await page.goForward(); await page.waitForTimeout(300);
check(await page.locator('#cal-titre').innerText() === 'Croquis libre sur grille', 'avance : croquis libre (écran partagé avec le calque)');

console.log('16. Migration depuis la clé v8 (médias inline)');
await page.evaluate(async () => {
    await localforage.removeItem('mydiag_v9');
    await localforage.createInstance({ name: 'mydiag-medias', storeName: 'medias' }).clear();
    const b64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
    await localforage.setItem('mydiag_v8_10', { copro: { ref: 'OLD', nom: 'Ancienne' }, docs: [{ id: 1, name: 'a.png', type: 'img', data: b64 }], vmc: {}, chaufCol: { photo: b64 }, ecsCol: {}, appts: [{ id: 'a1', num: 'E02', type: 1, plans: { 0: b64 } }], chaufs: [{ id: 'c1', aptId: 'a1', energie: 'Fioul', gen: 'Chaudière standard', photo: b64 }], ecss: [], murs: [], fens: [], modelesFens: [], portes: [], plfs: [], plas: [] });
});
await page.goto(URL); await page.waitForFunction(() => document.querySelectorAll('.nav-zone').length === 6);
const migr = await page.evaluate(async () => { const d = await localforage.getItem('mydiag_v9'); const old = await localforage.getItem('mydiag_v8_10'); const s = localforage.createInstance({ name: 'mydiag-medias', storeName: 'medias' }); return { nom: d.copro.nom, doc: d.docs[0].data, chauf: d.chaufs[0].photo, plan: d.appts[0].plans[0], col: d.chaufCol.photo, old, n: (await s.keys()).length }; });
check(migr.nom === 'Ancienne' && migr.old === null, 'ancienne base migrée et supprimée');
check([migr.doc, migr.chauf, migr.plan, migr.col].every(v => v.startsWith('med_')) && migr.n === 1, 'médias inline externalisés et dédupliqués');

check(erreurs.length === 0, 'aucune erreur JavaScript' + (erreurs.length ? ' : ' + erreurs.join(' | ') : ''));
console.log(`\nRésultat : ${ok} OK, ${ko} KO`);
await browser.close();
process.exit(ko ? 1 : 0);
