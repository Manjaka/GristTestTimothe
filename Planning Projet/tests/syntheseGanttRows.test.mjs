import test from "node:test";
import assert from "node:assert/strict";

import { buildGanttLinks, buildGanttShapes, createTimeScale } from "../assets/js/services/syntheseGanttGeometry.js";

/* ---------- Formes d'une bande de lignes ----------
   Sur un grand projet (1 300 lignes), le Gantt ne dessine que les lignes visibles et une marge.
   Les formes d'une bande de lignes doivent être exactement celles du dessin complet qui tombent
   dans la bande : une forme par ligne de la bande, et toute flèche qui la traverse, même quand
   ses deux tâches sont hors de la bande. */

const scale = createTimeScale({ start: new Date(2026, 0, 1), end: new Date(2026, 3, 1), width: 900 });
const day = (offset) => new Date(2026, 0, 1 + offset);

function randomOf(seed) {
  let state = seed;
  return (count) => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return Math.floor((state / 4294967296) * count);
  };
}

// Un projet tiré au hasard : zones, étages, cycles, tâches datées ou non, jalons, limites de fin,
// liens FD / DD / FF vers des tâches plus haut ou plus bas, et des conteneurs sans aucun lien
// (flèches d'une tâche à la suivante).
function randomProject(seed, size = 240) {
  const random = randomOf(seed);
  const lines = [];
  let taskId = 0;
  let container = 0;
  for (let row = 0; row < size; row += 1) {
    const pick = random(20);
    if (pick === 0) {
      container += 1;
      lines.push({ kind: "zone", key: `zone:${row}`, name: `Zone ${row}`, start: day(random(30)), end: day(30 + random(30)) });
      continue;
    }
    if (pick === 1) {
      container += 1;
      lines.push({ kind: "floor", key: `floor:${row}`, name: `R+${row}`, start: day(random(30)), end: day(30 + random(30)), look: random(2) ? "zone" : "" });
      continue;
    }
    if (pick === 2) {
      lines.push({ kind: "group", key: `group:${row}`, name: `CYCLE ${row}` });
      continue;
    }
    taskId += 1;
    const start = day(random(60));
    const dated = random(8) !== 0;
    const isMilestone = random(5) === 0;
    const linked = container % 3 !== 0 && taskId > 1 && random(4) !== 0;
    lines.push({
      kind: "task",
      key: `task:${taskId}`,
      taskId,
      name: `Tâche ${taskId}`,
      zoneKey: "z",
      floorKey: `f${container}`,
      groupRowId: null,
      start: dated ? start : null,
      end: dated ? (isMilestone ? start : day(60 + random(25))) : null,
      isMilestone,
      link: linked ? { predId: 1 + random(taskId + 20), type: ["FD", "DD", "FF"][random(3)], lag: 0 } : null,
      ...(random(10) === 0 ? { endLimit: day(random(80)), isOverEndLimit: random(2) === 0 } : {}),
    });
  }
  return lines;
}

const inBand = ({ first, last }) => (row) => row >= first && row <= last;
const crossesBand = ({ first, last }) => (link) => (
  Math.max(link.fromRow, link.toRow) >= first && Math.min(link.fromRow, link.toRow) <= last
);

test("formes d'une bande : exactement celles du dessin complet dont la ligne est dans la bande", () => {
  for (const seed of [2, 11, 29]) {
    const lines = randomProject(seed);
    const all = buildGanttShapes(lines, scale);
    const random = randomOf(seed * 7);
    for (let pass = 0; pass < 25; pass += 1) {
      const first = random(lines.length);
      const band = { first, last: Math.min(lines.length - 1, first + random(80)) };
      const expected = all.filter((shape) => inBand(band)(shape.row));
      assert.deepEqual(buildGanttShapes(lines, scale, { rows: band }), expected, `graine ${seed}, bande ${band.first}-${band.last}`);
    }
  }
});

test("flèches d'une bande : exactement celles du dessin complet qui traversent la bande", () => {
  for (const seed of [2, 11, 29]) {
    const lines = randomProject(seed);
    const all = buildGanttLinks(lines, scale);
    assert.ok(all.length > 50, `graine ${seed} : assez de flèches pour le test (${all.length})`);
    const random = randomOf(seed * 13);
    for (let pass = 0; pass < 25; pass += 1) {
      const first = random(lines.length);
      const band = { first, last: Math.min(lines.length - 1, first + random(80)) };
      const expected = all.filter(crossesBand(band));
      assert.deepEqual(buildGanttLinks(lines, scale, { rows: band }), expected, `graine ${seed}, bande ${band.first}-${band.last}`);
    }
  }
});

test("une flèche qui passe dans la bande sans qu'aucune de ses tâches y soit est gardée", () => {
  const filler = (taskId) => ({ kind: "task", key: `task:${taskId}`, taskId, zoneKey: "z", floorKey: `f${taskId}`, start: null, end: null });
  const lines = [
    { kind: "task", key: "task:1", taskId: 1, zoneKey: "z", floorKey: "f", start: day(1), end: day(3) },
    ...Array.from({ length: 48 }, (_, index) => filler(100 + index)),
    { kind: "task", key: "task:2", taskId: 2, zoneKey: "z", floorKey: "f", start: day(5), end: day(6), link: { predId: 1, type: "FD", lag: 0 } },
  ];
  assert.equal(buildGanttLinks(lines, scale, { rows: { first: 20, last: 30 } }).length, 1);
  assert.equal(buildGanttLinks(lines, scale, { rows: { first: 50, last: 60 } }).length, 0);
  assert.deepEqual(buildGanttShapes(lines, scale, { rows: { first: 20, last: 30 } }), []);
});
