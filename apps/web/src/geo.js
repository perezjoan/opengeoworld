// Is a point in France (where IGN's open data applies)? A simplified outline of mainland France
// (land borders traced at ~5 km; the coasts are pushed offshore, since only land matters) plus
// Corsica. Close to a border it can be wrong either way: the callers fall back to OpenStreetMap
// when IGN answers with nothing.
const MAINLAND = [ // [lon, lat], clockwise from the North Sea
  [2.45, 51.25], [2.6, 51.07], [2.95, 50.8], [3.25, 50.75], [3.65, 50.45], [4.15, 50.27], [4.2, 49.98], [4.8, 50.15],
  [4.85, 49.8], [5.3, 49.65], [5.8, 49.55], [6.1, 49.47], [6.4, 49.47], [6.75, 49.17], [7.1, 49.15], [7.45, 49.17],
  [8.05, 49.02], [8.22, 48.98], [7.8, 48.55], [7.58, 48.1], [7.6, 47.6], [7.45, 47.47], [7.0, 47.48], [6.85, 47.3],
  [6.45, 47.05], [6.1, 46.75], [6.12, 46.55], [6.06, 46.4], [5.97, 46.2], [6.12, 46.14], [6.3, 46.25], [6.22, 46.33],
  [6.5, 46.45], [6.8, 46.4], [6.85, 46.1], [7.05, 45.9], [6.8, 45.7], [7.15, 45.25], [6.65, 45.0], [7.0, 44.7],
  [6.85, 44.4], [7.7, 44.1], [7.53, 43.78], [7.6, 43.5], [6.5, 42.9], [3.4, 42.9], [3.25, 42.4], [2.7, 42.35],
  [1.9, 42.38], [1.45, 42.6], [0.7, 42.8], [-0.3, 42.78], [-0.75, 42.95], [-1.4, 43.05], [-1.8, 43.35], [-2.2, 43.6],
  [-1.8, 45.8], [-2.6, 46.6], [-3.4, 47.3], [-5.3, 47.9], [-5.3, 48.7], [-3.5, 49.1], [-2.0, 49.0], [-2.1, 49.8],
  [-1.2, 49.85], [0.0, 49.6], [0.05, 49.75], [1.3, 50.2], [1.45, 51.0], // 0.05, 49.75: keeps the Pays de Caux coast (Étretat) inside
];
const CORSICA = [[8.45, 43.1], [9.65, 43.1], [9.65, 41.3], [8.45, 41.3]];

function inside(lon, lat, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

export const inFrance = (lat, lon) => inside(lon, lat, MAINLAND) || inside(lon, lat, CORSICA);

// Is a point in Spain (where the PNOA photos exist)? Mainland Spain traced the same way (Portugal
// and Morocco left out: PNOA answers them with a plain beige tile), the Balearic and Canary
// Islands, Ceuta and Melilla.
const SPAIN = [ // [lon, lat], clockwise from the Miño mouth
  [-8.9, 41.87], [-8.2, 42.15], [-7.2, 41.9], [-6.6, 41.95], [-6.2, 41.6], [-6.9, 41.0], [-6.8, 40.3], [-7.05, 39.7],
  [-7.5, 39.6], [-7.0, 39.0], [-7.3, 38.4], [-7.0, 38.0], [-7.5, 37.5], [-7.4, 37.15], [-6.4, 36.6], [-5.6, 35.97],
  [-4.4, 36.4], [-2.0, 36.5], [-0.4, 37.4], [0.4, 38.7], [1.0, 40.6], [3.5, 41.9], [3.4, 42.4], [2.7, 42.35],
  [1.9, 42.38], [1.45, 42.6], [0.7, 42.8], [-0.3, 42.78], [-0.75, 42.95], [-1.4, 43.05], [-1.8, 43.35], [-2.2, 43.6],
  [-4.0, 43.7], [-8.0, 43.95], [-9.5, 43.2], [-9.3, 42.0],
];
const SPAIN_BOXES = [[38.5, 1.1, 40.2, 4.5], [27.5, -18.4, 29.6, -13.3], [35.85, -5.4, 35.92, -5.27], [35.26, -2.97, 35.32, -2.92]];
export const inSpain = (lat, lon) => inside(lon, lat, SPAIN) || SPAIN_BOXES.some(([a, b, c, d]) => lat >= a && lat <= c && lon >= b && lon <= d);

// Which regional facade set fits a place (facades.js, assets/facades/library.json): weu (France,
// Belgium, Luxembourg, Switzerland: the first library), nor (the British Isles, the Netherlands,
// Denmark: brick), cen (Germany, Austria: render), nrd (Scandinavia, Finland, the Baltics), sth
// (Spain, Italy, Greece, Malta, Cyprus) and prt (Portugal, inside sth), est (central and eastern
// Europe, Russia, the Caucasus, Central Asia), nam (USA, Canada) and sbl (the US Sun Belt, inside
// nam), lat (Mexico to Patagonia, the Caribbean) and sco (the Southern Cone, inside lat), mena (the Middle East, Turkey, Iran, Afghanistan,
// Libya, Egypt) with mgh (the Maghreb), lev (the Levant) and glf (the Gulf) inside it, afr (sub-Saharan Africa), sas (South Asia), sea
// (South-East Asia) with vnm (Vietnam) inside it, chn (China, Taiwan, Hong Kong, Mongolia), jpk (Japan) and kor (Korea, inside
// jpk), oce (Australia, New Zealand, the Pacific). Boxes [south, west, north, east], the first match
// wins: right to a few tens of km at a border, which is enough for a building style.
const REGION_BOXES = [
  ['weu', [[49.45, 2.5, 51.55, 6.45], [45.8, 5.9, 47.85, 10.5], [43.7, 7.38, 43.76, 7.45]]],          // Belgium & Luxembourg, Switzerland, Monaco
  ['nor', [[49.8, -10.7, 61, 1.8], [51.25, 3.3, 53.7, 7.3], [54.5, 8, 57.8, 12.7], [54.9, 14.6, 55.4, 15.2]]], // UK & Ireland, the Netherlands, Denmark & Bornholm
  ['cen', [[50.85, 5.8, 55.1, 14.3], [50.3, 5.8, 50.85, 12.3], [47.25, 5.8, 49.2, 13.85], [49.2, 5.8, 50.3, 12.4],
    [46.6, 9.5, 48.6, 16.95], [48.6, 14.7, 49.0, 16.95]]],                                               // Germany, Austria
  ['nrd', [[55.3, 4.5, 71.5, 24.2], [59.7, 19, 60.6, 27.8], [60.6, 20, 70.1, 31.6], [57.5, 21.7, 59.7, 28.2], [55.6, 20.9, 58.1, 28.3],
    [53.9, 20.9, 56.5, 26.9], [63, -25, 67, -13], [59, -75, 84, -10]]],                                  // Scandinavia, Finland, the Baltics, Iceland, Greenland
  ['prt', [[36.9, -9.6, 42.2, -6.1], [36.8, -31.5, 39.8, -24.8], [32.4, -17.4, 33.2, -16.2]]],          // Portugal, the Azores, Madeira
  ['est', [[39.65, 19, 42.7, 21.05], [41.0, 21.05, 42.4, 23.0]]],                                       // Albania & North Macedonia (before Greece)
  ['sth', [[38.8, 6.6, 46.0, 13.8], [46.0, 6.6, 46.6, 13.0], [38.8, 13.8, 42.2, 18.6], [42.2, 13.8, 44.0, 14.8],
    [36.6, 12.3, 38.35, 15.7], [37.9, 15.5, 38.8, 17.2], [34.8, 20.0, 41.0, 28.3], [41.0, 21.0, 41.75, 26.4], [35.8, 14.1, 36.1, 14.6],
    [34.5, 32.2, 35.75, 34.65], [27.5, -18.4, 29.6, -13.3]]],                                          // Italy (Sicily, the south), Greece, Malta, Cyprus, the Canaries
  ['mgh', [[18, -17.5, 37.6, 11.6]]],                                                                   // the Maghreb (Morocco, Algeria, Tunisia)
  ['lev', [[29.4, 34.2, 37.3, 39.5]]],                                                                    // the Levant (Jordan, Israel & Palestine, Lebanon, western Syria)
  ['glf', [[16.6, 36.5, 30.1, 48.5], [28.5, 46.5, 30.1, 48.5], [22.6, 48.5, 26.45, 56.4], [16.6, 52, 24.9, 59.9]]], // the Arabian peninsula and the Gulf states
  ['mena', [[35.8, 26, 41.2, 44.8], [41.2, 26, 42.2, 41.6], [12, 25, 37.5, 61.5], [37.5, 44, 38.6, 61.5], [31, 60.5, 38.5, 70], [18, 11.6, 37.6, 25]]], // Turkey, the Middle East, Iran, Afghanistan, Libya & Egypt
  ['est', [[41, 12, 72, 60], [50, 60, 78, 180], [42.3, 130.7, 50, 141], [35, 45, 56, 87.5]]],           // central & eastern Europe, Siberia, Primorye, Central Asia
  ['afr', [[-35, -18, 18, 52]]],
  ['chn', [[28.3, 85.5, 30.4, 99], [29.4, 81.9, 30.4, 85.5], [30.4, 78.8, 36, 99]]],                          // Tibet (before South Asia)
  ['sas', [[5, 61, 30.5, 92.5], [30.5, 61, 37, 80], [-1, 72.5, 7.2, 73.8]]],                            // India & neighbours, Kashmir & northern Pakistan, the Maldives
  ['vnm', [[20.0, 102.1, 23.4, 108.1], [17.0, 105.6, 20.0, 107.2], [10.4, 106.6, 17.0, 109.5], [8.4, 104.4, 11.5, 107.5]]], // Vietnam
  ['sea', [[9.5, 92.2, 28.5, 101], [5.5, 97, 21.5, 110], [21.5, 97, 23.5, 106.5], [-11, 95, 21, 141]]],  // Myanmar, Indochina, the islands
  ['kor', [[33, 124, 43, 129.6], [35.5, 129.6, 43, 131]]],                                              // Korea (before Japan)
  ['jpk', [[24, 122.9, 46, 146]]],
  ['chn', [[18, 73, 54, 135], [21.8, 119.9, 25.4, 122.1]]],                                             // China & Mongolia, Taiwan
  ['lat', [[14.5, -117.2, 32.6, -114.7], [14.5, -114.7, 31.3, -106.4], [14.5, -106.4, 29.0, -101.0], [14.5, -101.0, 27.0, -97.0], [14.5, -97.5, 25.8, -86.7]]], // Mexico
  ['sbl', [[24.5, -125, 36.5, -75], [18.5, -161, 22.5, -154]]],                                         // the US Sun Belt (California to Florida), Hawaii
  ['nam', [[24.5, -170, 72, -52]]],                                                                     // USA & Canada
  ['sco', [[-56, -76, -27.3, -53], [-27.3, -76, -21.5, -62.5]]],                                     // the Southern Cone (Argentina, Uruguay, Chile)
  ['lat', [[-56, -118, 24.5, -34]]],                                                                    // Central & South America, the Caribbean
  ['oce', [[-50, 110, -9, 180], [-50, -180, 0, -130], [-9, 141, 0, 180]]],
];
export function facadeRegion(lat, lon) {
  if (inFrance(lat, lon)) return 'weu';
  if (inSpain(lat, lon)) return 'sth';
  for (const [region, boxes] of REGION_BOXES) if (boxes.some(([a, b, c, d]) => lat >= a && lat <= c && lon >= b && lon <= d)) return region;
  return 'weu';
}

// Does traffic keep to the left here? The countries driving on the left as boxes [south, west,
// north, east] (Thailand as an outline: its neighbours drive on the right), minus the right-driving
// places those boxes overlap. Right to a few km at a land border, so a town on one can be wrong.
// Used for the car lanes (traffic.js) and the sidewalk side of one-way carriageways.
const THAILAND = [ // [lon, lat], clockwise from Mae Sai; the Malaysian border is loose (Malaysia drives on the left too)
  [99.88, 20.44], [100.09, 20.36], [100.41, 20.25], [100.55, 19.8], [101.2, 19.55], [101.3, 18.75], [101.05, 18.45], [101.0, 17.8],
  [101.2, 17.5], [101.66, 17.88], [102.1, 18.15], [102.6, 17.93], [102.74, 17.88], [103.25, 18.3], [103.65, 18.37], [104.0, 18.3],
  [104.45, 17.95], [104.8, 17.4], [104.74, 16.55], [105.2, 16.05], [105.55, 15.35], [105.6, 15.0], [105.2, 14.35], [103.0, 14.35],
  [102.53, 13.65], [102.35, 13.0], [102.45, 12.6], [102.75, 12.2], [102.93, 11.65], [102.6, 11.3], [102.0, 9.5], [102.3, 6.0],
  [100.0, 5.6], [98.0, 7.0], [97.6, 8.5], [98.2, 9.6], [98.59, 9.95], [98.75, 10.25], [99.0, 10.65], [99.5, 11.3], [99.65, 11.8],
  [99.4, 12.5], [99.2, 13.0], [99.15, 13.7], [98.95, 14.1], [98.4, 15.3], [98.65, 16.0], [98.54, 16.7], [98.2, 17.2], [97.95, 17.5],
  [97.73, 17.98], [97.65, 18.3], [97.8, 19.0], [97.95, 19.6], [98.55, 19.75], [99.05, 20.0], [99.6, 20.25],
];
const LEFT_BOXES = [
  // Europe: Great Britain and Ireland (Isle of Man), the Channel Islands, Malta, Cyprus
  [49.85, -10.7, 60.9, 1.8], [49.15, -2.75, 49.76, -2.0], [35.78, 14.15, 36.1, 14.6], [34.5, 32.2, 35.75, 34.65],
  // Japan (Kyushu and the Ryukyu, Honshu and Shikoku, Hokkaido, the Izu and Bonin islands), kept off Korea and Russia
  [24, 122.9, 33.0, 132.5], [33.0, 128.5, 33.3, 129.0], [33.0, 129.0, 34.9, 132.5], [33.0, 130.8, 35.6, 142.2],
  [35.6, 132.5, 41.6, 142.2], [41.3, 139.3, 45.6, 146.0], [24, 139.0, 33.0, 142.4],
  // the Indian subcontinent (India, Pakistan, Nepal, Bhutan, Bangladesh, Sri Lanka), north-east India, the Maldives
  [5.8, 68, 36, 92], [23.6, 63.3, 29.4, 68], [24.8, 61.6, 26.3, 63.3], [29.4, 66.4, 31.0, 68],
  [21.9, 92, 24.0, 93.2], [24.0, 92, 26.6, 94.0], [26.6, 94, 28.4, 96.0], [-0.8, 72.5, 7.2, 73.8],
  // Malaysia, Singapore, Brunei, Indonesia, East Timor; Hong Kong and Macau
  [1, 99.5, 7.5, 119.5], [-11, 95, 6, 141], [22.15, 113.82, 22.51, 114.45], [22.17, 113.528, 22.217, 113.56], [22.11, 113.55, 22.17, 113.6],
  // Oceania: Australia, New Zealand (Chatham), Norfolk, Papua New Guinea, Solomons, Fiji, Samoa, Tonga, Cook Islands
  [-44, 112, -10, 154], [-47.5, 166, -34, 179], [-44.5, -177, -43.5, -176], [-29.2, 167.8, -28.9, 168.1], [-12, 141, 0, 156],
  [-12, 155, -5, 163], [-21, 176.8, -12.4, 180], [-21, -180, -15.5, -178], [-14.2, -172.9, -13.4, -171.3], [-22.5, -176.3, -15.5, -173.7], [-22, -166, -8.9, -157],
  // southern and eastern Africa (South Africa to Kenya and Uganda), Mauritius and Rodrigues, the Seychelles, St Helena
  [-35, 11.7, -17.45, 41], [-22, 11.7, -17.45, 21], [-18.6, 21, -17.45, 25.3], [-17.45, 22, -12.4, 41], [-12.4, 28.6, -1.0, 41],
  [-1.0, 31.0, 3.55, 41.0], [-1.0, 29.9, 1.0, 31.0], [-4.7, 37.5, -1.0, 41.6],
  [-20.6, 57.2, -19.9, 57.9], [-19.85, 63.25, -19.6, 63.55], [-4.9, 55.2, -3.7, 56], [-16.1, -5.8, -15.85, -5.6],
  // the Caribbean and the Atlantic: Bahamas, Turks and Caicos, Jamaica, Cayman, Virgin Islands (US and British), Anguilla,
  // Antigua, St Kitts, Montserrat, Dominica, St Lucia, St Vincent, Grenada, Barbados, Trinidad, Guyana, Suriname, Bermuda, Falklands
  [20.9, -79.6, 27.3, -72.7], [21.2, -72.5, 22.0, -71.0], [17.7, -78.4, 18.55, -76.15], [19.2, -81.45, 19.8, -79.7], [17.6, -65.1, 18.8, -64.25],
  [18.15, -63.45, 18.6, -62.9], [16.95, -62.0, 17.75, -61.6], [17.08, -62.88, 17.43, -62.5], [16.65, -62.25, 16.83, -62.13], [15.2, -61.5, 15.65, -61.23],
  [13.7, -61.1, 14.12, -60.85], [12.55, -61.5, 13.4, -61.1], [11.95, -61.85, 12.55, -61.35], [13.03, -59.66, 13.35, -59.41], [10.0, -61.95, 11.4, -60.45],
  [1.1, -61.4, 8.6, -56.4], [2.0, -58.1, 6.1, -54.0], [32.2, -64.95, 32.42, -64.6], [-52.5, -61.5, -50.9, -57.6],
];
const RIGHT_INSIDE = [ // right-driving places inside those boxes
  [49.8, 0.0, 50.6, 1.8], [50.6, 1.45, 51.15, 1.8],              // the French Channel coast (Dieppe, Boulogne)
  [43.55, 145.38, 45.6, 146.2],                                   // Kunashir
  [31.6, 68, 36, 69.9], [33.6, 69.9, 36, 71.2],                   // Afghanistan (Kabul, Ghazni, Jalalabad)
  [28.3, 85.5, 30.4, 92], [29.4, 81.9, 30.4, 85.5], [30.4, 78.8, 36, 92], // Tibet, Aksai Chin
  [22.45, 113.82, 22.56, 113.97],                                 // Shenzhen's Shekou, beside Hong Kong
  [-8.5, 28.6, -1.0, 29.5], [-8.5, 29.5, -6.0, 30.3], [-4.5, 28.8, -1.0, 30.9], // eastern Congo, Rwanda, Burundi
  [19.8, -80, 22.7, -74.1],                                       // Cuba's north coast (by the Bahamas)
  [1.1, -61.4, 5.0, -60.0],                                       // Brazil's Roraima (by Guyana)
];
const inBox = (lat, lon) => ([a, b, c, d]) => lat >= a && lat <= c && lon >= b && lon <= d;
export const leftHand = (lat, lon) => !RIGHT_INSIDE.some(inBox(lat, lon)) && (inside(lon, lat, THAILAND) || LEFT_BOXES.some(inBox(lat, lon)));

// Share of the vehicles on the road that are scooters and motorbikes (people and traffic), where
// two-wheelers outnumber cars: South-East Asia (less in Singapore), Taiwan, South Asia. Rough boxes.
const SCOOTERS = [
  [[1.15, 103.6, 1.48, 104.1], 0.15],                                        // Singapore
  [[-11, 92, 21.6, 127], 0.6], [[21.6, 97, 23.5, 106.8], 0.6],             // South-East Asia
  [[21.8, 119.9, 25.4, 122.1], 0.5],                                         // Taiwan
  [[5.8, 66, 30, 92], 0.45],                                                 // India, Pakistan, Bangladesh, Sri Lanka, Nepal
];
export const scooterShare = (lat, lon) => SCOOTERS.find(([b]) => inBox(lat, lon)(b))?.[1] ?? 0;
