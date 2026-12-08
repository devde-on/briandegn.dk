// Logning. Fejlloggen indeholder kun tekniske koder og beskeder, aldrig hvad brugeren sagde.
// Talegenkendelsesloggen (tilvalg) gemmer hørt tekst lokalt og slettes efter 30 dage.
import { lager } from './lager.js?v=2026-12-08-4005306';

const MAKS = 300, DAGE30 = 30 * 24 * 3600 * 1000;

export function logFejl(kode, detalje = '') {
  const f = lager.fejl();
  f.push({ t: new Date().toISOString(), kode, detalje: String(detalje).slice(0, 300) });
  lager.gemFejl(f.slice(-MAKS));
  console.warn('[sa]', kode, detalje);
}

export function logTale(forventet, hoert, lighed) {
  if (!lager.indst().talelog) return;
  const nu = Date.now();
  const t = lager.talelog().filter(x => nu - x.ms < DAGE30);
  t.push({ ms: nu, forventet, hoert, lighed: Math.round(lighed * 100) / 100 });
  lager.gemTalelog(t.slice(-MAKS));
}

export function rydGammelTalelog() {
  const nu = Date.now();
  lager.gemTalelog(lager.talelog().filter(x => nu - x.ms < DAGE30));
}

export function fejlrapport(version) {
  const linjer = [`Fejlrapport, Sætningsarbejde ${version}`, `Tid: ${new Date().toISOString()}`, `Browser: ${navigator.userAgent}`,
    `Tale: syntese=${'speechSynthesis' in window}, genkendelse=${!!(window.SpeechRecognition || window.webkitSpeechRecognition)}`, ''];
  for (const f of lager.fejl().slice(-60)) linjer.push(`${f.t} ${f.kode} ${f.detalje}`);
  return linjer.join('\n');
}

window.addEventListener('error', e => logFejl('js-fejl', `${e.message} ${e.filename || ''}:${e.lineno || ''}`));
window.addEventListener('unhandledrejection', e => logFejl('js-afvist', e.reason && e.reason.message || String(e.reason)));
