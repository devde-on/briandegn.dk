// Køreturen: velkomst, passiv opvarmning, spillerunder, afrunding og passiv lytning.
// Følger flowchartet »Køreturens øveflow«. Kender ikke til skærmen; den får tilstand via ui.vis().
import { normaliser, vurderGentagelse, vurderTema, vurderMening, findKommando } from './tekst.js?v=2026-12-07-5dd27e1';
import { fokusKategorier, passivKoe, naesteAktive, markerHoert, markerSvar, kategorierForTekst, antalForfaldne, dageITraek, lokalDato } from './plan.js?v=2026-12-07-5dd27e1';
import { logTale, logFejl } from './log.js?v=2026-12-07-5dd27e1';

const ROS = ['Godt.', 'Fint.', 'Ja, sådan.', 'Godt sagt.'];
// Over denne lighed er svaret klart nok til, at AI ikke behøver at blive spurgt.
const SIKKER_LOKAL = 0.85;

export class Tur {
  constructor({ bank, lager, tale, ui, ai = null, nu = () => Date.now(), tilfaeldig = Math.random, overstyr = {} }) {
    Object.assign(this, { bank, lager, tale, ui, ai, nu, tilfaeldig, overstyr });
    this.stoppet = false;
    this.stats = { antal: 0, rigtige: 0, point: 0 };
    this.fejlkoe = [];
    this.brugt = new Set();
    this.ingenTale = false;
    this.fase = 'start';
  }

  // Fra skærm eller ratknap.
  stop() { this.stoppet = true; this.tale.afbryd(); }
  knap(navn) {
    if (navn === 'tal') {
      if (this.fase === 'passiv' || this.fase === 'opvarmning' || this.fase === 'lyt') return this.stop();
      return this.tale.afbrydOplaesning();
    }
    if (navn === 'naeste') {
      // Under lytning: hop straks til næste sætning (også midt i pausen).
      if (this.koe) return this.spolTil((this.nr + 1) % this.koe.length);
      this.springOver = true; this.tale.afbrydOplaesning();
    }
    if (navn === 'igen') { this.gentagNu = true; this.tale.afbrydOplaesning(); }
  }

  // Fra tekstvisningen: hop til sætning nr. i i lyttekøen (som at spole i en sangtekst).
  spolTil(i) {
    if (!this.koe || i < 0 || i >= this.koe.length) return;
    this.hopTil = i;
    this.tale.afbrydOplaesning();
  }

  get tempo() { return this.indst.tempo; }
  temaNavn(id) { return (this.bank.temaer.find(t => t.id === id) || {}).navn || ''; }
  kat(id) { return this.bank.kategorier.find(k => k.id === id); }
  udtale(navn) { return navn.replace(/[“”"]/g, '').replace(/\s*\/\s*/g, ', ').replace(/\s+-\s+/g, ', '); }
  sig(t, tempo = this.tempo) { return this.tale.sig(t, tempo); }
  vis(x) { this.ui.vis({ fase: this.fase, ...x }); }

  async koer() {
    this.indst = this.lager.indst();
    this.fremskridt = this.lager.fremskridt();
    this.start = this.nu();
    const turMs = (this.overstyr.turMinutter ?? this.indst.turMinutter) * 60000;
    const opvMs = (this.overstyr.opvarmningMinutter ?? this.indst.opvarmningMinutter) * 60000;
    const kunLyt = this.overstyr.kunLyt;
    this.fokus = fokusKategorier(this.bank, this.fremskridt, kunLyt && kunLyt !== true ? { ...this.indst, fokus: kunLyt } : this.indst);
    this.tema = this.fokus.tema || null;
    if (!this.fokus.ids.size) {
      this.vis({ tekst: 'Ingen temaer er slået til.' });
      await this.sig('Der er ingen temaer slået til. Vælg temaer under indstillinger.');
      return this.afslut(false);
    }

    // Velkomst
    this.fase = 'velkomst';
    const idag = lokalDato(this.nu());
    if (this.indst.sidsteAdvarsel !== idag) {
      this.vis({ tekst: 'Telefonen i holderen. Du behøver ikke røre den.' });
      await this.sig('Husk, at telefonen skal sidde i holderen. Du behøver ikke røre den under turen.');
      this.lager.gemIndst({ ...this.lager.indst(), sidsteAdvarsel: idag });
    }
    const forfaldne = antalForfaldne(this.bank, this.fremskridt, this.indst, this.nu());
    const velkomst = kunLyt ? `Hej. Vi lytter til ${this.udtale(this.fokus.navn)}.` : `Hej. I dag øver vi ${this.udtale(this.fokus.navn)}.` + (forfaldne ? ` Der er ${forfaldne} ${forfaldne === 1 ? 'sætning' : 'sætninger'} til repetition.` : '');
    this.vis({ tekst: velkomst });
    await this.sig(velkomst);

    // Kun lytning (startet fra »Bare lyt« eller sætningssiden): sætningerne i rækkefølge, til brugeren stopper.
    if (kunLyt) {
      this.fase = 'lyt';
      const koe = this.bank.kategorier.filter(k => this.fokus.ids.has(k.id)).flatMap(k => k.saetninger.map(s => ({ ...s, kategori: k.id })));
      await this.passiv(Infinity, koe);
      return this.afslut(true);
    }

    // Opvarmning: passiv lytning
    if (!this.stoppet && opvMs > 0) {
      this.fase = 'opvarmning';
      await this.sig('Vi starter med at lytte. Du skal ikke svare.');
      await this.passiv(opvMs);
    }

    // Spillerunder
    if (!this.stoppet) {
      this.fase = 'runder';
      this.vis({ tekst: 'Nu begynder spillet.' });
      const spil = (this.indst.oevelser || []).length === 1 ? { gentag: ' Vi spiller Lyt og gentag.', tema: ' Vi spiller Hvilket tema.', saetning: ' Vi spiller Giv mig en sætning. Jeg siger et undertema, og du siger en sætning fra det.' }[this.indst.oevelser[0]] || '' : '';
      await this.sig('Nu begynder spillet.' + spil + ' Svar efter tonen. Du kan altid sige stop, igen eller næste.');
      while (!this.stoppet && !this.ingenTale && this.nu() - this.start < turMs) {
        const fortsaet = await this.runde();
        if (!fortsaet) break;
      }
    }

    const brugerStop = this.stoppet;
    await this.afrunding();
    if (!brugerStop && !this.stoppet) {
      this.fase = 'passiv';
      await this.sig('Resten af turen lytter du bare. Tryk på ratknappen, når du vil slutte.');
      await this.passiv(Infinity);
    }
    return this.afslut(true);
  }

  // Passiv lytning. Køen vises som en rullende tekst (som sangtekster i Spotify), hvor den aktuelle sætning
  // er fremhævet. Tryk på en sætning spoler dertil (spolTil).
  async passiv(ms, koe = passivKoe(this.bank, this.fremskridt, this.indst, this.fokus.ids)) {
    const start = this.nu();
    if (!koe.length) return;
    this.koe = koe;
    this.hopTil = null;
    this.ui.visListe && this.ui.visListe(koe.map(s => ({ tekst: s.tekst, kategori: this.kat(s.kategori).navn })));
    let i = 0;
    while (!this.stoppet && this.nu() - start < ms) {
      const nr = i % koe.length, s = koe[nr];
      this.nr = nr;
      this.vis({ tekst: s.tekst, info: this.udtale(this.kat(s.kategori).navn), nr });
      this.springOver = false;
      await this.sig(s.tekst);
      if (this.stoppet) break;
      if (this.hopTil !== null) { i = this.hopTil; this.hopTil = null; continue; }
      markerHoert(this.fremskridt, s.id, this.nu());
      this.lager.gemFremskridt(this.fremskridt);
      // Pausen kan afbrydes af et hop.
      const slut = Date.now() + this.indst.pauseSek * 1000;
      while (!this.stoppet && this.hopTil === null && Date.now() < slut) await this.tale.vent(100);
      if (this.hopTil !== null) { i = this.hopTil; this.hopTil = null; continue; }
      i++;
    }
    this.koe = null;
    this.ui.visListe && this.ui.visListe(null);
  }

  // Én runde. Returnerer false, hvis der ikke er flere sætninger.
  async runde() {
    let s, type;
    if (this.fejlkoe.length) { s = this.fejlkoe.shift(); type = 'gentag'; }
    else {
      const r = naesteAktive(this.bank, this.fremskridt, this.indst, this.fokus.ids, this.nu(), this.brugt, this.tilfaeldig, this.fokus.streng);
      if (!r) { await this.sig('Du har været alle sætningerne igennem for nu.'); return false; }
      s = r.saetning;
      this.brugt.add(s.id);
      const typer = (this.indst.oevelser || []).filter(t => ['gentag', 'tema', 'saetning'].includes(t));
      const mulige = typer.length ? typer : ['gentag', 'tema'];
      type = mulige[Math.min(mulige.length - 1, Math.floor(this.tilfaeldig() * mulige.length))];
    }
    if (type === 'gentag') await this.rundeGentag(s);
    else if (type === 'tema') await this.rundeTema(s);
    else await this.rundeSaetning(s);
    this.lager.gemFremskridt(this.fremskridt);
    return true;
  }

  // Spørger, venter på tonen og lytter. Håndterer stemmekommandoer og manglende svar.
  async spoerg(s, spoergsmaal) {
    let gentagSpoergsmaal = true, stilleForsoeg = 0;
    for (let runde = 0; runde < 8; runde++) {
      if (this.stoppet) return { kommando: 'stop' };
      this.springOver = false; this.gentagNu = false;
      if (gentagSpoergsmaal) await spoergsmaal();
      if (this.stoppet) return { kommando: 'stop' };
      if (this.springOver) return { kommando: 'spring' };
      if (this.gentagNu) continue;
      gentagSpoergsmaal = true;
      await this.tale.tone();
      this.vis({ lytter: true });
      const res = await this.tale.lyt();
      this.vis({ lytter: false });
      if (this.stoppet) return { kommando: 'stop' };
      if (this.springOver) return { kommando: 'spring' };
      if (res.fejl) {
        if (res.fejl === 'afbrudt' || res.fejl === 'ingen-tale') {
          if (++stilleForsoeg >= 2) { await this.sig('Vi springer den over.'); return { kommando: 'spring' }; }
          await this.sig('Jeg hørte ikke noget. Prøv igen.');
          gentagSpoergsmaal = false;
          continue;
        }
        this.ingenTale = true;
        const besked = res.fejl === 'net'
          ? 'Jeg har ikke forbindelse til talegenkendelsen lige nu. Vi skifter til lytning.'
          : 'Appen kan ikke bruge mikrofonen lige nu. Vi skifter til lytning.';
        logFejl('tur-skift-til-lytning', res.fejl);
        await this.sig(besked);
        return { kommando: 'ingen-tale' };
      }
      this.vis({ hoert: res.alternativer[0] });
      const k = findKommando(res.alternativer);
      if (!k) return { alternativer: res.alternativer };
      if (k === 'stop') { this.stoppet = true; return { kommando: 'stop' }; }
      if (k === 'naeste' || k === 'spring') return { kommando: 'spring' };
      if (k === 'langsommere' || k === 'hurtigere') {
        const t = Math.round(Math.min(1.3, Math.max(0.6, this.indst.tempo + (k === 'langsommere' ? -0.1 : 0.1))) * 100) / 100;
        this.indst = { ...this.indst, tempo: t };
        this.lager.gemIndst({ ...this.lager.indst(), tempo: t });
        await this.sig(k === 'langsommere' ? 'Langsommere.' : 'Hurtigere.');
        continue;
      }
      if (k === 'gem') { this.lager.gemSaetning(s.id); await this.sig('Gemt.'); gentagSpoergsmaal = false; continue; }
      // igen
    }
    return { kommando: 'spring' };
  }

  async rundeGentag(s) {
    this.vis({ tekst: s.tekst, info: 'Lyt og gentag', hoert: '' });
    const r = await this.spoerg(s, async () => { await this.sig('Gentag.'); await this.sig(s.tekst, this.tempo * 0.9); });
    if (!r.alternativer) return;
    const v = vurderGentagelse(s.tekst, r.alternativer);
    logTale(s.tekst, v.hoert, v.lighed);
    this.stats.antal++;
    markerSvar(this.fremskridt, s.id, v.rigtig, this.nu());
    if (v.rigtig) {
      this.stats.rigtige++; this.stats.point += 1;
      this.vis({ resultat: 'rigtig' });
      await this.sig(ROS[Math.floor(this.tilfaeldig() * ROS.length)]);
    } else {
      this.vis({ resultat: 'forkert' });
      if (!s.igen) this.fejlkoe.push({ ...s, igen: true });
      await this.sig('Næsten. Den lyder:');
      await this.sig(s.tekst, this.tempo * 0.9);
    }
  }

  async rundeTema(s) {
    this.vis({ tekst: s.tekst, info: 'Hvilket tema?', hoert: '' });
    const r = await this.spoerg(s, async () => { await this.sig(s.tekst); await this.tale.vent(500); await this.sig('Hvilket tema?'); });
    if (!r.alternativer) return;
    const rigtige = kategorierForTekst(this.bank, s.tekst);
    const v = vurderTema(this.bank, rigtige, r.alternativer);
    logTale('tema:' + rigtige.join(','), v.hoert, v.point / 2);
    this.stats.antal++;
    const kat = this.kat(v.point === 2 && v.kategori ? v.kategori : s.kategori);
    const temaNavn = this.temaNavn(kat.tema);
    markerSvar(this.fremskridt, s.id, v.point >= 1, this.nu());
    if (v.point === 2) {
      this.stats.rigtige++; this.stats.point += 2;
      this.vis({ resultat: 'rigtig', info: kat.navn });
      await this.sig(`Rigtigt. ${this.udtale(kat.navn)}.`);
    } else if (v.point === 1) {
      this.stats.rigtige++; this.stats.point += 1;
      this.vis({ resultat: 'delvis', info: kat.navn });
      await this.sig(`Rigtigt tema, ${temaNavn}. Kategorien er ${this.udtale(kat.navn)}.`);
    } else {
      this.vis({ resultat: 'forkert', info: kat.navn });
      await this.sig(`Den hører til ${this.udtale(kat.navn)}, i temaet ${temaNavn}.`);
    }
  }

  // Omvendt øvelse: appen nævner undertemaet, brugeren siger en sætning. Bedømmes på mening, ikke ordlyd.
  async rundeSaetning(s) {
    const kat = this.kat(s.kategori);
    this.vis({ tekst: kat.navn, info: 'Sig en sætning fra dette undertema', hoert: '' });
    const r = await this.spoerg(s, async () => { await this.sig(`Sig en sætning fra ${this.udtale(kat.navn)}.`); });
    if (!r.alternativer) return;
    const saetninger = kat.saetninger.map(x => ({ ...x, kategori: kat.id }));
    let v = vurderMening(saetninger, r.alternativer);
    let kommentar = '';
    if (v.lighed < SIKKER_LOKAL && this.ai) {
      this.vis({ info: 'Vurderer …' });
      const a = await this.ai({ kategoriNavn: kat.navn, saetninger, alternativer: r.alternativer });
      if (a && !a.fejl) {
        v = { ...v, rigtig: a.rigtig, saetning: a.saetning || v.saetning };
        kommentar = a.kommentar || '';
      } else if (a && a.fejl) logFejl('ai-bedoemmelse', a.fejl);
    }
    logTale('mening:' + kat.id, v.hoert, v.lighed);
    this.stats.antal++;
    const ramt = v.saetning || s;
    if (v.rigtig) {
      markerSvar(this.fremskridt, ramt.id, true, this.nu());
      this.stats.rigtige++; this.stats.point += 2;
      this.vis({ resultat: 'rigtig', tekst: ramt.tekst, info: kommentar || kat.navn });
      await this.sig(ROS[Math.floor(this.tilfaeldig() * ROS.length)] + ' Sætningen lyder:');
      await this.sig(ramt.tekst, this.tempo * 0.9);
    } else {
      markerHoert(this.fremskridt, s.id, this.nu());
      this.vis({ resultat: 'forkert', tekst: s.tekst, info: kommentar || kat.navn });
      await this.sig('Ikke helt. Et eksempel er:');
      await this.sig(s.tekst, this.tempo * 0.9);
    }
  }

  async afrunding() {
    this.tale.genoptag();
    this.stoppet = false;
    this.fase = 'afrunding';
    const historik = this.lager.historik();
    const dage = dageITraek([...historik, { start: this.start }], this.nu());
    let t = this.stats.antal
      ? `Godt arbejde. Du nåede ${this.stats.antal} ${this.stats.antal === 1 ? 'sætning' : 'sætninger'}, og ${this.stats.rigtige} var rigtige.`
      : 'Tak for turen.';
    if (dage > 1) t += ` Du har øvet ${dage} dage i træk.`;
    this.vis({ tekst: t, info: '' });
    this.lager.tilfoejTur({ start: this.start, slut: this.nu(), fokus: this.fokus.navn, ...this.stats });
    this.lager.gemFremskridt(this.fremskridt);
    this.gemt = true;
    await this.sig(t);
  }

  afslut(ok) {
    if (!this.gemt && this.fremskridt) this.lager.gemFremskridt(this.fremskridt);
    this.fase = 'slut';
    this.ui.slut && this.ui.slut(ok);
    return this.stats;
  }
}
