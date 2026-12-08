// Køreturen: velkomst, spillerunder, afrunding og passiv lytning.
// Følger flowchartet »Køreturens øveflow«. Kender ikke til skærmen; den får tilstand via ui.vis().
import { normaliser, vurderTema, vurderMening, findKommando } from './tekst.js?v=2026-12-08-9e7a713';
import { aktiveKategorier, fokusKategorier, passivKoe, naesteAktive, markerHoert, markerSvar, kategorierForTekst, antalForfaldne, dageITraek, lokalDato } from './plan.js?v=2026-12-08-9e7a713';
import { logTale, logFejl } from './log.js?v=2026-12-08-9e7a713';

const ROS = ['Godt.', 'Fint.', 'Ja, sådan.', 'Godt sagt.'];
// Over denne lighed er svaret klart nok til, at AI ikke behøver at blive spurgt.
const SIKKER_LOKAL = 0.85;

export class Tur {
  constructor({ bank, lager, tale, ui, ai = null, nu = () => Date.now(), tilfaeldig = Math.random, overstyr = {} }) {
    Object.assign(this, { bank, lager, tale, ui, ai, nu, tilfaeldig, overstyr });
    this.stoppet = false;
    this.stats = { antal: 0, rigtige: 0, point: 0 };
    this.brugt = new Set();
    this.ingenTale = false;
    this.fase = 'start';
  }

  // Fra skærm eller ratknap.
  stop() { this.stoppet = true; this.tale.afbryd(); }
  knap(navn) {
    if (navn === 'tal') {
      if (this.fase === 'passiv' || this.fase === 'lyt') return this.pause(!this.pauset);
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

  // Pause under lytning: oplæsningen stopper, og den aktuelle sætning læses forfra, når der fortsættes.
  pause(til = true) {
    if (!this.koe) return;
    this.pauset = til;
    this.ui.pause && this.ui.pause(til);
    if (til) this.tale.afbrydOplaesning();
  }

  // Øvelsestyper. »Lyt og gentag« er fjernet; gamle indstillinger med 'gentag' ignoreres.
  typer() {
    const typer = (this.indst.oevelser || []).filter(t => ['tema', 'saetning'].includes(t));
    return typer.length ? typer : ['tema', 'saetning'];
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
    // Ingen fast turlængde: spillet kører, til brugeren stopper (eller sætningerne slipper op). Kun tests sætter en grænse.
    const turMs = this.overstyr.turMinutter != null ? this.overstyr.turMinutter * 60000 : Infinity;
    const kunLyt = this.overstyr.kunLyt;
    this.fokus = fokusKategorier(this.bank, this.fremskridt, kunLyt && kunLyt !== true ? { ...this.indst, fokus: kunLyt } : this.indst);
    this.tema = this.fokus.tema || null;
    if (!this.fokus.ids.size) {
      this.vis({ tekst: 'Der er ingen sætninger i det valgte tema.' });
      await this.sig('Der er ingen sætninger i det valgte tema.');
      return this.afslut(false);
    }

    // Velkomst
    this.fase = 'velkomst';
    // Neutrale beskeder: ingen omtale af spil eller kørsel (Brians ønske 8.12.2026).
    // Temaer at gætte imellem (»Sætning først«): de valgte overtemaer, ellers alle aktive.
    const gaet = this.indst.gaetTemaer || [];
    this.alleIds = new Set((gaet.length
      ? aktiveKategorier(this.bank, { ...this.indst, temaerFra: [], kategorierFra: [] }).filter(k => gaet.includes(k.tema))
      : aktiveKategorier(this.bank, this.indst)).map(k => k.id));
    // Ved kun »Sætning først« nævnes intet tema, for sætningerne kommer fra alle temaer.
    const kunTema = !kunLyt && !this.typer().includes('saetning');
    const velkomst = 'Nu starter vi.' + (kunTema ? '' : ` ${this.udtale(this.fokus.navn)}.`) + (kunLyt ? '' : ' Svar efter tonen.');
    this.vis({ tekst: velkomst, kat: null });
    await this.sig(velkomst);

    // Kun lytning (startet fra »Bare lyt« eller sætningssiden): sætningerne i rækkefølge, til brugeren stopper.
    if (kunLyt) {
      this.fase = 'lyt';
      const koe = this.bank.kategorier.filter(k => this.fokus.ids.has(k.id)).flatMap(k => k.saetninger.map(s => ({ ...s, kategori: k.id })));
      await this.passiv(Infinity, koe, true);
      return this.afslut(true);
    }

    // Ingen opvarmning: spillet starter straks (Brians ønske 7.12.2026).

    // Spillerunder
    if (!this.stoppet) {
      this.fase = 'runder';
      while (!this.stoppet && !this.ingenTale && this.nu() - this.start < turMs) {
        const fortsaet = await this.runde();
        if (!fortsaet) break;
      }
    }

    await this.afrunding();
    return this.afslut(true);
  }

  // Passiv lytning. Køen vises som en rullende tekst (som sangtekster i Spotify), hvor den aktuelle sætning
  // er fremhævet. Tryk på en sætning spoler dertil (spolTil).
  // stopVedEnde: når alle sætninger er læst, stopper oplæsningen (pause). Play starter forfra (Brian 8.12.2026).
  async passiv(ms, koe = passivKoe(this.bank, this.fremskridt, this.indst, this.fokus.ids), stopVedEnde = false) {
    const start = this.nu();
    if (!koe.length) return;
    this.koe = koe;
    this.hopTil = null;
    this.ui.visListe && this.ui.visListe(koe.map(s => ({ tekst: s.tekst, kategori: this.kat(s.kategori).navn })));
    let i = 0;
    while (!this.stoppet && this.nu() - start < ms) {
      if (stopVedEnde && i >= koe.length) {
        this.vis({ tekst: 'Nu slut.', info: '', nr: koe.length });
        await this.sig('Nu slut.');
        if (this.stoppet) break;
        this.pause(true);
        await this.ventPause();
        if (this.stoppet) break;
        if (this.hopTil !== null) { i = this.hopTil; this.hopTil = null; } else i = 0;
        continue;
      }
      const nr = i % koe.length, s = koe[nr];
      this.nr = nr;
      this.vis({ tekst: s.tekst, info: this.udtale(this.kat(s.kategori).navn), nr });
      this.springOver = false;
      await this.sig(s.tekst);
      if (this.stoppet) break;
      if (this.pauset) { await this.ventPause(); if (this.hopTil !== null) { i = this.hopTil; this.hopTil = null; } continue; }
      if (this.hopTil !== null) { i = this.hopTil; this.hopTil = null; continue; }
      markerHoert(this.fremskridt, s.id, this.nu());
      this.lager.gemFremskridt(this.fremskridt);
      // Pausen kan afbrydes af et hop.
      const slut = Date.now() + this.indst.pauseSek * 1000;
      while (!this.stoppet && this.hopTil === null && !this.pauset && Date.now() < slut) await this.tale.vent(100);
      if (this.pauset) { await this.ventPause(); if (this.hopTil !== null) { i = this.hopTil; this.hopTil = null; } else i++; continue; }
      if (this.hopTil !== null) { i = this.hopTil; this.hopTil = null; continue; }
      i++;
    }
    this.koe = null;
    this.pauset = false;
    this.ui.pause && this.ui.pause(false);
    this.ui.visListe && this.ui.visListe(null);
  }

  async ventPause() {
    while (this.pauset && !this.stoppet && this.hopTil === null) await this.tale.vent(150);
    // Et hop under pause fortsætter afspilningen fra den valgte sætning.
    if (this.hopTil !== null) this.pause(false);
  }

  // Én runde. Returnerer false, hvis der ikke er flere sætninger.
  async runde() {
    const mulige = this.typer();
    const type = mulige[Math.min(mulige.length - 1, Math.floor(this.tilfaeldig() * mulige.length))];
    // »Sætning først« (gæt temaet) trækker fra alle aktive temaer, ikke kun det valgte (Brian 8.12.2026).
    const r = type === 'tema'
      ? naesteAktive(this.bank, this.fremskridt, this.indst, this.alleIds, this.nu(), this.brugt, this.tilfaeldig, true)
      : naesteAktive(this.bank, this.fremskridt, this.indst, this.fokus.ids, this.nu(), this.brugt, this.tilfaeldig, this.fokus.streng);
    if (!r) { await this.sig('Der er ikke flere sætninger lige nu.'); return false; }
    const s = r.saetning;
    this.brugt.add(s.id);
    if (type === 'tema') await this.rundeTema(s);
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
      if (k === 'pas') return { kommando: 'pas' };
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

  async rundeTema(s) {
    this.vis({ tekst: s.tekst, info: 'Hvilket tema?', hoert: '', kat: null });
    const r = await this.spoerg(s, async () => { await this.sig(s.tekst); await this.tale.vent(500); await this.sig('Hvilket tema?'); });
    if (r.kommando === 'pas') {
      // Pas: svaret gives med det samme, og sætningen kommer snart igen.
      const kat = this.kat(s.kategori);
      this.stats.antal++;
      markerSvar(this.fremskridt, s.id, false, this.nu());
      this.vis({ resultat: 'forkert', info: kat.navn, kat: kat.id });
      await this.sig(`Den hører til ${this.udtale(kat.navn)}, i temaet ${this.temaNavn(kat.tema)}.`);
      return;
    }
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
      this.vis({ resultat: 'rigtig', info: kat.navn, kat: kat.id });
      await this.sig(`Rigtigt. ${this.udtale(kat.navn)}.`);
    } else if (v.point === 1) {
      this.stats.rigtige++; this.stats.point += 1;
      this.vis({ resultat: 'delvis', info: kat.navn, kat: kat.id });
      await this.sig(`Rigtigt tema, ${temaNavn}. Kategorien er ${this.udtale(kat.navn)}.`);
    } else {
      this.vis({ resultat: 'forkert', info: kat.navn, kat: kat.id });
      await this.sig(`Den hører til ${this.udtale(kat.navn)}, i temaet ${temaNavn}.`);
    }
  }

  // Omvendt øvelse: appen nævner undertemaet, brugeren siger en sætning. Bedømmes på mening, ikke ordlyd.
  async rundeSaetning(s) {
    const kat = this.kat(s.kategori);
    this.vis({ tekst: kat.navn, info: 'Sig en sætning fra dette undertema', hoert: '', kat: kat.id });
    const r = await this.spoerg(s, async () => { await this.sig(`Sig en sætning fra ${this.udtale(kat.navn)}.`); });
    if (r.kommando === 'pas') {
      this.stats.antal++;
      markerHoert(this.fremskridt, s.id, this.nu());
      this.vis({ resultat: 'forkert', tekst: s.tekst, info: kat.navn });
      await this.sig('Et eksempel er:');
      await this.sig(s.tekst, this.tempo * 0.9);
      return;
    }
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
    const t = this.stats.antal ? `Nu slut. ${this.stats.rigtige} af ${this.stats.antal} rigtige.` : 'Nu slut.';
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
