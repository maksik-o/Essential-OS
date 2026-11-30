import {
  esc, externalScheduleTasks, getTask, MODES, parseISO, removeExternalSchedule, replaceExternalSchedule,
  state, subscribe, taskDisplayTitle, today,
} from './store.js';
import { icon } from './icons.js';
import { readExternalSchedule } from './ical.js';

const dateLabel = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'full' });
const importModes = MODES.filter(mode => mode.id !== 'all');
const modeLabel = id => importModes.find(mode => mode.id === id)?.label || '';
const MODE_KEY = 'rl_schedule_mode';

function lessonHTML(task) {
  const { start, end, kind, location, group } = task.externalSchedule;
  const title = esc(taskDisplayTitle(task));
  const details = [modeLabel(task.mode), kind, location, group && `Группа ${group}`].filter(Boolean);
  return `<div class="schedule-lesson">
    <button type="button" class="schedule-lesson-open" data-schedule-open="${esc(task.id)}">
      <span><time>${esc(start)}–${esc(end)}</time><b>${title}</b></span>
      ${details.length ? `<small>${esc(details.join(' · '))}</small>` : ''}
    </button>
    <button type="button" class="btn mini schedule-lesson-delete" title="Удалить занятие" aria-label="Удалить занятие «${title}»" data-schedule-delete="${esc(task.id)}">${icon('trash', 16)}</button>
  </div>`;
}

function selectSegment(group, index) {
  group.style.setProperty('--schedule-active', index);
  [...group.children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
}

export function bindExternalSchedule(panel, openTask) {
  const file = panel.querySelector('input[type="file"]');
  const upload = panel.querySelector('#scheduleUpload');
  const reset = panel.querySelector('#scheduleReset');
  const modePicker = panel.querySelector('#scheduleMode');
  const scope = panel.querySelector('#scheduleScope');
  const count = panel.querySelector('#scheduleCount');
  const list = panel.querySelector('#scheduleLessons');
  const status = panel.querySelector('#scheduleStatus');
  let busy = false;
  let previousList = '';
  let period = 'all';
  let importMode;
  try { importMode = localStorage.getItem(MODE_KEY); } catch {}
  modePicker.innerHTML = importModes.map(mode => `<button type="button" data-mode="${mode.id}"></button>`).join('');

  function render() {
    const all = externalScheduleTasks();
    const now = today();
    if (!modeLabel(importMode)) {
      const existing = new Set(all.map(t => t.mode).filter(modeLabel));
      const previousMode = existing.size === 1 ? existing.values().next().value : '';
      importMode = previousMode || (modeLabel(state.mode) ? state.mode : importModes[0].id);
    }
    importModes.forEach(({ label }, i) => {
      const button = modePicker.children[i];
      if (button.textContent !== label) button.textContent = label;
      button.disabled = busy;
    });
    selectSegment(modePicker, importModes.findIndex(mode => mode.id === importMode));
    modePicker.style.setProperty('--schedule-tone', `var(--mode-${importMode})`);
    selectSegment(scope, [...scope.children].findIndex(button => button.dataset.period === period));
    const tasks = all.filter(t => period === 'all' || (period === 'past') === (t.externalSchedule.date < now));
    tasks.sort((a, b) => a.externalSchedule.date.localeCompare(b.externalSchedule.date)
      || a.externalSchedule.start.localeCompare(b.externalSchedule.start) || a.title.localeCompare(b.title, 'ru'));
    const dates = new Map();
    for (const task of tasks) {
      const day = task.externalSchedule.date;
      if (!dates.has(day)) dates.set(day, []);
      dates.get(day).push(task);
    }
    count.textContent = period === 'all' ? all.length : `${tasks.length} из ${all.length}`;
    list.setAttribute('aria-busy', String(busy));
    const content = [...dates].map(([day, lessons]) => `<section class="schedule-day">
      <h4><time datetime="${esc(day)}">${dateLabel.format(parseISO(day))}</time></h4>
      ${lessons.map(lessonHTML).join('')}
    </section>`).join('') || `<p class="empty">${all.length ? 'В этом периоде занятий нет.' : 'Импортированных занятий пока нет.'}</p>`;
    if (content !== previousList) {
      previousList = content;
      list.innerHTML = content;
    }
    upload.disabled = busy;
    reset.disabled = busy || !all.length;
    list.querySelectorAll('[data-schedule-delete]').forEach(button => { button.disabled = busy; });
  }

  async function run(message, action) {
    if (busy) return;
    busy = true;
    status.textContent = message;
    status.classList.remove('error');
    render();
    try {
      status.textContent = await action();
    } catch (error) {
      status.textContent = error.message || 'Не удалось изменить расписание.';
      status.classList.add('error');
    } finally {
      busy = false;
      render();
    }
  }

  modePicker.onclick = e => {
    const mode = e.target.closest('[data-mode]')?.dataset.mode;
    if (busy || !modeLabel(mode)) return;
    importMode = mode;
    try { localStorage.setItem(MODE_KEY, mode); } catch {}
    render();
  };
  upload.onclick = () => file.click();
  file.onchange = () => {
    const selected = file.files[0];
    file.value = '';
    if (!selected) return;
    const targetMode = importMode;
    run('Читаем расписание…', async () => {
      const lessons = readExternalSchedule(await selected.text());
      const result = await replaceExternalSchedule(lessons, targetMode);
      const counts = `Добавлено: ${result.added}, обновлено: ${result.updated}, убрано: ${result.removed}.`;
      const history = result.past ? ` Прошедших записей в файле: ${result.past}.` : '';
      return `Занятий с сегодняшнего дня в режиме «${modeLabel(targetMode)}»: ${result.total}. ${counts}${history}`;
    });
  };
  scope.onclick = e => {
    const next = e.target.closest('[data-period]')?.dataset.period;
    if (!next || next === period) return;
    period = next;
    render();
  };
  list.onclick = e => {
    const button = e.target.closest('button');
    if (!button || busy) return;
    if (button.dataset.scheduleDelete) {
      run('Удаляем занятие…', async () => {
        const removed = await removeExternalSchedule(button.dataset.scheduleDelete);
        return removed ? 'Занятие удалено из расписания и задач.' : 'Занятие уже удалено.';
      });
    } else if (button.dataset.scheduleOpen) {
      const task = getTask(button.dataset.scheduleOpen);
      if (task) openTask(task);
    }
  };
  reset.onclick = () => {
    const total = externalScheduleTasks().length;
    if (!total || busy || !confirm(`Удалить все импортированные занятия во всех режимах, включая прошедшие? Будут удалены задачи: ${total}. Задачи, созданные вручную, сохранятся.`)) return;
    run('Удаляем импортированные занятия…', async () => {
      const removed = await removeExternalSchedule();
      return `Удалено импортированных занятий: ${removed}. Можно загрузить расписание заново.`;
    });
  };
  const renderIfOpen = () => {
    if (!panel.closest('[hidden]') && panel.closest('.drawer.open')) render();
  };
  subscribe(renderIfOpen);
  document.addEventListener('mode-labels-changed', renderIfOpen);
  return render;
}
