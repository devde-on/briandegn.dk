// Oplæsning (speechSynthesis) og talegenkendelse (SpeechRecognition) på dansk,
// tonesignal og ratknap via Media Session.
import { logFejl } from './log.js?v=2026-12-08-41496e0';
import { anvendUdtale } from './tekst.js?v=2026-12-08-41496e0';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let stemme = null;
let lyd = null;
let tekstKilde = null;      // test uden mikrofon: funktion der returnerer et løfte om tekst
let aktivGenkendelse = null;
let afbrudt = false;
let oensketStemme = '';     // navn på stemme valgt under Indstillinger ('' = automatisk)
let udtaleRegler = [];

export const kanGenkende = () => !!SR;
export const kanOplaese = () => 'speechSynthesis' in window;
export const harDanskStemme = () => !!stemme;
export function brugTekstKilde(fn) { tekstKilde = fn; }
// Danske stemmer på enheden (navn og om de kræver net).
export function danskeStemmer() {
  if (!kanOplaese()) return [];
  return speechSynthesis.getVoices().filter(v => /^da(-|_|$)/i.test(v.lang)).map(v => ({ navn: v.name, lokal: v.localService }));
}
export function saetStemme(navn) { oensketStemme = navn || ''; if (kanOplaese()) vaelgStemme(); }
export function saetUdtale(regler) { udtaleRegler = regler || []; }

function vaelgStemme() {
  const alle = speechSynthesis.getVoices();
  const da = alle.filter(v => /^da(-|_|$)/i.test(v.lang));
  stemme = (oensketStemme && da.find(v => v.name === oensketStemme)) || da.find(v => v.localService) || da[0] || null;
  return stemme;
}

export function klargoer() {
  afbrudt = false;
  if (kanOplaese()) {
    vaelgStemme();
    speechSynthesis.onvoiceschanged = vaelgStemme;
  }
  try {
    lyd = lyd || new (window.AudioContext || window.webkitAudioContext)();
    if (lyd.state === 'suspended') lyd.resume();
  } catch (e) { logFejl('lyd-kontekst', e.message); }
}

export function afbryd() {
  afbrudt = true;
  try { speechSynthesis.cancel(); } catch {}
  try { aktivGenkendelse && aktivGenkendelse.abort(); } catch {}
}
export function genoptag() { afbrudt = false; }
// Afbryder kun den igangværende oplæsning (bruges af ratknap og »næste«).
export function afbrydOplaesning() { try { speechSynthesis.cancel(); } catch {} }
// Testtilstand: ?stum=1 springer oplæsning over og gemmer teksten i window.__sagt.
const stum = new URLSearchParams(location.search).has('stum');
window.__sagt = [];

// Læser tekst op og venter, til den er færdig. Chrome glemmer af og til 'end', så der er en sikkerhedstimer.
export function sig(tekst, tempo = 1) {
  return new Promise(resolve => {
    if (afbrudt || !tekst) return resolve();
    if (stum) { window.__sagt.push(tekst); window.__udtalt = (window.__udtalt || []).concat(anvendUdtale(tekst, udtaleRegler)); return setTimeout(resolve, 20); }
    if (!kanOplaese()) { logFejl('tts-mangler'); return resolve(); }
    if (!stemme) vaelgStemme();
    const u = new SpeechSynthesisUtterance(anvendUdtale(tekst, udtaleRegler));
    u.lang = 'da-DK';
    if (stemme) u.voice = stemme;
    u.rate = tempo;
    let faerdig = false;
    const slut = () => { if (!faerdig) { faerdig = true; clearTimeout(timer); resolve(); } };
    const timer = setTimeout(slut, 2500 + tekst.length * 110 / tempo);
    u.onend = slut;
    u.onerror = e => { if (e.error !== 'interrupted' && e.error !== 'canceled') logFejl('tts-fejl', e.error); slut(); };
    speechSynthesis.speak(u);
  });
}

export function vent(ms) {
  return new Promise(r => {
    const start = Date.now();
    const tjek = () => (afbrudt || Date.now() - start >= ms) ? r() : setTimeout(tjek, 100);
    tjek();
  });
}

export function tone(frekvens = 880, varighed = 0.14) {
  if (!lyd || stum) return Promise.resolve();
  try {
    const o = lyd.createOscillator(), g = lyd.createGain();
    o.frequency.value = frekvens;
    g.gain.setValueAtTime(0.0001, lyd.currentTime);
    g.gain.exponentialRampToValueAtTime(0.25, lyd.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, lyd.currentTime + varighed);
    o.connect(g).connect(lyd.destination);
    o.start(); o.stop(lyd.currentTime + varighed + 0.02);
  } catch (e) { logFejl('tone', e.message); }
  return vent(varighed * 1000 + 120);
}

// Lytter én gang. Resultat: { alternativer: [...] } eller { fejl: 'ingen-tale' | 'net' | 'ingen-adgang' | 'afbrudt' | ... }
export function lyt(maksMs = 9000) {
  if (afbrudt) return Promise.resolve({ fejl: 'afbrudt' });
  if (tekstKilde) return tekstKilde().then(t => t === null ? { fejl: 'afbrudt' } : t ? { alternativer: [t] } : { fejl: 'ingen-tale' });
  if (!SR) return Promise.resolve({ fejl: 'ikke-understoettet' });
  return new Promise(resolve => {
    const g = new SR();
    aktivGenkendelse = g;
    g.lang = 'da-DK';
    g.interimResults = false;
    g.continuous = false;
    g.maxAlternatives = 5;
    let svar = null, fejl = null, faerdig = false;
    const timer = setTimeout(() => { try { g.abort(); } catch {} afslut(); }, maksMs);
    function afslut() {
      if (faerdig) return;
      faerdig = true; clearTimeout(timer); aktivGenkendelse = null;
      if (afbrudt) return resolve({ fejl: 'afbrudt' });
      if (svar && svar.length) return resolve({ alternativer: svar });
      resolve({ fejl: fejl || 'ingen-tale' });
    }
    g.onresult = e => {
      const r = e.results[e.results.length - 1];
      svar = Array.from(r).map(a => a.transcript).filter(Boolean);
    };
    g.onerror = e => {
      const kort = { 'no-speech': 'ingen-tale', 'network': 'net', 'not-allowed': 'ingen-adgang', 'service-not-allowed': 'ingen-adgang', 'aborted': 'afbrudt', 'audio-capture': 'ingen-mikrofon', 'language-not-supported': 'sprog' }[e.error] || e.error;
      fejl = kort;
      if (!['ingen-tale', 'afbrudt'].includes(kort)) logFejl('stt-' + kort, e.message || '');
    };
    g.onend = afslut;
    try { g.start(); } catch (e) { fejl = 'start'; logFejl('stt-start', e.message); afslut(); }
  });
}

// Ratknap/headsetknap: en lydløs lydfil holder appen som »medieafspiller«, så knapperne sendes hertil.
let stille = null;
export function startRatknap(paaKnap) {
  if (!('mediaSession' in navigator)) { logFejl('ratknap-ikke-understoettet'); return; }
  try {
    if (!stille) {
      stille = new Audio(lavStilleWav());
      stille.loop = true;
      stille.volume = 0.01;
    }
    stille.play().catch(e => logFejl('ratknap-afspil', e.message));
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Sætningsarbejde', artist: 'Køretur' });
    const h = navn => () => { stille.play().catch(() => {}); paaKnap(navn); };
    navigator.mediaSession.setActionHandler('play', h('tal'));
    navigator.mediaSession.setActionHandler('pause', h('tal'));
    try { navigator.mediaSession.setActionHandler('nexttrack', h('naeste')); } catch {}
    try { navigator.mediaSession.setActionHandler('previoustrack', h('igen')); } catch {}
    navigator.mediaSession.playbackState = 'playing';
  } catch (e) { logFejl('ratknap', e.message); }
}

export function stopRatknap() {
  try { stille && stille.pause(); } catch {}
  if ('mediaSession' in navigator) {
    for (const a of ['play', 'pause', 'nexttrack', 'previoustrack']) try { navigator.mediaSession.setActionHandler(a, null); } catch {}
    navigator.mediaSession.playbackState = 'none';
  }
}

function lavStilleWav() {
  const n = 8000, buf = new Uint8Array(44 + n), dv = new DataView(buf.buffer);
  const s = (o, t) => [...t].forEach((c, i) => buf[o + i] = c.charCodeAt(0));
  s(0, 'RIFF'); dv.setUint32(4, 36 + n, true); s(8, 'WAVE'); s(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, 8000, true); dv.setUint32(28, 8000, true); dv.setUint16(32, 1, true); dv.setUint16(34, 8, true);
  s(36, 'data'); dv.setUint32(40, n, true); buf.fill(128, 44);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

// Hold skærmen vågen under turen.
let laas = null;
export async function holdVaagen() {
  try {
    if ('wakeLock' in navigator) laas = await navigator.wakeLock.request('screen');
  } catch (e) { logFejl('wakelock', e.message); }
}
export function slipVaagen() { try { laas && laas.release(); } catch {} laas = null; }
document.addEventListener('visibilitychange', () => { if (laas && document.visibilityState === 'visible') holdVaagen(); });
