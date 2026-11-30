/* ══════════════ РАСПИСАНИЕ В РЕДАКТОРЕ ЗАДАЧИ ══════════════
   Верхний блок редактора: когда задача делается и повторяется ли.
   Слева — вид повтора (вкладки), его настройки и циферблат времени
   со стрелками, которые тянутся пальцем. Справа — фраза, в которой
   правило прочитано словами, календарь месяца с отмеченными днями и
   «ближайшие пять». Любое изменение сохраняется сразу.
   Даты повторяющейся задачи раскладывает repeat.js в обычные t.days. */
import { icon } from './icons.js';
import { swapContent } from './anim.js';
import {
  today, addDays, parseISO, MONTHS, MONTHS_FULL, esc, getTask, updateTask, hmToMin, minToHM,
  setEntry, inBigRange, isBig, setBigRange, taskPlans, setTaskPlan,
} from './store.js';
import {
  FREQS, NTH, DOW_FULL, matches, nextN, applyRepeat, describe, defaultRepeat, relDay, isoDow, fmtDur, plural,
} from './repeat.js';

const $ = id => document.getElementById(id);
const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const MON_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const DURS = [15, 30, 60, 90, 120];
let editId = null;
let cursor = '';        // показанный месяц, YYYY-MM
let onChange = () => {};
let bound = false;
let rangeChoice = null;
let renderedMonth = '';
let dayClock = null;
const TIME_EDGES = { start: 'Начало', end: 'Окончание' };
const rangeDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short' });
const mobileEditor = matchMedia('(max-width: 720px)');

const task = () => getTask(editId);
const repOf = t => (t && t.repeat && t.repeat.freq ? t.repeat : null);
const firstDay = t => {
  const t0 = today();
  const ds = Object.keys((t && t.days) || {}).sort();
  return ds.find(d => d >= t0) || t0;
};

async function save(patch) {
  await updateTask(editId, patch);
  renderSched();
  onChange();
}
async function setRepeat(r) {
  const t = task();
  if (!t) return;
  const t0 = today();
  let days = { ...(t.days || {}) };
  if (r) days = applyRepeat(days, r, t0, d => inBigRange(t, d));
  else {
    /* без повтора: оставляем прошлое и только ближайший запланированный раз */
    const fut = Object.keys(days).filter(d => d >= t0 && days[d] === 'todo' && !inBigRange(t, d)).sort();
    fut.slice(1).forEach(d => { delete days[d]; });
  }
  await save({ repeat: r, days });
}
const patchRepeat = p => { const r = repOf(task()); if (r) setRepeat({ ...r, ...p }); };

/* ── Левая колонка ── */
function tabsHTML(r) {
  const cur = r ? r.freq : '';
  return FREQS.map(f => `<button type="button" data-freq="${f.id}" aria-pressed="${f.id === cur}">${f.id === cur ? '<i class="seg-ind" data-flip="eds-tab"></i>' : ''}${f.label}</button>`).join('');
}
const stepper = (key, v, unit) => `<span class="eds-step"><button type="button" data-step="${key}" data-d="-1" aria-label="Меньше">−</button><b>${v}</b><button type="button" data-step="${key}" data-d="1" aria-label="Больше">+</button></span>${unit ? `<span class="eds-unit">${unit}</span>` : ''}`;
function optsHTML(r) {
  if (!r) {
    return '<div class="eds-presets"><button type="button" data-once="today">Сегодня</button><button type="button" data-once="tomorrow">Завтра</button><button type="button" data-once="none">Без даты</button></div>';
  }
  const ev = Math.max(1, r.every || 1);
  if (r.freq === 'daily') return `<div class="eds-line"><span class="eds-lab">Каждые</span>${stepper('every', ev, plural(ev, 'день', 'дня', 'дней'))}</div>`;
  if (r.freq === 'weekly') {
    const days = r.days && r.days.length ? r.days : [isoDow(r.start)];
    return `<div class="eds-line"><span class="eds-lab">Каждые</span>${stepper('every', ev, plural(ev, 'неделю', 'недели', 'недель'))}</div>
      <div class="eds-cap">Дни недели</div>
      <div class="eds-dows">${WD.map((w, i) => `<button type="button" data-dow="${i + 1}" aria-pressed="${days.includes(i + 1)}">${w}</button>`).join('')}</div>
      <div class="eds-presets"><button type="button" data-dows="1,2,3,4,5">Будни</button><button type="button" data-dows="6,7">Выходные</button><button type="button" data-dows="1,2,3,4,5,6,7">Все дни</button></div>`;
  }
  if (r.freq === 'monthly') {
    const nth = r.mMode === 'nth';
    return `<div class="eds-line"><span class="eds-lab">Каждые</span>${stepper('every', ev, plural(ev, 'месяц', 'месяца', 'месяцев'))}</div>
      <div class="eds-radio" role="radio" tabindex="0" data-mmode="day" aria-checked="${!nth}"><i></i><span>Числа</span>${stepper('mDay', r.mDay || 1, '')}</div>
      <div class="eds-radio" role="radio" tabindex="0" data-mmode="nth" aria-checked="${nth}"><i></i><span>В</span>
        <select class="eds-sel" data-sel="nth">${NTH.map(o => `<option value="${o.v}"${o.v === r.nth ? ' selected' : ''}>${o.l}</option>`).join('')}</select>
        <select class="eds-sel" data-sel="nthDow">${DOW_FULL.slice(1).map((d, i) => `<option value="${i + 1}"${i + 1 === r.nthDow ? ' selected' : ''}>${d.toLowerCase()}</option>`).join('')}</select></div>`;
  }
  return `<div class="eds-line"><span class="eds-lab">Каждые</span>${stepper('every', ev, plural(ev, 'год', 'года', 'лет'))}</div>
    <div class="eds-line"><span class="eds-lab">Дата</span><input type="date" class="eds-date" data-start value="${r.start}"></div>`;
}

/* Циферблат: часовая и минутная стрелки тянутся пальцем */
function planOn(t, date, plans) {
  const plan = plans.get(date);
  if (plan || !t.blockStart || t.days?.[date] || t.plans?.some(p => p?.date === date && p.none)) return plan;
  return { start: t.blockStart, end: minToHM(hmToMin(t.blockStart) + (t.blockMin || 30)) };
}
function clockTime(t, plans) {
  if (!dayClock) return t.blockStart;
  const { date, edge, draft } = dayClock;
  const plan = draft || planOn(t, date, plans);
  if (plan?.[edge]) return plan[edge];
  if (edge === 'end' && plan?.start) return minToHM(hmToMin(plan.start) + 30);
  return edge === 'start' ? '09:00' : '09:30';
}
function clockHTML(t, plans) {
  const value = clockTime(t, plans);
  const has = !!value;
  const m = has ? hmToMin(value) : 9 * 60;
  const hh = Math.floor(m / 60), mm = m % 60;
  const aH = ((hh % 12) + mm / 60) * 30, aM = mm * 6;
  let ticks = '';
  for (let i = 0; i < 60; i++) {
    const big = i % 5 === 0, a = i * 6 * Math.PI / 180, r1 = big ? 78 : 82;
    ticks += `<line x1="${(100 + r1 * Math.sin(a)).toFixed(1)}" y1="${(100 - r1 * Math.cos(a)).toFixed(1)}" x2="${(100 + 88 * Math.sin(a)).toFixed(1)}" y2="${(100 - 88 * Math.cos(a)).toFixed(1)}" class="${big ? 'big' : ''}"/>`;
  }
  const dur = t.blockMin || 30;
  return `<div class="eds-face${has ? '' : ' off'}">
      <svg viewBox="0 0 200 200" class="eds-dial" aria-label="Циферблат: тяните стрелки">
        <circle cx="100" cy="100" r="96" class="rim"/>
        <g class="ticks">${ticks}</g>
        <g class="hand hour" style="transform:rotate(${aH}deg)"><line x1="100" y1="100" x2="100" y2="52"/><circle cx="100" cy="46" r="7"/></g>
        <g class="hand min" style="transform:rotate(${aM}deg)"><line x1="100" y1="100" x2="100" y2="24"/><circle cx="100" cy="20" r="6"/></g>
        <circle cx="100" cy="100" r="4.5" class="hub"/>
      </svg>
    </div>
    <div class="eds-tinfo">
      <div class="eds-cap">${dayClock ? `${TIME_EDGES[dayClock.edge]} · ${rangeDate.format(parseISO(dayClock.date))}` : 'Время'}</div>
      <label class="eds-big">${has ? value : '<span class="eds-none">--:--</span>'}<input type="time" step="${dayClock ? 60 : 300}" class="eds-time-in" value="${value || ''}" aria-label="${dayClock ? `Время — ${TIME_EDGES[dayClock.edge].toLowerCase()}` : 'Время задачи'}"></label>
      <div class="eds-ampm"><button type="button" data-half="am" aria-pressed="${has && hh < 12}">${icon('sun')} до 12</button><button type="button" data-half="pm" aria-pressed="${has && hh >= 12}">${icon('moon')} после 12</button></div>
      ${dayClock ? `<div class="eds-clock-edges">${Object.entries(TIME_EDGES).map(([edge, label]) => `<button type="button" data-clock-edge="${edge}" aria-pressed="${dayClock.edge === edge}">${label}</button>`).join('')}</div>
      ${dayClock.hint ? `<p class="eds-clock-hint" role="status">${dayClock.hint}</p>` : ''}
      <button type="button" class="eds-notime" data-close-day-clock>${dayClock.draft ? 'Отменить правку' : 'Готово'}</button>` :
      `<div class="eds-durs">${DURS.map(d => `<button type="button" data-dur="${d}" aria-pressed="${has && d === dur}">${d < 60 ? d + 'м' : (d / 60).toString().replace('.', ',') + 'ч'}</button>`).join('')}</div>
      <button type="button" class="eds-notime" data-notime aria-pressed="${!has}">${has ? 'Убрать время' : 'Без времени — тяните стрелки'}</button>`}
    </div>`;
}

/* ── Правая колонка ── */
function summaryHTML(t, r) {
  const time = t.blockStart || '';
  const parts = describe(r, time, time ? t.blockMin || 30 : 0);
  if (parts) return parts.map(p => p.k ? `<mark>${esc(p.s)}</mark>` : esc(p.s)).join('');
  const ds = Object.keys(t.days || {}).filter(d => d >= today()).sort();
  if (!ds.length) return Object.keys(t.days || {}).length ? 'Все дни задачи уже в прошлом' : 'Без даты — <mark>во «Входящих»</mark>';
  const lab = d => `${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]}`;
  return `Однократно: <mark>${ds.slice(0, 3).map(lab).join(', ')}${ds.length > 3 ? ` и ещё ${ds.length - 3}` : ''}</mark>${time ? `, в <mark>${time}</mark>` : ''}`;
}
function monthHTML(t, r) {
  const t0 = today();
  const y = +cursor.slice(0, 4), m = +cursor.slice(5, 7) - 1;
  const first = new Date(y, m, 1);
  const lead = (first.getDay() + 6) % 7;
  const start = addDays(`${cursor}-01`, -lead);
  const days = t.days || {};
  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i);
    const st = days[d];
    const out = +d.slice(5, 7) - 1 !== m;
    let cls = out ? 'out' : '';
    if (st === 'done') cls += ' done';
    else if (st === 'skipped') cls += ' miss';
    else if (st === 'postponed') cls += ' moved';   // перенесён дальше — не отменён
    else if (st === 'started') cls += ' on started';
    else if (st) cls += ' on';
    else if (r && d > addDays(t0, 0) && matches(r, d)) cls += ' proj';   // за горизонтом — проекция правила
    if (d === t0) cls += ' today';
    if (r && d === r.start) cls += ' anchor';
    cells += `<button type="button" class="${cls.trim()}" data-day="${d}">${+d.slice(8)}</button>`;
  }
  return `<div class="eds-mhead"><button type="button" data-mon="-1" aria-label="Прошлый месяц">‹</button><b>${MON_NOM[m]} ${y}</b><button type="button" data-mon="1" aria-label="Следующий месяц">›</button></div>
    <div class="eds-mgrid">${WD.map(w => `<span>${w}</span>`).join('')}${cells}</div>
    <p class="eds-mnote">Нажмите день, чтобы поставить отметку${r ? ' или начать повтор с него' : ''}</p>`;
}
function renderRangePicker(t) {
  const big = isBig(t);
  if (!big) rangeChoice = null;
  $('edBigRange').hidden = !big;
  const start = rangeChoice ? rangeChoice.start : big && t.bigRange?.start;
  const end = !rangeChoice && big && t.bigRange?.end;
  const pick = $('edBigPick'), month = $('edMonth');
  pick.textContent = rangeChoice ? 'Отменить выбор' : 'Указать сроки';
  pick.setAttribute('aria-pressed', String(!!rangeChoice));
  pick.disabled = !!rangeChoice?.saving;
  month.classList.toggle('eds-range-picking', !!rangeChoice);
  for (const [id, day] of [['edBigStart', start], ['edBigEnd', end]]) {
    const time = $(id);
    time.dateTime = day || '';
    time.textContent = day ? rangeDate.format(parseISO(day)) : '';
    time.parentElement.hidden = !day;
  }
  const hint = rangeChoice?.hint || (rangeChoice && (start ? 'Выберите день окончания в календаре.' : 'Выберите день начала в календаре.')) || '';
  $('edBigRangeHint').textContent = hint;
  const note = month.querySelector('.eds-mnote');
  if (note) note.textContent = hint || `Нажмите день, чтобы поставить отметку${repOf(t) ? ' или начать повтор с него' : ''}`;
  for (const button of month.querySelectorAll('[data-day]')) {
    button.classList.toggle('eds-range-start', button.dataset.day === start);
    button.classList.toggle('eds-range-end', button.dataset.day === end);
  }
}
function placeRangePicker() {
  const picker = $('edBigRange');
  if (mobileEditor.matches) $('edMonth').before(picker);
  else $('edBigDesktop').append(picker);
}
function toggleRangePicker() {
  const t = task();
  if (!isBig(t) || rangeChoice?.saving) return;
  if (rangeChoice) {
    rangeChoice = null;
    renderRangePicker(t);
    return;
  }
  closeDayMenu();
  rangeChoice = { start: '', hint: '', saving: false };
  if (t.bigRange) cursor = t.bigRange.start.slice(0, 7);
  const month = $('edMonth');
  month.getAnimations().forEach(animation => animation.cancel());
  renderSched();
  month.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  const first = month.querySelector(`[data-day="${t.bigRange?.start || today()}"]`) || month.querySelector('[data-day]:not(.out)');
  first?.focus({ preventScroll: true });
}
async function pickRangeDay(t, day) {
  const choice = rangeChoice;
  if (choice.saving) return;
  if (!choice.start) {
    choice.start = day;
    renderRangePicker(t);
    return;
  }
  if (day < choice.start) {
    choice.hint = 'Окончание должно быть в день начала или позже.';
    renderRangePicker(t);
    return;
  }
  choice.saving = true;
  choice.hint = '';
  renderRangePicker(t);
  let saved = false;
  try { saved = await setBigRange(t.id, choice.start, day); }
  catch (error) { console.error('[edsched] Не удалось сохранить сроки', error); }
  if (rangeChoice !== choice) return;
  choice.saving = false;
  if (!saved) {
    choice.hint = 'Не удалось сохранить сроки. Выберите день окончания ещё раз.';
    renderRangePicker(t);
    return;
  }
  rangeChoice = null;
  renderSched(true);
  $('edMonth').querySelector(`[data-day="${day}"]`)?.focus({ preventScroll: true });
  onChange();
}
function nextHTML(t, r, plans) {
  const t0 = today();
  const list = new Set(Object.keys(t.days || {}).filter(d => d >= t0 && ['todo', 'started'].includes(t.days[d])));
  if (r) nextN(r, t0, 5).forEach(d => { if (t.days?.[d] !== 'skipped') list.add(d); });
  for (const date of plans.keys()) {
    if (date >= t0 && !['done', 'skipped'].includes(t.days?.[date])) list.add(date);
  }
  if (t.externalSchedule?.date) list.add(t.externalSchedule.date);
  const dates = [...list].sort();
  const rows = dates.map((d, i) => {
    const dow = DOW_FULL[isoDow(d)];
    const plan = planOn(t, d, plans);
    const timeButtons = Object.entries(TIME_EDGES).map(([edge, label]) => {
      const time = plan?.[edge];
      return `<button type="button" class="eds-ntime" data-clock-date="${d}" data-clock-edge="${edge}"
        aria-pressed="${dayClock?.date === d && dayClock.edge === edge}" aria-controls="edClock"
        aria-label="${label}, ${rangeDate.format(parseISO(d))}${time ? ', ' + esc(time) : ''}" title="${label}">${time ? esc(time) : '--:--'}</button>`;
    }).join('');
    return `<div class="eds-nrow${i ? '' : ' first'}"><button type="button" class="eds-ndate" data-clock-date="${d}" data-clock-edge="start" aria-controls="edClock">
      <b class="eds-nday">${+d.slice(8)}</b><span class="eds-ndate-text"><i>${dow}</i><small>${MONTHS[+d.slice(5, 7) - 1]} · ${relDay(d, t0)}</small></span></button>
      <div class="eds-n-times">${timeButtons}</div></div>`;
  }).join('');
  return rows || '<p class="eds-hint">Нет запланированных дней</p>';
}
function footHTML(t, r, plans) {
  const t0 = today();
  const nx = r ? nextN(r, t0, 1)[0] : Object.keys(t.days || {}).filter(d => d >= t0 && (t.days[d] === 'todo' || t.days[d] === 'started')).sort()[0];
  if (!nx) return '';
  const d = parseISO(nx);
  const plan = planOn(t, nx, plans);
  const duration = plan?.end ? hmToMin(plan.end) - hmToMin(plan.start) : 0;
  return `<i class="eds-dot"></i>Следующий раз <b>${DOW_FULL[isoDow(nx)].toLowerCase()}, ${d.getDate()} ${MONTHS_FULL[d.getMonth()]}${plan?.start ? ', ' + esc(plan.start) : ''}</b> · ${relDay(nx, t0)}${duration > 0 ? ` · ${fmtDur(duration)}` : ''}`;
}
function syncNextScroll() {
  const list = $('edNextList'), slider = $('edNextScroll');
  const max = list.scrollHeight - list.clientHeight;
  slider.hidden = max <= 0;
  slider.max = Math.max(0, max);
  slider.value = Math.round(list.scrollTop);
}
function chooseDayClock(date, edge, reveal) {
  if (dragging || dayClock?.saving) return;
  if (dayClock?.date !== date) dayClock = { date, edge };
  else dayClock.edge = edge;
  renderSched();
  const clock = $('edClock');
  if (reveal) {
    clock.scrollIntoView({ block: 'nearest' });
    clock.focus({ preventScroll: true });
  } else {
    clock.querySelector(`[data-clock-edge="${edge}"]`)?.focus({ preventScroll: true });
  }
}
function finishDayClock() {
  if (!dayClock || dayClock.saving) return;
  const { date, edge } = dayClock;
  dayClock = null;
  renderSched();
  const button = $('edNext').querySelector(`.eds-ntime[data-clock-date="${date}"][data-clock-edge="${edge}"]`);
  button?.focus();
}
async function saveClockTime(value) {
  const t = task();
  if (!t) return;
  const selection = dayClock;
  if (!selection) return save(value ? { blockStart: value, blockMin: t.blockMin || 30 } : { blockStart: null });
  if (!value || selection.saving) return;
  const { date, edge, draft } = selection;
  const plan = draft || planOn(t, date, new Map(taskPlans(t).map(p => [p.date, p])));
  const duration = t.blockMin || 30;
  const start = edge === 'start' ? value : plan?.start || minToHM(hmToMin(value) - duration);
  const end = edge === 'end' ? value : plan?.end || minToHM(hmToMin(value) + duration);
  if (hmToMin(end) <= hmToMin(start)) {
    selection.draft = { start, end };
    selection.hint = 'Окончание должно быть позже начала.';
    renderSched();
    return;
  }
  selection.saving = true;
  try {
    await setTaskPlan(t.id, date, start, end, { scheduleDay: true });
    if (dayClock !== selection) return;
    selection.draft = null;
    selection.hint = '';
    renderSched();
    onChange();
  } catch (error) {
    console.error('[edsched] Не удалось сохранить время дня', error);
    if (dayClock !== selection) return;
    selection.draft = { start, end };
    selection.hint = 'Не удалось сохранить время. Попробуйте ещё раз.';
    renderSched();
  } finally {
    selection.saving = false;
  }
}

/* ── Отметка дня из календаря ──
   Нажали день — рядом всплывает меню, как у квадрата в неделе:
   запланировано, начато, выполнено, пропущено или убрать квадрат. У
   повторяющейся задачи ещё — начать повтор с этого дня. */
const DAY_ST = [['todo', 'Запланировано'], ['started', 'Начато'], ['done', 'Выполнено'], ['skipped', 'Пропущено'], [null, 'Убрать квадрат']];
let dayMenu = null;
function closeDayMenu() {
  if (!dayMenu) return;
  const m = dayMenu;
  dayMenu = null;
  document.removeEventListener('pointerdown', m._away, true);
  document.removeEventListener('keydown', m._esc, true);
  m.classList.remove('open');
  setTimeout(() => m.remove(), 220);
}
function openDayMenu(btn, d) {
  closeDayMenu();
  const t = task();
  if (!t) return;
  const r = repOf(t);
  const cur = (t.days || {})[d] || null;
  const dt = parseISO(d);
  const m = document.createElement('div');
  m.className = 'cmenu eds-daymenu';
  m.setAttribute('role', 'menu');
  m.innerHTML = `<div class="eds-dm-head">${DOW_FULL[isoDow(d)]}, ${dt.getDate()} ${MONTHS_FULL[dt.getMonth()]}</div>` +
    DAY_ST.map(([st, l]) => `<button type="button" role="menuitem" data-st="${st || ''}" class="${cur === st ? 'on' : ''}"><i class="eds-dm-sq ${st || 'none'}"></i><span>${l}</span></button>`).join('') +
    (r ? `<button type="button" role="menuitem" data-start="1"><i class="eds-dm-sq anchor"></i><span>Начать повтор с этого дня</span></button>` : '');
  document.body.appendChild(m);
  const br = btn.getBoundingClientRect();
  const mw = m.offsetWidth, mh = m.offsetHeight;
  let x = Math.min(Math.max(8, br.left + br.width / 2 - mw / 2), innerWidth - mw - 8);
  let y = br.bottom + 8;
  if (y + mh > innerHeight - 8) y = Math.max(8, br.top - mh - 8);
  m.style.left = x + 'px';
  m.style.top = y + 'px';
  m.style.transformOrigin = `${br.left + br.width / 2 - x}px ${y > br.top ? 0 : mh}px`;
  requestAnimationFrame(() => m.classList.add('open'));
  dayMenu = m;
  m._away = e => { if (!m.contains(e.target)) closeDayMenu(); };
  m._esc = e => { if (e.key === 'Escape') { e.stopPropagation(); closeDayMenu(); } };
  setTimeout(() => { document.addEventListener('pointerdown', m._away, true); document.addEventListener('keydown', m._esc, true); }, 0);
  m.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    closeDayMenu();
    const rr = repOf(task());
    if (b.dataset.start && rr) {
      return setRepeat({ ...rr, start: d, ...(rr.freq === 'monthly' && rr.mMode !== 'nth' ? { mDay: +d.slice(8) } : {}), ...(rr.freq === 'weekly' && !(rr.days || []).length ? { days: [isoDow(d)] } : {}) });
    }
    await setEntry(editId, d, b.dataset.st || null);
    renderSched();
    onChange();
  });
}

export function renderSched(keepMonthStill = false) {
  const t = task();
  if (!t) return;
  const r = repOf(t);
  const plans = new Map(taskPlans(t).map(p => [p.date, p]));
  if (!cursor) cursor = firstDay(t).slice(0, 7);
  /* сменившийся кусок — мягкой подменой (при открытии редактора — сразу) */
  const set = (id, html) => {
    const el = $(id);
    if (!el || el.innerHTML === html) return;
    if (opening) { el.innerHTML = html; return; }
    if (id === 'edClock') return setClock(el, html);
    swapContent(el, () => { el.innerHTML = html; });
  };
  set('edFreq', tabsHTML(r));
  set('edFreqOpts', optsHTML(r));
  if (!dragging) set('edClock', clockHTML(t, plans));
  $('edClock').dataset.timeEdge = dayClock?.edge || '';
  set('edSummary', summaryHTML(t, r));
  const calendar = monthHTML(t, r);
  if (calendar !== renderedMonth) {
    if (rangeChoice || keepMonthStill) $('edMonth').innerHTML = calendar;
    else set('edMonth', calendar);
    renderedMonth = calendar;
  }
  renderRangePicker(t);
  const nextList = $('edNextList');
  const next = nextHTML(t, r, plans);
  if (nextList.innerHTML !== next) {
    const scrollTop = nextList.scrollTop;
    nextList.innerHTML = next;
    nextList.scrollTop = scrollTop;
    nextList.tabIndex = nextList.children.length > 5 ? 0 : -1;
  }
  syncNextScroll();
  set('edFoot', footHTML(t, r, plans));
  const eb = $('edEyebrow');
  if (eb) eb.textContent = r ? '↻ Повторяющаяся задача' : 'Задача';
}
let opening = false;
export function openSched(id, changed) {
  editId = id;
  rangeChoice = null;
  dayClock = null;
  onChange = changed || (() => {});
  cursor = '';
  bind();
  opening = true;
  renderSched();
  $('edNextList').scrollTop = 0;
  opening = false;
}
export function closeSched() {
  editId = null;
  rangeChoice = null;
  dayClock = null;
  closeDayMenu();
}
/* Циферблат: стрелки доворачиваются со старого положения на новое */
function setClock(el, html) {
  const old = [...el.querySelectorAll('.hand')].map(h => h.style.transform);
  el.innerHTML = html;
  const hands = [...el.querySelectorAll('.hand')];
  if (old.length !== hands.length) return;
  const next = hands.map(h => h.style.transform);
  hands.forEach((h, i) => { h.style.transition = 'none'; h.style.transform = old[i]; });
  void el.offsetWidth;
  hands.forEach((h, i) => { h.style.transition = ''; h.style.transform = next[i]; });
}

/* ── Перетаскивание стрелок ── */
let dragging = null;
function angleAt(svg, e) {
  const r = svg.getBoundingClientRect();
  const x = e.clientX - (r.left + r.width / 2), y = e.clientY - (r.top + r.height / 2);
  return (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360;
}
function startDial(e) {
  const svg = e.target.closest('.eds-dial');
  const t = task();
  if (!svg || !t || dragging || dayClock?.saving || e.button !== 0) return;
  e.preventDefault();
  const selected = dayClock;
  const time = clockTime(t, new Map(taskPlans(t).map(p => [p.date, p])));
  const min = time ? hmToMin(time) : 9 * 60;
  const a = angleAt(svg, e);
  /* какую стрелку взяли: ближайшую по углу; у центра — часовую */
  const aH = ((Math.floor(min / 60) % 12) + (min % 60) / 60) * 30, aM = (min % 60) * 6;
  const diff = (x, y) => Math.min(Math.abs(x - y), 360 - Math.abs(x - y));
  const rr = svg.getBoundingClientRect();
  const dist = Math.hypot(e.clientX - (rr.left + rr.width / 2), e.clientY - (rr.top + rr.height / 2)) / (rr.width / 2);
  const which = dist < .55 ? 'hour' : diff(a, aM) <= diff(a, aH) ? 'min' : 'hour';
  dragging = { svg, which, min, pm: Math.floor(min / 60) >= 12, lastA: a };
  svg.closest('.eds-face').classList.remove('off');
  svg.classList.add('grab');
  const move = ev => {
    if (ev.pointerId !== e.pointerId) return;
    const ang = angleAt(svg, ev);
    if (dragging.which === 'min') {
      let mm = Math.round(ang / 6 / 5) * 5 % 60;
      /* переход через 12 часов назад/вперёд двигает час */
      const prev = dragging.min % 60;
      let h = Math.floor(dragging.min / 60);
      if (prev >= 45 && mm <= 15 && dragging.lastA > 270 && ang < 90) h = (h + 1) % 24;
      else if (prev <= 15 && mm >= 45 && dragging.lastA < 90 && ang > 270) h = (h + 23) % 24;
      dragging.min = h * 60 + mm;
    } else {
      const h12 = Math.round(ang / 30) % 12;
      dragging.min = (h12 + (dragging.pm ? 12 : 0)) * 60 + (dragging.min % 60);
    }
    dragging.lastA = ang;
    paintDial(dragging.min);
  };
  const up = ev => {
    if (ev.pointerId !== e.pointerId) return;
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', up);
    svg.classList.remove('grab');
    const v = minToHM(dragging.min);
    dragging = null;
    if (editId !== t.id || dayClock !== selected) return;
    if (ev.type === 'pointercancel') renderSched();
    else saveClockTime(v);
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', up);
  move(e);
}
function paintDial(min) {
  const box = $('edClock');
  if (!box) return;
  const hh = Math.floor(min / 60), mm = min % 60;
  const h = box.querySelector('.hand.hour'), m = box.querySelector('.hand.min');
  if (h) h.style.transform = `rotate(${((hh % 12) + mm / 60) * 30}deg)`;
  if (m) m.style.transform = `rotate(${mm * 6}deg)`;
  const big = box.querySelector('.eds-big');
  const txt = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  if (big && big.firstChild) {
    if (big.firstChild.nodeType === 3) big.firstChild.nodeValue = txt;
    else big.firstChild.replaceWith(document.createTextNode(txt));
  }
}

function bind() {
  if (bound) return;
  bound = true;
  const root = document.querySelector('.ed-sched');
  if (!root) return;
  const scroller = root.closest('.ed-scroll');
  const nextList = $('edNextList'), nextScroll = $('edNextScroll');
  nextList.addEventListener('scroll', syncNextScroll, { passive: true });
  nextScroll.addEventListener('input', () => { nextList.scrollTop = Number(nextScroll.value); });
  nextScroll.addEventListener('change', syncNextScroll);
  new ResizeObserver(syncNextScroll).observe(nextList);
  let scrollIdle;
  scroller.addEventListener('scroll', () => {
    if (!mobileEditor.matches) return;
    scroller.classList.add('eds-scroll-moving');
    clearTimeout(scrollIdle);
    scrollIdle = setTimeout(() => scroller.classList.remove('eds-scroll-moving'), 140);
  }, { passive: true });
  placeRangePicker();
  mobileEditor.addEventListener('change', placeRangePicker);
  $('edBigPick').addEventListener('click', toggleRangePicker);
  root.addEventListener('pointerdown', e => { if (e.target.closest('.eds-dial')) startDial(e); });
  root.addEventListener('click', e => {
    if (e.target.closest('.eds-sel')) return;
    const b = e.target.closest('button, .eds-radio');
    if (!b || !root.contains(b)) return;
    const t = task();
    if (!t) return;
    const r = repOf(t);
    const t0 = today();
    if (b.dataset.clockDate) return chooseDayClock(b.dataset.clockDate, b.dataset.clockEdge, true);
    if (b.dataset.clockEdge && dayClock) return chooseDayClock(dayClock.date, b.dataset.clockEdge, false);
    if ('closeDayClock' in b.dataset) return finishDayClock();
    if ('freq' in b.dataset) {
      const f = b.dataset.freq;
      if ((r ? r.freq : '') === f) return;
      return setRepeat(f ? { ...defaultRepeat(f, r ? r.start : firstDay(t)), ...(r && r.freq === f ? r : {}) } : null);
    }
    if (b.dataset.once) {
      const days = { ...(t.days || {}) };
      Object.keys(days).forEach(d => { if (d >= t0 && days[d] === 'todo' && !inBigRange(t, d)) delete days[d]; });
      if (b.dataset.once === 'today') days[t0] = days[t0] || 'todo';
      if (b.dataset.once === 'tomorrow') days[addDays(t0, 1)] = 'todo';
      cursor = (b.dataset.once === 'tomorrow' ? addDays(t0, 1) : t0).slice(0, 7);
      return save({ days });
    }
    if (b.dataset.step) {
      const k = b.dataset.step, d = +b.dataset.d;
      if (k === 'every') return patchRepeat({ every: Math.max(1, Math.min(99, (r.every || 1) + d)) });
      if (k === 'mDay') return patchRepeat({ mDay: ((r.mDay || 1) - 1 + d + 31) % 31 + 1, mMode: 'day' });
    }
    if (b.dataset.dow) {
      const v = +b.dataset.dow;
      const cur = r.days && r.days.length ? r.days : [isoDow(r.start)];
      const next = cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v];
      return patchRepeat({ days: next.length ? next.sort() : cur });
    }
    if (b.dataset.dows) return patchRepeat({ days: b.dataset.dows.split(',').map(Number) });
    if (b.dataset.mmode) return patchRepeat({ mMode: b.dataset.mmode });
    if (b.dataset.mon) {
      const [y, m] = cursor.split('-').map(Number);
      const dt = new Date(y, m - 1 + +b.dataset.mon, 1);
      cursor = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      return renderSched();
    }
    if (b.dataset.day) return rangeChoice ? pickRangeDay(t, b.dataset.day) : openDayMenu(b, b.dataset.day);
    if (b.dataset.half) {
      const value = clockTime(t, new Map(taskPlans(t).map(p => [p.date, p])));
      if (!value) return saveClockTime(b.dataset.half === 'pm' ? '15:00' : '09:00');
      let m = hmToMin(value);
      if (b.dataset.half === 'pm' && m < 720) m += 720;
      if (b.dataset.half === 'am' && m >= 720) m -= 720;
      return saveClockTime(minToHM(m));
    }
    if (b.dataset.dur) return save({ blockMin: +b.dataset.dur, blockStart: t.blockStart || '09:00' });
    if ('notime' in b.dataset) return t.blockStart ? save({ blockStart: null }) : save({ blockStart: '09:00', blockMin: t.blockMin || 30 });
  });
  root.addEventListener('change', e => {
    const el = e.target;
    const r = repOf(task());
    if (el.matches('.eds-sel') && r) patchRepeat({ [el.dataset.sel]: +el.value, mMode: 'nth' });
    else if (el.matches('[data-start]') && r && el.value) setRepeat({ ...r, start: el.value });
    else if (el.matches('.eds-time-in')) {
      if (!el.value && dayClock) el.value = el.defaultValue;
      else saveClockTime(el.value);
    }
  });
}
