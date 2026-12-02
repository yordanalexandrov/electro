// The sample flat: 48 m², two rooms, kitchen, bathroom and hall, with the
// panel with its Апарати and four Вериги, junction boxes and 26 cables. Plain data, so the server creates it
// for POST /api/projects {from: "sample"} and the web app loads it the same.
// Plan coordinates in metres: x right, y down, z = height from the floor.
import { readProject } from './migrate.ts';
import type { Project } from './project.ts';

const SAMPLE = {
  v: 5,
  name: "Апартамент 48 м² · пример",
  layout: {
    H: 2.6,
    walls: [
      {"id":"w1","name":"С1","x1":0,"y1":0,"x2":8,"y2":0,"th":0.12},
      {"id":"w2","name":"С2","x1":8,"y1":0,"x2":8,"y2":6,"th":0.12},
      {"id":"w3","name":"С3","x1":8,"y1":6,"x2":0,"y2":6,"th":0.12},
      {"id":"w4","name":"С4","x1":0,"y1":6,"x2":0,"y2":0,"th":0.12},
      {"id":"w5","name":"С5","x1":4.5,"y1":0,"x2":4.5,"y2":6,"th":0.12},
      {"id":"w6","name":"С6","x1":0,"y1":3.2,"x2":4.5,"y2":3.2,"th":0.12},
      {"id":"w7","name":"С7","x1":4.5,"y1":3.5,"x2":8,"y2":3.5,"th":0.12},
      {"id":"w8","name":"С8","x1":6.3,"y1":3.5,"x2":6.3,"y2":6,"th":0.12},
    ],
  },
  devices: [
    {"id":"d1","type":"panel","name":"Табло","wallId":"w2","x":8,"y":4.299999999999999,"z":1.5,"side":1,"t":0.7166666666666666},
    {"id":"d2","type":"box","name":"РК1","wallId":null,"x":7.2,"y":3.9,"z":null,"side":1},
    {"id":"d3","type":"box","name":"РК2","wallId":null,"x":2.2,"y":1.4,"z":null,"side":1},
    {"id":"d4","type":"box","name":"РК3","wallId":null,"x":6.2,"y":1.6,"z":null,"side":1},
    {"id":"d5","type":"box","name":"РК4","wallId":null,"x":2.2,"y":4.4,"z":null,"side":1},
    {"id":"d6","type":"light","name":"Л антре","wallId":null,"x":7.2,"y":4.8,"z":null,"side":1},
    {"id":"d7","type":"light","name":"Л дневна","wallId":null,"x":2.2,"y":1.9,"z":null,"side":1},
    {"id":"d8","type":"light","name":"Л кухня","wallId":null,"x":6.2,"y":2.2,"z":null,"side":1},
    {"id":"d9","type":"light","name":"Л спалня","wallId":null,"x":2.2,"y":4.9,"z":null,"side":1},
    {"id":"d10","type":"light","name":"Л баня","wallId":null,"x":5.4,"y":4.8,"z":null,"side":1},
    {"id":"d11","type":"switch","name":"Кл дневна","wallId":"w5","x":4.5,"y":2.7999999999999994,"z":1,"side":1,"t":0.46666666666666656},
    {"id":"d12","type":"switch","name":"Кл спалня","wallId":"w5","x":4.5,"y":3.6000000000000005,"z":1,"side":1,"t":0.6000000000000001},
    {"id":"d13","type":"switch","name":"Кл кухня","wallId":"w5","x":4.5,"y":0.6,"z":1,"side":-1,"t":0.09999999999999999},
    {"id":"d14","type":"switch","name":"Кл антре","wallId":"w2","x":8,"y":5.599999999999999,"z":1,"side":1,"t":0.9333333333333331},
    {"id":"d15","type":"socket","name":"К1","wallId":"w1","x":1.2,"y":0,"z":0.3,"side":1,"t":0.15},
    {"id":"d16","type":"socket","name":"К2","wallId":"w1","x":3.5,"y":0,"z":0.3,"side":1,"t":0.4375},
    {"id":"d17","type":"socket","name":"К3","wallId":"w4","x":0,"y":2.2,"z":0.3,"side":1,"t":0.6333333333333333},
    {"id":"d18","type":"socket","name":"К4","wallId":"w4","x":0,"y":4.6,"z":0.3,"side":1,"t":0.2333333333333334},
    {"id":"d19","type":"socket","name":"К5","wallId":"w3","x":3.5999999999999996,"y":6,"z":0.3,"side":1,"t":0.55},
    {"id":"d20","type":"socket","name":"К кухня 1","wallId":"w1","x":5.2,"y":0,"z":1.1,"side":1,"t":0.65},
    {"id":"d21","type":"socket","name":"К кухня 2","wallId":"w1","x":6.4,"y":0,"z":1.1,"side":1,"t":0.8},
    {"id":"d22","type":"socket","name":"К печка","wallId":"w1","x":7.4,"y":0,"z":0.3,"side":1,"t":0.925},
    {"id":"d23","type":"socket","name":"К бойлер","wallId":"w5","x":4.5,"y":4.2,"z":1.3,"side":-1,"t":0.7000000000000001},
  ],
  cables: [
    {"id":"c1","name":"Каб 1","type":"3x2.5","circuitId":"V2","color":"#2f7fd9","points":[{"kind":"device","deviceId":"d1"},{"kind":"wall","wallId":"w2","t":0.7166666666666666,"z":2.6,"side":1},{"kind":"ceiling","x":7.6,"y":4.3},{"kind":"ceiling","x":7.6,"y":3.9},{"kind":"device","deviceId":"d2"}]},
    {"id":"c2","name":"Каб 2","type":"3x1.5","circuitId":"V1","color":"#d98a2b","points":[{"kind":"device","deviceId":"d1"},{"kind":"wall","wallId":"w2","t":0.7166666666666666,"z":2.4,"side":1},{"kind":"wall","wallId":"w2","t":0.7083333333333334,"z":2.4,"side":1},{"kind":"wall","wallId":"w2","t":0.7083333333333334,"z":2.6,"side":1},{"kind":"ceiling","x":7.55,"y":4.25},{"kind":"ceiling","x":7.55,"y":3.9},{"kind":"device","deviceId":"d2"}]},
    {"id":"c3","name":"Каб печка","type":"3x6","circuitId":"V3","color":"#c23b5b","points":[{"kind":"device","deviceId":"d1"},{"kind":"wall","wallId":"w2","t":0.7166666666666666,"z":2.3,"side":1},{"kind":"wall","wallId":"w2","t":0.725,"z":2.3,"side":1},{"kind":"wall","wallId":"w2","t":0.6000000000000001,"z":2.3,"side":1},{"kind":"wall","wallId":"w2","t":0.5666666666666667,"z":2.3,"side":1},{"kind":"wall","wallId":"w2","t":0.024999999999999998,"z":2.3,"side":1},{"kind":"wall","wallId":"w1","t":0.925,"z":2.3,"side":1},{"kind":"device","deviceId":"d22"}]},
    {"id":"c4","name":"Каб бойлер","type":"3x4","circuitId":"V4","color":"#8e44c9","points":[{"kind":"device","deviceId":"d1"},{"kind":"wall","wallId":"w2","t":0.7166666666666666,"z":2.35,"side":1},{"kind":"wall","wallId":"w2","t":0.7000000000000001,"z":2.35,"side":1},{"kind":"wall","wallId":"w2","t":0.6000000000000001,"z":2.35,"side":1},{"kind":"wall","wallId":"w7","t":0.5428571428571429,"z":2.35,"side":1},{"kind":"wall","wallId":"w7","t":0.4857142857142858,"z":2.35,"side":1},{"kind":"wall","wallId":"w5","t":0.6000000000000001,"z":2.35,"side":-1},{"kind":"wall","wallId":"w5","t":0.7000000000000001,"z":2.35,"side":-1},{"kind":"device","deviceId":"d23"}]},
    {"id":"c5","name":"Каб 3","type":"3x2.5","circuitId":"V2","color":"#2f7fd9","points":[{"kind":"device","deviceId":"d2"},{"kind":"ceiling","x":7.2,"y":3.3},{"kind":"ceiling","x":2.2,"y":3.3},{"kind":"device","deviceId":"d3"}]},
    {"id":"c26","name":"Каб 24","type":"3x1.5","circuitId":"V1","color":"#d98a2b","points":[{"kind":"device","deviceId":"d2"},{"kind":"ceiling","x":7.15,"y":3.35},{"kind":"ceiling","x":2.25,"y":3.35},{"kind":"device","deviceId":"d3"}]},
    {"id":"c6","name":"Каб 4","type":"3x1.5","circuitId":"V1","color":"#d98a2b","points":[{"kind":"device","deviceId":"d2"},{"kind":"ceiling","x":6.2,"y":3.9},{"kind":"device","deviceId":"d4"}]},
    {"id":"c7","name":"Каб 5","type":"3x2.5","circuitId":"V2","color":"#2f7fd9","points":[{"kind":"device","deviceId":"d2"},{"kind":"ceiling","x":6.6,"y":3.9},{"kind":"ceiling","x":6.6,"y":1.6},{"kind":"device","deviceId":"d4"}]},
    {"id":"c8","name":"Каб 6","type":"3x2.5","circuitId":"V2","color":"#2f7fd9","points":[{"kind":"device","deviceId":"d2"},{"kind":"ceiling","x":7.2,"y":3.25},{"kind":"ceiling","x":4,"y":3.25},{"kind":"ceiling","x":4,"y":4.4},{"kind":"device","deviceId":"d5"}]},
    {"id":"c9","name":"Каб 7","type":"3x1.5","circuitId":"V1","color":"#d98a2b","points":[{"kind":"device","deviceId":"d2"},{"kind":"ceiling","x":7.25,"y":3.35},{"kind":"ceiling","x":3.9,"y":3.35},{"kind":"ceiling","x":3.9,"y":4.4},{"kind":"device","deviceId":"d5"}]},
    {"id":"c10","name":"Каб 8","type":"3x2.5","circuitId":"V2","color":"#2f7fd9","points":[{"kind":"device","deviceId":"d3"},{"kind":"ceiling","x":1.2,"y":1.4},{"kind":"wall","wallId":"w1","t":0.15,"z":2.6,"side":1},{"kind":"device","deviceId":"d15"}]},
    {"id":"c11","name":"Каб 9","type":"3x2.5","circuitId":"V2","color":"#2f7fd9","points":[{"kind":"device","deviceId":"d3"},{"kind":"ceiling","x":3.5,"y":1.4},{"kind":"wall","wallId":"w1","t":0.4375,"z":2.6,"side":1},{"kind":"device","deviceId":"d16"}]},
    {"id":"c12","name":"Каб 10","type":"3x2.5","circuitId":"V2","color":"#2f7fd9","points":[{"kind":"device","deviceId":"d3"},{"kind":"ceiling","x":0.4,"y":1.4},{"kind":"ceiling","x":0.4,"y":2.2},{"kind":"wall","wallId":"w4","t":0.6333333333333333,"z":2.6,"side":1},{"kind":"device","deviceId":"d17"}]},
    {"id":"c13","name":"Каб 11","type":"3x1.5","circuitId":"V1","color":"#d98a2b","points":[{"kind":"device","deviceId":"d3"},{"kind":"device","deviceId":"d7"}]},
    {"id":"c14","name":"Каб 12","type":"3x1.5","circuitId":"V1","color":"#d98a2b","points":[{"kind":"device","deviceId":"d3"},{"kind":"ceiling","x":4.2,"y":1.4},{"kind":"ceiling","x":4.2,"y":2.8},{"kind":"wall","wallId":"w5","t":0.46666666666666656,"z":2.6,"side":1},{"kind":"device","deviceId":"d11"}]},
    {"id":"c15","name":"Каб 13","type":"3x2.5","circuitId":"V2","color":"#2f7fd9","points":[{"kind":"device","deviceId":"d4"},{"kind":"ceiling","x":5.2,"y":1.6},{"kind":"wall","wallId":"w1","t":0.65,"z":2.6,"side":1},{"kind":"device","deviceId":"d20"}]},
    {"id":"c16","name":"Каб 14","type":"3x2.5","circuitId":"V2","color":"#2f7fd9","points":[{"kind":"device","deviceId":"d4"},{"kind":"ceiling","x":6.4,"y":1.6},{"kind":"wall","wallId":"w1","t":0.8,"z":2.6,"side":1},{"kind":"device","deviceId":"d21"}]},
    {"id":"c17","name":"Каб 15","type":"3x1.5","circuitId":"V1","color":"#d98a2b","points":[{"kind":"device","deviceId":"d4"},{"kind":"device","deviceId":"d8"}]},
    {"id":"c18","name":"Каб 16","type":"3x1.5","circuitId":"V1","color":"#d98a2b","points":[{"kind":"device","deviceId":"d4"},{"kind":"ceiling","x":4.8,"y":1.6},{"kind":"ceiling","x":4.8,"y":0.6},{"kind":"wall","wallId":"w5","t":0.09999999999999999,"z":2.6,"side":-1},{"kind":"device","deviceId":"d13"}]},
    {"id":"c19","name":"Каб 17","type":"3x2.5","circuitId":"V2","color":"#2f7fd9","points":[{"kind":"device","deviceId":"d5"},{"kind":"ceiling","x":0.4,"y":4.4},{"kind":"ceiling","x":0.4,"y":4.6},{"kind":"wall","wallId":"w4","t":0.2333333333333334,"z":2.6,"side":1},{"kind":"device","deviceId":"d18"}]},
    {"id":"c20","name":"Каб 18","type":"3x2.5","circuitId":"V2","color":"#2f7fd9","points":[{"kind":"device","deviceId":"d5"},{"kind":"ceiling","x":3.6,"y":4.4},{"kind":"ceiling","x":3.6,"y":5.6},{"kind":"wall","wallId":"w3","t":0.55,"z":2.6,"side":1},{"kind":"device","deviceId":"d19"}]},
    {"id":"c21","name":"Каб 19","type":"3x1.5","circuitId":"V1","color":"#d98a2b","points":[{"kind":"device","deviceId":"d5"},{"kind":"device","deviceId":"d9"}]},
    {"id":"c22","name":"Каб 20","type":"3x1.5","circuitId":"V1","color":"#d98a2b","points":[{"kind":"device","deviceId":"d5"},{"kind":"ceiling","x":4.2,"y":4.4},{"kind":"ceiling","x":4.2,"y":3.6},{"kind":"wall","wallId":"w5","t":0.6000000000000001,"z":2.6,"side":1},{"kind":"device","deviceId":"d12"}]},
    {"id":"c23","name":"Каб 21","type":"3x1.5","circuitId":"V1","color":"#d98a2b","points":[{"kind":"device","deviceId":"d2"},{"kind":"device","deviceId":"d6"}]},
    {"id":"c24","name":"Каб 22","type":"3x1.5","circuitId":"V1","color":"#d98a2b","points":[{"kind":"device","deviceId":"d2"},{"kind":"ceiling","x":7.6,"y":3.9},{"kind":"ceiling","x":7.6,"y":5.6},{"kind":"wall","wallId":"w2","t":0.9333333333333331,"z":2.6,"side":1},{"kind":"device","deviceId":"d14"}]},
    {"id":"c25","name":"Каб 23","type":"3x1.5","circuitId":"V1","color":"#d98a2b","points":[{"kind":"device","deviceId":"d2"},{"kind":"ceiling","x":6.6,"y":4.1},{"kind":"ceiling","x":5.4,"y":4.1},{"kind":"device","deviceId":"d10"}]},
  ],
  breakers: [
    {"id":"Q0","panelId":"d1","parentId":null,"kind":"main","name":"Q0","In":40,"poles":"2P"},
    {"id":"F1","panelId":"d1","parentId":"Q0","kind":"rcd","name":"F1","In":40,"idn":30,"rcdType":"A","poles":"2P"},
    {"id":"Q1","panelId":"d1","parentId":"F1","kind":"mcb","name":"Q1","In":10,"curve":"B"},
    {"id":"Q2","panelId":"d1","parentId":"F1","kind":"mcb","name":"Q2","In":16,"curve":"B"},
    {"id":"Q3","panelId":"d1","parentId":"F1","kind":"mcb","name":"Q3","In":32,"curve":"B"},
    {"id":"Q4","panelId":"d1","parentId":"F1","kind":"mcb","name":"Q4","In":20,"curve":"B"},
  ],
  circuits: [
    {"id":"V1","breakerId":"Q1","name":"Осветление","color":"#f58231"},
    {"id":"V2","breakerId":"Q2","name":"Контакти","color":"#4363d8"},
    {"id":"V3","breakerId":"Q3","name":"Печка","color":"#e6194b"},
    {"id":"V4","breakerId":"Q4","name":"Бойлер","color":"#911eb4"},
  ],
  seq: {"breakerQ":4,"breakerF":1,"wall":8,"panel":1,"box":4,"light":5,"switch":4,"socket":9,"cable":26},
};

/**
 * The Осветителни групи of the sample (v11), which v5 had no words for: each with the Клавиш of
 * the ключ that switches it and its lamps. The ключ in the антре gets a second Клавиш for the баня.
 */
const GROUPS = [
  { id: 'G1', name: 'Дневна', color: '#e6194b', frame: 'd11', key: 0, lamps: ['d7'] },
  { id: 'G2', name: 'Спалня', color: '#3cb44b', frame: 'd12', key: 0, lamps: ['d9'] },
  { id: 'G3', name: 'Кухня', color: '#4363d8', frame: 'd13', key: 0, lamps: ['d8'] },
  { id: 'G4', name: 'Антре', color: '#f58231', frame: 'd14', key: 0, lamps: ['d6'] },
  { id: 'G5', name: 'Баня', color: '#911eb4', frame: 'd14', key: 1, lamps: ['d10'] },
];

/** A fresh copy of the sample flat, read like any stored Project so it follows later schemas. */
export function sampleProject(): Project {
  const P = check(readProject(structuredClone(SAMPLE)));
  for (const { frame, key, lamps, ...g } of GROUPS) {
    P.groups.push(g);
    for (const d of P.devices) {
      if (d.type === 'light' && lamps.includes(d.id)) d.group = g.id;
      const m = d.type === 'frame' && d.id === frame ? d.modules[0] : undefined;
      if (m?.kind === 'switch') { while (m.keys.length <= key) m.keys.push({ group: null }); m.keys[key]!.group = g.id; }
    }
  }
  P.seq.group = GROUPS.length;
  return check(readProject(P));
}
function check(read: ReturnType<typeof readProject>): Project {
  if (!read.ok) throw new Error(`Примерният апартамент не минава схемата: ${read.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  return read.project;
}
