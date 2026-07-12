/*
 * make-fixtures.mjs — fabrique des images synthétiques de test.
 * Aucune photo réelle : tout est forgé octet par octet (zéro donnée privée
 * dans le dépôt). Produit :
 *  - gps-sample.jpg : JPEG baseline avec EXIF (GPS Berne), XMP, IPTC, COM,
 *    et des données cachées après l'EOI (façon « motion photo »).
 *  - progressive-trap.jpg : JPEG multi-scans avec un DHT entre les scans
 *    dont le payload contient les octets FF D9 (piège pour la détection EOI).
 *  - meta-sample.png : PNG 1×1 valide avec tEXt/iTXt/eXIf/tIME + données
 *    cachées après IEND.
 *
 * Usage : node test/make-fixtures.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'fixtures');
mkdirSync(OUT, { recursive: true });

const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const u16be = (n) => [(n >> 8) & 0xff, n & 0xff];
const u16le = (n) => [n & 0xff, (n >> 8) & 0xff];
const u32le = (n) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
const u32be = (n) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];

/* ---------- bloc TIFF/EXIF avec GPS (little-endian) ---------- */
function buildTiffWithGps() {
  // Entrée IFD : tag(2) type(2) count(4) valeur-ou-offset(4)
  const entry = (tag, type, count, value4) => [...u16le(tag), ...u16le(type), ...u32le(count), ...value4];
  const rational = (num, den) => [...u32le(num), ...u32le(den)];

  // Layout : header(8) IFD0@8(2+3*12+4=42 → fin 50) GPSIFD@50(2+4*12+4=54 → fin 104)
  //          lat rationals@104(24) lon rationals@128(24) → total 152
  const IFD0_OFF = 8, GPS_OFF = 50, LAT_OFF = 104, LON_OFF = 128;

  const header = [...ascii('II'), ...u16le(42), ...u32le(IFD0_OFF)];

  const ifd0 = [
    ...u16le(3),
    ...entry(0x010f, 2, 4, ascii('ABC\0')),            // Make
    ...entry(0x0110, 2, 4, ascii('XYZ\0')),            // Model
    ...entry(0x8825, 4, 1, u32le(GPS_OFF)),            // pointeur GPS IFD
    ...u32le(0),
  ];

  const gpsIfd = [
    ...u16le(4),
    ...entry(0x0001, 2, 2, ascii('N\0\0\0')),          // GPSLatitudeRef
    ...entry(0x0002, 5, 3, u32le(LAT_OFF)),            // GPSLatitude
    ...entry(0x0003, 2, 2, ascii('E\0\0\0')),          // GPSLongitudeRef
    ...entry(0x0004, 5, 3, u32le(LON_OFF)),            // GPSLongitude
    ...u32le(0),
  ];

  // 46°57'30.00" N / 7°26'52.00" E (Berne)
  const lat = [...rational(46, 1), ...rational(57, 1), ...rational(3000, 100)];
  const lon = [...rational(7, 1), ...rational(26, 1), ...rational(5200, 100)];

  const tiff = [...header, ...ifd0, ...gpsIfd, ...lat, ...lon];
  if (tiff.length !== 152) throw new Error('TIFF layout inattendu : ' + tiff.length);
  return tiff;
}

/* ---------- segments JPEG ---------- */
const segment = (marker, payload) => [0xff, marker, ...u16be(payload.length + 2), ...payload];

function jpegStructural() {
  const dqt = segment(0xdb, [0x00, ...Array(64).fill(0x10)]);
  const sof0 = segment(0xc0, [8, ...u16be(1), ...u16be(1), 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
  const dht = segment(0xc4, [0x00, ...Array(16).fill(0), 0x00]);
  return { dqt, sof0, dht };
}

function buildGpsJpeg() {
  const { dqt, sof0, dht } = jpegStructural();
  const exif = segment(0xe1, [...ascii('Exif\u0000\u0000'), ...buildTiffWithGps()]);
  const xmp = segment(0xe1, [
    ...ascii('http://ns.adobe.com/xap/1.0/\0'),
    ...ascii('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:Description secret="xmp-prive"/></x:xmpmeta>'),
  ]);
  const iptc = segment(0xed, [...ascii('Photoshop 3.0\0'), ...ascii('8BIM'), 0x04, 0x04, 0, 0, 0, 0]);
  const com = segment(0xfe, ascii('commentaire secret'));
  const jfif = segment(0xe0, [...ascii('JFIF\0'), 1, 1, 0, ...u16be(72), ...u16be(72), 0, 0]);
  const sos = segment(0xda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);
  // Données entropiques : bourrage FF 00, marqueur RST FFD0, puis EOI.
  const entropy = [0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78, 0x9a, 0xff, 0x00];
  const eoi = [0xff, 0xd9];
  const trailing = ascii('HIDDEN_MOTION_VIDEO_DATA_1234567890');

  return Uint8Array.from([
    0xff, 0xd8, ...jfif, ...exif, ...xmp, ...iptc, ...com,
    ...dqt, ...sof0, ...dht, ...sos, ...entropy, ...eoi, ...trailing,
  ]);
}

function buildProgressiveTrap() {
  const { dqt, sof0, dht } = jpegStructural();
  const exif = segment(0xe1, [...ascii('Exif\u0000\u0000'), ...buildTiffWithGps()]);
  const sos1 = segment(0xda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 0, 0]);
  const entropy1 = [0x11, 0x22, 0xff, 0x00, 0x33];
  // Piège : DHT entre deux scans dont le PAYLOAD contient FF D9.
  const dhtTrap = segment(0xc4, [0x10, ...Array(16).fill(0), 0xff, 0xd9, 0x42]);
  const sos2 = segment(0xda, [1, 1, 0x00, 1, 63, 0]);
  const entropy2 = [0x44, 0xff, 0xd1, 0x55, 0xff, 0x00, 0x66];
  const eoi = [0xff, 0xd9];

  return Uint8Array.from([
    0xff, 0xd8, ...exif, ...dqt, ...sof0, ...dht,
    ...sos1, ...entropy1, ...dhtTrap, ...sos2, ...entropy2, ...eoi,
  ]);
}

/* ---------- PNG 1×1 valide ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeAndData = [...ascii(type), ...data];
  return [...u32be(data.length), ...typeAndData, ...u32be(crc32(typeAndData))];
}

function buildMetaPng() {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const ihdr = pngChunk('IHDR', [...u32be(1), ...u32be(1), 8, 6, 0, 0, 0]);
  // 1 pixel RGBA vert opaque, filtre 0.
  const raw = Buffer.from([0, 62, 207, 142, 255]);
  const idat = pngChunk('IDAT', [...deflateSync(raw)]);
  const text = pngChunk('tEXt', [...ascii('Comment'), 0, ...ascii('secret-png')]);
  const itxt = pngChunk('iTXt', [
    ...ascii('XML:com.adobe.xmp'), 0, 0, 0, 0, 0,
    ...ascii('<x:xmpmeta secret="xmp-png"/>'),
  ]);
  const exifChunk = pngChunk('eXIf', [...ascii('II'), ...u16le(42), ...u32le(8), ...u16le(0), ...u32le(0)]);
  const time = pngChunk('tIME', [...u16be(2026), 7, 12, 3, 14, 15]);
  const iend = pngChunk('IEND', []);
  const trailing = ascii('PNG_HIDDEN_TRAILING_DATA');

  return Uint8Array.from([...sig, ...ihdr, ...text, ...itxt, ...exifChunk, ...time, ...idat, ...iend, ...trailing]);
}

/* ---------- JPEG progressif avec métadonnées CACHÉES ENTRE LES SCANS ----------
 * La cachette que les nettoyeurs naïfs ratent (T.81 B.2.4) : COM + EXIF
 * placés entre deux scans, plus un octet de bourrage 0xFF avant le 2e scan. */
function buildInterscanLeak() {
  const { dqt, sof0, dht } = jpegStructural();
  const sos1 = segment(0xda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 0, 0]);
  const entropy1 = [0x11, 0x22, 0xff, 0x00, 0x33];
  const comLeak = segment(0xfe, ascii('SECRET-INTERSCAN'));
  const exifLeak = segment(0xe1, [...ascii('Exif\u0000\u0000'), ...buildTiffWithGps()]);
  const dhtInter = segment(0xc4, [0x10, ...Array(16).fill(0), 0x07]);
  const fillByte = [0xff]; // bourrage légal avant marqueur (T.81 B.1.1.2)
  const sos2 = segment(0xda, [1, 1, 0x00, 1, 63, 0]);
  const entropy2 = [0x44, 0xff, 0xd1, 0x55, 0xff, 0x00, 0x66];
  const eoi = [0xff, 0xd9];

  return Uint8Array.from([
    0xff, 0xd8, ...dqt, ...sof0, ...dht,
    ...sos1, ...entropy1,
    ...comLeak, ...exifLeak, ...dhtInter, ...fillByte,
    ...sos2, ...entropy2, ...eoi,
  ]);
}

/* ---------- JPEG avec fuites APP0 ----------
 * JFIF avec miniature embarquée (à normaliser), JFXX (miniature, à supprimer),
 * APP0 propriétaire constructeur (à supprimer). */
function buildApp0Leaks() {
  const { dqt, sof0, dht } = jpegStructural();
  const jfifThumb = segment(0xe0, [
    ...ascii('JFIF\u0000'), 1, 1, 0, ...u16be(72), ...u16be(72),
    1, 1, /* Xthumbnail = Ythumbnail = 1 */
    0xff, 0x00, 0x00, /* 1 pixel RGB de miniature */
  ]);
  const jfxx = segment(0xe0, [...ascii('JFXX\u0000'), 0x10, ...ascii('MINI-THUMB-DATA')]);
  const proprietary = segment(0xe0, [...ascii('OCAD\u0000'), ...ascii('serial=XYZ123')]);
  const sos = segment(0xda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);
  const entropy = [0x12, 0x34, 0xff, 0x00, 0x56];
  const eoi = [0xff, 0xd9];

  return Uint8Array.from([
    0xff, 0xd8, ...jfifThumb, ...jfxx, ...proprietary,
    ...dqt, ...sof0, ...dht, ...sos, ...entropy, ...eoi,
  ]);
}

/* ---------- PNG avec chunk privé d'éditeur + chunk critique inconnu ---------- */
function buildPrivateChunksPng() {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const ihdr = pngChunk('IHDR', [...u32be(1), ...u32be(1), 8, 6, 0, 0, 0]);
  const raw = Buffer.from([0, 62, 207, 142, 255]);
  const idat = pngChunk('IDAT', [...deflateSync(raw)]);
  /* Ancillaire privé (1re lettre minuscule) : mine de métadonnées d'éditeur. */
  const prvw = pngChunk('prVW', [...ascii('fireworks-source-data')]);
  /* Critique inconnu (1re lettre majuscule) : conservé mais signalé. */
  const krit = pngChunk('KrIt', [...ascii('critical-mystery')]);
  const iend = pngChunk('IEND', []);
  return Uint8Array.from([...sig, ...ihdr, ...prvw, ...krit, ...idat, ...iend]);
}

/* ---------- écriture ---------- */
writeFileSync(join(OUT, 'gps-sample.jpg'), buildGpsJpeg());
writeFileSync(join(OUT, 'progressive-trap.jpg'), buildProgressiveTrap());
writeFileSync(join(OUT, 'meta-sample.png'), buildMetaPng());
writeFileSync(join(OUT, 'interscan-leak.jpg'), buildInterscanLeak());
writeFileSync(join(OUT, 'app0-leaks.jpg'), buildApp0Leaks());
writeFileSync(join(OUT, 'private-chunks.png'), buildPrivateChunksPng());
console.log('Fixtures écrites dans', OUT);
