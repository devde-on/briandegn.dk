// Skærmene: start, fremskridt, indstillinger, data og selve turen.
import { VERSION } from './version.js?v=2026-12-08-9e7a713';
import { lager } from './lager.js?v=2026-12-08-9e7a713';
import { logFejl, fejlrapport, rydGammelTalelog } from './log.js?v=2026-12-08-9e7a713';
import * as tale from './tale.js?v=2026-12-08-9e7a713';
import { Tur } from './tur.js?v=2026-12-08-9e7a713';
import { temaStatus, fokusKategorier, antalForfaldne, dageITraek, STATUS, post } from './plan.js?v=2026-12-08-9e7a713';
import { normaliser, tolkUdtale } from './tekst.js?v=2026-12-08-9e7a713';
import { MODELLER, STANDARD_MODEL, vurderMedAI } from './ai.js?v=2026-12-08-9e7a713';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
let bank = null, tur = null;

async function hentBank() {
  const r = await fetch('data/saetningsbank.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('Kunne ikke hente sætningsbanken (' + r.status + ')');
  return r.json();
}

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// Valg i to trin: først overtema, så »Hele overtemaet« eller ét undertema.
// Værdien er et tema-id, »k:ID« for et undertema eller »auto«.
function tegnToTrin(prefix, vaerdi, medAuto) {
  const t = $(prefix + '-tema');
  t.innerHTML = (medAuto ? '<option value="auto">Automatisk (anbefalet)</option>' : '') + bank.temaer.map(x => `<option value="${x.id}">${esc(x.navn)}</option>`).join('');
  let tema = vaerdi, kat = '';
  if (vaerdi && vaerdi.startsWith('k:')) { const k = bank.kategorier.find(k => k.id === +vaerdi.slice(2)); tema = k && k.tema; kat = vaerdi; }
  t.value = tema && [...t.options].some(o => o.value === tema) ? tema : t.options[0].value;
  fyldUndertemaer(prefix);
  $(prefix + '-under').value = kat;
}
function fyldUndertemaer(prefix) {
  const tema = $(prefix + '-tema').value, u = $(prefix + '-under');
  $(prefix + '-under-felt').hidden = tema === 'auto';
  u.innerHTML = tema === 'auto' ? '' : '<option value="">Hele overtemaet</option>'
    + bank.kategorier.filter(k => k.tema === tema).map(k => `<option value="k:${k.id}">${esc(k.navn)}${k.tilvalg ? ' (svært tema)' : ''}</option>`).join('');
}
function laesToTrin(prefix) {
  const tema = $(prefix + '-tema').value;
  return tema === 'auto' ? 'auto' : ($(prefix + '-under').value || tema);
}

function visStemmer(indst = lager.indst()) {
  const s = tale.danskeStemmer();
  $('stemme').innerHTML = '<option value="">Automatisk</option>' + s.map(v => `<option value="${esc(v.navn)}">${esc(v.navn)}${v.lokal ? '' : ' (net)'}</option>`).join('');
  $('stemme').value = s.some(v => v.navn === indst.stemme) ? indst.stemme : '';
  tale.saetStemme(indst.stemme);
}

// »Sætning først«: vælg mindst 4 overtemaer at gætte imellem, før START.
const GAET_MIN = 4;
function visGaetValg() {
  const valgt = new Set(lager.indst().gaetTemaer || []);
  $('gaet-temaer').innerHTML = bank.temaer.map(t => `<label class="tjek"><input type="checkbox" data-gaet="${t.id}" ${valgt.has(t.id) ? 'checked' : ''}> ${esc(t.navn)}</label>`).join('');
  opdaterGaetStart();
  $('gaet-valg').hidden = false;
}
function opdaterGaetStart() {
  const n = document.querySelectorAll('[data-gaet]:checked').length;
  $('gaet-start').disabled = n < GAET_MIN;
  $('gaet-start').textContent = n < GAET_MIN ? `Vælg ${GAET_MIN - n} mere` : 'START';
}

function visStart() {
  const f = lager.fremskridt(), indst = lager.indst(), nu = Date.now();
  const fokus = fokusKategorier(bank, f, indst);
  const forf = antalForfaldne(bank, f, indst, nu);
  const dage = dageITraek(lager.historik(), nu);
  const dele = [];
  if (fokus.navn) dele.push('Tema: ' + fokus.navn);
  if (forf) dele.push(forf + ' til repetition');
  if (dage) dele.push(dage + (dage === 1 ? ' dag' : ' dage') + ' i træk');
  $('dagens').textContent = dele.join(' · ');
  const valgt = indst.fokus && indst.fokus !== 'auto';
  $('fokus-info').hidden = !valgt;
  if (valgt) $('fokus-navn').textContent = fokus.navn;

  const fra = new Set(indst.temaerFra), tilv = new Set(indst.tilvalg);
  $('status').innerHTML = bank.temaer.map(t => {
    const st = temaStatus(bank, f, t.id);
    const pct = i => (st.tal[i] / st.total * 100).toFixed(1) + '%';
    const slaaetFra = fra.has(t.id);
    return `<div class="rk"${slaaetFra ? ' style="opacity:.5"' : ''}><div class="rk-top"><span>${esc(t.navn)}</span><span class="mute">${st.tal[2] + st.tal[3]} af ${st.total} øvet</span></div>
      <div class="bjaelke" role="img" aria-label="${esc(t.navn)}: ${st.tal[1]} hørt, ${st.tal[2]} øvet, ${st.tal[3]} sikker af ${st.total}"><span class="s3" style="width:${pct(3)}"></span><span class="s2" style="width:${pct(2)}"></span><span class="s1" style="width:${pct(1)}"></span></div></div>`;
  }).join('');

  const form = $('indst');
  for (const n of ['tempo', 'pauseSek']) form.elements[n].value = String(indst[n]);
  tegnToTrin('oev', indst.fokus || 'auto', true);
  // »Bare lyt«: samme valg som fokus, men uden »automatisk«. Husker sidste valg; ellers det tema, turen ville øve.
  tegnToTrin('lyt', indst.lytValg || (fokus.type === 'kategori' ? indst.fokus : fokus.tema) || bank.temaer[0].id, false);
  const katFra = new Set(indst.kategorierFra || []);
  $('temaer').innerHTML = bank.temaer.map(t => {
    const kats = bank.kategorier.filter(k => k.tema === t.id && !k.tilvalg);
    const valgte = kats.filter(k => !katFra.has(k.id)).length;
    return `<details class="vaelg-tema"><summary><label class="tjek" onclick="event.stopPropagation()"><input type="checkbox" data-tema-til="${t.id}" ${fra.has(t.id) ? '' : 'checked'}> ${esc(t.navn)}</label><span class="mute lille">${valgte} af ${kats.length} undertemaer</span></summary>
      <div class="vaelg-kat">${kats.map(k => `<label class="tjek"><input type="checkbox" data-kat-til="${k.id}" ${katFra.has(k.id) ? '' : 'checked'} ${fra.has(t.id) ? 'disabled' : ''}> ${esc(k.navn)}</label>`).join('')}</div></details>`;
  }).join('');
  $('tilvalg').innerHTML = bank.kategorier.filter(k => k.tilvalg).map(k => `<label class="tjek"><input type="checkbox" data-tilvalg="${k.id}" ${tilv.has(k.id) ? 'checked' : ''}> ${esc(k.navn)}</label>`).join('');
  $('talelog').checked = !!indst.talelog;
  visStemmer(indst);
  if (document.activeElement !== $('udtale')) $('udtale').value = indst.udtale || '';
  tale.saetUdtale(tolkUdtale(indst.udtale));
  const oev = new Set((indst.oevelser || []).filter(x => x !== 'gentag'));
  const spil = oev.size === 1 ? [...oev][0] : oev.size === 2 ? 'blandet' : '';
  for (const r of document.querySelectorAll('[name=spil]')) r.checked = r.value === spil;
  $('ai-model').innerHTML = MODELLER.map(m => `<option value="${m.id}">${esc(m.navn)}</option>`).join('');
  $('ai-model').value = indst.aiModel || STANDARD_MODEL;
  // Statuslinjen viser standardteksten, indtil en knap har skrevet en besked (aiBesked).
  if (!aiBesked) $('ai-status').textContent = lager.aiNoegle() ? 'Der er gemt en nøgle. AI bruges til »Giv mig en sætning«.' : 'Ingen nøgle. Appen bruger den enkle sammenligning.';

  const adv = [];
  if (!tale.kanOplaese()) adv.push('Din browser kan ikke læse op. Brug Chrome på Android.');
  if (!tale.kanGenkende()) adv.push('Din browser understøtter ikke talegenkendelse. Øvelserne kører i testtilstand med tekstfelt.');
  $('advarsel').hidden = !adv.length;
  $('advarsel').textContent = adv.join(' ');
}

// Navigation med burgermenu. Siderne vælges via #oev, #saetninger, #indstillinger og #data.
const VISNINGER = { oev: 'Sætningsarbejde', saetninger: 'Sætninger', indstillinger: 'Indstillinger', data: 'Data og fejl' };
function menu(aaben) {
  $('menu').hidden = !aaben;
  $('menu-knap').setAttribute('aria-expanded', String(aaben));
}
function visVisning() {
  const navn = VISNINGER[location.hash.slice(1)] ? location.hash.slice(1) : 'oev';
  for (const el of document.querySelectorAll('[data-visning]')) el.hidden = el.dataset.visning !== navn;
  for (const a of document.querySelectorAll('[data-til]')) { if (a.dataset.til === navn) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  $('topbar-titel').textContent = VISNINGER[navn];
  menu(false);
  if (navn === 'saetninger') visBank();
  visStart();
  window.scrollTo(0, 0);
}

// Sætningerne på skrift: temaer folder ud med kategorier og sætninger. Søgning åbner temaer med fund.
function fremhaev(tekst, ordListe) {
  let html = esc(tekst);
  for (const o of ordListe) {
    if (o.length < 2) continue;
    const re = new RegExp('(' + o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
    html = html.replace(re, '<mark>$1</mark>');
  }
  return html;
}
// Husker hvilke temaer brugeren har foldet ud (uafhængigt af søgning, som midlertidigt åbner alle med fund).
const aabneTemaer = new Set();
const aabneKat = new Set();
function visBank() {
  const f = lager.fremskridt();
  const q = normaliser($('soeg').value);
  const ordListe = q ? q.split(' ') : [];
  const passer = t => !q || ordListe.every(o => normaliser(t).includes(o));
  const aabne = aabneTemaer;
  let fund = 0;
  $('bank').innerHTML = bank.temaer.map(t => {
    const kats = bank.kategorier.filter(k => k.tema === t.id).map(k => {
      const ss = k.saetninger.filter(s => passer(s.tekst) || passer(k.navn));
      if (!ss.length) return '';
      fund += ss.length;
      const katAaben = q || aabneKat.has(k.id) ? ' open' : '';
      return `<details class="kat" data-kat="${k.id}"${katAaben}><summary class="kat-top"><span class="kat-navn">${esc(k.navn)}${k.tilvalg ? ' <span class="tilvalg-maerke">(svært tema)</span>' : ''}<span class="kat-antal">${q ? ss.length + ' af ' : ''}${k.saetninger.length} sætninger</span></span><span class="knaprk"><button class="oev-knap" data-lyt="k:${k.id}">Lyt</button><button class="oev-knap" data-oev="k:${k.id}">Øv dette</button></span></summary><ul>${ss.map(s => {
        const st = post(f, s.id).s;
        return `<li><span class="prik${st ? ' s' + st : ''}" title="${STATUS[st]}" aria-label="${STATUS[st]}"></span><span>${fremhaev(s.tekst, ordListe)}</span></li>`;
      }).join('')}</ul></details>`;
    }).join('');
    if (!kats) return '';
    const antal = bank.kategorier.filter(k => k.tema === t.id).reduce((n, k) => n + k.saetninger.length, 0);
    const aaben = q || aabne.has(t.id) ? ' open' : '';
    return `<details class="tema" data-tema="${t.id}"${aaben}><summary>${esc(t.navn)}<span class="tema-antal">${antal} sætninger</span></summary><span class="knaprk hele"><button class="oev-knap" data-lyt="${t.id}">Lyt til hele temaet</button><button class="oev-knap" data-oev="${t.id}">Øv hele temaet</button></span>${kats}</details>`;
  }).join('') || '<p class="mute">Ingen sætninger passer til søgningen.</p>';
  $('soeg-antal').textContent = q ? `${fund} ${fund === 1 ? 'sætning' : 'sætninger'} fundet` : '';
}

function gemIndstFraForm() {
  const form = $('indst'), i = lager.indst();
  i.tempo = +form.elements.tempo.value;
  i.pauseSek = +form.elements.pauseSek.value;
  i.temaerFra = [...document.querySelectorAll('[data-tema-til]')].filter(x => !x.checked).map(x => x.dataset.temaTil);
  i.kategorierFra = [...document.querySelectorAll('[data-kat-til]')].filter(x => !x.checked).map(x => +x.dataset.katTil);
  i.tilvalg = [...document.querySelectorAll('[data-tilvalg]')].filter(x => x.checked).map(x => +x.dataset.tilvalg);
  lager.gemIndst(i);
  visStart();
}

const FASER = { velkomst: 'Start', runder: 'Øvelse', afrunding: 'Slut', passiv: 'Lytning', lyt: 'Lytning' };
// Tekstvisning under lytning, som sangtekster i Spotify: aktuel sætning fremhæves og rulles i midten.
// Ruller brugeren selv, venter den automatiske rulning, indtil »Tilbage til nu« trykkes eller 6 sekunder er gået.
let brugerRul = 0, aktuelNr = -1;
let aiBesked = false;
function aiStatus(t) { aiBesked = true; $('ai-status').textContent = t; }
const RUL_PAUSE = 6000;
function rulTilAktuel(glat = true) {
  const li = $('tur-liste').querySelector('li.nu');
  if (li) li.scrollIntoView({ block: 'center', behavior: glat ? 'smooth' : 'auto' });
  $('tur-nu').hidden = true;
}
let listeAntal = 0;
// Tæller øverst: sætninger tilbage i køen (inkl. den der læses nu), og i parentes det samlede antal.
function visTaeller(nr) {
  const t = $('tur-taeller');
  t.hidden = !listeAntal;
  if (listeAntal) t.textContent = `${listeAntal - nr} (${listeAntal})`;
}
function markerNr(nr) {
  aktuelNr = nr;
  visTaeller(nr);
  for (const li of $('tur-liste').querySelectorAll('li[data-nr]')) {
    const n = +li.dataset.nr;
    li.classList.toggle('nu', n === nr);
    li.classList.toggle('foer', n < nr);
    if (n === nr) li.setAttribute('aria-current', 'true'); else li.removeAttribute('aria-current');
  }
  if (Date.now() - brugerRul > RUL_PAUSE) rulTilAktuel();
}
// Spilskærmen: knap der viser sætningerne i det undertema, runden handler om.
let turKat = null;
function visKatKnap(id) {
  turKat = id;
  $('tur-vis-kat').hidden = !id;
  if (!id) $('tur-kat').hidden = true;
  else if (!$('tur-kat').hidden) visKatListe();
}
function visKatListe() {
  const k = bank.kategorier.find(k => k.id === turKat); if (!k) return;
  $('tur-kat-navn').textContent = k.navn;
  $('tur-kat-liste').innerHTML = k.saetninger.map(s => `<li>${esc(s.tekst)}</li>`).join('');
  $('tur-kat').hidden = false;
}
const ui = {
  pause(til) {
    const b = $('tur-pause');
    b.classList.toggle('pauset', !!til);
    b.setAttribute('aria-label', til ? 'Fortsæt' : 'Pause');
    b.title = til ? 'Fortsæt' : 'Pause';
    $('tur-fase').textContent = til ? 'Pause' : FASER[tur && tur.fase] || '';
  },
  visListe(linjer) {
    $('tur-pause').hidden = !linjer;
    const ol = $('tur-liste');
    brugerRul = 0; aktuelNr = -1;
    listeAntal = linjer ? linjer.length : 0;
    visTaeller(0);
    if (!linjer) { ol.hidden = true; ol.innerHTML = ''; $('tur-tekst').hidden = false; $('tur-nu').hidden = true; return; }
    let forrige = null;
    ol.innerHTML = linjer.map((x, i) => {
      const kat = x.kategori !== forrige ? `<li class="lyrik-kat" aria-hidden="true">${esc(x.kategori)}</li>` : '';
      forrige = x.kategori;
      return kat + `<li data-nr="${i}"><button type="button">${esc(x.tekst)}</button></li>`;
    }).join('');
    ol.hidden = false; $('tur-tekst').hidden = true;
    ol.scrollTop = 0;
  },
  vis(x) {
    if ('nr' in x && !$('tur-liste').hidden) markerNr(x.nr);
    if ('kat' in x) visKatKnap(x.kat);
    if (x.fase) $('tur-fase').textContent = FASER[x.fase] || '';
    if ('tekst' in x) $('tur-tekst').textContent = x.tekst;
    if ('info' in x) $('tur-info').textContent = x.info || '';
    if ('hoert' in x) $('tur-hoert').textContent = x.hoert ? 'Hørt: »' + x.hoert + '«' : '';
    if ('lytter' in x) $('tur-lytter').hidden = !x.lytter;
    if ('resultat' in x) $('tur').className = 'skaerm moerk res-' + x.resultat;
    else if ('tekst' in x) $('tur').className = 'skaerm moerk';
  },
  slut() {},
};

let svarLoefte = null, hjemEfterTur = false;
const tekstTilstand = params.has('tekst') || !tale.kanGenkende();
if (tekstTilstand) {
  tale.brugTekstKilde(() => new Promise(res => { svarLoefte = res; $('svar').value = ''; $('svar').focus(); }));
  $('svar-form').addEventListener('submit', e => {
    e.preventDefault();
    if (svarLoefte) { const r = svarLoefte; svarLoefte = null; r($('svar').value.trim()); }
  });
}

async function startTur(kunLyt = null) {
  tale.klargoer();
  tale.genoptag();
  rydGammelTalelog();
  // Turen får sit eget punkt i browserhistorikken, så telefonens tilbage-knap stopper den og går til forsiden.
  history.pushState(null, '', '#tur');
  $('start').hidden = true; $('tur').hidden = false;
  $('svar-form').hidden = !tekstTilstand;
  ui.vis({ tekst: '', info: '', hoert: '', lytter: false, kat: null });
  const indst = lager.indst();
  await tale.holdVaagen();
  const overstyr = {};
  if (params.has('turmin')) overstyr.turMinutter = +params.get('turmin');
  if (kunLyt) overstyr.kunLyt = kunLyt;
  const noegle = lager.aiNoegle();
  const ai = noegle ? x => vurderMedAI({ ...x, noegle, model: lager.indst().aiModel || STANDARD_MODEL }) : null;
  tur = new Tur({ bank, lager, tale, ui, ai, overstyr });
  // Ratknap/headsetknap er altid slået til (indstillingen er fjernet 8.12.2026).
  tale.startRatknap(n => tur && tur.knap(n));
  try { await tur.koer(); }
  catch (e) { logFejl('tur-fejl', e.message); }
  finally {
    if (svarLoefte) { svarLoefte(null); svarLoefte = null; }
    tale.slipVaagen(); tale.stopRatknap();
    tur = null;
    $('tur').hidden = true; $('start').hidden = false;
    if (location.hash === '#tur' && !hjemEfterTur) history.back();          // Stop: tilbage hvor turen startede
    else { history.replaceState(null, '', '#oev'); visVisning(); }       // Hjem eller telefonens tilbage-knap
    hjemEfterTur = false;
    visStart();
  }
}

function bekraeft(tekst) {
  return new Promise(res => {
    $('bekraeft-tekst').textContent = tekst; $('bekraeft').hidden = false;
    const luk = v => { $('bekraeft').hidden = true; res(v); };
    $('bekraeft-ja').onclick = () => luk(true); $('bekraeft-nej').onclick = () => luk(false);
  });
}

async function kopier(tekst, besked) {
  try { await navigator.clipboard.writeText(tekst); $('data-besked').textContent = besked; }
  catch { $('data-besked').textContent = 'Kunne ikke kopiere automatisk.'; }
}

function bind() {
  $('start-tur').addEventListener('click', () => {
    const o = lager.indst().oevelser || [];
    if (o.length === 1 && o[0] === 'tema') visGaetValg(); else startTur();
  });
  $('gaet-temaer').addEventListener('change', opdaterGaetStart);
  $('gaet-alle').addEventListener('click', () => { for (const x of document.querySelectorAll('[data-gaet]')) x.checked = true; opdaterGaetStart(); });
  $('gaet-fortryd').addEventListener('click', () => { $('gaet-valg').hidden = true; });
  $('gaet-start').addEventListener('click', () => {
    const valgt = [...document.querySelectorAll('[data-gaet]')].filter(x => x.checked).map(x => x.dataset.gaet);
    if (valgt.length < GAET_MIN) return;
    lager.gemIndst({ ...lager.indst(), gaetTemaer: valgt });
    $('gaet-valg').hidden = true;
    startTur();
  });
  $('bare-lyt').addEventListener('click', () => startTur(laesToTrin('lyt') || true));
  const gemLyt = () => lager.gemIndst({ ...lager.indst(), lytValg: laesToTrin('lyt') });
  $('lyt-tema').addEventListener('change', () => { fyldUndertemaer('lyt'); gemLyt(); });
  $('lyt-under').addEventListener('change', gemLyt);
  const gemOev = () => { lager.gemIndst({ ...lager.indst(), fokus: laesToTrin('oev') }); visStart(); };
  $('oev-tema').addEventListener('change', () => { fyldUndertemaer('oev'); gemOev(); });
  $('oev-under').addEventListener('change', gemOev);
  $('tur-vis-kat').addEventListener('click', () => { if ($('tur-kat').hidden) visKatListe(); else $('tur-kat').hidden = true; });
  $('tur-kat-luk').addEventListener('click', () => { $('tur-kat').hidden = true; });
  // Stemme og udtale (uden for form#indst's generelle gem, så tekstfeltet ikke mister fokus).
  if (tale.kanOplaese()) speechSynthesis.addEventListener('voiceschanged', () => visStemmer());
  $('stemme').addEventListener('change', e => { lager.gemIndst({ ...lager.indst(), stemme: e.target.value }); tale.saetStemme(e.target.value); });
  $('udtale').addEventListener('input', e => { lager.gemIndst({ ...lager.indst(), udtale: e.target.value }); tale.saetUdtale(tolkUdtale(e.target.value)); });
  $('stemme-test').addEventListener('click', async () => {
    tale.klargoer(); tale.genoptag(); tale.saetStemme(lager.indst().stemme);
    await tale.sig('Jeg ser dig. Din plads er her. Du er min mor, og jeg er dit barn.', lager.indst().tempo);
  });
  $('spilvalg').addEventListener('change', e => {
    const v = e.target.value;
    lager.gemIndst({ ...lager.indst(), oevelser: v === 'blandet' ? ['tema', 'saetning'] : [v] });
    visStart();
  });
  // Hjem: under en tur stopper den først og går så til forsiden.
  $('tur-hjem').addEventListener('click', () => {
    hjemEfterTur = true;
    if (svarLoefte) { svarLoefte(null); svarLoefte = null; }
    tur && tur.stop();
  });
  // Tekstvisningen: tryk på en sætning spoler dertil, egen rulning pauser den automatiske.
  const liste = $('tur-liste');
  for (const ev of ['touchstart', 'wheel', 'pointerdown']) liste.addEventListener(ev, () => { brugerRul = Date.now(); }, { passive: true });
  liste.addEventListener('scroll', () => { if (Date.now() - brugerRul < RUL_PAUSE) $('tur-nu').hidden = false; }, { passive: true });
  liste.addEventListener('click', e => {
    const li = e.target.closest('li[data-nr]'); if (!li || !tur) return;
    brugerRul = 0;
    tur.spolTil(+li.dataset.nr);
  });
  $('tur-nu').addEventListener('click', () => { brugerRul = 0; rulTilAktuel(); });
  // AI-nøgle
  $('ai-gem').addEventListener('click', () => {
    const n = $('ai-noegle').value.trim();
    if (!n) { aiStatus('Indsæt nøglen først.'); return; }
    lager.gemAiNoegle(n); $('ai-noegle').value = '';
    aiStatus('Nøglen er gemt på telefonen. Tryk Test for at prøve den.');
  });
  $('ai-slet').addEventListener('click', () => { lager.gemAiNoegle(''); aiStatus('Nøglen er slettet.'); });
  $('ai-model').addEventListener('change', e => lager.gemIndst({ ...lager.indst(), aiModel: e.target.value }));
  $('ai-test').addEventListener('click', async () => {
    const noegle = lager.aiNoegle();
    if (!noegle) { aiStatus('Gem en nøgle først.'); return; }
    aiStatus('Tester …');
    const k = bank.kategorier.find(k => k.id === 1);
    const t0 = Date.now();
    const r = await vurderMedAI({ noegle, model: lager.indst().aiModel || STANDARD_MODEL, kategoriNavn: k.navn, saetninger: k.saetninger, alternativer: ['jeg kan godt se dig'] });
    const sek = ((Date.now() - t0) / 1000).toFixed(1);
    if (r.fejl) { logFejl('ai-test', r.fejl); aiStatus('Det virkede ikke (' + ({ 'http-401': 'nøglen blev afvist', 'http-429': 'for mange kald eller brugsgrænse nået', net: 'ingen forbindelse', tidsgraense: 'svaret tog for lang tid' }[r.fejl] || r.fejl) + ').'); }
    else aiStatus(`Det virker. Svar efter ${sek} sekunder: ${r.rigtig ? 'godkendt' : 'ikke godkendt'}${r.kommentar ? ' (' + r.kommentar + ')' : ''}.`);
  });
  $('menu-knap').addEventListener('click', () => menu($('menu').hidden));
  window.addEventListener('hashchange', () => {
    if (tur && location.hash !== '#tur') {
      // Telefonens tilbage-knap under en tur: stop og gå til forsiden.
      hjemEfterTur = true;
      if (svarLoefte) { svarLoefte(null); svarLoefte = null; }
      tur.stop();
      return;
    }
    visVisning();
  });
  $('soeg').addEventListener('input', visBank);
  $('bank').addEventListener('toggle', e => {
    if ($('soeg').value.trim()) return;
    const d = e.target; if (!d.dataset) return;
    if (d.dataset.tema) { if (d.open) aabneTemaer.add(d.dataset.tema); else aabneTemaer.delete(d.dataset.tema); }
    if (d.dataset.kat) { const id = +d.dataset.kat; if (d.open) aabneKat.add(id); else aabneKat.delete(id); }
  }, true);
  // »Øv dette« på sætningssiden sætter fokus og går til Øv.
  $('bank').addEventListener('click', e => {
    const l = e.target.closest('[data-lyt]');
    if (l) { e.preventDefault(); startTur(l.dataset.lyt); return; }
    const b = e.target.closest('[data-oev]'); if (!b) return;
    e.preventDefault();
    lager.gemIndst({ ...lager.indst(), fokus: b.dataset.oev });
    location.hash = '#oev';
  });
  $('fokus-nulstil').addEventListener('click', () => { lager.gemIndst({ ...lager.indst(), fokus: 'auto' }); visStart(); });
  $('tur-stop').addEventListener('click', () => { if (svarLoefte) { svarLoefte(null); svarLoefte = null; } tur && tur.stop(); });
  $('tur-pause').addEventListener('click', () => tur && tur.pause(!tur.pauset));
  $('tur-naeste').addEventListener('click', () => { if (svarLoefte) { svarLoefte('næste'); svarLoefte = null; } else tur && tur.knap('naeste'); });
  $('indst').addEventListener('change', gemIndstFraForm);
  $('talelog').addEventListener('change', e => { lager.gemIndst({ ...lager.indst(), talelog: e.target.checked }); if (!e.target.checked) lager.gemTalelog([]); });
  $('eksport').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(lager.eksport(), null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `saetningsarbejde-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    $('data-besked').textContent = 'Backup gemt i Overførsler.';
  });
  $('importer').addEventListener('change', async e => {
    const fil = e.target.files[0]; if (!fil) return;
    try {
      const data = JSON.parse(await fil.text());
      if (!(await bekraeft('Dit nuværende fremskridt bliver erstattet af backuppen. Fortsæt?'))) return;
      lager.importer(data); visStart(); $('data-besked').textContent = 'Backup hentet.';
    } catch (err) { logFejl('import', err.message); $('data-besked').textContent = 'Filen kunne ikke læses: ' + err.message; }
    e.target.value = '';
  });
  $('fejlrapport').addEventListener('click', () => kopier(fejlrapport(VERSION), 'Fejlrapporten er kopieret. Indsæt den i en besked til Claude.'));
  $('kopier-talelog').addEventListener('click', () => {
    const t = lager.talelog().map(x => `${new Date(x.ms).toISOString()} | ${x.lighed} | forventet: ${x.forventet} | hørt: ${x.hoert}`).join('\n');
    kopier(t || '(tom)', 'Talegenkendelsesloggen er kopieret.');
  });
  $('nulstil').addEventListener('click', async () => {
    if (await bekraeft('Vil du slette alt fremskridt, historik og indstillinger på denne telefon?')) { lager.nulstil(); visStart(); $('data-besked').textContent = 'Alt er nulstillet.'; }
  });
}

async function init() {
  $('version').textContent = VERSION;
  try { bank = await hentBank(); }
  catch (e) { logFejl('bank-hent', e.message); $('dagens').textContent = 'Sætningsbanken kunne ikke hentes. Tjek forbindelsen og genindlæs.'; return; }
  bind();
  visVisning();
  if ('serviceWorker' in navigator && !params.has('nosw') && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(e => logFejl('sw', e.message));
  }
  window.__klar = true;
}
init();
