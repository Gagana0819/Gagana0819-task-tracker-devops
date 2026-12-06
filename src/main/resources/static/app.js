// Task Tracker web page. Plain JavaScript, talks to the JSON API at /api/tasks.
// User text is always inserted with textContent (never innerHTML), so it can't run as code.
'use strict';

(function () {
  const API = '/api/tasks';
  const PRIORITY_LABEL = { HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };
  const PRIORITY_RANK = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  const FILTERS = ['all', 'active', 'done'];
  const SORTS = ['newest', 'oldest', 'due', 'priority', 'title'];

  const state = {
    tasks: [],
    loaded: false,
    loadFailed: false,
    filter: stored('tt.filter', FILTERS, 'all'),
    sort: stored('tt.sort', SORTS, 'newest'),
    query: '',
    editingId: null,
    draft: null, // values typed into the row being edited
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    summary: $('summary'),
    error: $('error'),
    form: $('add-form'),
    title: $('add-title'),
    priority: $('add-priority'),
    due: $('add-due'),
    notesBox: $('add-notes-box'),
    notes: $('add-notes'),
    search: $('search'),
    sort: $('sort'),
    rows: $('rows'),
    clearDone: $('clear-done'),
    filterButtons: document.querySelectorAll('[data-filter]'),
  };

  // ---------- Saved view settings (per browser; fine if storage is blocked) ----------

  function stored(key, allowed, fallback) {
    try {
      const value = localStorage.getItem(key);
      return allowed.includes(value) ? value : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function remember(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      // storage blocked (private window etc.) - nothing to do
    }
  }

  // ---------- Talking to the API ----------

  async function api(method, url, body) {
    const options = { method, headers: { Accept: 'application/json' } };
    if (body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    let response;
    try {
      response = await fetch(url, options);
    } catch (e) {
      throw new Error('Cannot reach the server. Check your connection and try again.');
    }
    if (!response.ok) {
      const error = new Error(errorText(response.status));
      error.status = response.status;
      throw error;
    }
    return response.status === 204 ? null : response.json();
  }

  function errorText(status) {
    if (status === 400) return 'The server did not accept that. A title is required (up to 200 characters); notes can be up to 2000.';
    if (status === 404) return 'That task was already deleted. The list has been refreshed.';
    return 'Something went wrong on the server (error ' + status + '). Please try again.';
  }

  function showError(message) {
    els.error.textContent = message;
    els.error.hidden = false;
  }

  function clearError() {
    els.error.hidden = true;
    els.error.textContent = '';
  }

  async function handleFailure(error) {
    showError(error.message);
    if (error.status === 404) {
      await loadTasks(true);
    }
  }

  // The API's PUT replaces the whole task, so always send every field.
  function body(task, changes) {
    const t = Object.assign({}, task, changes);
    return {
      title: t.title,
      done: t.done,
      notes: t.notes || null,
      priority: t.priority,
      dueDate: t.dueDate || null,
    };
  }

  function replaceTask(updated) {
    state.tasks = state.tasks.map((t) => (t.id === updated.id ? updated : t));
  }

  // ---------- Dates ----------

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  // "Today" in the viewer's own time zone, as YYYY-MM-DD (same format as dueDate).
  function todayIso() {
    const d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function shortDate(date) {
    const options = { day: 'numeric', month: 'short' };
    if (date.getFullYear() !== new Date().getFullYear()) options.year = 'numeric';
    return date.toLocaleDateString(undefined, options);
  }

  // "2026-12-24" -> local date (new Date("2026-12-24") would be UTC and can show the day before).
  function fromIsoDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function isOverdue(task) {
    return !task.done && !!task.dueDate && task.dueDate < todayIso();
  }

  function isDueToday(task) {
    return !task.done && task.dueDate === todayIso();
  }

  // ---------- Filter, search, sort ----------

  function byDue(a, b) {
    if (a.dueDate && b.dueDate) return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0;
    if (a.dueDate) return -1; // tasks with a date come before tasks without one
    if (b.dueDate) return 1;
    return 0;
  }

  function byPriority(a, b) {
    return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  }

  const COMPARE = {
    newest: (a, b) => b.id - a.id,
    oldest: (a, b) => a.id - b.id,
    due: (a, b) => byDue(a, b) || byPriority(a, b) || a.id - b.id,
    priority: (a, b) => byPriority(a, b) || byDue(a, b) || a.id - b.id,
    title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) || a.id - b.id,
  };

  function matchesFilter(task) {
    if (state.filter === 'active') return !task.done;
    if (state.filter === 'done') return task.done;
    return true;
  }

  function matchesSearch(task) {
    const q = state.query.trim().toLowerCase();
    if (!q) return true;
    return task.title.toLowerCase().includes(q) || (task.notes || '').toLowerCase().includes(q);
  }

  function visibleTasks() {
    return state.tasks
      .filter((t) => matchesFilter(t) && matchesSearch(t))
      .sort(COMPARE[state.sort]);
  }

  // ---------- Small DOM helpers ----------

  function el(tag, props, children) {
    const node = document.createElement(tag);
    if (props) Object.assign(node, props);
    if (children) node.append(...children.filter((c) => c !== null && c !== undefined));
    return node;
  }

  function cell(className, children) {
    return el('td', { className }, children);
  }

  function linkButton(text, className, onClick) {
    const button = el('button', { type: 'button', className: 'link ' + (className || ''), textContent: text });
    button.addEventListener('click', onClick);
    return button;
  }

  // ---------- Rendering ----------

  function render() {
    renderSummary();
    renderToolbar();
    renderRows();
  }

  function renderSummary() {
    if (!state.loaded) {
      els.summary.textContent = '';
      return;
    }
    const total = state.tasks.length;
    const left = state.tasks.filter((t) => !t.done).length;
    const overdue = state.tasks.filter(isOverdue).length;

    let text;
    if (total === 0) text = 'No tasks yet';
    else if (left === 0) text = 'All ' + total + ' done';
    else text = left + ' of ' + total + ' left';

    const parts = [document.createTextNode(text)];
    if (overdue > 0) {
      parts.push(document.createTextNode(' · '));
      parts.push(el('span', { className: 'overdue', textContent: overdue + ' overdue' }));
    }
    els.summary.replaceChildren(...parts);
  }

  function renderToolbar() {
    const counts = {
      all: state.tasks.length,
      active: state.tasks.filter((t) => !t.done).length,
      done: state.tasks.filter((t) => t.done).length,
    };
    els.filterButtons.forEach((button) => {
      const name = button.dataset.filter;
      button.setAttribute('aria-pressed', String(name === state.filter));
      button.querySelector('[data-count]').textContent = state.loaded ? '(' + counts[name] + ')' : '';
    });
    els.sort.value = state.sort;
    els.clearDone.disabled = counts.done === 0;
    els.clearDone.textContent = counts.done > 0 ? 'Clear completed (' + counts.done + ')' : 'Clear completed';
  }

  function renderRows() {
    const tasks = visibleTasks();
    if (tasks.length === 0) {
      els.rows.replaceChildren(emptyRow());
      return;
    }
    els.rows.replaceChildren(...tasks.map((t) => (t.id === state.editingId ? editRow(t) : taskRow(t))));
  }

  function emptyRow() {
    let content;
    if (!state.loaded && state.loadFailed) {
      content = [
        document.createTextNode('Could not load tasks. '),
        linkButton('Try again', '', () => loadTasks(false)),
      ];
    } else if (!state.loaded) {
      content = [document.createTextNode('Loading...')];
    } else if (state.tasks.length === 0) {
      content = [document.createTextNode('No tasks yet. Add one above.')];
    } else if (state.query.trim()) {
      content = [document.createTextNode('No tasks match “' + state.query.trim() + '”.')];
    } else if (state.filter === 'active') {
      content = [document.createTextNode('Nothing left to do.')];
    } else {
      content = [document.createTextNode('No finished tasks yet.')];
    }
    return el('tr', { className: 'empty' }, [el('td', { colSpan: 6 }, content)]);
  }

  function taskRow(task) {
    const checkbox = el('input', { type: 'checkbox', checked: task.done });
    checkbox.setAttribute('aria-label', (task.done ? 'Mark as not done: ' : 'Mark as done: ') + task.title);
    checkbox.addEventListener('change', () => toggleDone(task, checkbox));

    const title = el('div', { className: 'title', textContent: task.title });
    title.addEventListener('dblclick', () => startEdit(task));
    const notes = task.notes ? el('div', { className: 'notes', textContent: task.notes }) : null;

    const created = task.createdAt ? new Date(task.createdAt) : null;
    const createdCell = cell('col-created muted', created ? [shortDate(created)] : ['-']);
    if (created) createdCell.title = created.toLocaleString();

    return el('tr', { className: task.done ? 'is-done' : '' }, [
      cell('col-done', [checkbox]),
      cell('col-title', [title, notes]),
      cell('col-priority prio-' + task.priority, [PRIORITY_LABEL[task.priority] || task.priority]),
      dueCell(task),
      createdCell,
      cell('col-actions', [
        linkButton('Edit', '', () => startEdit(task)),
        linkButton('Delete', 'danger', () => deleteTask(task)),
      ]),
    ]);
  }

  function dueCell(task) {
    if (!task.dueDate) return cell('col-due muted', ['-']);
    const date = shortDate(fromIsoDate(task.dueDate));
    if (isOverdue(task)) {
      return cell('col-due overdue', [date, el('span', { className: 'due-flag', textContent: 'overdue' })]);
    }
    if (isDueToday(task)) {
      return cell('col-due', [date, el('span', { className: 'due-flag', textContent: 'today' })]);
    }
    return cell('col-due', [date]);
  }

  function editRow(task) {
    const d = state.draft;

    const done = el('input', { type: 'checkbox', checked: d.done });
    done.setAttribute('aria-label', 'Done');
    done.addEventListener('change', () => { d.done = done.checked; });

    const title = el('input', { type: 'text', value: d.title, maxLength: 200, required: true });
    title.setAttribute('aria-label', 'Title');
    title.addEventListener('input', () => { d.title = title.value; });

    const notes = el('textarea', { value: d.notes, maxLength: 2000, rows: 2, placeholder: 'Notes' });
    notes.setAttribute('aria-label', 'Notes');
    notes.addEventListener('input', () => { d.notes = notes.value; });

    const priority = el('select', {}, ['LOW', 'MEDIUM', 'HIGH'].map((p) =>
      el('option', { value: p, textContent: PRIORITY_LABEL[p] })));
    priority.value = d.priority;
    priority.setAttribute('aria-label', 'Priority');
    priority.addEventListener('change', () => { d.priority = priority.value; });

    const due = el('input', { type: 'date', value: d.dueDate });
    due.setAttribute('aria-label', 'Due date');
    due.addEventListener('input', () => { d.dueDate = due.value; });

    const save = el('button', { type: 'button', className: 'primary', textContent: 'Save' });
    save.addEventListener('click', () => saveEdit(task));

    const row = el('tr', { className: 'editing' }, [
      cell('col-done', [done]),
      cell('col-title', [title, notes]),
      cell('col-priority', [priority]),
      cell('col-due', [due]),
      cell('col-created muted', [task.createdAt ? shortDate(new Date(task.createdAt)) : '-']),
      cell('col-actions', [save, linkButton('Cancel', '', cancelEdit)]),
    ]);

    // Enter saves (except in the notes box, where it makes a new line). Escape cancels.
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cancelEdit();
      } else if (event.key === 'Enter' && event.target.tagName !== 'TEXTAREA' && event.target.tagName !== 'BUTTON') {
        event.preventDefault();
        saveEdit(task);
      }
    });
    return row;
  }

  // ---------- Actions ----------

  async function loadTasks(keepError) {
    try {
      state.tasks = await api('GET', API);
      state.loaded = true;
      state.loadFailed = false;
      if (state.editingId !== null && !state.tasks.some((t) => t.id === state.editingId)) {
        state.editingId = null;
        state.draft = null;
      }
      if (!keepError) clearError();
    } catch (error) {
      state.loadFailed = true;
      showError(error.message);
    }
    render();
  }

  async function addTask(event) {
    event.preventDefault();
    const title = els.title.value.trim();
    if (!title) {
      els.title.value = '';
      els.title.focus();
      return;
    }
    const submit = els.form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      const created = await api('POST', API, {
        title,
        done: false,
        notes: els.notes.value.trim() || null,
        priority: els.priority.value,
        dueDate: els.due.value || null,
      });
      state.tasks.push(created);
      clearError();
      // Make sure the new task is visible.
      if (state.filter === 'done') setFilter('all');
      if (!matchesSearch(created)) {
        state.query = '';
        els.search.value = '';
      }
      els.form.reset();
      els.notesBox.open = false;
      render();
      els.title.focus();
    } catch (error) {
      await handleFailure(error);
    } finally {
      submit.disabled = false;
    }
  }

  async function toggleDone(task, checkbox) {
    checkbox.disabled = true;
    try {
      replaceTask(await api('PUT', API + '/' + task.id, body(task, { done: checkbox.checked })));
      clearError();
    } catch (error) {
      await handleFailure(error);
    }
    render();
  }

  function startEdit(task) {
    state.editingId = task.id;
    state.draft = {
      title: task.title,
      notes: task.notes || '',
      priority: task.priority,
      dueDate: task.dueDate || '',
      done: task.done,
    };
    render();
    const input = els.rows.querySelector('tr.editing input[type="text"]');
    if (input) {
      input.focus();
      input.select();
    }
  }

  function cancelEdit() {
    state.editingId = null;
    state.draft = null;
    render();
  }

  async function saveEdit(task) {
    const d = state.draft;
    if (!d.title.trim()) {
      showError('The title cannot be empty.');
      const input = els.rows.querySelector('tr.editing input[type="text"]');
      if (input) input.focus();
      return;
    }
    try {
      const updated = await api('PUT', API + '/' + task.id, body(task, {
        title: d.title.trim(),
        notes: d.notes.trim(),
        priority: d.priority,
        dueDate: d.dueDate,
        done: d.done,
      }));
      replaceTask(updated);
      state.editingId = null;
      state.draft = null;
      clearError();
      render();
    } catch (error) {
      await handleFailure(error);
    }
  }

  async function deleteTask(task) {
    if (!window.confirm('Delete "' + task.title + '"?')) return;
    try {
      await api('DELETE', API + '/' + task.id);
      state.tasks = state.tasks.filter((t) => t.id !== task.id);
      if (state.editingId === task.id) cancelEdit();
      clearError();
      render();
    } catch (error) {
      await handleFailure(error);
    }
  }

  async function clearCompleted() {
    const count = state.tasks.filter((t) => t.done).length;
    if (count === 0) return;
    const what = count === 1 ? '1 completed task' : count + ' completed tasks';
    if (!window.confirm('Delete ' + what + '? This cannot be undone.')) return;
    try {
      await api('DELETE', API + '/completed');
      await loadTasks(false);
    } catch (error) {
      await handleFailure(error);
    }
  }

  function setFilter(name) {
    state.filter = name;
    remember('tt.filter', name);
  }

  // ---------- Wire up ----------

  els.form.addEventListener('submit', addTask);

  els.filterButtons.forEach((button) => {
    button.addEventListener('click', () => {
      setFilter(button.dataset.filter);
      render();
    });
  });

  els.search.addEventListener('input', () => {
    state.query = els.search.value;
    render();
  });

  els.sort.addEventListener('change', () => {
    state.sort = els.sort.value;
    remember('tt.sort', state.sort);
    render();
  });

  els.clearDone.addEventListener('click', clearCompleted);

  render();
  loadTasks(false);
})();
