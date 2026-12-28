# briandegn.dk – sådan publiceres siden

Ejer: Brian Degn. Han skal ikke forholde sig til GitHub – Claude klarer det hele, når han skriver "publicér".

## Kilden er designet på claude.ai
Siden designes i Claudes Design-lærred: https://claude.ai/artifact/FTTbaNJowMwcjRgeG823hV
(slug `7511ab71-c578-4bd4-83d4-f3753960762c`). Det er altid lærredet, der er den gældende version – ret ikke i HTML-filerne her direkte.

## Publicér-flowet
1. Hent `project/*.dc.html` fra lærredet (claude-artifacts `read_file` med `paths`) og læg dem i `_build/kilde/`.
2. Nye billeder (`/_blob/<id>` i filerne): hent med `read_asset` til `_build/kilde/img/<id>.png`, og tilføj id → filnavn i `BILLEDER` i `_build/build.py`.
3. Ny side i designet: tilføj den i `SIDER` i `_build/build.py`.
4. Kør `python3 _build/build.py`.
5. Commit med en kort dansk besked om, hvad der er ændret, og push til `main`. GitHub Pages udgiver automatisk.
6. Opdatér iterationsloggen i Claude-projektet ("03 - Hjemmeside: iterationslog").
7. Opdatér projektstyringen i Google Doc'et "SYSOP – Projektstyring" (https://docs.google.com/document/d/11WDUFuZeKmuoJ-7lYSa_BYdP6gpoGRqq9Rxlz1dn1Z0/edit), når en publicering indeholder større ændringer: afsnittet "Hjemmeside" (status), åbne spørgsmål (fjern løste), en linje i loggen og "Sidst opdateret". Læs dokumentet først – andre chats skriver også i det.

## Testudgave – når Brian skriver "test" (sat op 28. dec. 2026)
Til at se ændringer på mobilen uden login, før de publiceres. Adresse: https://briandegn.dk/test/
1. Hent `project/*.dc.html` fra lærredet og læg dem i `_build/test-kilde/` (ikke `_build/kilde/`).
2. Nye billeder: som i publicér-flowet (`_build/kilde/img/` + `BILLEDER`).
3. Kør `python3 _build/build.py --test`. Det bygger kun `/test/` (altid noindex, med en mørk "Testudgave"-bjælke øverst). Den rigtige side røres ikke.
4. Commit ("Testudgave: …") og push til `main`. Opdatér ikke publiceringstabellen – kun en note i iterationsloggen.

## Løbende registrering (aftalt med Brian 9. dec. 2026)
Alle beslutninger og ændringer noteres, når de sker – uden at Brian skal bede om det:
- Hver ændring af designet → ny linje i "03 - Hjemmeside: iterationslog" (Claude-projektet).
- Hver publicering → publiceringstabellen i samme log.
- Beslutninger og større ændringer → Google Doc'et "SYSOP – Projektstyring" (se punkt 7).
Nævn kort i svaret til Brian, hvad der blev opdateret.

## Struktur (ændret 4. dec.)
- Alle sider om opstillinger ligger under `/familieopstilling/`:
  - `/familieopstilling/100/` projektet "100 gratis familieopstillinger" (Main)
  - `/familieopstilling/100/det-praktiske/` Det praktiske (For tovholdere)
  - `/familieopstilling/100/kom-med/` Kom med (deltager eller tovholder, tilføjet 28. dec.)
  - `/familieopstilling/hvad-er-familieopstilling/`, `/familieopstilling/om-mig/`, `/familieopstilling/privatlivspolitik/`
- `/` og `/familieopstilling/` sender videre til `/familieopstilling/100/` (indtil Brian får sin egen forside)
- De gamle adresser (`/100/`, `/100/det-praktiske/`, `/hvad-er-familieopstilling/`, `/om-mig/`, `/privatlivspolitik/`) sender videre til de nye. Styres af `OMDIRIGERINGER` i build.py.
- Alle links er relative, så siden virker både på github.io og på briandegn.dk.

## Før lancering
- `SKJUL_FOR_SOEGEMASKINER = True` i build.py (og noindex i `index.html`) holder siden ude af Google. Sæt til False ved lancering.
- Pladsholdere `[PROJEKT-MAIL]` og `[LINK TIL FACEBOOK-GRUPPEN]` skal udfyldes i designet.

## Domæne (sat op 4. dec. 2026)
- briandegn.dk kører på GitHub Pages med HTTPS. `CNAME`-filen (briandegn.dk) skal blive liggende – slet den aldrig.
- DNS hos Simply.com: 4 A-poster (185.199.108–111.153) for briandegn.dk og CNAME www → devde-on.github.io.
- Mail (hej@ og 100@briandegn.dk) kører hos Simply: MX, SPF-TXT, DKIM/DMARC-CNAME'er og SRV-poster. Lad dem stå. DNS-zonen blev nulstillet, da mailen blev oprettet (4. dec.), så A-posterne og www skulle lægges ind igen – tjek dem efter enhver ændring hos Simply. Tryk aldrig "Genskab standardopsætning".
- Andre chats kan også publicere: hent altid seneste `main` (fetch + reset til origin/main), før du bygger.

## Regler
Repositoriet er offentligt: ingen adgangskoder, private mails eller personoplysninger her.
