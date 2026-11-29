// Världscuparenorna: läge och ungefärlig höjd över havet (stadion).
export const VENUES = {
  'Kontiolahti': { lat: 62.648, lon: 29.849, alt: 120, nat: 'FIN' },
  'Hochfilzen': { lat: 47.467, lon: 12.621, alt: 970, nat: 'AUT' },
  'Le Grand-Bornand': { lat: 45.942, lon: 6.428, alt: 950, nat: 'FRA' },
  'Annecy-Le Grand-Bornand': { lat: 45.942, lon: 6.428, alt: 950, nat: 'FRA' },
  'Pokljuka': { lat: 46.336, lon: 13.968, alt: 1340, nat: 'SLO' },
  'Ruhpolding': { lat: 47.737, lon: 12.639, alt: 690, nat: 'GER' },
  'Antholz-Anterselva': { lat: 46.883, lon: 12.167, alt: 1630, nat: 'ITA' },
  'Nové Město na Moravě': { lat: 49.586, lon: 16.075, alt: 590, nat: 'CZE' },
  'Oberhof': { lat: 50.703, lon: 10.735, alt: 815, nat: 'GER' },
  'Östersund': { lat: 63.180, lon: 14.636, alt: 370, nat: 'SWE' },
  'Oslo': { lat: 59.963, lon: 10.667, alt: 320, nat: 'NOR' },
  'Otepää': { lat: 58.040, lon: 26.497, alt: 120, nat: 'EST' },
  'Lenzerheide': { lat: 46.730, lon: 9.550, alt: 1475, nat: 'SUI' },
  'Soldier Hollow, UT': { lat: 40.481, lon: -111.499, alt: 1700, nat: 'USA' },
  'Canmore': { lat: 51.092, lon: -115.374, alt: 1400, nat: 'CAN' },
};

export const venueSlug = (name) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
