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

1. **IBU (biathlonresults.com)** – komplett: alla åkare, skytte per serie, åktid, vallentid, skjuttid. Kräver API-nyckel (se nedan).
2. **Wikipedia (de.wikipedia.org)** – används automatiskt utan nyckel (`scripts/fetch-wikipedia.mjs`). Kalender, placeringar och poäng. För herrar finns hela fältet. För damer listar Wikipedia i nuläget topp 10 och ett urval. Tid och skytte finns för de åkare som listas. Åk- och vallentider finns inte.

### IBU-nyckel

Hämtaren tar bara världscupen: nivå 1 i IBU:s API och event-id som innehåller `WRLCP`, t.ex. `BT2627SWRLCP01`. IBU-cupen (nivå 2) och juniorcupen räknas inte.

IBU:s API på `biathlonresults.com/modules/sportapi/api` kräver ett `apikey`-huvud. Utan det svarar API:et **401 Unauthorized**. Tills nyckeln är inlagd visar sajten **demodata** med påhittade åkare. En banner på sajten säger det.

Så kopplar du in riktig data:

1. Hämta nyckeln: öppna biathlonresults.com i en datorwebbläsare och öppna utvecklarverktygen (F12). Under fliken **Network** väljer du ett anrop till `sportapi`. Kopiera värdet på `apikey` under *Request Headers*.
2. I repots *Settings → Secrets and variables → Actions*, lägg till secret **`IBU_API_KEY`** med det värdet.
   - Valfritt: variabeln `IBU_SEASON` (t.ex. `2627`). Standard är innevarande säsong.
3. Kör arbetsflödet manuellt (*Actions → Uppdatera data och publicera → Run workflow*). Därefter körs det varje timme under säsongen.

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
