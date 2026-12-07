// Skærmene: start, fremskridt, indstillinger, data og selve turen.
import { VERSION } from './version.js';
import { lager } from './lager.js';
import { logFejl, fejlrapport, rydGammelTalelog } from './log.js';
import * as tale from './tale.js';
import { Tur } from './tur.js';
import { temaStatus, fokusTema, antalForfaldne, dageITraek, STATUS } from './plan.js';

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
  const fokus = fokusTema(bank, f, indst);
  const forf = antalForfaldne(bank, f, indst, nu);
  const dage = dageITraek(lager.historik(), nu);
  const dele = [];
  if (fokus) dele.push('Næste tur: ' + bank.temaer.find(t => t.id === fokus).navn);
  if (forf) dele.push(forf + ' til repetition');
  if (dage) dele.push(dage + (dage === 1 ? ' dag' : ' dage') + ' i træk');
  $('dagens').textContent = dele.join(' · ');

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
  $('fokus').innerHTML = '<option value="auto">Automatisk (anbefalet)</option>' + bank.temaer.map(t => `<option value="${t.id}">${esc(t.navn)}</option>`).join('');
  $('fokus').value = indst.fokus || 'auto';
  $('temaer').innerHTML = bank.temaer.map(t => `<label class="tjek"><input type="checkbox" data-tema="${t.id}" ${fra.has(t.id) ? '' : 'checked'}> ${esc(t.navn)}</label>`).join('');
  $('tilvalg').innerHTML = bank.kategorier.filter(k => k.tilvalg).map(k => `<label class="tjek"><input type="checkbox" data-tilvalg="${k.id}" ${tilv.has(k.id) ? 'checked' : ''}> ${esc(k.navn)}</label>`).join('');
  $('talelog').checked = !!indst.talelog;

  const adv = [];
  if (!tale.kanOplaese()) adv.push('Din browser kan ikke læse op. Brug Chrome på Android.');
  if (!tale.kanGenkende()) adv.push('Din browser understøtter ikke talegenkendelse. Spillet kører i testtilstand med tekstfelt.');
  $('advarsel').hidden = !adv.length;
  $('advarsel').textContent = adv.join(' ');
}

function gemIndstFraForm() {
  const form = $('indst'), i = lager.indst();
  i.turMinutter = +form.elements.turMinutter.value;
  i.opvarmningMinutter = +form.elements.opvarmningMinutter.value;
  i.tempo = +form.elements.tempo.value;
  i.pauseSek = +form.elements.pauseSek.value;
  i.fokus = $('fokus').value;
  i.ratknap = form.elements.ratknap.checked;
  i.temaerFra = [...document.querySelectorAll('[data-tema]')].filter(x => !x.checked).map(x => x.dataset.tema);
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
  visStart();
  if ('serviceWorker' in navigator && !params.has('nosw') && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(e => logFejl('sw', e.message));
  }
  window.__klar = true;
}
init();
