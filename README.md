# Meta Shredder — nettoyeur de métadonnées photo, 100 % local

> Membre de la **Shredder Suite** de NOLAM, avec *Meticulous Shredder*
> (documents) et *Message Shredder* (partage éphémère).

**Votre photo sait où vous habitez.** Position GPS, date et heure exactes,
appareil utilisé, parfois son numéro de série : chaque photo embarque des
données invisibles. Cet outil les affiche, puis les supprime — **directement
dans votre navigateur. Rien n'est envoyé nulle part, et c'est vérifiable.**

## Ce qu'il fait

- **Révèle** ce que votre photo raconte : position GPS (avec coordonnées),
  date de prise de vue, appareil et objectif, numéro de série, auteur,
  logiciel, commentaires, blocs XMP/IPTC, miniature intégrée, et les
  **données cachées après la fin de l'image** (vidéos de « motion photo »,
  images secondaires).
- **Nettoie sans perte** : suppression chirurgicale des blocs de métadonnées.
  Les pixels ne sont **jamais recompressés** — qualité strictement identique,
  le profil couleur (ICC) est conservé.
- **Re-contrôle automatique** : le fichier nettoyé est ré-analysé pour prouver
  qu'il ne reste rien.

Formats : JPEG (y compris progressif) et PNG. HEIC/WebP : prévu.

## Pourquoi lui faire confiance

1. **Compteur en direct** : la page affiche le nombre de requêtes réseau émises
   depuis son chargement. Il reste à zéro, photos comprises.
2. **Vérifiez vous-même** : F12 → onglet Réseau → utilisez l'outil.
3. **Verrouillé par construction** : la politique de sécurité de la page
   (CSP `connect-src 'none'`) interdit toute connexion sortante — c'est le
   navigateur qui applique l'interdiction, pas une promesse.
4. **Code libre** (AGPL-3.0), lisible par quiconque. Aucun cookie, aucun compte,
   aucune télémétrie.

## Utilisation

Ouvrez `index.html` (double-clic, ou n'importe quel serveur statique) et
déposez vos photos. C'est tout.

```bash
python3 -m http.server 8096   # puis http://localhost:8096
```

## Développement

```bash
node test/make-fixtures.mjs   # génère les images de test (synthétiques)
node test/run-tests.mjs       # suite de tests du cœur (57 tests)
```

Architecture : vanilla JS sans framework ni build. `js/core/` (analyse et
nettoyage JPEG/PNG, rapport) est utilisable tel quel dans le navigateur et
sous Node. La lecture des métadonnées pour l'affichage s'appuie sur
[exifr](https://github.com/MikeKovarik/exifr) (MIT), vendorée dans `vendor/` —
la suppression est entièrement maison.

## Licence

AGPL-3.0 — © NOLAM. La bibliothèque exifr (vendorée) est sous licence MIT.
