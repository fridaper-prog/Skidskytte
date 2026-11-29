# Skidskyttestatistik

En webbplats för att följa världscupen i skidskytte: ställningar, resultat och mycket statistik för både damer och herrar.

| Sida | Innehåll |
|---|---|
| **Översikt** | Totalledare, träffsäkrast, snabbast i spåret, senaste loppet, nästa lopp |
| **Världscupen** | Total- och disciplinställningar (sprint, jaktstart, distans, kort distans, masstart), poängutveckling för topp 3, segrar, pallar och snittplacering |
| **Tävlingar** | Kalender per tävlingsort och fullständiga resultat för varje lopp: tid, skytte per serie, åktid, vallentid och skjuttid, alla med placering |
| **Skytte** | Träffprocent totalt, liggande och stående, andel nollor, lopp med fullträff, längsta nollsvit och snabbast på mattan |
| **Spåret** | Rankning på åktid (median i procent efter loppets bästa åktid) och bästa åktid per lopp |
| **Vallen** | Rangetime per serie, skjuttid och tid in/ut på vallen samt bästa vallentid per lopp |
| **Åkare** | Sökbar lista och profilsida per åkare: poängkurva, per disciplin och lopp för lopp |
| **Jämför** | Två åkare sida vid sida, inbördes möten och poängutveckling |
| **Nationer** | Poäng, segrar, pallar och träffprocent per nation |

Alla tabeller kan sorteras genom att klicka på kolumnrubrikerna. Filter för disciplin och minsta antal lopp finns där det är relevant.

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
