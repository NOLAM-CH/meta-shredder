/*
 * report.js — transforme les métadonnées brutes (exifr + analyse de segments)
 * en constats lisibles : « voilà ce que votre photo révèle ».
 * Sévérités : high (identifiant/localisant), med (contextuel), low (technique).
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

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function toDms(dec, posChar, negChar) {
    var ref = dec >= 0 ? posChar : negChar;
    var abs = Math.abs(dec);
    var d = Math.floor(abs);
    var mFloat = (abs - d) * 60;
    var m = Math.floor(mFloat);
    var s = Math.round((mFloat - m) * 60);
    if (s === 60) { s = 0; m += 1; }
    if (m === 60) { m = 0; d += 1; }
    return d + '°' + pad2(m) + '′' + pad2(s) + '″\u00a0' + ref;
  }

  function formatGps(lat, lon) {
    return lat.toFixed(6) + ', ' + lon.toFixed(6) +
      ' (' + toDms(lat, 'N', 'S') + ' ' + toDms(lon, 'E', 'O') + ')';
  }

  function formatBytes(n) {
    if (n < 1000) return n + '\u00a0octets';
    if (n < 1000000) return (n / 1000).toFixed(1).replace('.', ',') + '\u00a0Ko';
    return (n / 1000000).toFixed(1).replace('.', ',') + '\u00a0Mo';
  }

  var MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin',
    'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

  function formatDate(d) {
    if (!(d instanceof Date) || isNaN(d.getTime())) return String(d);
    return d.getDate() + ' ' + MONTHS_FR[d.getMonth()] + ' ' + d.getFullYear() +
      ' à ' + d.getHours() + '\u00a0h\u00a0' + pad2(d.getMinutes());
  }

  function firstOf(obj, keys) {
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (v !== undefined && v !== null && String(v).trim() !== '') return v;
    }
    return null;
  }

  /*
   * buildFindings({ exif, analysis, hasXmp, hasIptc, hasThumbnail })
   *  - exif : sortie d'exifr.parse() (ou null)
   *  - analysis : sortie d'analyzeJpeg/analyzePng (ou null)
   * Retourne un tableau de constats : { severity, label, value, note? }
   */
  function buildFindings(input) {
    var exif = input.exif || {};
    var analysis = input.analysis && input.analysis.ok ? input.analysis : null;
    var findings = [];

    if (typeof exif.latitude === 'number' && typeof exif.longitude === 'number') {
      var note = 'Collez ces coordonnées dans une application de cartes\u00a0: ' +
        'c’est l’endroit exact où la photo a été prise.';
      if (typeof exif.GPSAltitude === 'number') {
        note += ' Altitude\u00a0: ' + Math.round(exif.GPSAltitude) + '\u00a0m.';
      }
      findings.push({
        severity: 'high', label: 'Position GPS',
        value: formatGps(exif.latitude, exif.longitude), note: note
      });
    }

    var serial = firstOf(exif, ['BodySerialNumber', 'SerialNumber', 'InternalSerialNumber', 'LensSerialNumber']);
    if (serial) {
      findings.push({
        severity: 'high', label: 'Numéro de série',
        value: String(serial),
        note: 'Identifie votre appareil, photo après photo — même publiées sous pseudo, vos images peuvent être reliées entre elles.'
      });
    }

    var author = firstOf(exif, ['Artist', 'OwnerName', 'CameraOwnerName', 'Copyright', 'creator', 'By-line']);
    if (author) {
      findings.push({
        severity: 'high', label: 'Auteur / propriétaire',
        value: String(author)
      });
    }

    var date = firstOf(exif, ['DateTimeOriginal', 'CreateDate', 'ModifyDate']);
    if (date) {
      findings.push({
        severity: 'med', label: 'Date et heure de prise de vue',
        value: date instanceof Date ? formatDate(date) : String(date)
      });
    }

    var make = firstOf(exif, ['Make']);
    var model = firstOf(exif, ['Model']);
    if (make || model) {
      findings.push({
        severity: 'med', label: 'Appareil',
        value: [make, model].filter(Boolean).join(' ')
      });
    }

    var lens = firstOf(exif, ['LensModel', 'LensInfo', 'Lens']);
    if (lens) {
      findings.push({ severity: 'low', label: 'Objectif', value: String(lens) });
    }

    var software = firstOf(exif, ['Software', 'CreatorTool', 'HostComputer']);
    if (software) {
      findings.push({
        severity: 'low', label: 'Logiciel',
        value: String(software),
        note: 'Révèle vos outils, parfois votre système ou votre téléphone exact.'
      });
    }

    var comment = firstOf(exif, ['ImageDescription', 'UserComment', 'XPComment', 'XPTitle', 'description']);
    if (comment) {
      findings.push({
        severity: 'med', label: 'Commentaire / description',
        value: String(comment).slice(0, 200)
      });
    }

    if (input.hasThumbnail) {
      findings.push({
        severity: 'med', label: 'Miniature intégrée',
        value: 'présente',
        note: 'Peut contenir la version non recadrée ou non floutée de l’image.'
      });
    }

    if (input.hasXmp) {
      findings.push({
        severity: 'med', label: 'Bloc XMP',
        value: 'présent',
        note: 'Métadonnées étendues (historique d’édition, identifiants de document…).'
      });
    }

    if (input.hasIptc) {
      findings.push({
        severity: 'med', label: 'Bloc IPTC',
        value: 'présent',
        note: 'Métadonnées de presse/agence (auteur, légende, lieu…).'
      });
    }

    if (analysis && analysis.trailingBytes > 0) {
      findings.push({
        severity: 'high', label: 'Données cachées après l’image',
        value: formatBytes(analysis.trailingBytes),
        note: 'Octets placés après la fin officielle de l’image\u00a0: vidéo de «\u00a0motion photo\u00a0», image secondaire, données constructeur…'
      });
    }

    if (analysis && analysis.unknownCritical && analysis.unknownCritical.length > 0) {
      findings.push({
        severity: 'low', label: 'Bloc PNG critique non standard',
        value: analysis.unknownCritical.join(', '),
        note: 'Conservé pour ne pas corrompre l\u2019image (rarissime) \u2014 contenu non v\u00e9rifi\u00e9.'
      });
    }

    return findings;
  }

  return {
    buildFindings: buildFindings,
    formatBytes: formatBytes,
    formatGps: formatGps,
    formatDateFr: formatDate
  };
});
