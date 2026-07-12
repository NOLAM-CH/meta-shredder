# CONTINUITY — Nettoyeur de métadonnées photo (nom définitif : EN RUMINATION)

> Doc de continuité modèle-agnostique : tout repreneur (autre modèle, LLM local,
> humain) doit pouvoir continuer depuis ce seul fichier.
> Créé le 12.07.2026 (session nocturne Kai + Claude, build Fable).

## Quoi

Outil web **100 % local** : affiche puis supprime **sans perte** les métadonnées
des photos (JPEG/PNG) avant partage — position GPS, date, appareil, numéro de
série, XMP/IPTC, commentaires, miniatures EXIF et **données cachées après la fin
d'image** (vidéos « motion photo », images secondaires MPF).

**Triple objectif** : (1) pièce de portfolio pour le profil Malt de Kai,
(2) vitrine NOLAM (souveraineté prouvable), (3) outil réellement utile.

## Angle (décidé avec Kai, 12.07)

- **Public** : « respect de la vie privée » — sobre, PAS moralisateur, PAS
  « échapper au fisc » (aimant à emmerdes + techniquement faux). Le moteur perso
  de Kai (montée de la surveillance) reste le carburant, pas l'argumentaire.
- Cas d'usage phare : **petites annonces** (la photo de l'objet à vendre révèle
  où il est = chez vous) ; « même les plateformes qui effacent lisent d'abord ».
- **La preuve avant la promesse** : compteur réseau live à 0, onglet Réseau,
  CSP `connect-src 'none'` (le navigateur applique l'interdiction), code GPL.

## Décisions techniques (et POURQUOI)

- **Strip sans perte** (chirurgie de segments/chunks), PAS de ré-encodage canvas :
  qualité strictement identique = différenciateur vs outils naïfs, et argument pro.
- **Vanilla JS, zéro framework, scripts classiques (pas d'ESM)** : fonctionne en
  http ET en double-clic file:// ; léger ; souverain ; pérenne.
- **UMD-lite sur les modules cœur** (`js/core/*.js`) : mêmes fichiers utilisables
  dans le navigateur (window.PMC) et sous Node (tests) sans build step.
- **exifr 7.1.3 vendorée** (`vendor/exifr.full.umd.js`, MIT) pour la LECTURE
  (affichage). La SUPPRESSION est 100 % maison (jpeg.js/png.js). Anti-réinvention.
- **Politique de conservation** : JFIF (APP0), ICC (APP2 ICC_PROFILE), APP14
  Adobe conservés (décodage couleur correct) ; TOUT le reste APPn/COM supprimé ;
  troncature après EOI/IEND (tue motion-photos et données cachées).
- **CSP stricte dans la page** = garantie par construction, pas promesse.
  En prod, doubler avec les mêmes en-têtes HTTP côté serveur.
- **Parse exifr en cascade** (riche puis défaut, fusion) : un bloc XMP/IPTC
  abîmé ne doit pas faire perdre l'affichage GPS (bug réel trouvé en e2e).
- **Sécurité DOM** : les chaînes EXIF sont hostiles → textContent partout,
  jamais innerHTML.
- **Typo FR** : espaces insécables nombre-unité (les tests l'attendent).

## État (12.07.2026, ~4h du matin)

- ✅ Code complet : index.html, css/style.css, js/core/{jpeg,png,report}.js, js/app.js
- ✅ Tests Node **57/57** (`node test/make-fixtures.mjs && node test/run-tests.mjs`)
  — fixtures synthétiques forgées octet par octet (zéro photo privée au dépôt),
  y compris piège JPEG progressif (FF D9 dans un DHT inter-scans).
- ✅ e2e navigateur validé (serveur `photo-cleaner` port 8096 via launch.json) :
  rapport GPS/appareil/XMP/IPTC/données cachées + nettoyage + re-contrôle,
  compteur réseau resté à 0 tout du long.
- ✅ Vérification adversariale multi-agents lancée (spec formats, sécu/privacy,
  copy FR) + brainstorm naming → résultats à appliquer.
- Git local initialisé, premier commit à faire en fin de session.

## Reste à faire

- [ ] Appliquer les findings de la vérification adversariale.
- [ ] **NOM** : Kai rumine (pattern « No…AM », piste double-sens « Meta »).
      Renommage = titre HTML + repo + ce fichier.
- [ ] Repo Forgejo : créer via l'UI (`http://192.168.10.200:3000`, push-to-create
      OFF) puis `git remote add forgejo ssh://git@192.168.10.200:2222/dpb/<nom>.git`
      + push. Miroir public GitHub NOLAM-CH ensuite (comme nocam).
- [ ] Déployer une démo live (sous-domaine nolam.ch) + lien depuis le profil Malt.
- [ ] Fiche Obsidian + ligne au Hub (convention doc projets). Pas de Plane requis
      (projet public, mais léger).
- [ ] i18n : structure FR actuelle dans `S` (app.js) et labels (report.js) —
      prévoir DE/EN (doctrine sites NOLAM trilingues).

## Roadmap produit (extensibilité câblée, pas encore construite)

1. **PWA** (manifest + service worker) : installable, offline → répond au
   « navigateur = en ligne » dans la tête des gens (confiance perçue).
2. **App native Tauri** (desktop puis mobile) : même code web embarqué.
3. Formats : WebP, HEIC (décodage navigateur limité — probablement via
   conversion), PDF (gros morceau, hors scope v1).
4. Option « supprimer aussi le profil couleur ICC » (cas panique totale).
5. Batch + glisser-déposer de dossiers.

## Commandes

```
node test/make-fixtures.mjs && node test/run-tests.mjs   # tests (57)
python3 -m http.server 8096                              # servir localement
```
