const MOBILE = '(max-width: 720px)';
const LOCAL_GESTURE = [
  'input', 'textarea', 'select', '[contenteditable]', '.dock-handle', '.pane-move-handle',
  '.hm-ev', '.hm-chip', '.tl-block', '.tl-routine', '.tl-chip', '.cc-grip', '.kb-main',
].join(',');
const OPEN_OVERLAY = [
  '.backdrop.open', '.cmenu.open', '.widgets-panel.open', '.notes-list-overlay',
  '.person-editor-backdrop', '.editor.open', '.drawer.open', '.sheet.open', '.kb-panel-on',
].join(',');
const ACTIVE_DRAG = '.dock-drag, .hm-drag, .hm-tl-dragging, .tl-dragging, .kb-drag, .kb-dragging, .cc-dragging';
const PANELS = '.dock, #grid, #homeView, #kbView, #financeView, #contactsView, #kanbanPanel, #dayPanel';

export function viewSwipeDirection(dx, dy, width = innerWidth) {
  const distance = Math.abs(dx);
  if (distance < Math.max(105, width * .32) || distance < Math.abs(dy) * 1.6) return 0;
  return dx < 0 ? 1 : -1;
}

export function bindViewSwipe(app, { prepare, commit, isBusy, onEnd }) {
  if (!app) return;
  const mobile = matchMedia(MOBILE);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const header = app.querySelector('.topbar');
  let start = null;
  let gesture = null;
  const blocked = () => isBusy() || document.body.matches(ACTIVE_DRAG) || document.querySelector(OPEN_OVERLAY);

  function showNeighbor(direction) {
    const g = gesture;
    if (!direction || g.preview?.direction === direction) return;
    g.preview?.restore();
    g.preview = null;
    const layer = document.createElement('div');
    layer.className = 'view-swipe-incoming';
    g.stage.append(layer);
    const restore = prepare(direction, layer);
    g.preview = { restore, direction, layer };
  }

  function position(dx) {
    const g = gesture;
    const x = Math.max(-g.width, Math.min(g.width, dx));
    showNeighbor(-Math.sign(x));
    app.style.setProperty('--view-swipe-x', `${x / g.scale}px`);
    if (g.preview) g.preview.layer.style.setProperty('--view-swipe-in-x',
      `${(x + g.preview.direction * g.width) / g.scale}px`);
  }

  function begin() {
    const width = app.getBoundingClientRect().width;
    const scale = width / app.offsetWidth;
    const stage = document.createElement('div');
    stage.className = 'view-swipe-stage';
    stage.inert = true;
    stage.setAttribute('aria-hidden', 'true');
    stage.style.top = `${Math.max(0, app.scrollTop)}px`;
    const bottom = (header.getBoundingClientRect().bottom - app.getBoundingClientRect().top) / scale + app.scrollTop;
    stage.style.setProperty('--view-swipe-top', `${bottom + parseFloat(getComputedStyle(header).marginBottom)}px`);
    const outgoing = [...app.children].filter(el => el.matches(PANELS) && !el.hidden);
    outgoing.forEach(el => el.classList.add('view-swipe-outgoing'));
    app.append(stage);
    app.classList.add('view-swipe-active');
    gesture = { stage, outgoing, width, scale, preview: null, timer: null };
  }

  function finish(direction = 0) {
    const g = gesture;
    if (!g) return;
    gesture = null;
    clearTimeout(g.timer);
    g.preview?.restore();
    g.stage.remove();
    g.outgoing.forEach(el => el.classList.remove('view-swipe-outgoing'));
    app.classList.remove('view-swipe-active', 'view-swipe-settle');
    app.style.removeProperty('--view-swipe-x');
    if (direction && !blocked()) commit(direction);
    onEnd();
  }

  function settle(direction = 0) {
    const g = gesture;
    if (!g) return;
    if (blocked() || !mobile.matches || reduced.matches) { finish(); return; }
    app.classList.add('view-swipe-settle');
    // Keep the preview mounted during rollback when the displacement becomes zero.
    app.style.setProperty('--view-swipe-x', `${-direction * g.width / g.scale}px`);
    if (g.preview) {
      const x = direction ? 0 : g.preview.direction * g.width / g.scale;
      g.preview.layer.style.setProperty('--view-swipe-in-x', `${x}px`);
    }
    g.timer = setTimeout(() => finish(direction), 220);
  }

  app.addEventListener('touchstart', e => {
    if (gesture) {
      if (e.touches.length > 1 && gesture.timer === null) { start = null; settle(); }
      return;
    }
    start = null;
    if (!mobile.matches || e.touches.length !== 1 || blocked() || e.target.closest(LOCAL_GESTURE)) return;
    for (let el = e.target; el && el !== app; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth + 2 && /^(auto|scroll)$/.test(getComputedStyle(el).overflowX)) return;
    }
    const t = e.touches[0];
    start = { id: t.identifier, x: t.clientX, y: t.clientY };
  }, { passive: true });
  app.addEventListener('touchmove', e => {
    if (!start || e.touches.length !== 1) return;
    const t = e.touches[0];
    if (t.identifier !== start.id) return;
    if (blocked()) { start = null; finish(); return; }
    const dx = t.clientX - start.x, dy = Math.abs(t.clientY - start.y);
    if (!start.horizontal) {
      if (dy > 12 && dy >= Math.abs(dx)) { start = null; return; }
      if (Math.abs(dx) <= 8 || Math.abs(dx) < dy * 1.6) return;
      start.horizontal = true;
      if (!reduced.matches) begin();
    }
    if (e.cancelable) e.preventDefault();
    if (gesture) position(dx);
  }, { passive: false });
  app.addEventListener('touchend', e => {
    const point = start;
    start = null;
    if (!point) return;
    if (!mobile.matches || blocked() || e.touches.length) { finish(); return; }
    const t = Array.from(e.changedTouches).find(touch => touch.identifier === point.id);
    const dx = t ? t.clientX - point.x : 0;
    const direction = t ? viewSwipeDirection(dx, t.clientY - point.y, gesture?.width) : 0;
    if ((point.horizontal || direction) && e.cancelable) e.preventDefault();
    if (!gesture) { if (direction) commit(direction); return; }
    position(dx);
    settle(direction);
  });
  app.addEventListener('touchcancel', () => {
    if (!start) return;
    start = null;
    settle();
  }, { passive: true });
  mobile.addEventListener('change', () => { start = null; finish(); });
  app.addEventListener('click', e => {
    if (!gesture) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);
}
