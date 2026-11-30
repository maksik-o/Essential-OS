import { WEEKDAYS, addDays, esc, fmtMin, iso, parseISO, today } from './store.js';

const monthName = new Intl.DateTimeFormat('ru-RU', { month: 'long' });
const dateLabel = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
const levels = [
  { below: 1, label: '0 мин' },
  { below: 30, label: '1–29 мин' },
  { below: 60, label: '30–59 мин' },
  { below: 120, label: '1 ч — 1 ч 59 мин' },
  { below: 240, label: '2 ч — 3 ч 59 мин' },
  { below: Infinity, label: '4 ч и больше' }
];
const duration = min => min ? fmtMin(min) : '0 мин';

function monthHTML(year, month, minutes, currentDay) {
  const start = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const firstColumn = (start.getDay() + 6) % 7 + 1;
  let total = 0;
  const cells = Array.from({ length: days }, (_, i) => {
    const date = new Date(year, month, i + 1);
    const day = iso(date);
    const min = minutes.get(day) || 0;
    const level = levels.findIndex(l => min < l.below);
    const label = `${dateLabel.format(date)} · ${duration(min)}`;
    total += min;
    return `<button type="button" class="focus-cal-day" data-focus-day="${day}" data-level="${level}"
      aria-label="${label}" title="${label}" aria-pressed="false" tabindex="-1"
      ${i === 0 ? `style="grid-column:${firstColumn}"` : ''} ${day === currentDay ? 'aria-current="date"' : ''}>
      <span>${i + 1}</span>${min ? `<small>${fmtMin(min)}</small>` : ''}</button>`;
  });
  return `<section class="focus-cal-month">
    <h3>${monthName.format(start)}<small>${duration(total)}</small></h3>
    <div class="focus-cal-days">
      ${WEEKDAYS.map(w => `<span aria-hidden="true">${w}</span>`).join('')}${cells.join('')}
    </div>
  </section>`;
}

export function openFocusCalendar(minutes, modeLabel, trigger) {
  if (document.getElementById('focusCalendar')) return;
  const currentDay = today();
  const currentYear = Number(currentDay.slice(0, 4));
  const dates = [...minutes.keys()].filter(day => /^[1-9]\d{3}-\d{2}-\d{2}$/.test(day)).sort();
  const years = [...new Set([currentYear, ...dates.map(day => Number(day.slice(0, 4)))])].sort((a, b) => b - a);
  const dialog = document.createElement('dialog');
  dialog.id = 'focusCalendar';
  dialog.className = 'focus-cal';
  dialog.setAttribute('aria-labelledby', 'focusCalendarTitle');
  dialog.innerHTML = `<header class="focus-cal-head">
    <div><h2 id="focusCalendarTitle">Календарь фокусировки</h2><small>${esc(modeLabel)}</small></div>
    <select aria-label="Год календаря">${years.map(year => `<option${year === currentYear ? ' selected' : ''}>${year}</option>`).join('')}</select>
    <button type="button" class="notes-list-close focus-cal-close" aria-label="Закрыть календарь" autofocus>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
    </button>
  </header>
  <div class="focus-cal-summary">
    <div class="focus-cal-info" aria-live="polite"><time></time><strong></strong></div>
    <div class="focus-cal-legend" aria-label="Чем темнее квадрат, тем больше времени">
      <span>0 мин</span>${levels.map((l, i) => `<i data-level="${i}" title="${l.label}"></i>`).join('')}<span>Больше</span>
    </div>
  </div>
  <div class="focus-cal-months"></div>`;

  const picker = dialog.querySelector('select');
  const months = dialog.querySelector('.focus-cal-months');
  const summaryDate = dialog.querySelector('.focus-cal-info time');
  const summaryTime = dialog.querySelector('.focus-cal-info strong');
  let selected = null;

  function selectDay(cell, focus = false) {
    if (!cell) return;
    if (selected) {
      selected.tabIndex = -1;
      selected.setAttribute('aria-pressed', 'false');
    }
    selected = cell;
    selected.tabIndex = 0;
    selected.setAttribute('aria-pressed', 'true');
    const day = cell.dataset.focusDay;
    summaryDate.dateTime = day;
    summaryDate.textContent = dateLabel.format(parseISO(day));
    summaryTime.textContent = duration(minutes.get(day) || 0);
    if (focus) cell.focus();
  }

  function renderYear() {
    const year = Number(picker.value);
    months.innerHTML = Array.from({ length: 12 }, (_, month) => monthHTML(year, month, minutes, currentDay)).join('');
    const day = year === currentYear ? currentDay : dates.find(date => date.startsWith(year + '-'));
    selectDay(months.querySelector(`[data-focus-day="${day}"]`) || months.querySelector('[data-focus-day]'));
    selected.closest('.focus-cal-month').scrollIntoView({ block: 'start' });
  }

  picker.addEventListener('change', renderYear);
  months.addEventListener('click', e => selectDay(e.target.closest('[data-focus-day]')));
  months.addEventListener('keydown', e => {
    const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!move || !e.target.matches('[data-focus-day]')) return;
    e.preventDefault();
    const day = addDays(e.target.dataset.focusDay, move);
    selectDay(months.querySelector(`[data-focus-day="${day}"]`), true);
  });
  dialog.addEventListener('keydown', e => e.stopPropagation());
  dialog.addEventListener('click', e => {
    if (e.target === dialog || e.target.closest('.focus-cal-close')) dialog.close();
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    const target = trigger.isConnected ? trigger : document.querySelector('#homeView [data-act="focus"]');
    target?.focus({ preventScroll: true });
  }, { once: true });
  document.body.appendChild(dialog);
  dialog.showModal();
  renderYear();
}
