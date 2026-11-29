# Skidskyttestatistik

En webbplats för att följa världscupen i skidskytte med liveresultat, ställningar och mycket statistik för damer och herrar.

| Sida | Innehåll |
|---|---|
| **Översikt** | Gula nummerlappen, dina favoriter, bästa svensk, senaste lopp och stafett, nästa lopp med favoriter |
| **Världscupen** | Total- och disciplinställningar, poängutveckling, form (snitt senaste 5) |
| **Tävlingar** | Kalender med lopp och stafetter. Per lopp: resultat, skytte, åk-/vall-/skjuttid, varvtider, skjutning serie för serie, +/− i jaktstarten. Inför loppet: startlista med form och statistik samt prognos (vinst/pall/topp 10) |
| **Stafett** | Stafettcuperna (officiella), resultat, sträcktider och skytte sträcka för sträcka |
| **Skytte / Spåret / Vallen** | Träffprocent, nollor, skjuttid liggande/stående, åktid, sista varvet, vallentid |
| **Åkare** | Profil med formkurva, poängkurva, säsong för säsong, stafetter, favoritmarkering |
| **Jämför** | Två åkare sida vid sida |
| **Nationer** | IBU:s officiella nationscup |
| **VM/OS** | Mästerskapets program och medaljtabell (syns när säsongen har ett mästerskap) |

Övrigt: **Sverige-knappen** i toppfältet filtrerar alla åkartabeller till svenska åkare, och **säsongsväljaren** visar tidigare säsonger.

**Live:** under pågående lopp hämtas resultaten från IBU varje minut (`.github/workflows/live.yml` + `scripts/live.mjs`) och läggs i `live.json` på grenen `live`, som sajten läser varje minut. GitHub startar schemalagda jobb med upp till några minuters fördröjning.

**Prognosen** är sajtens egen modell (Plackett-Luce på säsongens placeringar, med förra säsongen som utgångsläge). Den är inte spelbolagens odds.

## Nytt

- **Odds:** egna odds för totalen, disciplincuperna och nästa lopp, plus hur oddsen ändrats lopp för lopp. Räknas fram genom att simulera resten av säsongen. Inte spelbolagsodds.
- **Analys:** Elo-ranking över fyra säsonger, sista ståendet i jaktstart/masstart, inbördes möten över alla säsonger, uppföljning av hur prognosen träffat.
- **App:** kan läggas på hemskärmen (PWA) och fungerar utan uppkoppling för det som redan laddats.
- **Notiser:** via ntfy (gratis app). Kanal och instruktioner finns under *Notiser och app* på sajten. Skickas 15 min före varje världscuplopp och när loppet är avgjort.
- **Sök** (förstoringsglaset eller tangenten `/`), **dela-knapp**, **mörkt läge**.
- **Tester och larm:** datan kontrolleras och alla sidor testas i en riktig webbläsare innan något publiceras. Om något går fel öppnas ett ärende i repot med etiketten `larm` (GitHub skickar notis), och det stängs automatiskt när det fungerar igen.
- **Arenor och väder:** väder vid start för varje lopp (Open-Meteo, `scripts/fetch-weather.mjs` → `data/weather.json`), arenasidor med segrare, fältets träff och vind, samt varje åkares bästa arenor.
- **Tipsspel:** gemensam liga via länk. Alla tippar pallen inför nästa tävling, ser varandras tips (när loppet startat) och en poängtabell. Sajtens modell är med som deltagare. Tipsen sparas i Supabase: kör `docs/tipsliga.sql` och lägg `supabaseUrl` och `supabaseKey` (publik nyckel) i `config.json`.
- **Modellutvärdering:** `node scripts/eval-model.mjs` bakåttestar prognosmodellen på alla säsonger och letar bättre parametrar.
- **Namnrättelser:** lägg till `"IBU-id": "Namn"` i `data/name-overrides.json`.

## Så fungerar det

- Sajten är statisk: `index.html` och `assets/`, utan byggsteg och utan beroenden. All statistik räknas ut i webbläsaren från `data/season.json`.
- `scripts/fetch-ibu.mjs` hämtar säsongens världscuplopp från IBU:s resultat-API och skriver `data/season.json`.
- GitHub Actions (`.github/workflows/site.yml`) kör hämtningen varje timme november–mars. Ny data committas och sajten publiceras på GitHub Pages.

### Datakällor

1. **IBU** via `bw.biathlonresults.com/modules/sportapi/api` (`scripts/fetch-ibu.mjs`). Det är samma adress som IBU:s egen sajt biathlonworld.com använder, och den svarar utan nyckel. Ger allt: alla åkare, skytte per serie, åktid, vallentid, skjuttid, stafetter med sträcktider och officiella världscuppoäng. Det är inget officiellt, dokumenterat API och kan ändras eller stängas.
2. **Wikipedia** (`scripts/fetch-wikipedia.mjs`): reserv om IBU inte svarar. Ger också rätt stavning av namnen (`data/names.json`), eftersom IBU skriver "OEBERG Elvira".

Arbetsflödet hämtar namnlistan från Wikipedia, sedan IBU, och använder Wikipedia helt om IBU misslyckas. Ingen nyckel behövs. Om IBU senare kräver en nyckel kan den läggas in som hemligheten `IBU_API_KEY`.

Om din källa har ett annat format: skriv ett eget skript som producerar samma `data/season.json` (se nedan). Resten av sajten fungerar oförändrad.

### Dataformat (`data/season.json`)

```jsonc
{
  "season": "2026/27", "seasonId": "2627", "source": "ibu" | "demo", "updated": "ISO-tid",
  "athletes": { "<id>": { "name": "EFTERNAMN Förnamn", "nat": "SWE", "gender": "M" | "W" } },
  "races": [{
    "id": "...", "eventId": "...", "date": "2026-11-29", "location": "Östersund", "nat": "SWE",
    "gender": "W", "discipline": "SP" | "PU" | "IN" | "SI" | "MS", "km": 7.5,
    "status": "done" | "live" | "scheduled", "stages": ["P", "S"],
    "results": [{
      "a": "<athlete id>", "rank": 1, "irm": null | "DNF" | "DNS" | "DSQ" | "LAP",
      "total": 1234.5, "behind": 0,        // sekunder
      "course": 1150.2,                     // åktid (utan vall och straffrundor)
      "range": 65.1,                        // total tid på vallen (rangetime)
      "shoot": 48.3,                        // total tid på skjutmattan
      "misses": [0, 1],                     // bom per serie, i ordning
      "pts": 90                             // världscuppoäng
    }]
  }]
}
```

## Köra lokalt

```sh
node scripts/generate-demo.mjs                 # skapar demodata
IBU_API_KEY=... node scripts/fetch-ibu.mjs     # hämtar riktig världscupsdata
python3 -m http.server 8000                    # öppna http://localhost:8000
node scripts/build-artifact.mjs dist           # fristående sida (allt inlinat) i dist/
```

## Publicera

Aktivera GitHub Pages med källa **GitHub Actions** (*Settings → Pages*) och slå ihop koden till `main`.

## Avgränsningar

- Endast individuella världscuplopp. Stafetter och mixstafetter räknas inte in.
- Sidan *Nationer* summerar individuella poäng. Det är inte IBU:s officiella nationscup.
