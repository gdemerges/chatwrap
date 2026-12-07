# CLAUDE.md

Le projet s'appelle **Chatwrap**. Il lit des exports WhatsApp mais n'a aucun lien avec
WhatsApp ni Meta : ne jamais réintroduire « WhatsApp » dans un nom de produit, un titre ou
un nom de fichier exporté — uniquement dans une phrase descriptive (« tes conversations
WhatsApp »). Les clés de stockage internes (`ww-*`, base `wa-wrapped`) restent inchangées :
elles ne sont visibles de personne, et les renommer invaliderait les préférences et le cache
des utilisateurs existants sans rien apporter.

## Stack
Vanilla JS ES modules, HTML, CSS — pas de framework, pas de build step.
Vitest pour les tests, ESLint pour le lint.

## Règles

- Pas de dépendances npm runtime (Chart.js, LZ-String, JSZip chargés depuis un CDN)
- Les scripts CDN sont chargés **paresseusement** via `js/vendor.js`, jamais par une balise
  `<script>` dans le HTML : rien de tout cela n'est nécessaire pour peindre l'écran d'accueil
- Tout code exécuté depuis un CDN porte une empreinte SRI, y compris dans le worker :
  transformers.js et le runtime ONNX passent par `SRI` dans `js/worker/sentiment-ml.js`.
  Changer de version, c'est recalculer les trois empreintes ; changer de modèle, c'est
  épingler sa révision dans `js/worker/sentiment-config.js`
- Le nom du cache du service worker reste `ww-shell-dev` dans le dépôt : le déploiement le
  réécrit en `ww-shell-<commit>`. Ne jamais le versionner à la main. Même règle pour les
  feuilles de style : `?v=dev` dans le HTML, réécrit en `?v=<commit>` au déploiement
- **CSP stricte : jamais de `style="…"` dans un gabarit HTML** (ni `'unsafe-inline'` dans la CSP). Une valeur dynamique s'écrit `data-css="color:${c}"` ; `js/ui/inline-style.js` la pose via le CSSOM. Un test échoue sur tout `style=` restant, et sur toute origine du code absente de la CSP
- Tout le traitement reste côté client — aucun appel réseau avec des données utilisateur
- Modules ES natifs : `import`/`export`, jamais `require`
- Lancer les tests : `npm test` — les faire passer avant tout commit
  (Vitest ; les tests d'interface tournent sous jsdom via `@vitest-environment jsdom`)
- Lancer les tests de bout en bout : `npm run test:e2e` (Playwright, Chromium et WebKit).
  jsdom n'a **ni Web Worker ni canvas** : le worker, Chart.js et l'export d'image
  ne sont exercés pour de vrai que là. `npx playwright install chromium webkit` une fois.
- Lancer le lint : `npm run lint`, et les types : `npm run typecheck`
- Serveur local : `node scripts/serve.js 8000` (ou `python -m http.server 8000`) — aucun outil de build
- Couverture : `npm run test:coverage` (seuils dans `vitest.config.js`, un cliquet : on les remonte, on ne les baisse pas). Traductions : `npm run i18n:missing`. Perf : `npm run bench`
- `index.html#demo` charge une conversation fictive — pratique pour tester sans export réel

## Flux de données

```
fichier (.txt/.zip, glisser, coller, partage, « Ouvrir avec », #demo)
  → app.js → import.js (validation, dézippage)
  → worker-client.js ⇄ worker.js : parser.js (flux) → stats.js → worker/sentiment-ml.js → cache.js (IndexedDB)
  → app.js : slides/index.js → deck.js           (page index.html)
  → sessionStorage 'ww-stats' ou #share=…  → dashboard.js   (page dashboard.html)
```

Protocole worker : en-tête de `js/worker.js` ; types `WorkerInbound` / `WorkerOutbound` et forme
des stats (`Stats`, `Message`, `Slide`, `SlideCard`) dans `js/types.d.ts`.

## Fichiers clés

| Fichier | Rôle |
|---|---|
| `index.html`, `dashboard.html` | Les deux pages ; CSP en `<meta>` |
| `js/app.js` | Orchestration de `index.html` : import de fichier, worker, écrans, barre d'outils |
| `js/import.js` | Validation du fichier (taille, extension), dézippage de l'export, reprise d'un fichier partagé (`takeSharedFile`) et de `launchQueue`, sans DOM ni langue |
| `js/deck.js` | Montage paresseux des slides, navigation, mode lecture automatique |
| `js/worker.js` | Web Worker : lit le fichier **en flux**, parse, calcule, met en cache |
| `js/worker-client.js` | Côté page du protocole worker : un appel en vol, progression, annulation (testable avec un faux Worker) |
| `js/worker/` | Sentiment (ML via transformers.js, agrégats, config des modèles), contexte des jours marquants |
| `js/parser.js` | Parsing des exports WhatsApp (iOS / Android, 9 langues) |
| `js/stats.js` | Calcul de toutes les statistiques (`compute`) et comparaison (`compareYears`) |
| `js/utils.js` | Helpers sans DOM ni langue (échappement, clés de date, tranches triées) — importé par le worker |
| `js/cache.js` | Cache IndexedDB des stats calculées ; `DB_VERSION` à incrémenter si la forme des stats change |
| `js/payload.js` | Sérialisation des stats (sessionStorage, lien `#share=`), assainissement d'un lien reçu |
| `js/i18n.js` | Langue de l'interface : `t()`, `setLocale`, traduction du HTML statique |
| `js/format.js` | Nombres, dates, heures, jours — tout ce qui dépend de la langue (jamais dans le worker) |
| `js/slides/` | Une famille de slides par fichier ; `index.js` compose le deck dans l'ordre narratif |
| `js/slides/_charts.js` | `makeChart` : registre Chart.js (destruction, recoloration, mouvement réduit) |
| `js/slides/_constants.js` | `THEME` (dégradé par section), `CHART_COLORS` |
| `js/export-image.js` | Rendu canvas des images partageables (story et poster) |
| `js/export-video.js` | Vidéo de 5 s d'une slide : la carte de `renderCard` révélée sur son fond, enregistrée en temps réel (`MediaRecorder`) |
| `js/export-presets.js` | Formats de sortie, calcul dpi→pixels, carte du poster |
| `js/anonymize.js` | Remplacement des prénoms par des initiales |
| `js/export-data.js` | Export des stats en JSON / CSV (partage **et** dashboard) |
| `js/compare.js` | Épingle une conversation pour comparer la suivante (digest en localStorage) — slide « face à face » du deck et carte côte à côte du dashboard |
| `js/demo.js` | Conversation fictive générée (fr / en) pour `#demo` |
| `js/vendor.js` | Chargement paresseux des scripts CDN (SRI épinglé) |
| `js/config.js` | Cagnotte et mesure d'audience — vide par défaut |
| `js/analytics.js` | Compteur d'usage anonyme, inerte tant que non configuré |
| `js/ui/` | `dialog`, `toast`, `share` (feuille de partage), `period` (choix de période), `hash`, `motion` |
| `js/ui/inline-style.js` | `data-css` → style CSSOM, pour tenir sans `'unsafe-inline'` |
| `js/ui/chrome.js` | Mobilier commun aux deux pages : anti-iframe, service worker, thème, sélecteur de langue |
| `js/dashboard.js` | Vue tableau de bord |
| `js/lang/ui/` | Dictionnaires d'interface (9 langues) — `fr.js` fait référence |
| `js/lang/chat-locales.js` | Libellés que WhatsApp écrit dans le fichier (médias, notices…) |
| `js/lang/` | Données de langue (stopwords + `detectLanguage`, lexiques de sentiment) |
| `sw.js` | Service worker : coquille hors ligne, cache CDN, cible de partage (`share-target`) |
| `css/*.css` | Six feuilles chargées **dans cet ordre**, qui fait partie de la cascade : `base` (jetons, polices, accueil, chargement), `slides`, `chrome` (thème, a11y, compteur), `deck` (barre, progression, dialogues), `sections` (profils, chapitres, graphe…), `layout` (refonte, grand écran) ; plus `dashboard.css`. Même liste dans les deux pages et dans `SHELL_ASSETS` de `sw.js` (testé). Thème clair via `:root[data-theme="light"]` |
| `tests/` | Tests Vitest — `tests/fixtures/` contient des conversations fictives, une par format supporté |
| `e2e/` | Tests Playwright — worker, Chart.js et canvas dans un vrai navigateur ; import d'un fichier réel, violations CSP, axe (accessibilité) |
| `scripts/` | `serve.js` (serveur statique des tests e2e), `i18n-missing.js` |

## Recettes

- **Nouvelle statistique** : la calculer dans `js/stats.js` (données seulement), l'ajouter à
  `Stats` dans `js/types.d.ts`, incrémenter `DB_VERSION` dans `js/cache.js`, vérifier qu'elle
  survit à `anonymize.js` si elle porte un nom, l'exposer dans une slide et/ou `dashboard.js`.
- **Nouvelle slide** : un builder `(stats, gradient) => Slide | null` dans `js/slides/`,
  inscrit dans `js/slides/index.js` avec un gradient de `THEME`.
- **Nouveau texte affiché** : clé dans `js/lang/ui/fr.js`, puis les huit autres dictionnaires
  (`npm run i18n:missing` liste les manques).
- **Nouvelle langue d'export WhatsApp** : `js/lang/chat-locales.js`, `js/lang/stopwords.js`,
  une fixture dans `tests/fixtures/`.

## Conventions à respecter

- **Une slide** est un objet `{ gradient, html, card?, chart? }`.
  - `gradient` vient de `THEME` dans `js/slides/_constants.js` : la couleur suit la section du
    deck, elle n'est pas distribuée à la ronde.
  - `card` est la description en données pures pour l'export image. Toute slide qui porte un
    chiffre marquant devrait en avoir une.
  - `chart` reçoit `(ctx, slideEl)` et doit passer par `makeChart` de `js/slides/_charts.js`,
    jamais `new Chart` : le registre gère la destruction et la recoloration au changement de
    thème. Les couleurs de thème s'écrivent `'var(--token)'` dans la config.
- **L'export image** est dessiné en *unités de design* : la largeur vaut toujours 1080, le
  preset fixe l'échelle et le rapport d'aspect. Ne jamais coder une taille en pixels réels —
  un poster A3 est le même code de dessin qu'une story. Tout nouveau format doit rester sous
  `MAX_CANVAS_PIXELS` (iOS rend une image vide, sans erreur, au-delà).
- **Le worker garde les messages** ; le thread principal ne détient jamais le texte du chat.
- **La mesure d'audience** ne transmet jamais rien qui vienne d'une conversation, pas même un
  compte agrégé, et jamais l'URL complète (le fragment `#share=` contient les statistiques).
  Un nouvel événement se déclare dans `js/analytics.js` et se documente dans le README.
- **Le partage par lien** doit rester anonymisable : toute nouvelle statistique portant un nom
  de personne doit survivre au parcours générique de `anonymize.js` (clé *ou* valeur).
- **Aucun texte visible en dur.** Toute chaîne affichée passe par `t('clé')`, et la clé naît
  dans `js/lang/ui/fr.js` avant d'être traduite dans les huit autres. Le HTML statique s'annote `data-i18n`,
  `data-i18n-html` (quand la phrase contient un `<strong>`) ou `data-i18n-attr`. Les tests
  échouent sur une clé manquante, une clé en trop, ou un `{paramètre}` perdu en traduction.
- **Rien de localisé ne monte *ni* ne descend dans le worker.** `stats.js` ne produit que des
  données — `peakDayIndex`, pas « Mardi ». Une erreur qui doit être lue par un humain traverse
  la frontière sous forme de `code` (`err.code = 'tooFewMessages'`), que la page traduit. La
  **progression** suit la même règle : le worker poste `{ code, params }` (clé sous `loading.`),
  jamais une phrase. Un test échoue si un `progress()` contient une espace.
- **Le parseur ne suppose jamais la langue** : les libellés WhatsApp se déclarent dans
  `js/lang/chat-locales.js`, et `MEDIA_BY_TYPE` sert à la fois à reconnaître un média et à le
  ranger dans sa catégorie.
- **Les statistiques de mots non plus.** La langue du chat vient de `detectLanguage`
  (`js/lang/stopwords.js`), qui couvre les mêmes neuf langues, et les mots se découpent avec
  `WORD_CHARS_RE` (`\p{L}`) — jamais une plage de lettres écrite à la main, qui coupait
  `años` en `a` + `os`.
- **Le deck se remplit au fur et à mesure.** `mount` crée les éléments vides ; `fill` y écrit
  le HTML quand la slide arrive à portée (n ± 1). Ce qui doit toucher le balisage d'une slide
  passe par `onSlideReady`, pas par un `querySelector` après `mount`.

## Formats de chat supportés
Détails dans `js/parser.js`. L'ordre jour/mois est **déduit du fichier** (`inferDateOrder`),
pas deviné à partir du séparateur.
