/*
 * png.js — analyse et nettoyage SANS PERTE des métadonnées PNG.
 * Le PNG range tout en "chunks" ; on supprime les chunks entiers (aucun
 * recalcul de CRC nécessaire), les pixels (IDAT) sont copiés à l'identique.
 *
 * Politique LISTE BLANCHE (privacy-first) :
 *  - CONSERVÉS : structure (IHDR, PLTE, IDAT, IEND), transparence (tRNS),
 *    couleur (gAMA, cHRM, sRGB, iCCP, sBIT, cICP, mDCv, cLLi), affichage
 *    (bKGD, pHYs, hIST, sPLT), animation APNG (acTL, fcTL, fdAT).
 *  - SUPPRIMÉS : tout AUTRE chunk ancillaire (1re lettre minuscule) — tEXt,
 *    zTXt, iTXt (XMP), eXIf, tIME, mais aussi les chunks privés d'éditeurs
 *    (prVW/mkBT Fireworks, caBX C2PA…) qui sont des mines de métadonnées —
 *    et tout octet après IEND (données cachées).
 *  - Chunks CRITIQUES inconnus (1re lettre majuscule) : conservés pour ne pas
 *    corrompre l'image (rarissimes), mais signalés dans `unknownCritical`.
 *
 * Garde-fou : plafond de chunks (fichiers forgés pour épuiser la mémoire).
 *
 * UMD-lite : window.PMC dans le navigateur, module.exports sous Node (tests).
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.PMC = root.PMC || {};
    for (var k in api) { root.PMC[k] = api[k]; }
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SIGNATURE = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
  var MAX_CHUNKS = 10000;

  var KEEP = {
    IHDR: true, PLTE: true, IDAT: true, IEND: true,
    tRNS: true,
    gAMA: true, cHRM: true, sRGB: true, iCCP: true, sBIT: true,
    cICP: true, mDCv: true, cLLi: true,
    bKGD: true, pHYs: true, hIST: true, sPLT: true,
    acTL: true, fcTL: true, fdAT: true
  };

  function isPng(bytes) {
    if (!bytes || bytes.length < 8) return false;
    for (var i = 0; i < 8; i++) { if (bytes[i] !== SIGNATURE[i]) return false; }
    return true;
  }

  function chunkType(bytes, off) {
    return String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
  }

  /* Chunk critique = 1re lettre majuscule (bit 5 à 0). */
  function isCritical(type) {
    return type.charCodeAt(0) >= 65 && type.charCodeAt(0) <= 90;
  }

  /*
   * Analyse un PNG. Retourne :
   * { ok, error?, chunks: [{type, keep, start, size}], unknownCritical: [type],
   *   iendEnd, trailingBytes, droppedCount, droppedBytes }
   */
  function analyzePng(bytes) {
    if (!isPng(bytes)) return { ok: false, error: 'not-png' };
    var chunks = [];
    var unknownCritical = [];
    var off = 8;
    var iendEnd = -1;
    while (off + 12 <= bytes.length) {
      if (chunks.length > MAX_CHUNKS) return { ok: false, error: 'too-many-chunks' };
      var len = (bytes[off] << 24 >>> 0) + (bytes[off + 1] << 16) + (bytes[off + 2] << 8) + bytes[off + 3];
      var type = chunkType(bytes, off + 4);
      var size = 12 + len; /* longueur + type + données + CRC */
      if (off + size > bytes.length) return { ok: false, error: 'truncated' };
      var keep;
      if (KEEP[type]) {
        keep = true;
      } else if (isCritical(type)) {
        /* Critique inconnu : on ne casse pas l'image, mais on le signale. */
        keep = true;
        unknownCritical.push(type);
      } else {
        keep = false;
      }
      chunks.push({ type: type, keep: keep, start: off, size: size });
      off += size;
      if (type === 'IEND') { iendEnd = off; break; }
    }
    if (iendEnd === -1) return { ok: false, error: 'no-iend' };
    var trailingBytes = bytes.length - iendEnd;
    var droppedCount = 0, droppedBytes = 0;
    for (var i = 0; i < chunks.length; i++) {
      if (!chunks[i].keep) { droppedCount += 1; droppedBytes += chunks[i].size; }
    }
    return {
      ok: true, chunks: chunks, unknownCritical: unknownCritical,
      iendEnd: iendEnd, trailingBytes: trailingBytes,
      droppedCount: droppedCount, droppedBytes: droppedBytes + trailingBytes
    };
  }

  /*
   * Nettoie un PNG (sans perte). Retourne :
   * { ok, bytes?, dropped: [{kind, size}], trailingBytes, unknownCritical, error? }
   */
  function cleanPng(bytes) {
    var analysis = analyzePng(bytes);
    if (!analysis.ok) return { ok: false, error: analysis.error };
    var parts = [bytes.subarray(0, 8)];
    var dropped = [];
    for (var i = 0; i < analysis.chunks.length; i++) {
      var c = analysis.chunks[i];
      if (c.keep) {
        parts.push(bytes.subarray(c.start, c.start + c.size));
      } else {
        dropped.push({ kind: c.type, size: c.size });
      }
    }
    var total = 0;
    for (var p = 0; p < parts.length; p++) total += parts[p].length;
    var out = new Uint8Array(total);
    var pos = 0;
    for (var q = 0; q < parts.length; q++) { out.set(parts[q], pos); pos += parts[q].length; }
    return {
      ok: true, bytes: out, dropped: dropped,
      trailingBytes: analysis.trailingBytes, unknownCritical: analysis.unknownCritical
    };
  }

  return { isPng: isPng, analyzePng: analyzePng, cleanPng: cleanPng };
});
