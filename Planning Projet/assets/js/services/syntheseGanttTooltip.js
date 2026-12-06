// Infobulle du diagramme de Gantt (vue Synthese et vue Global) : l'élément sous la souris et le
// texte qui le décrit, avec ses dates. La couche du Gantt laisse passer la souris (le glisser et
// le clic droit visent les lignes du tableau) : on cherche donc l'élément à partir de la position,
// avec les formes mêmes du dessin. Module pur (sans DOM), testable sous Node.
import { MILESTONE_HALF_PX, ROW_HEIGHT_PX, buildGanttShapes } from "./syntheseGanttGeometry.js";
import { formatDate, formatDuration } from "./syntheseTaskModel.js";

// Marge autour d'une forme, et de chaque côté du trait pointillé de la limite de fin (1,5 px de
// large : sans marge, il serait presque impossible à viser).
export const HIT_SLACK_PX = 3;
export const LIMIT_HIT_PX = 5;

const SUMMARY_SHAPES = new Set(["taskBar", "floorBracket", "zoneBar"]);

function toText(value) {
  return value == null ? "" : String(value).trim();
}

function within(x, x1, x2, slack = HIT_SLACK_PX) {
  return x >= x1 - slack && x <= x2 + slack;
}

// L'élément du Gantt au point (x, y) de la couche, ou null : la limite de fin d'abord (dessinée
// par-dessus la barre de sa tâche), puis la barre, le jalon, le crochet ou la barre de zone de la
// ligne, ou l'une des barres d'un document Structure (la dernière dessinée, par-dessus les
// autres). `scale` : l'échelle du dessin (createTimeScale).
export function findGanttHit(lines, scale, { x, y, rowHeight = ROW_HEIGHT_PX } = {}) {
  if (!Array.isArray(lines) || !scale || !(rowHeight > 0)) return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) return null;
  const row = Math.floor(y / rowHeight);
  const line = lines[row];
  if (!line) return null;
  const shapes = buildGanttShapes(lines, scale, { rowHeight, rows: { first: row, last: row } });
  const limit = shapes.find((shape) => shape.type === "endLimit");
  if (limit && Math.abs(x - limit.x) <= LIMIT_HIT_PX) return { row, line, part: "endLimit" };
  for (const shape of shapes) {
    if (shape.type === "segments") {
      for (let index = shape.pieces.length - 1; index >= 0; index -= 1) {
        const piece = shape.pieces[index];
        if (within(x, piece.x1, piece.x2)) return { row, line, part: "segment", segment: line.segments[index] };
      }
    } else if (shape.type === "milestone") {
      if (Math.abs(x - shape.x) <= MILESTONE_HALF_PX + HIT_SLACK_PX) return { row, line, part: "milestone" };
    } else if (SUMMARY_SHAPES.has(shape.type) && within(x, shape.x1, shape.x2)) {
      return { row, line, part: shape.type === "taskBar" ? "task" : "summary" };
    }
  }
  return null;
}

function isDate(value) {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function durationLine(line) {
  return Number.isInteger(line.durationDays) ? `Durée : ${formatDuration(line.durationDays)}` : "";
}

// Explication des alertes de la ligne dans la vue Global (colonne État), à la suite des dates.
function stateLines(line) {
  return toText(line.state?.title).split("\n").map(toText).filter(Boolean);
}

// Titre d'un document Structure : son nom et son N° ; replié sur ses armatures (ou sur les
// documents de son type), ce qu'il contient.
function docTitle(line) {
  const name = toText(line.name);
  const number = toText(line.id2);
  const title = number ? `${name} (${number})` : name;
  if (!line.folded || !line.countLabel) return title;
  return line.kind === "type" ? `${title} : ${line.countLabel}` : `${title} et ses ${line.countLabel}`;
}

function segmentLines(line, segment) {
  if (segment.kind === "works") return [docTitle(line), `Démarrage des travaux : ${formatDate(segment.start)}`];
  if (segment.kind === "reference") {
    const native = toText(segment.nativeTitle);
    if (native) return native.split("\n").map(toText).filter(Boolean);
    return [docTitle(line), `Données d'entrées : ${formatDate(segment.start)}`];
  }
  const start = isDate(segment.businessStart) ? segment.businessStart : segment.start;
  const end = isDate(segment.businessEnd) ? segment.businessEnd : segment.end;
  const name = toText(segment.name) || toText(segment.label);
  const range = `${formatDate(start)} au ${formatDate(end)}`;
  return [docTitle(line), name ? `${name} : du ${range}` : `Du ${range}`];
}

// La limite de fin d'une tâche contrôlée : le début du plan de coffrage de son étage dans le
// planning Structure, jour où elle doit être finie.
function endLimitLines(line) {
  const number = toText(line.endLimitFormwork);
  const lines = [
    number
      ? `Début du plan de coffrage ${number} : ${formatDate(line.endLimit)}`
      : `Limite de fin : ${formatDate(line.endLimit)}`,
    `« ${toText(line.name)} » doit finir au plus tard ce jour-là.`,
  ];
  if (isDate(line.end)) {
    lines.push(line.isOverEndLimit ? `Fin prévue : ${formatDate(line.end)}, trop tard.` : `Fin prévue : ${formatDate(line.end)}.`);
  } else {
    lines.push("La tâche n'est pas encore datée.");
  }
  return lines;
}

// Texte de l'infobulle d'un élément trouvé par findGanttHit : une ligne par information.
export function ganttTooltipLines(hit) {
  if (!hit?.line) return [];
  const { line } = hit;
  if (hit.part === "endLimit") return endLimitLines(line);
  if (hit.part === "segment") return [...segmentLines(line, hit.segment || {}), ...stateLines(line)];
  const name = toText(line.name);
  if (hit.part === "milestone") {
    return [name, `Date : ${formatDate(line.start)}`, toText(line.endLimitNote), ...stateLines(line)].filter(Boolean);
  }
  return [
    name,
    `Début : ${formatDate(line.start)}`,
    `Fin : ${formatDate(line.end)}`,
    durationLine(line),
    hit.part === "task" ? toText(line.endLimitNote) : "",
    ...stateLines(line),
  ].filter(Boolean);
}
