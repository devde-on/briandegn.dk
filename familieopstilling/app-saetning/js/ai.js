// Valgfri AI-bedømmelse af »Giv mig en sætning« via Claude API (Anthropic).
// Nøglen indtastes af brugeren på telefonen og gemmes kun dér. Den står aldrig i koden.
// Kun det talegenkendte svar og undertemaets sætninger sendes. Intet sendes til logtjenester.
// Appen har ingen byggetrin, så vi kalder API'et direkte med fetch i stedet for Anthropics SDK.

export const MODELLER = [
  { id: 'claude-opus-5-5', navn: 'Claude Opus 5.5 (bedst, standard)' },
  { id: 'claude-haiku-5-5', navn: 'Claude Haiku 5.5 (hurtigere og billigere)' },
];
export const STANDARD_MODEL = MODELLER[0].id;

const SYSTEM = `Du er bedømmer i en øve-app til sætningsarbejde i familieopstilling.
Brugeren er blevet bedt om at sige en sætning fra et bestemt undertema. Svaret er talegenkendt og kan have stavefejl eller manglende tegnsætning.
Afgør, om svaret i sin mening svarer til en af referencesætningerne. Ordlyden behøver ikke være ens. Det er meningen og den følelsesmæssige funktion, der tæller.
Svar kun med ét JSON-objekt og intet andet: {"rigtig": true eller false, "naermeste": nummeret på den nærmeste referencesætning (0 hvis ingen), "kommentar": "kort forklaring på dansk, højst 12 ord"}`;

export function lavPrompt(kategoriNavn, saetninger, alternativer) {
  return `Undertema: ${kategoriNavn}\n\nReferencesætninger:\n`
    + saetninger.map((s, i) => `${i + 1}. ${s.tekst}`).join('\n')
    + `\n\nBrugerens svar (talegenkendelsens bud, bedste først):\n`
    + alternativer.slice(0, 3).map(a => `- "${a}"`).join('\n');
}

// Læser modellens svar. Returnerer null, hvis det ikke kan bruges.
export function tolkSvar(data, antal) {
  if (!data || data.stop_reason === 'refusal') return null;
  const tekst = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  const m = tekst.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    if (typeof j.rigtig !== 'boolean') return null;
    const n = Number.isInteger(j.naermeste) && j.naermeste >= 1 && j.naermeste <= antal ? j.naermeste : 0;
    return { rigtig: j.rigtig, naermeste: n, kommentar: String(j.kommentar || '').slice(0, 200) };
  } catch { return null; }
}

// Returnerer { rigtig, saetning, kommentar } eller { fejl }.
export async function vurderMedAI({ noegle, model = STANDARD_MODEL, kategoriNavn, saetninger, alternativer, tidsgraense = 12000, hent = fetch }) {
  if (!noegle) return { fejl: 'ingen-noegle' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), tidsgraense);
  try {
    const r = await hent('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': noegle,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 2000,
        output_config: { effort: 'low' },
        system: SYSTEM,
        messages: [{ role: 'user', content: lavPrompt(kategoriNavn, saetninger, alternativer) }],
      }),
    });
    if (!r.ok) return { fejl: 'http-' + r.status };
    const svar = tolkSvar(await r.json(), saetninger.length);
    if (!svar) return { fejl: 'uforstaaeligt-svar' };
    return { rigtig: svar.rigtig, saetning: svar.naermeste ? saetninger[svar.naermeste - 1] : null, kommentar: svar.kommentar };
  } catch (e) {
    return { fejl: e.name === 'AbortError' ? 'tidsgraense' : 'net' };
  } finally { clearTimeout(timer); }
}
