import { icon } from './icons.js';
import { getTask, removeTask, taskDisplayTitle } from './store.js';

export function requestTaskDeletion(id) {
  const task = getTask(id);
  if (!task || document.getElementById('taskDeleteDialog')) return Promise.resolve(false);

  const dialog = document.createElement('dialog');
  dialog.id = 'taskDeleteDialog';
  dialog.className = 'task-delete-dialog';
  dialog.setAttribute('role', 'alertdialog');
  dialog.setAttribute('aria-labelledby', 'taskDeleteTitle');
  dialog.setAttribute('aria-describedby', 'taskDeleteName');
  dialog.innerHTML = `<div class="task-delete-content">
    <div class="task-delete-head">
      <span class="task-delete-icon">${icon('trash', 22)}</span>
      <div>
        <h2 id="taskDeleteTitle">Удалить задачу?</h2>
        <p id="taskDeleteName"></p>
      </div>
    </div>
    <p class="task-delete-error" role="alert" hidden>Не удалось удалить задачу. Попробуйте ещё раз.</p>
    <div class="task-delete-actions">
      <button type="button" class="btn task-delete-cancel" autofocus>Отмена</button>
      <button type="button" class="btn primary task-delete-confirm">Удалить</button>
    </div>
  </div>`;
  dialog.querySelector('#taskDeleteName').textContent = taskDisplayTitle(task) || 'Без названия';
  const cancel = dialog.querySelector('.task-delete-cancel');
  const remove = dialog.querySelector('.task-delete-confirm');
  const error = dialog.querySelector('.task-delete-error');
  let busy = false;

  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('cancel', event => {
    if (busy) event.preventDefault();
  });
  dialog.addEventListener('click', event => {
    if (!busy && (event.target === dialog || event.target === cancel)) dialog.close();
  });
  remove.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    error.hidden = true;
    cancel.disabled = remove.disabled = true;
    if (await removeTask(id)) { dialog.close('deleted'); return; }
    busy = false;
    cancel.disabled = remove.disabled = false;
    error.hidden = false;
    cancel.focus();
  });

  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'deleted');
    }, { once: true });
    document.body.appendChild(dialog);
    dialog.showModal();
  });
}
