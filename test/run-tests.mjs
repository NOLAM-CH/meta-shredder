/*
 * run-tests.mjs — suite de tests Node du cœur (jpeg.js / png.js / report.js).
 * Usage : node test/run-tests.mjs   (exécuter make-fixtures.mjs avant)
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const jpeg = require(join(HERE, '..', 'js', 'core', 'jpeg.js'));
const png = require(join(HERE, '..', 'js', 'core', 'png.js'));
const report = require(join(HERE, '..', 'js', 'core', 'report.js'));

let passed = 0;
let failed = 0;
const fails = [];

function check(name, cond) {
  if (cond) { passed++; console.log('  ✔', name); }
  else { failed++; fails.push(name); console.error('  ✘', name); }
}

function containsAscii(bytes, str) {
  const needle = [...str].map((c) => c.charCodeAt(0));
  outer: for (let i = 0; i <= bytes.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (bytes[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

const fx = (name) => new Uint8Array(readFileSync(join(HERE, 'fixtures', name)));

/* ================= JPEG : gps-sample ================= */
console.log('\n— JPEG gps-sample.jpg —');
const gps = fx('gps-sample.jpg');

const a1 = jpeg.analyzeJpeg(gps);
check('analyse ok', a1.ok);
check('EXIF détecté', a1.segments.some((s) => s.kind === 'exif' && !s.keep));
check('XMP détecté', a1.segments.some((s) => s.kind === 'xmp' && !s.keep));
check('IPTC détecté', a1.segments.some((s) => s.kind === 'iptc' && !s.keep));
check('commentaire détecté', a1.segments.some((s) => s.kind === 'comment' && !s.keep));
check('JFIF conservé', a1.segments.some((s) => s.kind === 'jfif' && s.keep));
check('segments structurels conservés', a1.segments.filter((s) => s.kind === 'structurel').length === 3);
check('données cachées détectées (trailing)', a1.trailingBytes === 35);

const c1 = jpeg.cleanJpeg(gps);
check('nettoyage ok', c1.ok);
check('nettoyé commence par SOI', c1.bytes[0] === 0xff && c1.bytes[1] === 0xd8);
check('nettoyé finit par EOI', c1.bytes[c1.bytes.length - 2] === 0xff && c1.bytes[c1.bytes.length - 1] === 0xd9);
check('plus de signature EXIF', !containsAscii(c1.bytes, 'Exif\0\0'));
check('plus de XMP', !containsAscii(c1.bytes, 'ns.adobe.com/xap'));
check('plus d’IPTC', !containsAscii(c1.bytes, 'Photoshop 3.0'));
check('plus de commentaire', !containsAscii(c1.bytes, 'commentaire secret'));
check('plus de données cachées', !containsAscii(c1.bytes, 'HIDDEN_MOTION'));
check('JFIF toujours là', containsAscii(c1.bytes, 'JFIF'));
check('plus petit que l’original', c1.bytes.length < gps.length);

const r1 = jpeg.analyzeJpeg(c1.bytes);
check('re-analyse : zéro segment à supprimer', r1.ok && r1.droppedCount === 0);
check('re-analyse : zéro trailing', r1.trailingBytes === 0);

const c1b = jpeg.cleanJpeg(c1.bytes);
check('idempotent (clean(clean(x)) == clean(x))',
  c1b.ok && c1b.bytes.length === c1.bytes.length &&
  c1b.bytes.every((b, i) => b === c1.bytes[i]));

/* ================= JPEG : piège progressif ================= */
console.log('\n— JPEG progressive-trap.jpg (FF D9 dans un DHT inter-scans) —');
const trap = fx('progressive-trap.jpg');
const a2 = jpeg.analyzeJpeg(trap);
check('analyse ok', a2.ok);
check('EOI = vrai EOI (fin de fichier, pas le piège)', a2.eoiOffset === trap.length - 2);
check('zéro trailing', a2.trailingBytes === 0);
const c2 = jpeg.cleanJpeg(trap);
check('nettoyage ok', c2.ok);
check('plus d’EXIF', !containsAscii(c2.bytes, 'Exif\0\0'));
check('le DHT-piège inter-scans est conservé (données image intactes)',
  c2.bytes.length === trap.length - a2.segments.find((s) => s.kind === 'exif').size);

/* ================= JPEG : entrées hostiles ================= */
console.log('\n— JPEG : entrées hostiles —');
check('refus fichier non-JPEG', jpeg.analyzeJpeg(Uint8Array.from([1, 2, 3, 4])).ok === false);
check('refus JPEG tronqué',
  jpeg.analyzeJpeg(gps.subarray(0, 40)).ok === false);
const noEoi = gps.subarray(0, gps.length - 40); // coupe avant l'EOI
check('refus JPEG sans EOI (prudence : rien modifié)', jpeg.analyzeJpeg(noEoi).ok === false);
check('clean refuse proprement les corrompus', jpeg.cleanJpeg(Uint8Array.from([0xff, 0xd8, 0x00])).ok === false);

/* ================= PNG ================= */
console.log('\n— PNG meta-sample.png —');
const p = fx('meta-sample.png');
const a3 = png.analyzePng(p);
check('analyse ok', a3.ok);
check('tEXt détecté', a3.chunks.some((c) => c.type === 'tEXt' && !c.keep));
check('iTXt (XMP) détecté', a3.chunks.some((c) => c.type === 'iTXt' && !c.keep));
check('eXIf détecté', a3.chunks.some((c) => c.type === 'eXIf' && !c.keep));
check('tIME détecté', a3.chunks.some((c) => c.type === 'tIME' && !c.keep));
check('IDAT conservé', a3.chunks.some((c) => c.type === 'IDAT' && c.keep));
check('trailing détecté', a3.trailingBytes === 24);

const c3 = png.cleanPng(p);
check('nettoyage ok', c3.ok);
check('signature PNG intacte', png.isPng(c3.bytes));
check('plus de tEXt', !containsAscii(c3.bytes, 'secret-png'));
check('plus de XMP', !containsAscii(c3.bytes, 'xmp-png'));
check('plus de trailing', !containsAscii(c3.bytes, 'PNG_HIDDEN'));
check('IDAT toujours là', containsAscii(c3.bytes, 'IDAT'));
check('finit par IEND+CRC', c3.bytes.length === (png.analyzePng(c3.bytes)).iendEnd);

const r3 = png.analyzePng(c3.bytes);
check('re-analyse : zéro chunk à supprimer', r3.ok && r3.droppedCount === 0 && r3.trailingBytes === 0);

check('refus fichier non-PNG', png.analyzePng(Uint8Array.from([1, 2, 3])).ok === false);

/* ================= exifr (vendored) lit notre TIFF forgé ================= */
console.log('\n— exifr (vendoré) sur le TIFF forgé —');
try {
  const exifr = require(join(HERE, '..', 'vendor', 'exifr.full.umd.js'));
  const parsed = await exifr.parse(Buffer.from(gps), { gps: true });
  check('exifr parse le fixture', !!parsed);
  check('latitude ≈ 46.9583', parsed && Math.abs(parsed.latitude - (46 + 57 / 60 + 30 / 3600)) < 0.0002);
  check('longitude ≈ 7.4478', parsed && Math.abs(parsed.longitude - (7 + 26 / 60 + 52 / 3600)) < 0.0002);
  const findings = report.buildFindings({ exif: parsed, analysis: a1, hasXmp: true, hasIptc: true, hasThumbnail: false });
  check('rapport : GPS présent', findings.some((f) => f.label === 'Position GPS'));
  check('rapport : GPS en sévérité haute', findings.find((f) => f.label === 'Position GPS').severity === 'high');
  check('rapport : données cachées signalées', findings.some((f) => f.label.indexOf('cachées') !== -1));
  check('rapport : appareil listé', findings.some((f) => f.label === 'Appareil' && f.value === 'ABC XYZ'));
} catch (e) {
  check('exifr utilisable sous Node (' + e.message + ')', false);
}

/* ================= formatters =================
 * NB : le module emploie l'espace insécable (U+00A0) entre nombre et unité —
 * typographie française correcte. Les tests l'attendent explicitement. */
console.log('\n— formatters —');
const NBSP = '\u00a0';
check('formatBytes 500 (avec insécable)', report.formatBytes(500) === '500' + NBSP + 'octets');
check('formatBytes 12400 (avec insécable)', report.formatBytes(12400) === '12,4' + NBSP + 'Ko');
check('formatGps DMS', report.formatGps(46.9583333, 7.4477777).indexOf('46°57′30″') !== -1);

/* ================= bilan ================= */
console.log('\n===============================');
console.log(passed + ' tests OK, ' + failed + ' échecs');
if (failed > 0) { console.log('Échecs :', fails.join(' | ')); process.exit(1); }
