# MyDiag DPE — consignes pour Claude Code

Application web installable (PWA) pour les relevés terrain des DPE en
copropriété, utilisée hors connexion par les techniciens sur leur propre
smartphone (iPhone et Android). Fait partie de la suite MyDiag (DPE, DTG, Tools)
du cabinet ETI.

Réponds toujours en français, de façon concise et structurée.

## Structure

- `index.html`, `css/app.css`, `js/app.js` : toute l'application.
- `lib/` : bibliothèques embarquées (localforage, jszip, xlsx, jspdf, pdf.js).
  Ne jamais les remplacer par un CDN : l'appli doit fonctionner hors connexion.
- `sw.js` : service worker. `CACHE` dans `sw.js` doit rester égal à
  `CACHE_VERSION` dans `js/app.js`, et les deux changent avec `APP_VERSION`.
- `tests/*.mjs` : tests Playwright (Chromium). Prérequis :
  `npm i -D playwright && npx playwright install chromium`, puis
  `node tests/<fichier>.mjs`.
- `PASSAGE-NATIF.md` : notice du passage en appli native (Capacitor). Les accès
  système sont regroupés dans l'objet `Plateforme` de `js/app.js`.

## Règles

- **Données des techniciens = priorité absolue.** Toute modification qui touche
  la sauvegarde, la restauration, les médias (`Medias`) ou `localforage` doit
  garantir qu'aucune donnée n'est perdue en cas d'interruption ou de manque de
  place : écrire le nouvel état d'abord, supprimer l'ancien seulement après succès.
- Changements minimaux : ne touche que ce qui est demandé, pas de reformatage.
- Vérifie la syntaxe (`node --check js/app.js`) et lance les tests concernés
  avant de présenter une modification.

## Branches

- `main`, `archive/v8.19`, `archive/v9.9.2` : figées, ne jamais les modifier.
- `refonte` : version de travail (v10).
- Pour chaque correctif ou fonctionnalité, crée une branche depuis `refonte`
  (`fix/...` ou `feat/...`).
- Ne fais jamais de push ni de fusion sans l'accord explicite de Cyril.

## Relecture par Codex (obligatoire)

Codex (le modèle de ChatGPT) est installé sur ce Mac et sert de relecteur
indépendant. Avant de présenter une modification non triviale (tout ce qui
dépasse une faute de frappe ou un texte d'interface) :

1. Termine ta modification et vérifie-la toi-même.
2. Demande une relecture, sans lui donner tes conclusions :
   `codex exec -s read-only --skip-git-repo-check "Relis le diff non commité (git diff) de ce dépôt. Cherche bugs, régressions et risques de perte de données. Réponds en français, concis."`
3. Si Codex relève un vrai problème, corrige-le et redemande-lui **une seule
   fois**. Pas plus de deux tours.
4. Dans ton compte rendu à Cyril, distingue clairement : ce que vous confirmez
   tous les deux, ce que Codex a vu et pas toi, vos désaccords (avec ton avis),
   et ce qui reste à tester sur iPhone ou Android.

Codex ne modifie jamais les fichiers (`-s read-only`) : c'est toi qui écris.
Si la commande `codex` échoue (quota, connexion), signale-le et continue sans
relecture plutôt que de bloquer.
