/* Calculatrice géométrique : pignon, façade, rampant, plafond plat, surface habitable.
   Les valeurs attendues sont calculées à la main dans les commentaires, jamais
   reprises de l'application : c'est le seul moyen qu'un test attrape une formule fausse.
   Prérequis : npm i -D playwright && npx playwright install chromium
   Lancement : python3 -m http.server 8765  (à la racine du dépôt)
              node tests/calculatrice.mjs */
import { chromium } from 'playwright';
const erreurs = []; let ok = 0, ko = 0;
const check = (c, m) => { c ? ok++ : ko++; console.log(c ? '  ✓' : '  ✗', m); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
const page = await ctx.newPage();
page.on('console', m => { if (m.type() === 'error') erreurs.push('console: ' + m.text()); });
page.on('pageerror', e => erreurs.push('pageerror: ' + e.message));
const U = process.env.MYDIAG_URL || 'http://127.0.0.1:8765/index.html';

await page.goto(U);
await page.waitForFunction(() => document.querySelectorAll('.nav-zone').length === 6);
await page.evaluate(async () => {
  await localforage.setItem('mydiag_v9', { copro: { ref: 'C1', nom: 'Calcul' }, docs: [], vmc: {}, chaufCol: {}, ecsCol: {},
    appts: [{ id: 'a1', num: 'C01', type: 1, hsp: '2.50' }], chaufs: [], ecss: [], murs: [], fens: [], modelesFens: [],
    portes: [], plfs: [], plas: [], pieces: [], calques: {} });
});
await page.reload();
await page.waitForFunction(() => document.querySelectorAll('.nav-zone').length === 6);
// v10 : la calculatrice est dans Surfaces › Habitable, avec sa propre cible.
await page.click('.nav-zone[data-zone="surfaces"]'); await page.click('.nav-vue[data-vue="surfhab"]');
await page.selectOption('#sh-target', 'a1');

const saisir = async (L, l, h, H, proj) => {
  await page.fill('#calc-L', String(L)); await page.fill('#calc-l', String(l));
  await page.fill('#calc-h', String(h)); await page.fill('#calc-H', String(H));
  await page.fill('#calc-proj', String(proj));
  await page.waitForTimeout(150);
};
const lire = async id => (await page.locator('#' + id).innerText()).replace(' m²', '');

console.log('1. Cas de référence : L 13,5 · l 15,5 · h 0,7 · H 2,6 · Proj 3,2');
await saisir(13.5, 15.5, 0.7, 2.6, 3.2);
check(await page.locator('#calc-res').isVisible(), 'résultats affichés');
// Emprise 13,5 × 15,5 = 209,25
check(await lire('res-sol') === '209.25', 'emprise au sol : 13,5 × 15,5 = 209.25');
// Façade 13,5 × 0,7 = 9,45
check(await lire('res-mur') === '9.45', 'façade : L × h = 9.45');
// Partie plate 15,5 − 2×3,2 = 9,1 ; pignon 15,5×0,7 + (15,5+9,1)/2 × 1,9 = 10,85 + 23,37
check(await lire('res-pig') === '34.22', 'pignon : rectangle 10,85 + trapèze 23,37 = 34.22');
// Rampant 13,5 × √(3,2² + 1,9²) = 13,5 × 3,72156 = 50,24
check(await lire('res-ramp') === '50.24', 'rampant (un versant) : L × √(Proj² + (H−h)²) = 50.24');
// Plafond plat 13,5 × 9,1 = 122,85
check(await lire('res-plat') === '122.85', 'plafond plat : L × (l − 2·Proj) = 122.85');
// 1,80 m atteint à (1,80−0,7)×3,2/1,9 = 1,85263 m du mur ; 13,5 × (15,5 − 3,70526) = 159,23
check(await lire('res-shab') === '159.23', 'surface habitable ≥ 1,80 m = 159.23');

console.log('2. Cohérences géométriques');
const sol = parseFloat(await lire('res-sol'));
check(parseFloat(await lire('res-plat')) <= sol, 'le plafond plat ne dépasse jamais l’emprise au sol');
check(parseFloat(await lire('res-shab')) <= sol, 'la surface habitable ne dépasse jamais l’emprise au sol');
check(parseFloat(await lire('res-shab')) >= 0, 'la surface habitable n’est jamais négative');
// Plafond développé = 2 versants + partie plate, forcément un peu plus que l'emprise
const developpe = 2 * parseFloat(await lire('res-ramp')) + parseFloat(await lire('res-plat'));
check(developpe > sol && developpe < sol * 1.5, `plafond développé ${developpe.toFixed(2)} m² pour ${sol} m² au sol`);

console.log('3. Toiture en faîtage, sans partie plate');
// L 10 · l 8 · h 1 · H 3 · Proj 4 : partie plate nulle
await saisir(10, 8, 1, 3, 4);
check(await lire('res-plat') === '0.00', 'plafond plat nul');
check(await page.locator('#row-calc-plat').isHidden(), 'la ligne plafond plat est masquée');
// Pignon 8×1 + (8+0)/2 × 2 = 8 + 8 = 16
check(await lire('res-pig') === '16.00', 'pignon triangulaire : 16.00');
// Rampant 10 × √(16 + 4) = 44,72
check(await lire('res-ramp') === '44.72', 'rampant : 44.72');
// 1,80 m atteint à 0,8 × 4/2 = 1,6 m ; 10 × (8 − 3,2) = 48
check(await lire('res-shab') === '48.00', 'surface habitable : 48.00');

console.log('4. Faîtage sous 1,80 m : rien d’habitable');
await saisir(10, 8, 0.5, 1.7, 2);
check(await lire('res-shab') === '0.00', 'aucune surface habitable');
// Pignon 8×0,5 + (8+4)/2 × 1,2 = 4 + 7,2 = 11,2
check(await lire('res-pig') === '11.20', 'le pignon reste calculé : 11.20');

console.log('5. Sablière déjà au-dessus de 1,80 m');
await saisir(10, 8, 2, 3, 2);
check(await lire('res-shab') === '80.00', 'toute l’emprise est habitable : 80.00');
check(await lire('res-sol') === '80.00', 'emprise identique');

console.log('6. Cotes incohérentes : le motif est dit, pas escamoté');
await saisir(10, 8, 1, 3, 5);
check(await page.locator('#calc-res').isHidden(), 'résultats retirés quand les pentes ne tiennent pas');
check(await page.locator('#calc-alerte').isVisible(), 'un message explique pourquoi');
const msg = await page.locator('#calc-alerte').innerText();
check(msg.includes('10.00') && msg.includes('8'), `le message chiffre le besoin : « ${msg.split('\n')[0]} »`);
check(msg.includes('4.00'), 'et propose la projection d’un faîtage : la moitié du pignon');
await saisir(10, 8, 3, 2, 2);
check((await page.locator('#calc-alerte').innerText()).includes('inférieure à la sablière'), 'H sous h : motif explicite');
await saisir(10, -8, 1, 3, 2);
check((await page.locator('#calc-alerte').innerText()).includes('positives'), 'cote négative : motif explicite');

console.log('7. Report des surfaces dans les parois');
await saisir(13.5, 15.5, 0.7, 2.6, 3.2);
await page.click('button:has-text("➕ Mur") >> nth=0');
await page.waitForTimeout(200);
check(await page.evaluate(() => { const m = db.murs[0]; return (parseFloat(m.l) * parseFloat(m.h)).toFixed(2); }) === '9.45', 'la façade ajoutée fait bien 9.45 m²');
await page.click('button:has-text("➕ Mur") >> nth=1');
await page.waitForTimeout(200);
check(await page.evaluate(() => { const m = db.murs[1]; return (parseFloat(m.l) * parseFloat(m.h)).toFixed(2); }) === '34.22', 'le pignon ajouté fait bien 34.22 m²');
await page.click('button:has-text("➕ Plafond") >> nth=0');
await page.click('button:has-text("➕ Plafond") >> nth=1');
await page.waitForTimeout(200);
check(await page.evaluate(() => db.plfs.map(p => p.s).join('/')) === '50.24/122.85', 'rampant et plafond plat reportés');
check(await page.evaluate(() => db.plfs[0].type) === 'Combles aménagés sous rampants', 'le rampant prend le bon type ADN');

console.log('8. Application de la surface habitable au lot');
await page.click('#calc-res button:has-text("Appliquer")');
await page.waitForTimeout(300);
check(await page.evaluate(() => db.appts[0].surfs[0]) === 159.23, 'surface habitable du niveau : 159.23 m²');
check(await page.evaluate(() => db.appts[0].surf) === '159.23', 'total du lot mis à jour : 159.23 m²');

await browser.close();
console.log(`\nRésultat : ${ok} OK, ${ko} KO`);
if (erreurs.length) { console.log('Erreurs :'); erreurs.forEach(e => console.log('  -', e)); }
process.exit(ko || erreurs.length ? 1 : 0);
