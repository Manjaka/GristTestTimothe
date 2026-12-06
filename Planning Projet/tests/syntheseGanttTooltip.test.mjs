// Infobulle du Gantt (vue Synthese et vue Global) : l'élément sous la souris et ses dates (règle
// pure), puis le Gantt lui-même : l'infobulle suit la souris sur les lignes et disparaît dès
// qu'elle ne décrit plus rien (hors des formes, glisser, molette, défilement, sortie).
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { createTimeScale } from "../assets/js/services/syntheseGanttGeometry.js";
import { findGanttHit, ganttTooltipLines } from "../assets/js/services/syntheseGanttTooltip.js";
import { createSyntheseGantt } from "../assets/js/ui/syntheseGantt.js";

const day = (year, month, date) => new Date(year, month - 1, date);
// Semaine du lun 14/09/2026 au lun 21/09/2026 sur 700 px : 100 px par jour.
const WINDOW = { start: day(2026, 9, 14), end: day(2026, 9, 21) };
const SCALE = createTimeScale({ ...WINDOW, width: 700 });
const ROW = 26;
const middleOf = (row) => row * ROW + ROW / 2;

function line(fields = {}) {
  return {
    key: "task:0", kind: "task", name: "T", start: null, end: null, durationDays: null, isMilestone: false,
    startsWithMilestone: false, endsWithMilestone: false, collapsed: false, childCount: 0, ...fields,
  };
}

// Plan de réservations du cycle 3 : du 15 au 16/09, à finir au plus tard le 16/09 (début du plan
// de coffrage 2100), donc son trait pointillé tombe à la fin du 16/09 (x = 300).
const RESERVATIONS = line({
  key: "task:1",
  name: "PLAN DE SYNTHESE RESERVATIONS NIV RDB",
  start: day(2026, 9, 15),
  end: day(2026, 9, 16),
  durationDays: 2,
  endLimit: day(2026, 9, 16),
  endLimitFormwork: "2100",
  isOverEndLimit: false,
  endLimitNote: "À finir au plus tard le Mer 16/09/26 (début du plan de coffrage 2100 dans le planning Structure).",
});
const MEETING = line({
  key: "task:2", name: "REUNION + DIFFUSION SYT", start: day(2026, 9, 18), end: day(2026, 9, 18), durationDays: 0, isMilestone: true,
});
const CYCLE = line({
  key: "group:3", kind: "group", name: "CYCLE 3", start: day(2026, 9, 14), end: day(2026, 9, 18), durationDays: 5,
});
// Coffrage de la vue Global : sa phase coupée à l'heure actuelle (partie passée sans libellé),
// puis son démarrage des travaux et ses données d'entrées.
const FORMWORK = line({
  key: "doc:2100",
  kind: "doc",
  name: "PET_HD_STR_EXE_PL_Z02_RDCB",
  id2: "2100",
  start: day(2026, 9, 14),
  end: day(2026, 9, 16),
  state: { parts: [], title: "Fin prévue le Mer 16/09/26 : 3 j de retard." },
  segments: [
    {
      kind: "phase", classes: "phase-coffrage phase-past", label: "", name: "Coffrage",
      start: day(2026, 9, 14), end: new Date(2026, 8, 15, 12), businessStart: day(2026, 9, 14), businessEnd: day(2026, 9, 16),
    },
    {
      kind: "phase", classes: "phase-coffrage", label: "Coffrage", name: "Coffrage",
      start: new Date(2026, 8, 15, 12), end: day(2026, 9, 16), businessStart: day(2026, 9, 14), businessEnd: day(2026, 9, 16),
    },
    { kind: "works", classes: "phase-demarrage", label: "", name: "", start: day(2026, 9, 18), end: day(2026, 9, 19) },
    {
      kind: "reference", classes: "phase-reference-reception", label: "Données d'entrées", name: "Données d'entrées",
      start: day(2026, 9, 20), end: day(2026, 9, 21),
      nativeTitle: "PET_HD_STR_EXE_PL_Z02_RDCB\nDonnées d'entrées bloquantes\nPremière date limite : 2026-09-20",
    },
  ],
});

const LINES = [RESERVATIONS, MEETING, CYCLE, FORMWORK];
const hitAt = (x, row, lines = LINES) => findGanttHit(lines, SCALE, { x, y: middleOf(row), rowHeight: ROW });
const textAt = (x, row, lines = LINES) => ganttTooltipLines(hitAt(x, row, lines));

test("trait pointillé : le début du plan de coffrage, la tâche qui doit finir avant, sa fin prévue", () => {
  // Le trait (x = 300) passe devant le bout de la barre : il gagne, à 5 px près.
  assert.equal(hitAt(300, 0).part, "endLimit");
  assert.equal(hitAt(296, 0).part, "endLimit");
  assert.deepEqual(textAt(303, 0), [
    "Début du plan de coffrage 2100 : Mer 16/09/26",
    "« PLAN DE SYNTHESE RESERVATIONS NIV RDB » doit finir au plus tard ce jour-là.",
    "Fin prévue : Mer 16/09/26.",
  ]);
  const late = { ...RESERVATIONS, end: day(2026, 9, 17), isOverEndLimit: true };
  assert.equal(textAt(300, 0, [late]).at(-1), "Fin prévue : Jeu 17/09/26, trop tard.");
  const undated = { ...RESERVATIONS, start: null, end: null };
  assert.equal(textAt(300, 0, [undated]).at(-1), "La tâche n'est pas encore datée.");
});

test("barre de tâche : nom, Début, Fin, Durée et sa limite de fin", () => {
  assert.equal(hitAt(150, 0).part, "task");
  assert.deepEqual(textAt(150, 0), [
    "PLAN DE SYNTHESE RESERVATIONS NIV RDB",
    "Début : Mar 15/09/26",
    "Fin : Mer 16/09/26",
    "Durée : 2 jours",
    "À finir au plus tard le Mer 16/09/26 (début du plan de coffrage 2100 dans le planning Structure).",
  ]);
  assert.equal(hitAt(60, 0), null, "à gauche de la barre : rien");
});

test("jalon : nom et date, à quelques pixels du losange près", () => {
  // Milieu du 18/09 : x = 450 ; demi-largeur du losange 6 px, plus 3 px de marge.
  assert.deepEqual(textAt(458, 1), ["REUNION + DIFFUSION SYT", "Date : Ven 18/09/26"]);
  assert.equal(hitAt(461, 1), null);
});

test("crochet d'un cycle : Début, Fin et Durée du récapitulatif", () => {
  assert.deepEqual(textAt(250, 2), ["CYCLE 3", "Début : Lun 14/09/26", "Fin : Ven 18/09/26", "Durée : 5 jours"]);
});

test("document Structure : la phase entière (même sa partie passée), le démarrage des travaux, les données d'entrées", () => {
  const phase = ["PET_HD_STR_EXE_PL_Z02_RDCB (2100)", "Coffrage : du Lun 14/09/26 au Mer 16/09/26", "Fin prévue le Mer 16/09/26 : 3 j de retard."];
  assert.deepEqual(textAt(50, 3), phase, "partie passée");
  assert.deepEqual(textAt(180, 3), phase, "partie à venir");
  assert.deepEqual(textAt(420, 3), [
    "PET_HD_STR_EXE_PL_Z02_RDCB (2100)",
    "Démarrage des travaux : Ven 18/09/26",
    "Fin prévue le Mer 16/09/26 : 3 j de retard.",
  ]);
  assert.deepEqual(textAt(650, 3).slice(0, 3), [
    "PET_HD_STR_EXE_PL_Z02_RDCB",
    "Données d'entrées bloquantes",
    "Première date limite : 2026-09-20",
  ]);
});

test("coffrage replié sur ses armatures : la section entière", () => {
  const folded = {
    ...FORMWORK,
    folded: true,
    countLabel: "14 armatures",
    state: null,
    segments: [{
      kind: "phase", classes: "phase-coffrage", label: "Coffrage", name: "",
      start: day(2026, 9, 14), end: day(2026, 9, 19), businessStart: day(2026, 9, 14), businessEnd: day(2026, 9, 18),
    }],
  };
  assert.deepEqual(textAt(300, 0, [folded]), [
    "PET_HD_STR_EXE_PL_Z02_RDCB (2100) et ses 14 armatures",
    "Coffrage : du Lun 14/09/26 au Ven 18/09/26",
  ]);
});

test("hors des lignes ou de la couche : rien", () => {
  assert.equal(findGanttHit(LINES, SCALE, { x: 150, y: 4 * ROW + 2, rowHeight: ROW }), null);
  assert.equal(findGanttHit(LINES, SCALE, { x: -1, y: middleOf(0), rowHeight: ROW }), null);
  assert.equal(findGanttHit(LINES, SCALE, { x: 150, y: -1, rowHeight: ROW }), null);
  assert.equal(findGanttHit(null, SCALE, { x: 150, y: 1, rowHeight: ROW }), null);
  assert.deepEqual(ganttTooltipLines(null), []);
});

/* ---------- Le Gantt : l'infobulle suit la souris ---------- */

class FakeElement {
  constructor(tag = "div", className = "") {
    this.tagName = tag;
    this.parentNode = null;
    this.children = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this.classes = new Set(className.split(/\s+/).filter(Boolean));
    this.classList = {
      add: (name) => this.classes.add(name),
      remove: (name) => this.classes.delete(name),
      contains: (name) => this.classes.has(name),
    };
    this.style = {};
    this.textContent = "";
    this.hidden = false;
    this.clientWidth = 0;
    this.offsetWidth = 0;
    this.offsetHeight = 0;
    this.rectLeft = 0;
    this.rectTop = 0;
    this.rectHeight = 0;
  }

  set className(value) {
    this.classes = new Set(String(value).split(/\s+/).filter(Boolean));
  }

  get className() {
    return [...this.classes].join(" ");
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  replaceChildren(...nodes) {
    this.children = [];
    nodes.forEach((node) => this.appendChild(node));
  }

  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(listener);
  }

  closest(selector) {
    const name = selector.replace(/^\./, "");
    for (let node = this; node; node = node.parentNode) {
      if (node.classes.has(name)) return node;
    }
    return null;
  }

  contains(node) {
    for (let current = node; current; current = current.parentNode) {
      if (current === this) return true;
    }
    return false;
  }

  getBoundingClientRect() {
    return {
      left: this.rectLeft,
      top: this.rectTop,
      width: this.clientWidth,
      right: this.rectLeft + this.clientWidth,
      height: this.rectHeight,
      bottom: this.rectTop + this.rectHeight,
    };
  }

  setPointerCapture() {}

  releasePointerCapture() {}
}

function dispatch(target, type, init = {}) {
  const event = { type, target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...init };
  for (let node = target; node; node = node.parentNode) {
    (node.listeners.get(type) || []).forEach((listener) => listener(event));
  }
  return event;
}

afterEach(() => {
  delete globalThis.Element;
  delete globalThis.document;
  delete globalThis.window;
});

// Couche de 700 px à 300 px du bord gauche de la fenêtre, lignes à partir de 50 px du haut.
const LAYER_LEFT = 300;
const LAYER_TOP = 50;

function setup() {
  const body = new FakeElement("body");
  globalThis.Element = FakeElement;
  globalThis.document = {
    body,
    createElementNS: (_namespace, tag) => new FakeElement(tag),
    createElement: (tag) => new FakeElement(tag),
  };
  globalThis.window = { requestAnimationFrame: () => 1, innerWidth: 1400, innerHeight: 800 };
  const scroller = new FakeElement("div", "stt-scroll");
  const head = scroller.appendChild(new FakeElement("div", "stt-line stt-line--head"));
  const headRight = head.appendChild(new FakeElement("div", "stt-right stt-right--head"));
  const rows = scroller.appendChild(new FakeElement("div", "stt-body"));
  const rowRight = rows.appendChild(new FakeElement("div", "stt-line")).appendChild(new FakeElement("div", "stt-right"));
  const rowLeft = rows.children[0].appendChild(new FakeElement("div", "stt-left"));
  const layer = scroller.appendChild(new FakeElement("div", "stt-gantt-layer"));
  Object.assign(layer, { clientWidth: 700, rectLeft: LAYER_LEFT, rectTop: LAYER_TOP });
  const gantt = createSyntheseGantt({ headHost: headRight, layerHost: layer, interactionHost: scroller, rowHeight: ROW }, {
    getWindow: () => WINDOW,
  });
  gantt.render(LINES);
  const tooltip = () => body.children.find((child) => child.classes.has("stg-tooltip")) || null;
  const move = (target, x, row, init = {}) => dispatch(target, "pointermove", {
    clientX: LAYER_LEFT + x, clientY: LAYER_TOP + middleOf(row), pointerId: 1, pointerType: "mouse", buttons: 0, ...init,
  });
  return { gantt, scroller, headRight, rowRight, rowLeft, tooltip, move };
}

test("survol d'un élément : l'infobulle et ses dates près du curseur ; hors des formes, elle disparaît", () => {
  const context = setup();
  assert.equal(context.tooltip(), null, "créée au premier survol seulement");
  context.move(context.rowRight, 303, 0);
  const tooltip = context.tooltip();
  assert.equal(tooltip.hidden, false);
  assert.equal(tooltip.getAttribute("role"), "tooltip");
  assert.match(tooltip.textContent, /^Début du plan de coffrage 2100 : Mer 16\/09\/26\n/);
  assert.deepEqual([tooltip.style.left, tooltip.style.top], [`${LAYER_LEFT + 303 + 14}px`, `${LAYER_TOP + 13 + 14}px`]);
  context.move(context.rowRight, 458, 1);
  assert.equal(tooltip.textContent, "REUNION + DIFFUSION SYT\nDate : Ven 18/09/26");
  context.move(context.rowRight, 600, 0);
  assert.equal(tooltip.hidden, true, "rien sous la souris");
});

test("près du bord droit de la fenêtre : l'infobulle passe à gauche du curseur", () => {
  const context = setup();
  globalThis.window.innerWidth = LAYER_LEFT + 460;
  context.move(context.rowRight, 458, 1);
  const tooltip = context.tooltip();
  tooltip.offsetWidth = 200;
  context.move(context.rowRight, 457, 1);
  assert.equal(tooltip.style.left, `${LAYER_LEFT + 457 - 14 - 200}px`);
});

test("sortie, appui, molette, défilement, nouvelles lignes, glisser d'une colonne : l'infobulle disparaît", () => {
  const context = setup();
  const show = () => {
    context.move(context.rowRight, 150, 0);
    assert.equal(context.tooltip().hidden, false);
  };
  show();
  dispatch(context.scroller, "pointerleave", {});
  assert.equal(context.tooltip().hidden, true);
  show();
  dispatch(context.rowRight, "pointerdown", { button: 0, pointerId: 1, clientX: LAYER_LEFT + 150 });
  assert.equal(context.tooltip().hidden, true);
  dispatch(context.scroller, "pointerup", { pointerId: 1 });
  show();
  dispatch(context.rowRight, "wheel", { deltaY: 100, deltaMode: 0, ctrlKey: false, clientX: LAYER_LEFT + 150 });
  assert.equal(context.tooltip().hidden, true);
  show();
  dispatch(context.scroller, "scroll", {});
  assert.equal(context.tooltip().hidden, true);
  show();
  context.gantt.render(LINES);
  assert.equal(context.tooltip().hidden, true);
  show();
  context.gantt.hold();
  assert.equal(context.tooltip().hidden, true);
  context.move(context.rowRight, 150, 0);
  assert.equal(context.tooltip().hidden, true, "Gantt tenu : pas d'infobulle");
});

test("pendant un glisser, au toucher, sur l'échelle ou sur le tableau : pas d'infobulle", () => {
  const context = setup();
  dispatch(context.rowRight, "pointerdown", { button: 0, pointerId: 1, clientX: LAYER_LEFT + 150 });
  context.move(context.rowRight, 150, 0, { buttons: 1 });
  assert.equal(context.tooltip(), null, "glisser en cours");
  dispatch(context.scroller, "pointerup", { pointerId: 1 });
  context.move(context.rowRight, 150, 0, { pointerType: "touch" });
  assert.equal(context.tooltip(), null, "toucher");
  context.move(context.headRight, 150, 0);
  assert.equal(context.tooltip(), null, "échelle");
  context.move(context.rowLeft, 150, 0);
  assert.equal(context.tooltip(), null, "partie tableau de la ligne");
});

test("style : à côté du curseur, au-dessus de tout, sans prendre la souris ; masquée par hidden", async () => {
  const css = await readFile(new URL("../assets/css/styles.css", import.meta.url), "utf8");
  const rule = /\.stg-tooltip \{([^}]*)\}/.exec(css)?.[1] || "";
  assert.match(rule, /position: fixed;/);
  assert.match(rule, /pointer-events: none;/);
  assert.match(rule, /white-space: pre-line;/);
  assert.match(css, /\.stg-tooltip\[hidden\] \{\s*display: none;\s*\}/);
});
