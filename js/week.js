import { icon } from './icons.js';
import { viewSwipeDirection } from './view-swipe.js';
import {
  state, MODES, WEEKDAYS, DAYS_FULL, TYPE_LABEL, MONTHS, MONTHS_FULL,
  addDays, today, isoWeek, iso, parseISO, fmtD, esc, fmtMin, mondayOf,
  tasksForDay, weekRows, getTask, getTagColor, isDone, plansForDay, taskDisplayTitle,
  setEntry, postponeFrom, setMode,
  toggleSubtask, delSubtask, updateSubtask,
  isBig, bigInfo, suggestBig, setBig, dismissBig, pausedOn,
} from './store.js';
import { openWaitDialog, startLift, hasDropTarget, waitCount, waitDueCount, waitListHTML, wIco, closeMenus } from './wait.js';
import { openSheet, refreshBackdrop } from './sheet.js';
import { renderNotesPanel, setWeekStart } from './notes.js';
import { calTitle, createCalDrum } from './cal.js';
import { contentFade, screenSwap, revealText, morph, EASE, EASE_IN, reduced } from './anim.js';
import { requestTaskDeletion } from './task-delete.js';

import * as hk from './hotkeys.js';
import * as tm from './timer.js';
import * as fc from './focus.js';

const $ = id => document.getElementById(id);
const ARROW_DOWN = '<svg viewBox="0 0 20 20"><path d="M10 2v16M4 12l6 6 6-6" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const I = {
  todo: '<svg viewBox="0 0 20 20"><rect x="3.5" y="3.5" width="13" height="13" rx="2.5"/></svg>',
  started: '<svg viewBox="0 0 20 20"><rect x="3.5" y="3.5" width="13" height="13" rx="2.5"/><line x1="6" y1="14" x2="14" y2="6"/></svg>',
  done: '<svg viewBox="0 0 20 20"><rect x="3.5" y="3.5" width="13" height="13" rx="2.5"/><line x1="6" y1="11" x2="11" y2="6"/><line x1="7" y1="14" x2="14" y2="7"/><line x1="10" y1="15" x2="15" y2="10"/></svg>',
  skipped: '<svg viewBox="0 0 20 20"><rect x="3.5" y="3.5" width="13" height="13" rx="2.5"/><line x1="7" y1="7" x2="13" y2="13"/><line x1="13" y1="7" x2="7" y2="13"/></svg>',
  postponed: '<svg viewBox="0 0 20 20"><rect x="3.5" y="3.5" width="13" height="13" rx="2.5"/><line x1="6.5" y1="10" x2="12.5" y2="10"/><polyline points="10,7.5 12.5,10 10,12.5"/></svg>',
  remove: '<svg viewBox="0 0 20 20"><rect x="3.5" y="3.5" width="13" height="13" rx="2.5" stroke-dasharray="3 3"/><line x1="5" y1="15" x2="15" y2="5"/></svg>'
};
const MENU = [
  ['todo', 'Запланировано', I.todo],
  ['started', 'Начато', I.started],
  ['done', 'Выполнено', I.done],
  ['skipped', 'Пропущено', I.skipped],
  ['postponed', 'Перенесено', I.postponed],
  [null, 'Убрать квадрат', I.remove]
];
let expandedSub = null;
let inlineCalOpen = false;
const hasWidget = id => (state.widgets || []).includes(id);

/* ── Сторона панели квадратов: слева или справа от задач ── */
let gridSwapped = localStorage.getItem('rl_grid_side') === 'right';
function applyGridSide() {
  const g = $('grid');
  if (g) g.classList.toggle('swapped', gridSwapped);
}
/* ── Перенос панели квадратов: только горизонтально, бросок — мгновенно ── */
function bindPaneMoveHandle() {
  const grid = $('grid');
  const pane = grid && grid.querySelector('.p-left');
  if (!pane) return;
  let handle = pane.querySelector('.pane-move-handle');
  if (!handle) {
    handle = document.createElement('div');
    handle.className = 'pane-move-handle';
    handle.title = 'Перетащи, чтобы поменять сторону';
    pane.appendChild(handle);
  }
  if (handle._bound) return;
  handle._bound = true;
  let sx = 0, dx = 0, started = false, targetSide = null;
  const currentSide = () => (gridSwapped ? 'right' : 'left');
  handle.addEventListener('pointerdown', e => {
    e.preventDefault();
    sx = e.clientX; dx = 0; started = false; targetSide = null;
    const blockTouch = te => { if (te.cancelable) te.preventDefault(); };
    document.addEventListener('touchmove', blockTouch, { passive: false });
    document.body.classList.add('dock-grab');
    const move = ev => {
      dx = ev.clientX - sx;
      if (!started && Math.abs(dx) > 12) {
        started = true;
        pane.classList.add('dock-dragging');
      }
      if (!started) return;
      pane.style.transform = `translateX(${dx}px)`;
      const gr = grid.getBoundingClientRect();
      targetSide = ev.clientX < gr.left + gr.width / 2 ? 'left' : 'right';
      grid.classList.toggle('preview-right', targetSide === 'right' && currentSide() !== 'right');
      grid.classList.toggle('preview-left', targetSide === 'left' && currentSide() !== 'left');
    };
    const finish = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', finish);
      document.removeEventListener('pointercancel', finish);
      document.removeEventListener('touchmove', blockTouch);
      document.body.classList.remove('dock-grab');
      pane.classList.remove('dock-dragging');
      pane.style.transition = 'none';
      pane.style.transform = '';
      void pane.offsetHeight;
      pane.style.transition = '';
      grid.classList.remove('preview-right', 'preview-left');
      if (!started || !targetSide) return;
      if (targetSide !== currentSide()) {
        gridSwapped = targetSide === 'right';
        localStorage.setItem('rl_grid_side', gridSwapped ? 'right' : 'left');
        applyGridSide();
      }
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', finish);
    document.addEventListener('pointercancel', finish);
  });
}
/* ── Синхронизация высот строк ── */
let stopRowAlignment;
function syncRowHeights() {
  stopRowAlignment?.();
  stopRowAlignment = null;
  const grid = $('grid');
  if (!grid) return;
  const lRows = grid.querySelectorAll('.p-left .l-row');
  const rRows = grid.querySelectorAll('.p-right .r-entry');
  if (!lRows.length || !rRows.length) return;
  /* Три прохода: сбросить все → прочитать все → записать все. Раньше
     сброс и чтение чередовались в одном цикле, и браузер пересчитывал
     раскладку на каждой строке (сотни мс при паре сотен задач). */
  const align = () => {
    pending = 0;
    const len = Math.min(lRows.length, rRows.length);
    for (let i = 0; i < len; i++) lRows[i].style.height = '';
    const hs = new Array(len);
    for (let i = 0; i < len; i++) hs[i] = Math.max(rRows[i].offsetHeight, lRows[i].offsetHeight);
    for (let i = 0; i < len; i++) lRows[i].style.height = hs[i] + 'px';
  };
  let pending = 0;
  align();
  if (typeof ResizeObserver !== 'undefined') {
    /* наблюдатель срабатывает на каждую строку — выравниваем раз за кадр */
    const observer = new ResizeObserver(() => { if (!pending) pending = requestAnimationFrame(align); });
    rRows.forEach(r => observer.observe(r));
    stopRowAlignment = () => { observer.disconnect(); cancelAnimationFrame(pending); };
  } else {
    window.addEventListener('resize', align);
    stopRowAlignment = () => window.removeEventListener('resize', align);
  }
}
/* ── Закрытие панели подзадач по тапу/скроллу снаружи ── */
let subOutsideBound = false;
function ensureSubCollapse() {
  if (subOutsideBound) return;
  subOutsideBound = true;
  const app = $('app');
  const done = () => {
    subOutsideBound = false;
    document.removeEventListener('pointerdown', onDown);
    if (app) app.removeEventListener('scroll', onScroll);
  };
  const onDown = e => {
    if (e.target.closest('.sub-panel') || e.target.closest('.sub-arrow')) return;
    done();
    if (expandedSub) { expandedSub = null; renderAll(); }
  };
  const onScroll = () => {
    done();
    if (expandedSub) { expandedSub = null; renderAll(); }
  };
  document.addEventListener('pointerdown', onDown);
  if (app) app.addEventListener('scroll', onScroll, { passive: true });
}
export function closeCellMenu() {
  const m = document.getElementById('cellMenu');
  if (m) m.classList.remove('open');
}
const cellStatusBusy = new Set();
function openCellMenu(cell, id, day) {
  const task = getTask(id);
  if (!task) { closeCellMenu(); return; }
  const cur = (task.days || {})[day] || null;
  const m = $('cellMenu');
  m.innerHTML = MENU.map(([st, label, ic]) =>
    `<button type="button" data-st="${st || ''}" class="${cur === st ? 'on' : ''}">${ic}<span>${label}</span></button>`
  ).join('');
  m.classList.add('open');
  const r = cell.getBoundingClientRect();
  const mw = 200;
  const mh = m.offsetHeight || 240;
  const x = Math.min(Math.max(8, r.left + r.width / 2 - mw / 2), innerWidth - mw - 8);
  let y = r.bottom + 8;
  if (y + mh > innerHeight - 8) y = r.top - mh - 8;
  m.style.left = x + 'px';
  m.style.top = Math.max(8, y) + 'px';
  m.querySelectorAll('button').forEach(b => {
    b.onclick = async e => {
      e.stopPropagation();
      if (!getTask(id)) { closeCellMenu(); return; }
      const key = `${id}|${day}`;
      if (cellStatusBusy.has(key)) return;
      cellStatusBusy.add(key);
      m.querySelectorAll('button').forEach(button => { button.disabled = true; });
      try {
        const next = b.dataset.st || null;
        closeCellMenu();
        await setEntry(id, day, next, cell);
      } finally {
        closeCellMenu();
        renderAll();
        cellStatusBusy.delete(key);
      }
    };
  });
  setTimeout(() => {
    const close = e => {
      if (!m.contains(e.target)) {
        closeCellMenu();
        document.removeEventListener('pointerdown', close);
      }
    };
    document.addEventListener('pointerdown', close);
  }, 0);
}
function weekRangeLabels() {
  const a = state.weekStart, b = addDays(a, 6);
  const da = +a.slice(8), db = +b.slice(8);
  const ma = +a.slice(5, 7), mb = +b.slice(5, 7);
  const short = ma === mb ? `${da}–${db} ${MONTHS[ma - 1]}` : `${da} ${MONTHS[ma - 1]} – ${db} ${MONTHS[mb - 1]}`;
  const full = ma === mb ? `${da} – ${db} ${MONTHS_FULL[ma - 1]}` : `${da} ${MONTHS_FULL[ma - 1]} – ${db} ${MONTHS_FULL[mb - 1]}`;
  return { full, short };
}
export function shiftWeek(dir) {
  /* Стрелки НЕ двигают блоки: панели стоят на месте, внутри них
     плавно сменяется содержимое. Уезжание блоков осталось только
     для смены режима и смены вида. */
  contentFade(() => {
    state.weekStart = addDays(state.weekStart, dir * 7);
    renderAll();
  }, { dir });
}
export function goToday() {
  const d = parseISO(today());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  state.weekStart = iso(d);
  if (dayOpen()) state.day = today();
  renderAll();
}
/* ── Анимация смены режима: конвейер по слоям, без наезда панелей. ── */
let modeAnimBusy = false;
function collectRowBlocks() {
  const top = [], bottom = [];
  const push = (el, arr) => { if (el && el.offsetWidth > 0) arr.push(el); };
  const t = $('dockTop'), b = $('dockBottom');
  if (t) [...t.children].forEach(k => { if (k.classList && k.classList.contains('dock-panel')) push(k, top); });
  if (b) [...b.children].forEach(k => { if (k.classList && k.classList.contains('dock-panel')) push(k, bottom); });
  return { top, bottom };
}
/* Центральный ряд — это содержимое активного режима, каким бы он ни был.
   Один набор селекторов на все режимы: неделя, канбан, день, контакты,
   финансы, база знаний. Благодаря этому движение переключения
   одинаково везде. */
const MID_SEL = [
  '#grid .p-right', '#grid .p-left', '#grid .p-mobile', '#kanbanPanel', '#dayPanel',
  '#contactsView .cgroup', '#contactsView .cgroup-new',
  '#financeView .fin-head', '#financeView .fin-body',
  '#kbView .kb-main',
  /* База знаний: шапка, папки и заметки доски, корзина */
  '#kbView .kb-board-head', '#kbView .kb-mcol > [data-bid]', '#kbView .kb-trash',
  /* Главная: карточки колонки, таймлайн, плитки, график */
  '#homeView .hm-zone > [data-hm]',
].join(',');
function collectMidBlocks() {
  return [...document.querySelectorAll(MID_SEL)].filter(el => el.offsetWidth > 0);
}
async function switchModeWithAnim(nextId) {
  const order = MODES.map(m => m.id);
  const from = order.indexOf(state.mode);
  const to = order.indexOf(nextId);
  if (to < 0 || to === from || modeAnimBusy) return;
  const modesEl0 = $('modes');
  if (modesEl0) {
    selectModeButton(modesEl0, nextId);
  }
  await blockSwap(to < from ? -1 : 1, async () => {
    /* setMode сам перерисует экран в ближайшем кадре (notify через rAF).
       Раньше здесь была ещё и немедленная перерисовка: анимация въезда
       доставалась первой копии блоков, а через кадр их заменяла вторая —
       и новые блоки возникали на месте без выдвижения. Ждём этот кадр
       и только потом запускаем въезд — до отрисовки, без мигания. */
    await setMode(nextId);
    await new Promise(r => requestAnimationFrame(r));
  });
}

/* ══════════════════════════════════════════════════════════════════
   Единый движок перерисовки: блоки трёх рядов (верхние виджеты,
   содержимое режима, нижние виджеты) уезжают каскадом, между уездом
   и приездом выполняется apply() — он и перестраивает DOM. Одно и то
   же движение используется при смене режима, смене вида, листании
   недель и диапазонов: раньше каждый случай анимировался по-своему,
   отсюда и рваность.
   ══════════════════════════════════════════════════════════════════ */
export async function blockSwap(dir, apply, opts) {
  const o = opts || {};
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (modeAnimBusy || reduce || !document.body.animate) {
    await apply();
    return;
  }
  modeAnimBusy = true;
  try {
    await runBlockSwap(dir, apply, o);
  } finally {
    modeAnimBusy = false;
  }
}
/* Смена экрана, режима, недели: все блоки растворяются, экран
   перестраивается, новые блоки проявляются каскадом (anim.js) */
async function runBlockSwap(dir, apply, opts) {
  const collect = () => {
    const rows = collectRowBlocks();
    return [...rows.top, ...collectMidBlocks(), ...rows.bottom];
  };
  await screenSwap(collect, apply, { x: opts.horizontal ? dir * Math.round(innerWidth * .45) : 0 });
  revealTitles();
}
function revealTitles() {
  document.querySelectorAll('#app .kb-board-title, #app .hm-hero-head h2, #app .hm-hello b, #app .fin-head h2, #app .kb-title').forEach((el, i) => {
    if (el.offsetParent) revealText(el, 60 + i * 40);
  });
}
/* Одна и та же пилюля для шапки и панели «Сегодня». */
export function renderModeSwitch(el, onSelect) {
  if (!el) return;
  if (!el.firstElementChild) {
    const blob = document.createElement('span');
    blob.className = 'mode-blob';
    blob.setAttribute('aria-hidden', 'true');
    el.appendChild(blob);
    MODES.forEach(m => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.m = m.id;
      b.onclick = () => onSelect(m.id);
      el.appendChild(b);
    });
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => updateModeBlob(el));
      observer.observe(el);
      el.querySelectorAll('button').forEach(button => observer.observe(button));
    }
  }
  el.querySelectorAll('button').forEach((b, i) => {
    const m = MODES[i];
    const label = m.short
      ? `<span class="m-full">${esc(m.label)}</span><span class="m-short">${esc(m.short)}</span>`
      : esc(m.label);
    if (b.innerHTML !== label) b.innerHTML = label;
  });
  selectModeButton(el, state.mode);
}

function selectModeButton(el, mode) {
  el.querySelectorAll('button').forEach(button => {
    const selected = button.dataset.m === mode;
    button.classList.toggle('on', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  updateModeBlob(el);
}

function updateModeBlob(el) {
  requestAnimationFrame(() => {
    const blob = el.querySelector('.mode-blob');
    const active = el.querySelector('button.on');
    if (!blob || !active || !el.offsetWidth) return;
    const elRect = el.getBoundingClientRect();
    const btnRect = active.getBoundingClientRect();
    const scale = elRect.width / el.offsetWidth;
    const first = !blob.classList.contains('visible');
    if (first) blob.style.transition = 'none';
    blob.style.left = ((btnRect.left - elRect.left) / scale - el.clientLeft) + 'px';
    blob.style.width = btnRect.width / scale + 'px';
    blob.style.setProperty('--mode-blob-color', `var(--mode-${active.dataset.m})`);
    blob.classList.add('visible');
    if (first) { blob.getBoundingClientRect(); blob.style.transition = ''; }
  });
}
function metaHTML(tk, day = tk.externalSchedule?.date) {
  const meta = [];
  if ((tk.subtasks || []).length) {
    const dn = tk.subtasks.filter(s => s.done).length;
    meta.push(`<span class="sub-chip">${dn}/${tk.subtasks.length}</span>`);
  }
  if ((tk.tags || []).length) {
    meta.push(
      tk.tags.slice(0, 2).map(tg => {
        const c = getTagColor(tg);
        return `<span class="tag-pill"${c ? ` style="--tc:${c}"` : ''}>${esc(tg)}</span>`;
      }).join('') + (tk.tags.length > 2 ? `<span class="tag-more">+${tk.tags.length - 2}</span>` : '')
    );
  }
  const plan = day && plansForDay(tk, day)[0];
  if (plan) meta.push(`<span class="m-time">${icon('clock')}${esc(plan.start)}${plan.end ? `–${esc(plan.end)}` : ''}</span>`);
  else if (!day && tk.blockStart) meta.push(`<span class="m-time">${icon('clock')}${esc(tk.blockStart)}</span>`);
  if (tk.spentMin) meta.push(`<span class="m-time">${fmtMin(tk.spentMin)}</span>`);
  if (tk.notes && tk.notes.trim()) meta.push('<span class="note-dot" title="Есть заметка"></span>');
  if ((tk.files || []).length) meta.push(`${icon('paperclip')}${tk.files.length}`);
  return meta.join(' ');
}
function indHTML(tk) {
  const hasSub = (tk.subtasks || []).length > 0;
  return hasSub
    ? `<button type="button" class="sub-arrow p${tk.priority}${expandedSub === tk.id ? ' open' : ''}" data-id="${esc(tk.id)}" title="Подзадачи">${ARROW_DOWN}</button>`
    : `<i class="prio p${tk.priority}" title="Приоритет"></i>`;
}
function subPanelHTML(tk) {
  return `<div class="sub-panel glass">${(tk.subtasks || []).map(s => `<div class="sub-row">
    <button type="button" class="cell sub ${s.done ? 'c-done' : 'c-todo'}" data-subtoggle="${s.id}" title="${s.done ? 'Выполнено' : 'Запланировано'}"></button>
    <span class="sub-text${s.done ? ' done' : ''}" title="Редактировать">${esc(s.text)}</span>
    <button type="button" class="sub-del" data-subdel="${s.id}" title="Удалить подзадачу">✕</button>
  </div>`).join('')}</div>`;
}
/* ── Шапка дней (ПК) + полоска-календарь ── */
function headHTML(t) {
  let h = '';
  for (let i = 0; i < 7; i++) {
    const d = addDays(state.weekStart, i);
    h += `<button type="button" class="g-hd${d === t ? ' today' : ''}" data-day="${d}" title="Открыть день">${WEEKDAYS[i]} <b>${+d.slice(8)}</b></button>`;
  }
  return h;
}
/* ── Мобилка: двухрядная липкая шапка: троеточие+заголовок+неделя / дни ── */
function mobileHeadHTML(t) {
  let days = '';
  for (let i = 0; i < 7; i++) {
    const d = addDays(state.weekStart, i);
    days += `<button type="button" class="g-hd${d === t ? ' today' : ''}" data-day="${d}" title="Открыть день">${WEEKDAYS[i]} <b>${+d.slice(8)}</b></button>`;
  }
  return '<div class="m-head-top">' +
    '<span class="kb-board-title m-title">Running-list</span>' + waitChipHTML() +
    '<div class="m-head-nav"></div>' +
    '</div>' +
    '<div class="m-head-days">' + days + '</div>' +
    '';
}
/* ── Инлайн-календарь: барабан в шапке ── */
function renderInlineCal(el) {
  let head = el.querySelector('.inline-cal-head');
  if (!head) {
    head = document.createElement('div');
    head.className = 'inline-cal-head';
    head.innerHTML = '<span class="cal-title" title="К текущему месяцу"></span>';
    el.appendChild(head);
    const week = document.createElement('div');
    week.className = 'cal-m-week';
    week.innerHTML = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((w, i) => `<span class="${i >= 5 ? 'we' : ''}">${w}</span>`).join('');
    el.appendChild(week);
    const drumEl = document.createElement('div');
    drumEl.className = 'cal-drum inline-drum';
    el.appendChild(drumEl);
    const drum = createCalDrum(drumEl, {
      cellH: 28,
      week: false,
      onDay: d => { state.weekStart = mondayOf(d); renderAll(); openDay(d); },
      onCenter: a => { head.querySelector('.cal-title').textContent = calTitle(a); },
    });
    el._drum = drum;
    head.querySelector('.cal-title').textContent = calTitle(drum.currentMonth());
    head.querySelector('.cal-title').onclick = () => {
      state.weekStart = mondayOf(today());
      renderAll();
    };
  }
}
function refreshInlineCals() {
  document.querySelectorAll('.inline-cal').forEach(el => {
    el.classList.toggle('open', inlineCalOpen);
    if (inlineCalOpen) {
      renderInlineCal(el);
      if (el._drum) el._drum.refresh();
    }
  });
  const g = $('grid');
  if (g) g.classList.toggle('cal-open', inlineCalOpen);
}
/* ── Плавное открытие/закрытие инлайн-календаря БЕЗ рывков высоты ── */
function toggleInlineCal(force) {
  const open = typeof force === 'boolean' ? force : !inlineCalOpen;
  if (open === inlineCalOpen) return;
  inlineCalOpen = open;
  const g = $('grid');
  const bodies = [...document.querySelectorAll('.p-left .l-body, .p-mobile .l-body')]
    .filter(b => b.offsetHeight > 0);
  if (!bodies.length) {
    if (g) g.classList.toggle('cal-open', open);
    refreshInlineCals();
    return;
  }
  /* Анимируем не только контейнер календаря, но и подложку с квадратами:
     раньше она прыгала скачком, потому что в расчёт входила только
     высота .l-body. Теперь календарь и ряды едут согласованно. */
  const cals = bodies.map(b => b.querySelector('.inline-cal-container')).filter(Boolean);
  const rows = bodies.map(b => b.querySelector('.sq-rows')).filter(Boolean);
  const all = [...bodies, ...cals, ...rows];
  all.forEach(el => {
    if (el.getAnimations) el.getAnimations().forEach(a => { a.onfinish = null; a.oncancel = null; a.cancel(); });
  });
  const h0 = bodies.map(b => b.offsetHeight);
  bodies.forEach((b, i) => { b.style.height = h0[i] + 'px'; b.style.overflow = 'hidden'; });
  if (g) g.classList.toggle('cal-open', open);
  refreshInlineCals();
  const h1 = bodies.map(b => b.scrollHeight);
  const DUR = 340, EASE = 'cubic-bezier(.32, .72, .28, 1)';
  bodies.forEach((b, i) => {
    const done = () => { b.style.height = ''; b.style.overflow = ''; };
    if (h1[i] === h0[i]) { done(); return; }
    const a = b.animate([{ height: h0[i] + 'px' }, { height: h1[i] + 'px' }], { duration: DUR, easing: EASE });
    a.onfinish = done;
    a.oncancel = done;
  });
  cals.forEach(c => c.animate(
    open
      ? [{ opacity: 0, transform: 'translateY(-10px) scaleY(.94)' }, { opacity: 1, transform: 'none' }]
      : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-10px) scaleY(.94)' }],
    { duration: open ? DUR : 200, easing: EASE, fill: 'backwards' }));
  /* Ряды квадратов не «телепортируются», а доезжают вместе с высотой */
  const shift = (h1[0] || 0) - (h0[0] || 0);
  rows.forEach(r => r.animate(
    [{ transform: `translateY(${-shift}px)` }, { transform: 'none' }],
    { duration: DUR, easing: EASE, fill: 'backwards' }));
}
/* ── Любой скролл закрывает инлайн-календарь в шапку (кроме скролла самого барабана) ── */
(function bindInlineCalScrollClose() {
  const close = () => { if (inlineCalOpen) toggleInlineCal(false); };
  const app = $('app');
  if (app) app.addEventListener('scroll', close, { passive: true });
  window.addEventListener('wheel', e => {
    if (e.target && e.target.closest && e.target.closest('.inline-cal')) return;
    close();
  }, { passive: true });
})();
function leftRowHTML(tk, t, weekDays) {
  let cells = '';
  for (let i = 0; i < 7; i++) {
    const d = weekDays[i];
    const st = (tk.days || {})[d];
    const pp = st === 'postponed' ? ((tk.days || {})[weekDays[i + 1]] === 'postponed' ? ' pp-dash' : ' pp-arrow') : '';
    /* день внутри прошлого ожидания — пауза, а не пропуск */
    const wt = !st && tk.waitLog && pausedOn(tk, d);
    const dayLabel = DAYS_FULL[i];
    const statusLabel = wt ? 'Ждали' : MENU.find(([key]) => key === st)?.[1] || 'Без отметки';
    cells += `<button type="button" class="cell ${st ? 'c-' + st : wt ? 'c-wait' : 'none'}${pp}${d === t ? ' tdy' : ''}" data-id="${esc(tk.id)}" data-day="${d}" aria-label="${dayLabel}, ${fmtD(d)}: ${statusLabel}" title="${fmtD(d)}${wt ? ' · ждали' : ''}">${tk.receivedAt === d ? '<i class="rd"></i>' : ''}</button>`;
  }
  return `<div class="l-row${isBig(tk) && !isDone(tk) ? ' big' : ''}">${cells}</div>`;
}
/* Строка задачи: таймеры и fp-eligible только если установлен виджет «Фокус» */
function rightRowHTML(tk, mobile = false) {
  const struck = isDone(tk);
  const run = (hasWidget('focus') && tm.activeFor(tk.id)) ? ' running' : '';
  const hasSub = (tk.subtasks || []).length > 0;
  const sub = (hasSub && expandedSub === tk.id) ? subPanelHTML(tk) : '';
  const elig = hasWidget('focus') && Object.values(tk.days || {}).some(s => s === 'todo' || s === 'started');
  const big = isBig(tk) && !struck;
  const title = esc(taskDisplayTitle(tk));
  return `<div class="r-row m-${tk.mode}${struck ? ' st-done' : ''}${run}${elig ? ' fp-eligible' : ''}${big ? ' big' : ''}" data-id="${esc(tk.id)}">
    ${indHTML(tk)}
    ${big ? bigBodyHTML(tk, mobile) : `<span class="g-title${tk.externalSchedule ? ' schedule-title' : ''}" title="${title}">${title}</span>
    <span class="g-meta">${metaHTML(tk)}</span>`}
    <span class="g-sp"></span>
    ${sub}
  </div>`;
}
/* ── Большая задача: следующий шаг, прогресс, возраст ──
   Отличается формой, а не цветом: строка выше, значок «слои» */
const LAYERS = '<svg class="big-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-label="Большая задача" role="img"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></svg>';
const dWord = n => `${n} дн`;
function bigBodyHTML(tk, mobile) {
  const i = bigInfo(tk);
  const pct = i.total ? Math.round(i.done / i.total * 100) : 0;
  const progress = i.total ? `<span class="big-prog"><i><u style="width:${pct}%"></u></i><b>${i.done} из ${i.total}</b></span>` : '';
  const age = `<span class="big-age${i.age >= 14 ? ' old' : ''}${i.idle >= 5 ? ' idle' : ''}" title="${i.idle >= 5 ? 'Не трогали ' + i.idle + ' дн' : 'Висит ' + i.age + ' дн'}">${i.idle >= 5 ? 'не трогали ' + dWord(i.idle) : dWord(i.age)}</span>`;
  return `${LAYERS}<span class="big-body">
      <span class="big-line"><span class="g-title">${esc(taskDisplayTitle(tk))}</span>${i.next ? `<span class="big-arrow">→</span><span class="big-next">${esc(i.next.text)}</span>` : i.total ? '' : '<span class="big-hint">разбейте на шаги в редакторе</span>'}</span>
      ${mobile ? `<span class="big-details">${progress}${age}</span>` : progress}
    </span>${mobile ? '' : age}`;
}
/* Подсказка: висит неделю или перенесена трижды — сделать большой? */
function bigAskHTML(tk) {
  const i = bigInfo(tk);
  const why = [i.age >= 7 ? `висит ${dWord(i.age)}` : '', i.postpones >= 3 ? `${i.postpones} переноса` : ''].filter(Boolean).join(' · ');
  return `<span class="big-ask" data-task-id="${esc(tk.id)}" title="Большую задачу делают по шагам — в списке будет виден следующий шаг">
    ${LAYERS}<span>${why}</span>
    <button type="button" class="big-ask-yes" data-bigact="make">Сделать большой</button>
    <button type="button" class="big-ask-no" data-bigact="no" aria-label="Не сейчас">✕</button>
  </span>`;
}
/* ── Меню строки (правый клик / долгое нажатие) ── */
function openRowMenu(row, id, x, y) {
  const tk = getTask(id);
  if (!tk) return;
  closeMenus();
  const m = document.createElement('div');
  m.className = 'cmenu wt-menu row-menu';
  m.innerHTML = `<button type="button" data-ra="open">${'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-4-4L4 16z"/></svg>'}<span>Открыть</span></button>
    <button type="button" data-ra="wait">${wIco('clock', 16)}<span>В ожидание…</span></button>
    <button type="button" data-ra="big">${LAYERS}<span>${isBig(tk) ? 'Сделать обычной' : 'Сделать большой'}</span></button>
    <button type="button" data-ra="del" class="ra-del"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg><span>Удалить</span></button>`;
  document.body.appendChild(m);
  const mw = 220, mh = m.offsetHeight || 190;
  m.style.width = mw + 'px';
  m.style.left = Math.min(Math.max(8, x), innerWidth - mw - 8) + 'px';
  m.style.top = Math.max(8, y + mh > innerHeight - 8 ? y - mh : y) + 'px';
  requestAnimationFrame(() => m.classList.add('open'));
  setTimeout(() => {
    const close = e => { if (!m.contains(e.target)) { closeMenus(); document.removeEventListener('pointerdown', close, true); } };
    document.addEventListener('pointerdown', close, true);
  }, 0);
  m.querySelectorAll('[data-ra]').forEach(b => b.onclick = async () => {
    closeMenus();
    const a = b.dataset.ra;
    if (a === 'open') openSheet(getTask(id));
    else if (a === 'wait') openWaitDialog(id, { from: row.isConnected ? row : null });
    else if (a === 'big') { await setBig(id, !isBig(getTask(id))); renderAll(); }
    else if (a === 'del') await requestTaskDeletion(id);
  });
}
/* Кнопки подсказки «Сделать большой» и чип «Жду» — делегирование */
let bigDelegated = false;
function bindBigAsk() {
  if (bigDelegated) return;
  bigDelegated = true;
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-bigact]');
    if (b) {
      e.stopPropagation();
      const ask = b.closest('.big-ask');
      const id = ask.dataset.taskId;
      if (b.dataset.bigact === 'make') {
        await setBig(id, true);
        renderAll();
        const tk = getTask(id);
        if (tk && !(tk.subtasks || []).length) openSheet(tk);   // сразу разбить на шаги
      } else {
        b.disabled = true;
        if (ask && ask.animate && !reduced()) {
          const animation = ask.animate(
            [{ opacity: 1, transform: 'translateX(0) scale(1)' },
             { opacity: 0, transform: 'translateX(8px) scale(.96)' }],
            { duration: 200, easing: EASE_IN, fill: 'forwards' }
          );
          await animation.finished.catch(() => {});
        }
        await dismissBig(id);
        renderAll();
      }
      return;
    }
    const chip = e.target.closest('[data-waitpop]');
    if (chip) { e.stopPropagation(); openWaitPop(chip); }
  });
}
/* Чип «Жду · N» в шапке: всплывающий список ожиданий */
function openWaitPop(anchor) {
  if (document.querySelector('.wt-pop')) { closeMenus(); return; }
  closeMenus();
  const m = document.createElement('div');
  m.className = 'wt-menu wt-pop glass';
  m.innerHTML = `<div class="wt-pop-head"><b>Жду</b><span class="wt-n">${waitCount()}</span></div><div class="wt-pop-body">${waitListHTML()}</div>`;
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  const mw = Math.min(400, innerWidth - 16);
  m.style.width = mw + 'px';
  m.style.left = Math.min(Math.max(8, r.left), innerWidth - mw - 8) + 'px';
  m.style.top = (r.bottom + 8) + 'px';
  requestAnimationFrame(() => m.classList.add('open'));
  setTimeout(() => {
    const close = e => { if (!m.contains(e.target) && !e.target.closest('.wd-overlay')) { closeMenus(); document.removeEventListener('pointerdown', close, true); } };
    document.addEventListener('pointerdown', close, true);
  }, 0);
}
const waitChipHTML = () => {
  const n = waitCount();
  if (!n) return '';
  const due = waitDueCount();
  return `<button type="button" class="wt-chip${due ? ' due' : ''}" data-waitpop title="Задачи, которые ждут чужого действия">${wIco('clock', 13)}<span>Жду · ${n}</span></button>`;
};
/* ── Подзадачи: делегирование кликов (не ломается при перерисовке) ── */
let subDelegated = false;
function bindSub() {
  if (subDelegated) return;
  subDelegated = true;
  document.addEventListener('click', e => {
    const arrow = e.target.closest('.sub-arrow');
    if (arrow) {
      e.stopPropagation();
      const id = arrow.dataset.id;
      expandedSub = expandedSub === id ? null : id;
      if (expandedSub) ensureSubCollapse();
      renderAll();
      return;
    }
    const tog = e.target.closest('[data-subtoggle]');
    if (tog) {
      e.stopPropagation();
      const host = tog.closest('[data-id]');
      if (!host) return;
      toggleSubtask(host.dataset.id, tog.dataset.subtoggle).then(renderAll);
      return;
    }
    const del = e.target.closest('[data-subdel]');
    if (del) {
      e.stopPropagation();
      const host = del.closest('[data-id]');
      if (!host) return;
      delSubtask(host.dataset.id, del.dataset.subdel).then(renderAll);
      return;
    }
    const st = e.target.closest('.sub-text');
    if (st) startSubEdit(st);
  });
}
function startSubEdit(sp) {
  const rowEl = sp.closest('.sub-row');
  const host = sp.closest('[data-id]');
  if (!rowEl || !host) return;
  const tog = rowEl.querySelector('[data-subtoggle]');
  if (!tog) return;
  const taskId = host.dataset.id;
  const sid = tog.dataset.subtoggle;
  const inp = document.createElement('input');
  inp.className = 'sub-edit';
  inp.name = 'subEdit'; inp.autocomplete = 'off';
  inp.maxLength = 200;
  inp.value = sp.textContent;
  sp.replaceWith(inp);
  inp.focus();
  let closed = false;
  const commit = async save => {
    if (closed) return;
    closed = true;
    const v = inp.value.trim();
    if (save && v) await updateSubtask(taskId, sid, { text: v });
    renderAll();
  };
  inp.onkeydown = ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); commit(true); }
    if (ev.key === 'Escape') commit(false);
  };
  inp.onblur = () => commit(true);
  inp.onclick = ev => ev.stopPropagation();
}
function renderGrid() {
  const t = today();
  const rows = weekRows(state.weekStart);
  const openTaskId = drumWeek === state.weekStart && drumRow?.classList.contains('sq-open')
    ? drumRow.dataset.taskId
    : null;
  const mobile = mqMobileWeek.matches;
  const weekDays = Array.from({ length: 8 }, (_, i) => addDays(state.weekStart, i));
  const leftRows = mobile ? '' : rows.map(r => leftRowHTML(r, t, weekDays)).join('');
  const suggestions = rows.map(r => suggestBig(r) ? bigAskHTML(r) : '');
  const rightRows = mobile ? '' : rows.map((r, i) => `<div class="r-entry">${rightRowHTML(r)}${suggestions[i]}</div>`).join('');
  const mobileRows = !mobile ? '' : rows.map((r, i) => {
    const open = r.id === openTaskId ? ' drum-current sq-open' : '';
    return `<div class="m-task${open}" data-task-id="${esc(r.id)}">${rightRowHTML(r, true)}${suggestions[i]}
      <div class="m-task-days"${open ? '' : ' inert'}>${leftRowHTML(r, t, weekDays)}</div>
    </div>`;
  }).join('');
  const empty = `<p class="empty">Пусто — добавьте задачу (кнопка «＋» или клавиша ${hk.pretty(hk.keyFor('new'))})</p>`;
  $('grid').innerHTML = `<section class="pane p-left glass">
    <div class="l-head">${headHTML(t)}</div>
    <div class="l-body">
      <div class="sq-rows">${leftRows}</div>
    </div>
  </section>
  <section class="pane p-right glass">
    <div class="r-head"><span class="kb-board-title">Running-list</span>${waitChipHTML()}<div class="r-nav"></div><div class="r-search"></div></div>
    <div>${rightRows}</div>
    ${rows.length ? '' : empty}
  </section>
  <section class="pane p-mobile glass">
    <div class="m-head">${mobileHeadHTML(t)}</div>
    <div class="l-body">
      <div class="sq-rows">${mobileRows}</div>
    </div>
  </section>`;
  clearTimeout(revealTimer);
  drumRow = $('grid').querySelector('.m-task.drum-current');
  drumWeek = state.weekStart;
  $('grid').querySelectorAll('.g-hd').forEach(h => {
    h.onclick = () => openDay(h.dataset.day);
  });
  $('grid').querySelectorAll('.head-cal-strip').forEach(s => {
    s.onclick = () => toggleInlineCal();
  });
  refreshInlineCals();
  $('grid').querySelectorAll('.cell:not(.sub)').forEach(bindCell);
  bindSub();
  requestAnimationFrame(updateMobileDrum);
  $('grid').querySelectorAll('.r-row').forEach(row => {
    const id = row.dataset.id;
    const tsk = () => getTask(id);
    bindRowGestures(row, {
      onTap: () => {
        if (fc.tryChoose(id)) return;
        const task = tsk();
        if (task) openSheet(task);
      },
      onMenu: (x, y) => openRowMenu(row, id, x, y),
      onLift: e => startLift(row, id, e),
    });
  });
  bindBigAsk();
  applyGridSide();
  bindPaneMoveHandle();
  syncRowHeights();
}
/* ── Мобилка: после раскладки app.js доводим шапку недели:
   стрелки+неделя → .m-head-nav, троеточие → перед заголовком ── */
function adjustMobileHead() {
  const grid = $('grid');
  if (!grid || grid.hidden) return;
  if (!matchMedia('(max-width: 720px)').matches || state.view !== 'week') return;
  const nav = grid.querySelector('.m-head-nav');
  const prev = $('prevWeek'), wl = $('weekLabel'), next = $('nextWeek');
  if (nav && wl && prev && next && wl.parentNode !== nav) nav.append(prev, wl, next);
  const title = grid.querySelector('.m-head .kb-board-title');
  const vb = $('viewBtn');
  if (title && vb && vb.nextSibling !== title) title.insertAdjacentElement('beforebegin', vb);
}
/* Синхронно: setTimeout давал кадр, в котором навигация недели ещё висела
   в топбаре — шапка успевала раскрыться и «дёрнуться». */
document.addEventListener('grid-rendered', adjustMobileHead);
/* ── Ресайз и смена брейкпоинта: доводим шапку сразу, без ожидания рендера ── */
const mqMobileWeek = matchMedia('(max-width: 720px)');
const rehead = () => {
  if (state.view === 'week') renderAllNow();
};
if (mqMobileWeek.addEventListener) mqMobileWeek.addEventListener('change', rehead);
else mqMobileWeek.addListener(rehead);
let _reheadT = null;
window.addEventListener('resize', () => {
  clearTimeout(_reheadT);
  _reheadT = setTimeout(adjustMobileHead, 60);
});
/* ── Мобилка: полоски вместо квадратов; тап по полоске раскрывает квадраты ── */
const barsClosed = c => {
  const m = c.closest('.m-task');
  return !!m && !m.classList.contains('sq-open');
};
function bindCell(c) {
  const id = c.dataset.id;
  const day = c.dataset.day;
  let lt = null, fired = false, sx = 0, sy = 0;
  const moved = e => Math.abs(e.clientX - sx) > 8 || Math.abs(e.clientY - sy) > 8;
  c.addEventListener('pointerdown', e => {
    fired = false;
    sx = e.clientX;
    sy = e.clientY;
    if (barsClosed(c)) return; // долгий тап-перенос только на раскрытых квадратах
    lt = setTimeout(() => {
      fired = true;
      try { navigator.vibrate(10); } catch {}
      const task = getTask(id);
      if (task) postponeFrom(id, day).then(renderAll);
    }, 550);
  });
  c.addEventListener('pointermove', e => {
    if (lt && moved(e)) {
      clearTimeout(lt);
      lt = null;
    }
  });
  c.addEventListener('pointerup', e => {
    if (lt) {
      clearTimeout(lt);
      lt = null;
    }
    if (fired) return;
    if (moved(e)) return;
    if (barsClosed(c)) return; // раскрытие — через делегированный click
    if (getTask(id)) openCellMenu(c, id, day);
  });
  c.addEventListener('pointercancel', () => {
    if (lt) {
      clearTimeout(lt);
      lt = null;
    }
  });
  c.addEventListener('contextmenu', e => e.preventDefault());
}
/* Выбираем первую строку, ещё не ушедшую под шапку. */
let drumRow = null, drumWeek, revealTimer, snapTimer, drumFrame;
// Измеряем исходное положение строки, независимо от анимации подъёма.
function drumLift(row) {
  return parseFloat(getComputedStyle(row).translate.split(' ')[1]) || 0;
}
function updateMobileDrum() {
  if (!mqMobileWeek.matches || state.view !== 'week') return;
  const panel = $('grid').querySelector('.p-mobile');
  const head = panel?.querySelector('.m-head');
  const rect = head?.getBoundingClientRect();
  const rows = panel?.querySelector('.sq-rows')?.children;
  const scale = head?.offsetHeight ? rect.height / head.offsetHeight : 1;
  let next = null;
  if (rows && rect.width && rect.bottom > 0) {
    // В потоке строки упорядочены даже при раскрытии панели дней.
    let low = 0, high = rows.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const row = rows[mid];
      const bottom = row.firstElementChild.getBoundingClientRect().bottom - drumLift(row) * scale;
      if (bottom > rect.bottom + 3 * scale) high = mid;
      else low = mid + 1;
    }
    next = rows[low] || null;
  }
  if (next === drumRow) return;
  clearTimeout(revealTimer);
  if (drumRow) {
    drumRow.classList.remove('drum-current', 'sq-open');
    drumRow.lastElementChild.inert = true;
  }
  drumRow = next;
  if (!next) return;
  next.classList.add('drum-current');
  revealTimer = setTimeout(() => {
    if (next !== drumRow || !next.isConnected || state.view !== 'week') return;
    next.classList.add('sq-open');
    next.lastElementChild.inert = false;
  }, 500);
}

(function bindMobileDrum() {
  const app = $('app');
  if (!app) return;
  let touching = false, scrolledDuringTouch = false;
  function settle() {
    clearTimeout(snapTimer);
    if (touching || !mqMobileWeek.matches || state.view !== 'week') return;
    snapTimer = setTimeout(() => {
      updateMobileDrum();
      const row = drumRow;
      const head = row?.closest('.p-mobile')?.querySelector('.m-head');
      if (!row?.isConnected || !head?.classList.contains('is-stuck') || document.querySelector('#cellMenu.open')) return;
      const viewport = app.getBoundingClientRect();
      const edge = head.getBoundingClientRect().bottom;
      const rect = row.getBoundingClientRect();
      if (edge <= viewport.top || edge >= viewport.bottom) return;
      const scale = viewport.height / app.offsetHeight || 1;
      // Координаты DOMRect учитывают zoom, scrollTop — нет.
      const delta = (rect.top - edge) / scale - drumLift(row);
      if (Math.abs(delta) > row.firstElementChild.offsetHeight + 12) return;
      const target = Math.max(0, Math.min(app.scrollHeight - app.clientHeight, app.scrollTop + delta));
      if (Math.abs(target - app.scrollTop) > 2) app.scrollTo({ top: target, behavior: reduced() ? 'instant' : 'smooth' });
    }, 135);
  }
  app.addEventListener('scroll', () => {
    cancelAnimationFrame(drumFrame);
    drumFrame = requestAnimationFrame(updateMobileDrum);
    if (touching) scrolledDuringTouch = true;
    settle();
  }, { passive: true });
  app.addEventListener('transitionend', e => {
    if (e.propertyName !== 'grid-template-rows' || !e.target.classList.contains('m-task-days')) return;
    updateMobileDrum();
    settle();
  });
  app.addEventListener('touchstart', () => {
    if (!touching) scrolledDuringTouch = false;
    touching = true;
    clearTimeout(snapTimer);
  }, { passive: true });
  for (const event of ['touchend', 'touchcancel']) app.addEventListener(event, e => {
    touching = e.touches.length > 0;
    if (!touching && scrolledDuringTouch) settle();
  }, { passive: true });
  window.addEventListener('resize', updateMobileDrum);
})();
(function bindGridSwipe() {
  let sx = 0, sy = 0, active = false;
  const el = $('grid');
  if (!el) return;
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('button') || e.target.closest('.r-row') || e.target.closest('.pane-move-handle')) {
      active = false;
      return;
    }
    active = true;
    sx = e.clientX;
    sy = e.clientY;
  });
  el.addEventListener('pointerup', e => {
    if (!active) return;
    active = false;
    const dx = e.clientX - sx;
    const dy = e.clientY - sy;
    if (e.pointerType === 'touch' && mqMobileWeek.matches && viewSwipeDirection(dx, dy)) return;
    if (Math.abs(dx) > 60 && Math.abs(dy) < 50) {
      shiftWeek(dx < 0 ? 1 : -1);
    }
  });
})();
function bindRowGestures(row, { onTap, onMenu, onLift }) {
  const interactive = e => e.target.closest('button, .sub-panel');
  let press = null;
  let hold = null;
  let skipClick = false;
  const cancel = () => {
    clearTimeout(hold);
    press = null;
  };
  row.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (e.target.closest('.sub-panel')) return;
    cancel();
    skipClick = true;
    onMenu(e.clientX, e.clientY);
  });
  row.addEventListener('pointerdown', e => {
    if (interactive(e) || e.button !== 0 || e.isPrimary === false) return;
    cancel();
    skipClick = false;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY };
    hold = setTimeout(() => {
      cancel();
      skipClick = true;
      try { navigator.vibrate(10); } catch {}
      onMenu(e.clientX, e.clientY);
    }, 550);
  });
  row.addEventListener('pointermove', e => {
    if (press?.id !== e.pointerId) return;
    const dx = Math.abs(e.clientX - press.x), dy = Math.abs(e.clientY - press.y);
    if (Math.max(dx, dy) <= (e.pointerType === 'touch' ? 12 : 8)) return;
    cancel();
    skipClick = true;
    if (dy > 8 && dy >= dx && onLift && e.pointerType === 'mouse' && hasDropTarget()) onLift(e);
  });
  row.addEventListener('pointerup', cancel);
  row.addEventListener('pointercancel', cancel);
  row.addEventListener('pointerleave', cancel);
  row.addEventListener('click', e => {
    if (!interactive(e) && !skipClick) onTap();
  });
}
export const dayOpen = () => {
  const el = document.getElementById('daySheet');
  return el && el.classList.contains('open');
};
export function openDay(day) {
  state.day = day;
  const el = document.getElementById('daySheet');
  if (el) el.classList.add('open');
  refreshBackdrop();
  renderDaySheet();
}
export function closeDay() {
  const el = document.getElementById('daySheet');
  if (el) {
    el.classList.remove('open', 'drag');
    el.style.transform = '';
  }
  refreshBackdrop();
}
function dayTaskHTML(t, day) {
  const st = (t.days || {})[day] || 'todo';
  const pp = st === 'postponed' ? ((t.days || {})[addDays(day, 1)] === 'postponed' ? ' pp-dash' : ' pp-arrow') : '';
  const run = (hasWidget('focus') && tm.activeFor(t.id)) ? ' running' : '';
  const hasSub = (t.subtasks || []).length > 0;
  const sub = (hasSub && expandedSub === t.id) ? subPanelHTML(t) : '';
  const doneClass = isDone(t) ? ' task-done' : '';
  const meta = metaHTML(t, day);
  return `<li class="task m-${t.mode} st-${st}${run}${doneClass}" data-id="${esc(t.id)}">
    <button type="button" class="status${pp}"></button>
    ${indHTML(t)}
    <div class="t-body">
      <div class="t-title">${esc(taskDisplayTitle(t))}</div>
      <div class="t-meta">${meta ? meta + ' · ' : ''}${esc(t.externalSchedule?.kind || TYPE_LABEL[t.type] || 'Задача')}</div>
    </div>
    ${sub}
  </li>`;
}
export function renderDaySheet() {
  const day = state.day;
  const titleEl = $('daySheetTitle');
  if (titleEl) {
    titleEl.textContent = `${DAYS_FULL[(parseISO(day).getDay() + 6) % 7]}, ${fmtD(day)}${day === today() ? ' · сегодня' : ''}`;
  }
  const list = tasksForDay(day);
  const active = list.filter(t => !isDone(t));
  const done = list.filter(t => isDone(t));
  const blocks = new Set(active.filter(t => plansForDay(t, day).length).map(t => t.id));
  const blocked = active.filter(t => blocks.has(t.id));
  const restActive = active.filter(t => !blocks.has(t.id));
  let html = '';
  if (blocked.length) {
    html += '<li class="grp">Тайм-блоки</li>' + blocked.map(t => dayTaskHTML(t, day)).join('');
  }
  if (restActive.length) {
    if (blocked.length) {
      html += '<li class="grp">Задачи</li>';
    } else {
      html += '<li class="grp">Запланировано</li>';
    }
    html += restActive.map(t => dayTaskHTML(t, day)).join('');
  }
  if (done.length) {
    html += '<li class="grp grp-done">Выполнено</li>';
    html += done.map(t => dayTaskHTML(t, day)).join('');
  }
  const listEl = $('daySheetList');
  const emptyEl = $('daySheetEmpty');
  if (listEl) listEl.innerHTML = html;
  if (emptyEl) emptyEl.hidden = list.length > 0;
  if (listEl) bindSub();
  if (listEl) {
    listEl.querySelectorAll('.task').forEach(row => {
      const id = row.dataset.id;
      const t = () => getTask(id);
      const statusBtn = row.querySelector('.status');
      if (statusBtn) {
        statusBtn.onclick = e => {
          e.stopPropagation();
          openCellMenu(e.currentTarget, id, day);
        };
      }
      bindRowGestures(row, {
        onTap: () => {
          if (fc.tryChoose(id)) return;
          const task = t();
          if (task) openSheet(task);
        },
        onMenu: (x, y) => openRowMenu(row, id, x, y),
      });
    });
  }
  const dayCloseBtn = document.getElementById('dayClose');
  if (dayCloseBtn) dayCloseBtn.onclick = closeDay;
}
/* ── Панель заметок: синхронно с сеткой ── */
function renderNotesPanelSync() {
  const panel = document.getElementById('notesPanel');
  if (!panel) return;
  setWeekStart(state.weekStart);
  renderNotesPanel(panel);
}
/* Перерисовка «на месте» с движением (anim.morph); сама отрисовка — ниже */
export function renderAll() { morph(document.getElementById('app'), renderAllNow); }
function renderAllNow() {
  closeCellMenu();
  const { full, short } = weekRangeLabels();
  const wl = $('weekLabel');
  if (wl) {
    wl.innerHTML = `<span class="wl-num">Неделя ${isoWeek(state.weekStart)} · </span><span class="wl-full">${full}</span><span class="wl-short">${short}</span>`;
  }
  renderModeSwitch($('modes'), switchModeWithAnim);
  renderGrid();
  renderNotesPanelSync();
  if (dayOpen()) renderDaySheet();
  document.dispatchEvent(new CustomEvent('grid-rendered'));
}
/* ── Лёгкое обновление «бегущих» строк без перерендера (тик таймера) ── */
export function refreshRunning() {
  const act = tm.getActive();
  const id = act ? act.taskId : null;
  const on = !!id && (state.widgets || []).includes('focus');
  document.querySelectorAll('.r-row, .task').forEach(row => {
    row.classList.toggle('running', on && row.dataset.id === id);
  });
}
