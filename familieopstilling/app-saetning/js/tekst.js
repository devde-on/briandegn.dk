// Ren tekstlogik: normalisering, sammenligning af svar, temagenkendelse og stemmekommandoer.
// Ingen afhængigheder af browseren, så det kan testes med node.

export function normaliser(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[“”"'«»»«.,;:!?()\-–—…]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function ord(s) {
  const n = normaliser(s);
  return n ? n.split(' ') : [];
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// Lighed mellem to ord, 0 til 1.
export function ordLighed(a, b) {
  const m = Math.max(a.length, b.length);
  return m === 0 ? 1 : 1 - levenshtein(a, b) / m;
}

// Ord regnes for ens, hvis de ligner hinanden nok (talegenkendelse staver ofte lidt forkert).
function ens(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) <= 2) return false;
  return ordLighed(a, b) >= 0.75;
}

// Lighed mellem to sætninger på ordniveau, 0 til 1 (redigeringsafstand over ord).
export function saetningsLighed(forventet, hoert) {
  const a = ord(forventet), b = ord(hoert);
  if (!a.length) return b.length ? 0 : 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ens(a[i - 1], b[j - 1]) ? 0 : 1));
    }
    prev = cur;
  }
  return Math.max(0, 1 - prev[b.length] / a.length);
}

export const GRAENSE_GENTAG = 0.8;

// Bedste lighed blandt talegenkendelsens alternativer.
export function vurderGentagelse(forventet, alternativer) {
  let bedst = 0, tekst = '';
  for (const alt of alternativer || []) {
    const l = saetningsLighed(forventet, alt);
    if (l > bedst) { bedst = l; tekst = alt; }
  }
  return { lighed: bedst, rigtig: bedst >= GRAENSE_GENTAG, hoert: tekst };
}

// Finder nøgleord (hele ord eller fraser) i en ytring. Enkeltord matches også med lille stavefejl.
function findesI(ytringOrd, noegle) {
  const n = ord(noegle);
  if (!n.length) return false;
  for (let i = 0; i + n.length <= ytringOrd.length; i++) {
    let ok = true;
    for (let j = 0; j < n.length; j++) {
      const a = ytringOrd[i + j], b = n[j];
      if (!(a === b || (n.length === 1 && b.length >= 4 && ens(a, b)))) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

// Hvilket tema? Returnerer point: 2 = rigtig kategori, 1 = rigtigt tema, 0 = forkert.
// rigtigeKategorier: alle kategori-id'er, som sætningen findes i (dubletter godkendes).
export function vurderTema(bank, rigtigeKategorier, alternativer) {
  const rigtigeTemaer = new Set(rigtigeKategorier.map(id => bank.kategorier.find(k => k.id === id).tema));
  let resultat = { point: 0, kategori: null, tema: null, hoert: (alternativer || [])[0] || '' };
  for (const alt of alternativer || []) {
    const yo = ord(alt);
    if (!yo.length) continue;
    // Find det længste nøgleord, der rammer. Ved lige længde vinder en rigtig kategori.
    let hit = null;
    const kandidat = (type, id, tema, noegle) => {
      if (!findesI(yo, noegle)) return;
      const laengde = ord(noegle).length * 100 + noegle.length;
      const rigtig = type === 'kategori' ? rigtigeKategorier.includes(id) : rigtigeTemaer.has(tema);
      if (!hit || laengde > hit.laengde || (laengde === hit.laengde && rigtig && !hit.rigtig)) {
        hit = { type, id, tema, laengde, rigtig };
      }
    };
    for (const k of bank.kategorier) for (const n of [k.navn, ...(k.noegleord || [])]) kandidat('kategori', k.id, k.tema, n);
    for (const t of bank.temaer) for (const n of [t.navn, ...(t.noegleord || [])]) kandidat('tema', null, t.id, n);
    if (!hit) continue;
    let point = 0;
    if (hit.type === 'kategori' && rigtigeKategorier.includes(hit.id)) point = 2;
    else if (rigtigeTemaer.has(hit.tema)) point = 1;
    if (point > resultat.point || !resultat.tema) {
      resultat = { point, kategori: hit.type === 'kategori' ? hit.id : null, tema: hit.tema, hoert: alt };
    }
    if (point === 2) break;
  }
  return resultat;
}

// Stemmekommandoer. Kun korte ytringer tolkes som kommandoer, så et svar ikke forveksles.
const KOMMANDOER = [
  ['stop', ['stop', 'stoppe', 'stands', 'afslut', 'slut']],
  ['naeste', ['næste', 'videre']],
  ['spring', ['spring over', 'spring', 'skip']],
  ['pas', ['pas', 'ved ikke', 'det ved jeg ikke', 'jeg ved det ikke', 'jeg ved ikke', 'aner det ikke', 'ingen anelse', 'sig det', 'svaret']],
  ['igen', ['igen', 'en gang til', 'gentag', 'hvad', 'hvad sagde du']],
  ['langsommere', ['langsommere', 'langsomt', 'roligere']],
  ['hurtigere', ['hurtigere']],
  ['gem', ['gem den', 'gem', 'gem sætningen']],
];

export function findKommando(alternativer) {
  for (const alt of alternativer || []) {
    const n = normaliser(alt);
    if (!n || n.split(' ').length > 4) continue;
    for (const [kommando, fraser] of KOMMANDOER) {
      for (const f of fraser) {
        if (n === f || n === 'tak ' + f || n.replace(/^(øh|øhm|okay|ok) /, '') === f) return kommando;
      }
    }
  }
  return null;
}

// »Giv mig en sætning«: bedømmer på mening frem for ordlyd (lokal tommelfingerregel uden internet).
// Små fyldord tæller ikke; ord matcher også ved bøjning (se/ser, mor/moren) og små stavefejl.
const FYLD = new Set('jeg du og i det at er en et til af på med den dig mig har for som så men vi de der min din mit dit mine dine os jer her nu også kan vil skal var være ham hende han hun sig sin sit om fra ud op hvad nej ja'.split(' '));
export function indholdsord(s) { return ord(s).filter(o => !FYLD.has(o)); }
function ordPasser(a, b) {
  if (ens(a, b)) return true;
  const [k, l] = a.length <= b.length ? [a, b] : [b, a];
  return k.length >= 2 && l.startsWith(k) && l.length - k.length <= 3;
}
function andelFundet(fra, i) {
  if (!fra.length) return 0;
  return fra.filter(a => i.some(b => ordPasser(a, b))).length / fra.length;
}
// Lighed i mening, 0 til 1: det bedste af ordlyd og overlap i indholdsord (begge veje).
export function meningsLighed(forventet, hoert) {
  const a = indholdsord(forventet), b = indholdsord(hoert);
  const ordlyd = saetningsLighed(forventet, hoert);
  if (!a.length || !b.length) return ordlyd;
  const daek = andelFundet(a, b), praecis = andelFundet(b, a);
  const f1 = daek + praecis ? 2 * daek * praecis / (daek + praecis) : 0;
  return Math.max(ordlyd, f1);
}
export const GRAENSE_MENING = 0.6;
export function vurderMening(saetninger, alternativer) {
  let bedst = { lighed: 0, saetning: null, hoert: (alternativer || [])[0] || '' };
  for (const alt of alternativer || []) for (const s of saetninger) {
    const l = meningsLighed(s.tekst, alt);
    if (l > bedst.lighed) bedst = { lighed: l, saetning: s, hoert: alt };
  }
  return { ...bedst, rigtig: bedst.lighed >= GRAENSE_MENING };
}

// Udtaleordbog: linjer som »din = dinn«. Hele ord erstattes (store/små bogstaver ligegyldigt) kun i det,
// der læses op; teksten på skærmen og bedømmelsen er uændret.
export function tolkUdtale(tekst) {
  return String(tekst || '').split('\n').map(l => l.split('=')).filter(d => d.length === 2 && d[0].trim() && d[1].trim())
    .map(([fra, til]) => ({ fra: fra.trim(), til: til.trim() }));
}
export function anvendUdtale(tekst, regler) {
  let t = String(tekst);
  for (const { fra, til } of regler || []) {
    const re = new RegExp('(^|[^\\p{L}])(' + fra.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')(?=$|[^\\p{L}])', 'giu');
    t = t.replace(re, (m, foer) => foer + til);
  }
  return t;
}
