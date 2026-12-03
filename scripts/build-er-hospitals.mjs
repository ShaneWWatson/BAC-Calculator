#!/usr/bin/env node
/*
 * Builds er-hospitals.json: hospitals in Texas and its neighbor states that
 * report an emergency department to Medicare, with map coordinates.
 *
 * Sources (both U.S. government, free, no API key):
 *   - CMS "Hospital General Information" (data.cms.gov), which lists each
 *     hospital's address and whether it offers emergency services.
 *   - U.S. Census Bureau geocoder, which turns addresses into latitude and
 *     longitude.
 *   - USGS National Structures Dataset (The National Map), which has a map
 *     point for each hospital building. It fills in hospitals whose address
 *     the Census geocoder cannot place, such as many highway addresses.
 *
 * The app reads the finished file from its own server, so a user's location
 * never leaves the phone except in the Uber link.
 *
 * Usage: node scripts/build-er-hospitals.mjs
 * (Behind an HTTPS proxy, run with NODE_USE_ENV_PROXY=1.)
 */
import { readFile, writeFile } from 'node:fs/promises';

const CMS_DATASET_URL =
  'https://data.cms.gov/provider-data/api/1/metastore/schemas/dataset/items/xubh-q36u';
const CENSUS_BATCH_URL =
  'https://geocoding.geo.census.gov/geocoder/locations/addressbatch';
const CENSUS_ADDRESS_URL =
  'https://geocoding.geo.census.gov/geocoder/locations/address';
const USGS_HOSPITALS_URL =
  'https://carto.nationalmap.gov/arcgis/rest/services/structures/MapServer/14/query';
const STATES = new Set(['TX', 'NM', 'OK', 'AR', 'LA']);
/*
 * Hospital types that take any adult walking into the ER. Children's,
 * psychiatric, cancer, VA (veterans only) and military hospitals are left out.
 */
const TYPES = new Set([
  'Acute Care Hospitals',
  'Critical Access Hospitals',
  'Rural Emergency Hospital',
]);
const OUTPUT = new URL('../er-hospitals.json', import.meta.url);
const OVERRIDES = new URL('./er-overrides.json', import.meta.url);

/** Minimal RFC 4180 CSV parser (handles quoted fields with commas/quotes). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.length > 1 || r[0]);
}

const csvField = value => `"${String(value).replaceAll('"', '""')}"`;

const titleCase = s =>
  s.toLowerCase().replace(/\s+/g, ' ').replace(/(^|[\s\-/(&])([a-z])/g, (_, sep, c) => sep + c.toUpperCase());

// data.cms.gov refuses requests that carry no User-Agent it recognizes.
const HEADERS = { 'User-Agent': 'BAC-Calculator ER list builder (+https://github.com/ShaneWWatson/BAC-Calculator)' };

async function getText(url, init = {}) {
  const res = await fetch(url, { ...init, headers: HEADERS });
  if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}`);
  return res.text();
}

async function loadCmsHospitals() {
  const meta = JSON.parse(await getText(CMS_DATASET_URL));
  const csvUrl = meta.distribution.find(d => d.downloadURL?.endsWith('.csv')).downloadURL;
  const [header, ...rows] = parseCsv((await getText(csvUrl)).replace(/^\uFEFF/, ''));
  const col = name => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`CMS file has no "${name}" column`);
    return i;
  };
  const c = {
    id: col('Facility ID'), name: col('Facility Name'), street: col('Address'),
    city: col('City/Town'), state: col('State'), zip: col('ZIP Code'),
    type: col('Hospital Type'), er: col('Emergency Services'),
  };
  return {
    version: meta.modified,
    hospitals: rows
      .filter(r => STATES.has(r[c.state]) && TYPES.has(r[c.type]) && r[c.er] === 'Yes')
      .map(r => ({
        id: r[c.id], name: r[c.name], street: r[c.street],
        city: r[c.city], state: r[c.state], zip: r[c.zip],
      })),
  };
}

/*
 * The batch geocoder misses many highway addresses ("2500 HWY 305 SOUTH",
 * "17201 INTERSTATE 45 SOUTH") and anything with a suite or PO box. These
 * rewrites put the address in the form the Census street files use.
 */
function cleanStreet(street) {
  return street
    .replace(/\s+/g, ' ')
    .replace(/,?\s*(SUITE|STE|UNIT|BLDG|BUILDING|PO BOX|P\.?O\.? BOX)\b.*$/i, '')
    .replace(/\b(INTERSTATE|IH|I)[\s-]*(\d+)/i, 'I-$2')
    .replace(/\b(STATE HIGHWAY|STATE HWY|ST HWY|SH)\s+(\d+)/i, 'STATE HWY $2')
    .replace(/\bHIGHWAY\b/i, 'HWY')
    .replace(/\s+(NORTH|SOUTH|EAST|WEST|N|S|E|W)$/i, '')
    .trim();
}

async function geocodeBatch(hospitals, streetOf) {
  const body = new FormData();
  const lines = hospitals.map(h => [h.id, streetOf(h), h.city, h.state, h.zip].map(csvField).join(','));
  body.append('addressFile', new Blob([lines.join('\n')], { type: 'text/csv' }), 'hospitals.csv');
  body.append('benchmark', 'Public_AR_Current');
  const coords = new Map();
  for (const r of parseCsv(await getText(CENSUS_BATCH_URL, { method: 'POST', body }))) {
    // id, input address, Match/No_Match/Tie, Exact/Non_Exact, matched address, "lon,lat", ...
    if (r[2] !== 'Match' || !r[5]) continue;
    const [lng, lat] = r[5].split(',').map(Number);
    if (Number.isFinite(lat) && Number.isFinite(lng)) coords.set(r[0], { lat, lng });
  }
  return coords;
}

/* Single-address lookup, which also resolves "Tie" results the batch skips. */
async function geocodeOne(h) {
  const params = new URLSearchParams({
    street: cleanStreet(h.street), city: h.city, state: h.state, zip: h.zip,
    benchmark: 'Public_AR_Current', format: 'json',
  });
  const data = JSON.parse(await getText(`${CENSUS_ADDRESS_URL}?${params}`));
  const match = data.result?.addressMatches?.[0]?.coordinates;
  return match ? { lat: match.y, lng: match.x } : null;
}

async function loadUsgsHospitals() {
  const states = [...STATES].map(st => `'${st}'`).join(',');
  const points = [];
  for (let offset = 0; ; offset += 1000) {
    const params = new URLSearchParams({
      where: `STATE IN (${states})`, outFields: 'name,address,city,state,zipcode',
      returnGeometry: 'true', outSR: '4326', orderByFields: 'objectid',
      resultOffset: String(offset), resultRecordCount: '1000', f: 'json',
    });
    const data = JSON.parse(await getText(`${USGS_HOSPITALS_URL}?${params}`));
    if (data.error) throw new Error(`USGS: ${data.error.message}`);
    for (const f of data.features) {
      const a = f.attributes;
      points.push({
        name: a.name || '', address: a.address || '', state: a.state,
        city: (a.city || '').toUpperCase(),
        zip: (a.zipcode || '').slice(0, 5), lat: f.geometry.y, lng: f.geometry.x,
      });
    }
    if (!data.exceededTransferLimit && data.features.length < 1000) return points;
  }
}

const houseNumber = street => street.match(/^\s*(\d+)/)?.[1];
const GENERIC_WORDS = new Set([
  'THE', 'AND', 'OF', 'AT', 'HOSPITAL', 'HOSPITALS', 'MEDICAL', 'CENTER', 'CENTRE',
  'HEALTH', 'HEALTHCARE', 'REGIONAL', 'MEMORIAL', 'COUNTY', 'SYSTEM', 'COMMUNITY',
  'GENERAL', 'CAMPUS', 'INC', 'LLC', 'DISTRICT', 'AUTHORITY', 'CLINIC',
]);
const nameWords = name =>
  new Set((name.toUpperCase().match(/[A-Z]{3,}/g) || []).filter(w => !GENERIC_WORDS.has(w)));

/*
 * Matches a CMS hospital to a USGS building point in the same ZIP code (or
 * city, when the ZIP code has none): first
 * by house number, then by the hospital names sharing at least two
 * distinctive words (not words like "Medical" or "Center"), or one when the
 * CMS name has only one.
 */
function findUsgsPoint(h, points) {
  const zip = h.zip.slice(0, 5);
  const inZip = points.filter(p => p.state === h.state && p.zip === zip);
  // Some USGS points carry a neighboring ZIP code; fall back to the same city.
  const nearby = inZip.length ? inZip : points.filter(p => p.state === h.state && p.city === h.city);
  const num = houseNumber(h.street);
  const byNumber = num && nearby.filter(p => houseNumber(p.address) === num);
  if (byNumber?.length === 1) return { point: byNumber[0], exact: true };
  const words = nameWords(h.name);
  // Small-town names often have one distinctive word ("Culberson Hospital").
  const needed = Math.min(2, words.size);
  if (!needed) return null;
  const scored = (byNumber?.length ? byNumber : nearby)
    .map(p => ({ p, score: [...nameWords(p.name)].filter(w => words.has(w)).length }))
    .filter(x => x.score >= needed)
    .sort((a, b) => b.score - a.score);
  return scored.length ? { point: scored[0].p, exact: false } : null;
}

async function geocode(hospitals) {
  const coords = await geocodeBatch(hospitals, h => h.street);
  const retry = hospitals.filter(h => !coords.has(h.id));
  for (const [id, c] of await geocodeBatch(retry, h => cleanStreet(h.street))) coords.set(id, c);
  for (const h of hospitals.filter(x => !coords.has(x.id))) {
    const c = await geocodeOne(h).catch(() => null);
    if (c) coords.set(h.id, c);
  }
  const usgs = await loadUsgsHospitals();
  const claims = new Map();
  for (const h of hospitals.filter(x => !coords.has(x.id))) {
    const match = findUsgsPoint(h, usgs);
    if (match) claims.set(match.point, [...(claims.get(match.point) || []), { h, ...match }]);
  }
  // A building point claimed by two hospitals is only trusted for the one
  // whose house number matched; a name-only match there is likely wrong.
  for (const [point, list] of claims) {
    const exact = list.filter(c => c.exact);
    const winners = list.length === 1 ? list : exact.length === 1 ? exact : [];
    for (const { h } of winners) coords.set(h.id, { lat: point.lat, lng: point.lng });
  }
  return coords;
}

const { version, hospitals } = await loadCmsHospitals();
const coords = await geocode(hospitals);
const missing = hospitals.filter(h => !coords.has(h.id));

// Hand-checked hospitals that the CMS data gets wrong (see er-overrides.json).
const { include } = JSON.parse(await readFile(OVERRIDES, 'utf8'));

const output = {
  source: 'CMS Hospital General Information, geocoded by the U.S. Census Bureau',
  cmsVersion: version,
  built: new Date().toISOString().slice(0, 10),
  hospitals: hospitals
    .filter(h => coords.has(h.id))
    .map(h => ({
      name: titleCase(h.name),
      address: `${titleCase(h.street)}, ${titleCase(h.city)}, ${h.state} ${h.zip}`,
      lat: Number(coords.get(h.id).lat.toFixed(5)),
      lng: Number(coords.get(h.id).lng.toFixed(5)),
    }))
    .concat(include.map(({ name, address, lat, lng }) => ({ name, address, lat, lng })))
    // CMS sometimes lists one hospital under two facility IDs.
    .filter((h, i, all) => all.findIndex(o => o.name === h.name && o.address === h.address) === i)
    .sort((a, b) => a.name.localeCompare(b.name)),
};

await writeFile(OUTPUT, `${JSON.stringify(output, null, 0).replaceAll('},{', '},\n{')}\n`);
console.log(`Wrote ${output.hospitals.length} hospitals (${missing.length} could not be geocoded).`);
for (const h of missing) console.log(`  not geocoded: ${h.name}, ${h.street}, ${h.city}, ${h.state}`);
