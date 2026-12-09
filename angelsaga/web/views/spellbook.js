import { ATTR, ATTRS, SCHOOLS } from "../data.js";
import { openTasks, schoolOf, spellLvOf } from "../rules/core.js";
import { state } from "../state.js";
import { WHEN, esc, formErr } from "./parts.js";

// The Spellbook: a new task, and the open ones by school.

export function spellbookView() {
  const s = state;
  const done = s.tasks
    .filter((t) => t.done)
    .sort((a, b) => b.doneTurn - a.doneTurn)
    .slice(0, 15);
  const casters = (sc) => s.habits.filter((h) => schoolOf(h) === sc);
  // Stays on the school last picked. Until one is picked, it follows the Roster's filter.
  const school = s.ui.taskSchool || (ATTR[s.ui.filter] ? ATTR[s.ui.filter].school : ATTRS[0].school);
  return `<main style="display:flex;flex-direction:column;gap:18px">
    <div class="page-head">
      <div>
        <h1 class="page-title">Spellbook</h1>
        <p class="page-sub">Deeds done once, burned up in the casting.</p>
      </div>
    </div>
    <section class="win">
      <h2 class="sect">New task</h2>
      <form id="task-form" class="add-form" autocomplete="off">
        <div class="field full">
          <label for="tf-name">Task</label>
          <input class="text-in" id="tf-name" name="name" maxlength="50" placeholder="e.g. Call the plumber">
        </div>
        <fieldset class="field full" style="border:0;padding:0;margin:0">
          <span>School</span>
          <div class="attr-pick">${ATTRS.map((a) => `<label style="--c:${a.color}"><input type="radio" name="school" id="tf-${a.school}" value="${a.school}" ${a.school === school ? "checked" : ""}><span>${a.icon} ${SCHOOLS[a.school].name} · ${a.cls}</span></label>`).join("")}</div>
        </fieldset>
        <div class="form-actions full">${formErr()}<button type="submit" class="btn primary">Add task</button></div>
      </form>
    </section>
    ${ATTRS.map((a) => {
      const tasks = openTasks(s, a.school);
      const who = casters(a.school);
      return `<section class="school-block" style="--c:${a.color}">
        <div class="school-head"><h2>${a.icon} ${SCHOOLS[a.school].name}</h2><span class="tier-tag">${a.cls}s · ${who.length ? who.map((h) => `${esc(h.name)} LV ${spellLvOf(h).level}`).join(", ") : "no companion of this class yet"}</span></div>
        <p class="school-does"><span class="si-when">${WHEN[SCHOOLS[a.school].when]}</span> ${esc(SCHOOLS[a.school].does)}</p>
        <p class="task-meta">${esc(SCHOOLS[a.school].lore)}</p>
        <div class="tasks">${
          tasks
            .map(
              (t) => `<div class="task" style="--c:${a.color}">
          <span class="task-name">${esc(t.name)}</span>
          <button class="btn small" data-action="removeTask" data-id="${t.id}">Remove</button>
        </div>`,
            )
            .join("") || '<p class="task-meta">No open tasks.</p>'
        }</div>
      </section>`;
    }).join("")}
    <section class="win">
      <h2 class="sect">Completed</h2>
      <ul class="done-list">${done.map((t) => `<li><span class="d num" style="font-size:8px">T${t.doneTurn}</span><span><b>${esc(t.name)}</b> · ${SCHOOLS[t.school].name} by ${esc(t.by)}</span></li>`).join("") || "<li>Nothing cast yet.</li>"}</ul>
    </section>
  </main>`;
}
