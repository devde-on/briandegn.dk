// Lokal lagring på telefonen (localStorage). Intet sendes ud af telefonen.
const NOEGLE = { fremskridt: 'sa.fremskridt.v1', indst: 'sa.indstillinger.v1', historik: 'sa.historik.v1', gemte: 'sa.gemte.v1', fejl: 'sa.fejllog.v1', talelog: 'sa.talelog.v1', ai: 'sa.ainoegle.v1' };

export const STANDARD = {
  turMinutter: 15,
  tempo: 0.95,
  pauseSek: 2.5,
  fokus: 'auto',
  temaerFra: [],
  tilvalg: [],
  ratknap: true,
  talelog: false,
  sidsteAdvarsel: '',
  oevelser: ['gentag', 'tema', 'saetning'],
  aiModel: 'claude-opus-5-5',
  stemme: '',
  udtale: '',
};

function laes(k, standard) {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : standard;
  } catch { return standard; }
}

function skriv(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; }
}

export const lager = {
  fremskridt: () => laes(NOEGLE.fremskridt, {}),
  gemFremskridt: f => skriv(NOEGLE.fremskridt, f),
  indst: () => ({ ...STANDARD, ...laes(NOEGLE.indst, {}) }),
  gemIndst: i => skriv(NOEGLE.indst, i),
  historik: () => laes(NOEGLE.historik, []),
  tilfoejTur: t => { const h = laes(NOEGLE.historik, []); h.push(t); return skriv(NOEGLE.historik, h.slice(-500)); },
  gemte: () => laes(NOEGLE.gemte, []),
  gemSaetning: id => { const g = new Set(laes(NOEGLE.gemte, [])); g.add(id); return skriv(NOEGLE.gemte, [...g]); },
  fejl: () => laes(NOEGLE.fejl, []),
  gemFejl: f => skriv(NOEGLE.fejl, f),
  talelog: () => laes(NOEGLE.talelog, []),
  gemTalelog: t => skriv(NOEGLE.talelog, t),
  // AI-nøglen ligger for sig selv og kommer aldrig med i backup eller fejlrapport.
  aiNoegle: () => laes(NOEGLE.ai, ''),
  gemAiNoegle: n => n ? skriv(NOEGLE.ai, n) : (localStorage.removeItem(NOEGLE.ai), true),

  eksport() {
    return { app: 'saetningsarbejde', version: 1, eksporteret: new Date().toISOString(),
      fremskridt: this.fremskridt(), indstillinger: this.indst(), historik: this.historik(), gemte: this.gemte() };
  },
  importer(data) {
    if (!data || data.app !== 'saetningsarbejde' || typeof data.fremskridt !== 'object') throw new Error('Filen er ikke en backup fra appen.');
    skriv(NOEGLE.fremskridt, data.fremskridt);
    if (data.indstillinger) skriv(NOEGLE.indst, data.indstillinger);
    if (Array.isArray(data.historik)) skriv(NOEGLE.historik, data.historik);
    if (Array.isArray(data.gemte)) skriv(NOEGLE.gemte, data.gemte);
  },
  nulstil() { for (const k of Object.values(NOEGLE)) try { localStorage.removeItem(k); } catch {} },
};
