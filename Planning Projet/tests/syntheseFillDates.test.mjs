// Bouton « Compléter les dates » : les tâches sans date d'un étage prennent le Début de la tâche qui
// les suit (règle pure, puis le contrôleur : confirmation, écriture unique, droits, filtre de zone),
// et le bouton du bandeau.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { buildSections } from "../assets/js/services/syntheseTaskModel.js";
import { floorTasksInOrder, planFillUndatedTasks } from "../assets/js/services/syntheseFillDates.js";
import { createSyntheseTasksController } from "../assets/js/ui/syntheseTasksController.js";

const Z1 = "Zone 1";
const Z2 = "Zone 2";
const LOCKED = "Activez « Editer » dans le bandeau pour modifier les tâches.";
const READ_ONLY = "Ce service est en lecture seule pour vous : les tâches ne sont pas modifiables.";

function row(id, fields = {}) {
  return {
    id, NomProjet: "HOTEL DIEU", Service: "Synthese", Taches: "", Type_doc: "", ID2: "", Zone: Z1, Groupe: "",
    Etage: false, Nature: "", Parent: "", Lien: "", Lien_Structure: "", Controle_Coffrage: false,
    Diff_coffrage: null, Diff_armature: null, Duree_1: 0, ...fields,
  };
}

const floor = (id, name, zone = Z1) => row(id, { Taches: name, Etage: true, Zone: zone });
const cycle = (id, floorName, name, zone = Z1) => row(id, { Groupe: floorName, Taches: name, Nature: "Cycle", Zone: zone });
const task = (id, floorName, name, fields = {}) => row(id, { Groupe: floorName, Taches: name, ...fields });
const dated = (start, end, days) => ({ Diff_coffrage: start, Diff_armature: end, Duree_1: days });

// L'étage RDH de la capture : RECEPTION et FOND DE PLAN vides, le reste daté à partir de
// DIFFUSION FDS (04/08/26).
function rdhRows(zone = Z1, firstId = 100) {
  return [
    floor(firstId, "RDH", zone),
    task(firstId + 1, "RDH", "RECEPTION ARCH/TOPO/STR", { Zone: zone }),
    cycle(firstId + 2, "RDH", "CYCLE 1", zone),
    task(firstId + 3, "RDH", "FOND DE PLAN DE SYNTHESE NIV RDH", { Zone: zone, Parent: String(firstId + 2), Lien: `${firstId + 1} DD` }),
    task(firstId + 4, "RDH", "DIFFUSION FDS Indice 0", {
      Zone: zone, Parent: String(firstId + 2), Lien: `${firstId + 3} FD`, ...dated("2026-08-04", "2026-09-03", 23),
    }),
    task(firstId + 5, "RDH", "RECEPTION RENDU CET RESEAUX (GED)", {
      Zone: zone, Parent: String(firstId + 2), Lien: `${firstId + 4} FD`, ...dated("2026-09-04", "2026-09-18", 11),
    }),
  ];
}

const iso = (date) => (date instanceof Date
  ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
  : null);

test("ordre du tableau : la tâche de l'étage, puis le contenu du cycle", () => {
  const [section] = buildSections({ rows: rdhRows() });
  assert.deepEqual(floorTasksInOrder(section.floors[0]).map((item) => item.id), [101, 103, 104, 105]);
});

test("les tâches vides qui se suivent prennent toutes le Début de la première tâche datée après elles", () => {
  const plan = planFillUndatedTasks(buildSections({ rows: rdhRows() }));
  assert.deepEqual([...plan.changes.entries()], [
    [103, { Diff_coffrage: "2026-08-04", Diff_armature: "2026-08-04", Duree_1: 0 }],
    [101, { Diff_coffrage: "2026-08-04", Diff_armature: "2026-08-04", Duree_1: 0 }],
  ]);
  assert.deepEqual(plan.filled.map((item) => [item.id, iso(item.start), iso(item.end), item.isMilestone]), [
    [101, "2026-08-04", "2026-08-04", true],
    [103, "2026-08-04", "2026-08-04", true],
  ]);
  assert.equal(plan.left, 0);
});

test("durée prévue non nulle : une tâche d'un jour ; durée inconnue : un jalon", () => {
  const rows = rdhRows();
  rows.find((item) => item.id === 101).Duree_1 = 2;
  rows.find((item) => item.id === 103).Duree_1 = null;
  const { changes } = planFillUndatedTasks(buildSections({ rows }));
  assert.deepEqual(changes.get(101), { Diff_coffrage: "2026-08-04", Diff_armature: "2026-08-04", Duree_1: 1 });
  assert.deepEqual(changes.get(103), { Diff_coffrage: "2026-08-04", Diff_armature: "2026-08-04", Duree_1: 0 });
});

test("une tâche vide en fin d'étage reste vide ; une tâche datée ou à moitié datée ne bouge pas ; pas de saut d'étage", () => {
  const rows = [
    ...rdhRows(),
    task(106, "RDH", "SIGNATURE", { Parent: "102" }),
    floor(200, "R01"),
    task(201, "R01", "Visa", { Diff_coffrage: "2026-10-01", Diff_armature: null, Duree_1: 3 }),
    task(202, "R01", "Plan", { ...dated("2026-10-05", "2026-10-09", 5) }),
  ];
  const plan = planFillUndatedTasks(buildSections({ rows }));
  assert.deepEqual([...plan.changes.keys()].sort(), [101, 103]);
  assert.equal(plan.left, 1, "SIGNATURE, dernière de RDH, n'a rien après elle : R01 ne lui donne rien");
});

test("tâche vide après une tâche qui n'a qu'une Fin : elle prend cette Fin", () => {
  const rows = [
    floor(1, "R02"),
    task(2, "R02", "A"),
    task(3, "R02", "B", { Diff_coffrage: null, Diff_armature: "2026-11-02", Duree_1: 1 }),
  ];
  const { changes } = planFillUndatedTasks(buildSections({ rows }));
  assert.deepEqual([...changes.entries()], [[2, { Diff_coffrage: "2026-11-02", Diff_armature: "2026-11-02", Duree_1: 0 }]]);
});

test("rien à compléter : aucun changement", () => {
  assert.deepEqual(planFillUndatedTasks([]).changes.size, 0);
  assert.deepEqual(planFillUndatedTasks().changes.size, 0);
});

const flush = () => new Promise((resolve) => setImmediate(resolve));

function setup({ rows = [...rdhRows(Z1, 100), ...rdhRows(Z2, 300)], accessMode = "editable", answer = true } = {}) {
  const state = { currentProject: { name: "HOTEL DIEU", names: ["HOTEL DIEU"] }, accessMode };
  const writes = [];
  const questions = [];
  const table = { statuses: [], renders: [] };
  const controller = createSyntheseTasksController({
    context: {
      async fetchContextRows() {
        return rows.map((source) => ({ ...source }));
      },
      getState: () => ({ ...state, currentProject: { ...state.currentProject } }),
      subscribe() { return () => {}; },
      watchProjectZones() { return () => {}; },
    },
    docApi: {
      async applyUserActions(actions) {
        writes.push(actions);
        return { retValues: [] };
      },
    },
    createTable() {
      return {
        render: (lines) => table.renders.push(lines),
        setStatus: (text, tone) => table.statuses.push({ text, tone }),
        startEditing: () => {},
        startEditingFloor: () => {},
        startEditingGroup: () => {},
        startEditingStorey: () => {},
      };
    },
    confirm: (question) => {
      questions.push(question);
      return answer;
    },
    now: () => new Date(2026, 10, 25),
    timers: { setTimeout: () => 0, clearTimeout: () => {} },
    createFloorDialog: () => ({ open: () => {}, close: () => {} }),
    createLinkDialog: () => ({ open: () => {}, close: () => {} }),
  });
  return { writes, questions, table, controller };
}

async function activate(env, { editing = true } = {}) {
  env.controller.setEditingEnabled(editing);
  env.controller.setActive(true);
  await flush();
}

const taskLine = (env, id) => env.table.renders.at(-1).find((line) => line.kind === "task" && line.taskId === id);

test("contrôleur : une seule écriture pour toutes les zones, après confirmation, et le tableau le montre", async () => {
  const env = setup();
  await activate(env);
  assert.equal(await env.controller.fillUndatedTasks(), true);
  assert.equal(env.questions.length, 1);
  assert.match(env.questions[0], /^Compléter 4 tâches sans date de toutes les zones \?/);
  assert.deepEqual(env.writes, [[["BulkUpdateRecord", "Planning_Projet", [101, 103, 301, 303], {
    Diff_armature: ["2026-08-04", "2026-08-04", "2026-08-04", "2026-08-04"],
    Diff_coffrage: ["2026-08-04", "2026-08-04", "2026-08-04", "2026-08-04"],
    Duree_1: [0, 0, 0, 0],
  }]]]);
  assert.equal(iso(taskLine(env, 101).start), "2026-08-04");
  assert.deepEqual(env.table.statuses.at(-1), { text: "4 tâches sans date complétées.", tone: "info" });
});

test("contrôleur : le filtre de zone du bandeau limite les tâches complétées", async () => {
  const env = setup();
  await activate(env);
  env.controller.setZoneFilter(Z2);
  await env.controller.fillUndatedTasks();
  assert.match(env.questions[0], /^Compléter 2 tâches sans date de la zone « Zone 2 » \?/);
  assert.deepEqual(env.writes[0][0][2], [301, 303]);
});

test("contrôleur : réponse « Annuler » : rien n'est écrit", async () => {
  const env = setup({ answer: false });
  await activate(env);
  assert.equal(await env.controller.fillUndatedTasks(), false);
  assert.deepEqual(env.writes, []);
});

test("contrôleur : sans « Editer », ou en lecture seule, le bouton est refusé sans question", async () => {
  const locked = setup();
  await activate(locked, { editing: false });
  assert.equal(await locked.controller.fillUndatedTasks(), false);
  assert.deepEqual([locked.writes, locked.questions], [[], []]);
  assert.deepEqual(locked.table.statuses.at(-1), { text: LOCKED, tone: "error" });

  const readOnly = setup({ accessMode: "readonly" });
  await activate(readOnly);
  await readOnly.controller.fillUndatedTasks();
  assert.deepEqual(readOnly.writes, []);
  assert.deepEqual(readOnly.table.statuses.at(-1), { text: READ_ONLY, tone: "error" });
});

test("contrôleur : rien à compléter : un message, pas de question", async () => {
  const env = setup({ rows: [floor(1, "R01"), task(2, "R01", "Plan", dated("2026-10-05", "2026-10-09", 5))] });
  await activate(env);
  assert.equal(await env.controller.fillUndatedTasks(), false);
  assert.deepEqual([env.writes, env.questions], [[], []]);
  assert.match(env.table.statuses.at(-1).text, /^Aucune tâche sans date à compléter/);
});

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const mainJs = await readFile(new URL("../assets/js/main.js", import.meta.url), "utf8");
const css = await readFile(new URL("../assets/css/styles.css", import.meta.url), "utf8");

test("bouton du bandeau : après « Lien Structure », branché au tableau, vue Synthese seulement", () => {
  const linkAt = html.indexOf('id="structureLinkToggle"');
  const fillAt = html.indexOf('id="syntheseFillDatesBtn"');
  assert.ok(linkAt > 0 && fillAt > linkAt, "placé après Lien Structure");
  assert.match(html, /id="syntheseFillDatesBtn"[\s\S]*?>Compl&eacute;ter les dates<\/button>/);
  assert.match(mainJs, /getElementById\("syntheseFillDatesBtn"\)/);
  assert.match(mainJs, /syntheseTasks\.fillUndatedTasks\(\)/);
  assert.match(mainJs, /bindSyntheseFillDates\(\);/);
  assert.match(css, /body:not\(\.is-synthese-space\) #syntheseFillDatesBtn,\s*body\.is-global-space #syntheseFillDatesBtn,\s*body\.planning-sync-embedded #syntheseFillDatesBtn\s*\{\s*display:\s*none !important;/);
});
