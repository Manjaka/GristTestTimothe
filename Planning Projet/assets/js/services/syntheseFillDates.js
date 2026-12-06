// Bouton « Compléter les dates » de la vue Synthese : dans chaque étage, une tâche sans date prend
// pour Début et pour Fin le Début de la tâche qui la suit dans l'étage (ordre d'affichage du
// tableau, cycles et sous-cycles compris). L'étage est parcouru de la dernière tâche à la
// première : plusieurs tâches vides à la suite prennent toutes le Début de la première tâche
// datée qui les suit. Une tâche vide sans tâche datée après elle dans son étage reste vide. Les
// tâches déjà datées ne bougent pas, et aucune tâche liée n'est recalculée.
// Module pur, sans DOM ni Grist.
import { dateFieldsOf } from "./syntheseTaskModel.js";

// Une tâche sans aucune date (ni Début ni Fin) ; une tâche qui n'a que l'une des deux n'est pas
// touchée.
function isUndated(task) {
  return !(task?.start instanceof Date) && !(task?.end instanceof Date);
}

// La date que la tâche donne à celles qui la précèdent : son Début (sa Fin si elle n'a que ça).
function startOf(task) {
  return task?.start instanceof Date ? task.start : task?.end instanceof Date ? task.end : null;
}

// Les tâches d'un étage dans l'ordre où le tableau les montre : contenu de l'étage, et dans un
// cycle son contenu, à toute profondeur.
export function floorTasksInOrder(floor) {
  const list = [];
  const walk = (items) => (items || []).forEach((item) => {
    if (item.kind === "task") list.push(item.task);
    else if (item.kind === "group") walk(item.group.items);
  });
  walk(floor?.items);
  return list;
}

// La tâche datée : jalon (0 jour) si sa durée prévue est 0 ou inconnue ; sinon une tâche d'un
// jour (Début = Fin).
function filledTask(task, day) {
  const isMilestone = !task.durationDays;
  return { ...task, start: day, end: day, durationDays: isMilestone ? 0 : 1, isMilestone };
}

// `sections` : les zones du tableau (buildSections). Renvoie `changes` (id de tâche → colonnes à
// écrire), `filled` (les tâches datées, dans l'ordre du tableau) et `left` (nombre de tâches
// vides qui le restent, faute de tâche datée après elles dans leur étage).
export function planFillUndatedTasks(sections = []) {
  const changes = new Map();
  const filled = [];
  let left = 0;
  (Array.isArray(sections) ? sections : []).forEach((section) => {
    (section?.floors || []).forEach((floor) => {
      const tasks = floorTasksInOrder(floor);
      const floorFilled = [];
      let nextStart = null;
      for (let index = tasks.length - 1; index >= 0; index -= 1) {
        const task = tasks[index];
        if (!isUndated(task)) {
          nextStart = startOf(task);
          continue;
        }
        if (!nextStart) {
          left += 1;
          continue;
        }
        const next = filledTask(task, nextStart);
        changes.set(task.id, dateFieldsOf(next));
        floorFilled.unshift(next);
      }
      filled.push(...floorFilled);
    });
  });
  return { changes, filled, left };
}
