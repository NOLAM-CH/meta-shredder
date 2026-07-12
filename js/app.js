/*
 * app.js — interface du nettoyeur de métadonnées photo.
 * 100 % local : aucun fetch, aucun envoi, aucun cookie. La CSP de la page
 * (connect-src 'none') fait appliquer cette interdiction par le navigateur.
 *
 * Sécurité DOM : toute donnée issue du fichier (nom, champs EXIF) est insérée
 * via textContent, jamais via innerHTML.
 */
(function () {
  'use strict';

  var MAX_FILES = 20;
  var MAX_BYTES = 100 * 1024 * 1024; /* 100 Mo : garde-fou mémoire navigateur */
  var NBSP = '\u00a0';

  var S = {
    dropHint: 'Déposez vos photos ici',
    dropSub: 'JPEG ou PNG — ou cliquez pour choisir',
    analyzing: 'Analyse en cours…',
    revealTitleOne: 'Cette photo révèle' + NBSP + ':',
    nothingFound: 'Aucune métadonnée sensible détectée. Cette photo semble déjà propre.',
    cleanAnyway: 'Nettoyer quand même',
    cleanBtn: 'Nettoyer et télécharger',
    cleanedTitle: 'Photo nettoyée — pixels intacts, aucune recompression.',
    recheckOk: 'Vérification automatique après nettoyage' + NBSP + ': plus aucune métadonnée détectée.',
    recheckStruct: 'Vérification automatique' + NBSP + ': blocs de métadonnées supprimés.',
    unsupported: 'Format non pris en charge pour l’instant (JPEG et PNG seulement).',
    heicHint: 'Format HEIC/HEIF détecté (iPhone). Pas encore pris en charge — exportez la photo en JPEG et repassez-la ici.',
    corrupt: 'Fichier illisible ou structure inattendue — par prudence, rien n’a été modifié.',
    tooMany: 'Pour rester lisible, maximum ' + MAX_FILES + ' photos à la fois.',
    tooBig: 'Fichier trop volumineux (limite' + NBSP + ': 100' + NBSP + 'Mo).',
    severity: { high: 'sensible', med: 'indiscret', low: 'technique' }
  };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function detectType(bytes) {
    if (bytes.length > 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return 'jpeg';
    if (PMC.isPng(bytes)) return 'png';
    if (bytes.length > 12) {
      var brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
      var ftyp = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
      if (ftyp === 'ftyp' && /^(heic|heix|hevc|heim|heis|hevm|hevs|mif1|msf1)$/.test(brand)) return 'heic';
      if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === 'RIFF' &&
          String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === 'WEBP') return 'webp';
    }
    return 'unknown';
  }

  function stemAndExt(name, type) {
    var dot = name.lastIndexOf('.');
    var stem = dot > 0 ? name.slice(0, dot) : name;
    var ext = type === 'png' ? 'png' : 'jpg';
    return { stem: stem, ext: ext };
  }

  function downloadBytes(bytes, filename, mime) {
    var blob = new Blob([bytes], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  function severityBadge(sev) {
    var badge = el('span', 'sev sev-' + sev, S.severity[sev] || sev);
    return badge;
  }

  function renderFindings(container, findings) {
    var list = el('ul', 'findings');
    findings.forEach(function (f) {
      var li = el('li', 'finding');
      var head = el('div', 'finding-head');
      head.appendChild(severityBadge(f.severity));
      head.appendChild(el('span', 'finding-label', f.label));
      li.appendChild(head);
      li.appendChild(el('div', 'finding-value', f.value));
      if (f.note) li.appendChild(el('div', 'finding-note', f.note));
      list.appendChild(li);
    });
    container.appendChild(list);
  }

  /* Analyse + rendu d'un fichier. Retourne une promesse (pour les tests). */
  function processFile(file) {
    var results = document.getElementById('results');
    var card = el('article', 'card');
    var title = el('h3', 'card-title', file.name);
    card.appendChild(title);
    var meta = el('div', 'card-meta', PMC.formatBytes(file.size));
    card.appendChild(meta);
    var body = el('div', 'card-body', S.analyzing);
    card.appendChild(body);
    results.prepend(card);

    if (file.size > MAX_BYTES) {
      body.textContent = S.tooBig;
      card.classList.add('card-warn');
      return Promise.resolve(card);
    }

    return file.arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf);
      var type = detectType(bytes);
      body.textContent = '';

      if (type === 'heic') { body.textContent = S.heicHint; card.classList.add('card-warn'); return card; }
      if (type === 'unknown' || type === 'webp') { body.textContent = S.unsupported; card.classList.add('card-warn'); return card; }

      /* Aperçu local (jamais envoyé — URL blob interne au navigateur). */
      var preview = document.createElement('img');
      preview.className = 'preview';
      preview.alt = '';
      preview.src = URL.createObjectURL(new Blob([bytes], { type: type === 'png' ? 'image/png' : 'image/jpeg' }));
      card.insertBefore(preview, body);

      var analysis = type === 'jpeg' ? PMC.analyzeJpeg(bytes) : PMC.analyzePng(bytes);
      if (!analysis.ok) { body.textContent = S.corrupt; card.classList.add('card-warn'); return card; }

      var hasXmp = false, hasIptc = false;
      (analysis.segments || analysis.chunks || []).forEach(function (s) {
        var k = s.kind || s.type;
        if (k === 'xmp' || k === 'xmp-ext' || k === 'iTXt') hasXmp = true;
        if (k === 'iptc') hasIptc = true;
      });

      /* Double lecture en cascade : la lecture « riche » (XMP/IPTC) peut
       * échouer sur un bloc abîmé sans que le reste soit illisible — on
       * fusionne avec la lecture par défaut pour ne jamais tout perdre. */
      var parseExif = window.exifr
        ? Promise.all([
            exifr.parse(buf, { xmp: true, iptc: true, ifd1: true, gps: true }).catch(function () { return null; }),
            exifr.parse(buf).catch(function () { return null; })
          ]).then(function (res) {
            var rich = res[0], basic = res[1];
            if (rich && rich.errors && Object.keys(rich).length === 1) rich = null;
            if (!rich) return basic;
            if (!basic) return rich;
            var merged = {};
            var k;
            for (k in basic) merged[k] = basic[k];
            for (k in rich) if (k !== 'errors') merged[k] = rich[k];
            return merged;
          })
        : Promise.resolve(null);
      var parseThumb = (window.exifr && type === 'jpeg')
        ? exifr.thumbnail(buf).then(function (t) { return !!t; }).catch(function () { return false; })
        : Promise.resolve(false);

      return Promise.all([parseExif, parseThumb]).then(function (res) {
        var exifData = res[0];
        var hasThumbnail = res[1];
        var findings = PMC.buildFindings({
          exif: exifData, analysis: analysis,
          hasXmp: hasXmp, hasIptc: hasIptc, hasThumbnail: hasThumbnail
        });

        var cleanable = analysis.droppedCount > 0 || analysis.trailingBytes > 0;

        if (findings.length > 0) {
          body.appendChild(el('h4', 'reveal-title', S.revealTitleOne));
          renderFindings(body, findings);
        } else if (cleanable) {
          body.appendChild(el('p', 'ok-note',
            'Pas de champ identifiant lisible, mais ' + analysis.droppedCount +
            ' bloc(s) de métadonnées (' + PMC.formatBytes(analysis.droppedBytes) + ') à supprimer.'));
        } else {
          body.appendChild(el('p', 'ok-note', S.nothingFound));
        }

        if (cleanable) {
          var btn = el('button', 'btn btn-clean', findings.length > 0 ? S.cleanBtn : S.cleanAnyway);
          btn.addEventListener('click', function () {
            var cleaned = type === 'jpeg' ? PMC.cleanJpeg(bytes) : PMC.cleanPng(bytes);
            if (!cleaned.ok) { body.textContent = S.corrupt; return; }
            var parts = stemAndExt(file.name, type);
            downloadBytes(cleaned.bytes, parts.stem + '-propre.' + parts.ext,
              type === 'png' ? 'image/png' : 'image/jpeg');

            /* Double re-contrôle NON circulaire : (1) notre analyseur
             * structurel, (2) exifr — un lecteur indépendant — sur le
             * fichier nettoyé. */
            var recheck = type === 'jpeg' ? PMC.analyzeJpeg(cleaned.bytes) : PMC.analyzePng(cleaned.bytes);
            var structClean = recheck.ok && recheck.droppedCount === 0 && recheck.trailingBytes === 0;
            var summary = el('div', 'cleaned');
            summary.appendChild(el('h4', 'cleaned-title', S.cleanedTitle));
            var removed = analysis.droppedCount + (analysis.trailingBytes > 0 ? 1 : 0);
            summary.appendChild(el('p', 'cleaned-detail',
              removed + ' bloc(s) supprimé(s), ' + PMC.formatBytes(analysis.droppedBytes) +
              ' en moins. Fichier' + NBSP + ': ' + PMC.formatBytes(bytes.length) + ' → ' +
              PMC.formatBytes(cleaned.bytes.length) + '.'));
            btn.replaceWith(summary);
            card.classList.add('card-clean');
            if (structClean && window.exifr) {
              exifr.parse(cleaned.bytes.buffer, { gps: true, xmp: true, iptc: true })
                .catch(function () { return null; })
                .then(function (residual) {
                  var empty = !residual || Object.keys(residual).filter(function (key) {
                    return key !== 'errors';
                  }).length === 0;
                  summary.appendChild(el('p', 'cleaned-ok', empty ? S.recheckOk : S.recheckStruct));
                });
            } else if (structClean) {
              summary.appendChild(el('p', 'cleaned-ok', S.recheckStruct));
            }
          });
          body.appendChild(btn);
        }
        return card;
      });
    });
  }

  function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList, 0, MAX_FILES + 1);
    if (files.length > MAX_FILES) {
      files = files.slice(0, MAX_FILES);
      var status = document.getElementById('status');
      if (status) status.textContent = S.tooMany;
    }
    return Promise.all(files.map(processFile));
  }

  /* Compteur de requêtes réseau émises APRÈS le chargement de la page :
   * la preuve vivante que vos photos ne partent nulle part. */
  function initNetworkBadge() {
    var badge = document.getElementById('net-count');
    if (!badge || typeof PerformanceObserver === 'undefined') return;
    var count = 0;
    badge.textContent = '0';
    try {
      var observer = new PerformanceObserver(function (list) {
        list.getEntries().forEach(function (entry) {
          if (entry.entryType === 'resource') { count += 1; }
        });
        badge.textContent = String(count);
      });
      observer.observe({ entryTypes: ['resource'] });
    } catch (e) { /* navigateur ancien : le badge reste à 0, l'onglet Réseau fait foi */ }
  }

  function init() {
    var zone = document.getElementById('dropzone');
    var input = document.getElementById('file-input');

    ['dragover', 'dragenter'].forEach(function (evt) {
      window.addEventListener(evt, function (e) { e.preventDefault(); });
      zone.addEventListener(evt, function (e) { e.preventDefault(); zone.classList.add('drag'); });
    });
    ['dragleave', 'dragend'].forEach(function (evt) {
      zone.addEventListener(evt, function () { zone.classList.remove('drag'); });
    });
    window.addEventListener('drop', function (e) {
      e.preventDefault();
      zone.classList.remove('drag');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        handleFiles(e.dataTransfer.files);
      }
    });
    zone.addEventListener('click', function () { input.click(); });
    zone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
    });
    input.addEventListener('change', function () {
      if (input.files.length) { handleFiles(input.files); input.value = ''; }
    });

    initNetworkBadge();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  /* API exposée pour les tests end-to-end (et l'extension future). */
  window.PMCApp = { handleFiles: handleFiles, processFile: processFile, detectType: detectType };
})();
