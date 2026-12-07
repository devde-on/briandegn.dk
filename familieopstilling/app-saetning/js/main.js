// Skærmene: start, fremskridt, indstillinger, data og selve turen.
import { VERSION } from './version.js?v=2026-12-07-b68e38b';
import { lager } from './lager.js?v=2026-12-07-b68e38b';
import { logFejl, fejlrapport, rydGammelTalelog } from './log.js?v=2026-12-07-b68e38b';
import * as tale from './tale.js?v=2026-12-07-b68e38b';
import { Tur } from './tur.js?v=2026-12-07-b68e38b';
import { temaStatus, fokusKategorier, antalForfaldne, dageITraek, STATUS, post } from './plan.js?v=2026-12-07-b68e38b';
import { normaliser } from './tekst.js?v=2026-12-07-b68e38b';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
let bank = null, tur = null;

async function hentBank() {
  const r = await fetch('data/saetningsbank.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('Kunne ikke hente sætningsbanken (' + r.status + ')');
  return r.json();
}

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function visStart() {
  const f = lager.fremskridt(), indst = lager.indst(), nu = Date.now();
  const fokus = fokusKategorier(bank, f, indst);
  const forf = antalForfaldne(bank, f, indst, nu);
  const dage = dageITraek(lager.historik(), nu);
  const dele = [];
  if (fokus.navn) dele.push('Næste tur: ' + fokus.navn);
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
  for (const n of ['turMinutter', 'opvarmningMinutter', 'tempo', 'pauseSek']) form.elements[n].value = String(indst[n]);
  form.elements.ratknap.checked = !!indst.ratknap;
  $('fokus').innerHTML = '<option value="auto">Automatisk (anbefalet)</option>'
    + '<optgroup label="Overtemaer">' + bank.temaer.map(t => `<option value="${t.id}">${esc(t.navn)}</option>`).join('') + '</optgroup>'
    + bank.temaer.map(t => `<optgroup label="${esc(t.navn)}">` + bank.kategorier.filter(k => k.tema === t.id).map(k => `<option value="k:${k.id}">${esc(k.navn)}${k.tilvalg ? ' (svært tema)' : ''}</option>`).join('') + '</optgroup>').join('');
  $('fokus').value = indst.fokus || 'auto';
  const katFra = new Set(indst.kategorierFra || []);
  $('temaer').innerHTML = bank.temaer.map(t => {
    const kats = bank.kategorier.filter(k => k.tema === t.id && !k.tilvalg);
    const valgte = kats.filter(k => !katFra.has(k.id)).length;
    return `<details class="vaelg-tema"><summary><label class="tjek" onclick="event.stopPropagation()"><input type="checkbox" data-tema-til="${t.id}" ${fra.has(t.id) ? '' : 'checked'}> ${esc(t.navn)}</label><span class="mute lille">${valgte} af ${kats.length} undertemaer</span></summary>
      <div class="vaelg-kat">${kats.map(k => `<label class="tjek"><input type="checkbox" data-kat-til="${k.id}" ${katFra.has(k.id) ? '' : 'checked'} ${fra.has(t.id) ? 'disabled' : ''}> ${esc(k.navn)}</label>`).join('')}</div></details>`;
  }).join('');
  $('tilvalg').innerHTML = bank.kategorier.filter(k => k.tilvalg).map(k => `<label class="tjek"><input type="checkbox" data-tilvalg="${k.id}" ${tilv.has(k.id) ? 'checked' : ''}> ${esc(k.navn)}</label>`).join('');
  $('talelog').checked = !!indst.talelog;

  const adv = [];
  if (!tale.kanOplaese()) adv.push('Din browser kan ikke læse op. Brug Chrome på Android.');
  if (!tale.kanGenkende()) adv.push('Din browser understøtter ikke talegenkendelse. Spillet kører i testtilstand med tekstfelt.');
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
      return `<details class="kat" data-kat="${k.id}"${katAaben}><summary class="kat-top"><span class="kat-navn">${esc(k.navn)}${k.tilvalg ? ' <span class="tilvalg-maerke">(svært tema)</span>' : ''}<span class="kat-antal">${q ? ss.length + ' af ' : ''}${k.saetninger.length} sætninger</span></span><button class="oev-knap" data-oev="k:${k.id}">Øv dette</button></summary><ul>${ss.map(s => {
        const st = post(f, s.id).s;
        return `<li><span class="prik${st ? ' s' + st : ''}" title="${STATUS[st]}" aria-label="${STATUS[st]}"></span><span>${fremhaev(s.tekst, ordListe)}</span></li>`;
      }).join('')}</ul></details>`;
    }).join('');
    if (!kats) return '';
    const antal = bank.kategorier.filter(k => k.tema === t.id).reduce((n, k) => n + k.saetninger.length, 0);
    const aaben = q || aabne.has(t.id) ? ' open' : '';
    return `<details class="tema" data-tema="${t.id}"${aaben}><summary>${esc(t.navn)}<span class="tema-antal">${antal} sætninger</span></summary><button class="oev-knap hele" data-oev="${t.id}">Øv hele temaet</button>${kats}</details>`;
  }).join('') || '<p class="mute">Ingen sætninger passer til søgningen.</p>';
  $('soeg-antal').textContent = q ? `${fund} ${fund === 1 ? 'sætning' : 'sætninger'} fundet` : '';
}

function gemIndstFraForm() {
  const form = $('indst'), i = lager.indst();
  i.turMinutter = +form.elements.turMinutter.value;
  i.opvarmningMinutter = +form.elements.opvarmningMinutter.value;
  i.tempo = +form.elements.tempo.value;
  i.pauseSek = +form.elements.pauseSek.value;
  i.fokus = $('fokus').value;
  i.ratknap = form.elements.ratknap.checked;
  i.temaerFra = [...document.querySelectorAll('[data-tema-til]')].filter(x => !x.checked).map(x => x.dataset.temaTil);
  i.kategorierFra = [...document.querySelectorAll('[data-kat-til]')].filter(x => !x.checked).map(x => +x.dataset.katTil);
  i.tilvalg = [...document.querySelectorAll('[data-tilvalg]')].filter(x => x.checked).map(x => +x.dataset.tilvalg);
  lager.gemIndst(i);
  visStart();
}

const FASER = { velkomst: 'Velkomst', opvarmning: 'Opvarmning: bare lyt', runder: 'Spillet', afrunding: 'Afrunding', passiv: 'Lytning resten af turen' };
const ui = {
  vis(x) {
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

let svarLoefte = null;
const tekstTilstand = params.has('tekst') || !tale.kanGenkende();
if (tekstTilstand) {
  tale.brugTekstKilde(() => new Promise(res => { svarLoefte = res; $('svar').value = ''; $('svar').focus(); }));
  $('svar-form').addEventListener('submit', e => {
    e.preventDefault();
    if (svarLoefte) { const r = svarLoefte; svarLoefte = null; r($('svar').value.trim()); }
  });
}

async function startTur() {
  tale.klargoer();
  tale.genoptag();
  rydGammelTalelog();
  $('start').hidden = true; $('tur').hidden = false;
  $('svar-form').hidden = !tekstTilstand;
  ui.vis({ tekst: '', info: '', hoert: '', lytter: false });
  const indst = lager.indst();
  await tale.holdVaagen();
  const overstyr = {};
  if (params.has('turmin')) overstyr.turMinutter = +params.get('turmin');
  if (params.has('opvmin')) overstyr.opvarmningMinutter = +params.get('opvmin');
  tur = new Tur({ bank, lager, tale, ui, overstyr });
  if (indst.ratknap) tale.startRatknap(n => tur && tur.knap(n));
  try { await tur.koer(); }
  catch (e) { logFejl('tur-fejl', e.message); }
  finally {
    if (svarLoefte) { svarLoefte(null); svarLoefte = null; }
    tale.slipVaagen(); tale.stopRatknap();
    tur = null;
    $('tur').hidden = true; $('start').hidden = false;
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
  $('start-tur').addEventListener('click', startTur);
  $('menu-knap').addEventListener('click', () => menu($('menu').hidden));
  window.addEventListener('hashchange', visVisning);
  $('soeg').addEventListener('input', visBank);
  $('bank').addEventListener('toggle', e => {
    if ($('soeg').value.trim()) return;
    const d = e.target; if (!d.dataset) return;
    if (d.dataset.tema) { if (d.open) aabneTemaer.add(d.dataset.tema); else aabneTemaer.delete(d.dataset.tema); }
    if (d.dataset.kat) { const id = +d.dataset.kat; if (d.open) aabneKat.add(id); else aabneKat.delete(id); }
  }, true);
  // »Øv dette« på sætningssiden sætter fokus og går til Øv.
  $('bank').addEventListener('click', e => {
    const b = e.target.closest('[data-oev]'); if (!b) return;
    e.preventDefault();
    lager.gemIndst({ ...lager.indst(), fokus: b.dataset.oev });
    location.hash = '#oev';
  });
  $('fokus-nulstil').addEventListener('click', () => { lager.gemIndst({ ...lager.indst(), fokus: 'auto' }); visStart(); });
  $('tur-stop').addEventListener('click', () => { if (svarLoefte) { svarLoefte(null); svarLoefte = null; } tur && tur.stop(); });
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
