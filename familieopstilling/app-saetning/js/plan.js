// Ren logik for fremskridt og gentagelser (ingen browser-afhængigheder).
// Status: 0 Ny, 1 Hørt, 2 Øvet, 3 Sikker.

export const STATUS = ['Ny', 'Hørt', 'Øvet', 'Sikker'];
const MIN = 60 * 1000, DAG = 24 * 60 * MIN;

export function tomPost() {
  return { s: 0, due: 0, iv: 0, r: 0, f: 0, sidst: 0 };
}

export function post(fremskridt, id) {
  return fremskridt[id] || tomPost();
}

export function markerHoert(fremskridt, id, nu) {
  const p = { ...post(fremskridt, id) };
  if (p.s < 1) p.s = 1;
  p.sidst = nu;
  fremskridt[id] = p;
  return p;
}

// Rigtigt svar flytter et trin op, men Sikker kræver, at sætningen var forfalden (dvs. husket over tid).
export function markerSvar(fremskridt, id, rigtig, nu) {
  const p = { ...post(fremskridt, id) };
  p.sidst = nu;
  if (rigtig) {
    p.r++;
    if (p.s < 2) { p.s = 2; p.iv = 1; }
    else if (p.due <= nu) { p.s = 3; p.iv = Math.min(60, Math.max(1, p.iv) * 2 + 1); }
    p.due = nu + p.iv * DAG;
  } else {
    p.f++;
    p.s = Math.max(1, p.s - 1);
    p.iv = 0;
    p.due = nu + 10 * MIN;
  }
  fremskridt[id] = p;
  return p;
}

// Hvilke kategorier er slået til ud fra indstillinger.
export function aktiveKategorier(bank, indst) {
  const temaerFra = new Set(indst.temaerFra || []);
  const katFra = new Set(indst.kategorierFra || []);
  const tilvalg = new Set(indst.tilvalg || []);
  return bank.kategorier.filter(k => !temaerFra.has(k.tema) && !katFra.has(k.id) && (!k.tilvalg || tilvalg.has(k.id)));
}

// Hvad turen fokuserer på: et bestemt undertema (»k:12«), et overtema (»byrder«) eller automatisk.
// Et bevidst valgt undertema bruges, også selv om det er slået fra eller er et svært tema,
// og så kommer alle runder fra det undertema (streng).
export function fokusKategorier(bank, fremskridt, indst) {
  const f = indst.fokus || 'auto';
  if (f.startsWith('k:')) {
    const k = bank.kategorier.find(k => k.id === +f.slice(2));
    if (k) return { ids: new Set([k.id]), navn: k.navn, type: 'kategori', streng: true };
  }
  const temaId = f.startsWith('k:') ? fokusTema(bank, fremskridt, { ...indst, fokus: 'auto' }) : fokusTema(bank, fremskridt, indst);
  if (!temaId) return { ids: new Set(), navn: '', type: 'tema', streng: false };
  // Et bevidst valgt overtema bruges, også selv om det eller dets undertemaer er slået fra i indstillingerne.
  // Svære temaer kræver stadig tilvalg.
  const valgt = f !== 'auto' && !f.startsWith('k:');
  const kilde = valgt ? aktiveKategorier(bank, { ...indst, temaerFra: [], kategorierFra: [] }) : aktiveKategorier(bank, indst);
  const ids = kilde.filter(k => k.tema === temaId).map(k => k.id);
  const navn = (bank.temaer.find(t => t.id === temaId) || {}).navn || '';
  return { ids: new Set(ids), navn, type: 'tema', tema: temaId, streng: false };
}

export function alleSaetninger(bank, kategorier) {
  const ud = [];
  for (const k of kategorier) for (const s of k.saetninger) ud.push({ ...s, kategori: k.id, tema: k.tema });
  return ud;
}

// Alle kategorier, som en sætningstekst findes i (dubletter som »Jeg ser dig.«).
export function kategorierForTekst(bank, tekst) {
  const ids = [];
  for (const k of bank.kategorier) if (k.saetninger.some(s => s.tekst === tekst)) ids.push(k.id);
  return ids;
}

export function temaStatus(bank, fremskridt, temaId) {
  const tal = [0, 0, 0, 0];
  for (const k of bank.kategorier) if (k.tema === temaId) for (const s of k.saetninger) tal[post(fremskridt, s.id).s]++;
  const total = tal.reduce((a, b) => a + b, 0);
  return { tal, total, oevetAndel: total ? (tal[2] + tal[3]) / total : 0 };
}

// Fokustema: det første aktive tema (i rækkefølge), hvor under 60 % er Øvet eller Sikker.
export function fokusTema(bank, fremskridt, indst) {
  if (indst.fokus && indst.fokus !== 'auto') return indst.fokus;
  const aktive = new Set(aktiveKategorier(bank, indst).map(k => k.tema));
  const kandidater = bank.temaer.filter(t => aktive.has(t.id));
  if (!kandidater.length) return null;
  const foerste = kandidater.find(t => temaStatus(bank, fremskridt, t.id).oevetAndel < 0.6);
  if (foerste) return foerste.id;
  return kandidater.slice().sort((a, b) => temaStatus(bank, fremskridt, a.id).oevetAndel - temaStatus(bank, fremskridt, b.id).oevetAndel)[0].id;
}

// Sætninger til passiv lytning i et tema: nye først, derefter dem, der er hørt længst siden.
// katIds: Set med kategori-id'er, der skal lyttes til.
export function passivKoe(bank, fremskridt, indst, katIds) {
  const ks = bank.kategorier.filter(k => katIds.has(k.id));
  return alleSaetninger(bank, ks).sort((a, b) => {
    const pa = post(fremskridt, a.id), pb = post(fremskridt, b.id);
    return pa.s - pb.s || pa.sidst - pb.sidst;
  });
}

// Næste sætning til en aktiv runde.
// 1) forfaldne sætninger (alle aktive kategorier, eller kun fokus hvis streng), 2) hørte/nye i fokus, 3) resten.
// katIds: Set med fokus-kategorier.
export function naesteAktive(bank, fremskridt, indst, katIds, nu, brugt = new Set(), tilfaeldig = Math.random, streng = false) {
  const kilde = streng ? bank.kategorier.filter(k => katIds.has(k.id)) : aktiveKategorier(bank, indst);
  const alle = alleSaetninger(bank, kilde).filter(s => !brugt.has(s.id));
  const forfaldne = alle.filter(s => { const p = post(fremskridt, s.id); return p.s >= 2 && p.due <= nu; })
    .sort((a, b) => post(fremskridt, a.id).due - post(fremskridt, b.id).due);
  if (forfaldne.length) return { saetning: forfaldne[0], grund: 'repetition' };
  const fokus = alle.filter(s => katIds.has(s.kategori) && post(fremskridt, s.id).s <= 1);
  const hoerte = fokus.filter(s => post(fremskridt, s.id).s === 1);
  const pulje = hoerte.length ? hoerte : fokus;
  if (pulje.length) return { saetning: pulje[Math.floor(tilfaeldig() * pulje.length)], grund: 'ny' };
  const rest = alle.filter(s => post(fremskridt, s.id).s < 3);
  if (rest.length) return { saetning: rest[Math.floor(tilfaeldig() * rest.length)], grund: 'oevelse' };
  if (alle.length) return { saetning: alle[Math.floor(tilfaeldig() * alle.length)], grund: 'oevelse' };
  return null;
}

export function antalForfaldne(bank, fremskridt, indst, nu) {
  return alleSaetninger(bank, aktiveKategorier(bank, indst)).filter(s => { const p = post(fremskridt, s.id); return p.s >= 2 && p.due <= nu; }).length;
}

// Dage i træk med mindst én tur (lokal dato).
export function dageITraek(historik, nu) {
  const dage = new Set(historik.map(h => lokalDato(h.start)));
  let n = 0;
  const d = new Date(nu);
  if (!dage.has(lokalDato(d.getTime()))) d.setDate(d.getDate() - 1);
  while (dage.has(lokalDato(d.getTime()))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

export function lokalDato(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
