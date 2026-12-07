// Task Tracker web page. Plain JavaScript, talks to the JSON API at /api/tasks.
// User text is always inserted with textContent (never innerHTML), so it can't run as code.
'use strict';

(function () {
  const API = '/api/tasks';
  const RING_LENGTH = 326.73; // 2 * PI * r (r = 52), the full circle in the SVG
  const PRIORITY_LABEL = { HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };
  const PRIORITY_RANK = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  const FILTERS = ['all', 'active', 'done'];

  const state = {
    tasks: [],
    loaded: false,
    filter: 'all',
    editingId: null,
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    today: $('today'),
    mood: $('mood'),
    ring: $('ring'),
    ringFill: $('ring-fill'),
    ringPercent: $('ring-percent'),
    error: $('error'),
    form: $('add-form'),
    title: $('add-title'),
    due: $('add-due'),
    addButton: $('add-button'),
    list: $('list'),
    empty: $('empty'),
    emptyText: $('empty-text'),
    clearDone: $('clear-done'),
    template: $('task-template'),
    tabs: document.querySelectorAll('[data-filter]'),
  };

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
      if (response.status === 404) throw new Error('That task no longer exists. The list has been refreshed.');
      if (response.status === 400) throw new Error('The server did not accept that. Check the title (1 to 200 characters).');
      throw new Error('Something went wrong on the server (' + response.status + '). Please try again.');
    }
    return response.status === 204 ? null : response.json();
  }

  // PUT replaces the whole task, so always send every field we want to keep.
  function fullBody(task, changes) {
    return Object.assign({
      title: task.title,
      done: task.done,
      notes: task.notes,
      priority: task.priority,
      dueDate: task.dueDate,
    }, changes);
  }

  function showError(message) {
    els.error.textContent = message;
    els.error.hidden = !message;
  }

  async function run(action) {
    showError('');
    try {
      await action();
    } catch (e) {
      showError(e.message);
      if (/no longer exists/.test(e.message)) await load(true);
    }
  }

  async function load(quiet) {
    try {
      state.tasks = await api('GET', API);
      state.loaded = true;
      if (!quiet) showError('');
    } catch (e) {
      showError(e.message);
    }
    render();
  }

  function replaceTask(updated) {
    state.tasks = state.tasks.map((t) => (t.id === updated.id ? updated : t));
  }

  // ---------- Actions ----------

  async function addTask(event) {
    event.preventDefault();
    const title = els.title.value.trim();
    if (!title) {
      els.title.focus();
      return;
    }
    const priority = els.form.querySelector('input[name="priority"]:checked').value;
    els.addButton.disabled = true;
    await run(async () => {
      const created = await api('POST', API, {
        title,
        priority,
        dueDate: els.due.value || null,
      });
      state.tasks.push(created);
      els.title.value = '';
      els.due.value = '';
      if (state.filter === 'done') setFilter('all');
    });
    els.addButton.disabled = false;
    els.title.focus();
    render();
  }

  async function toggleDone(task) {
    await run(async () => {
      replaceTask(await api('PUT', API + '/' + task.id, fullBody(task, { done: !task.done })));
    });
    render();
  }

  async function rename(task, newTitle) {
    state.editingId = null;
    const title = newTitle.trim();
    if (title && title !== task.title) {
      await run(async () => {
        replaceTask(await api('PUT', API + '/' + task.id, fullBody(task, { title })));
      });
    }
    render();
  }

  async function remove(task) {
    await run(async () => {
      await api('DELETE', API + '/' + task.id);
      state.tasks = state.tasks.filter((t) => t.id !== task.id);
    });
    render();
  }

  async function clearCompleted() {
    const count = state.tasks.filter((t) => t.done).length;
    if (!count || !window.confirm('Delete ' + count + ' completed task' + (count === 1 ? '' : 's') + '?')) return;
    await run(async () => {
      await api('DELETE', API + '/completed');
      state.tasks = state.tasks.filter((t) => !t.done);
    });
    render();
  }

  function setFilter(filter) {
    if (!FILTERS.includes(filter)) return;
    state.filter = filter;
    render();
  }

  // ---------- Dates ----------

  function todayString() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function shortDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }

  function dueInfo(task) {
    if (!task.dueDate) return null;
    const today = todayString();
    if (!task.done && task.dueDate < today) return { text: 'Overdue · ' + shortDate(task.dueDate), cls: 'overdue' };
    if (task.dueDate === today) return { text: 'Due today', cls: 'today' };
    return { text: 'Due ' + shortDate(task.dueDate), cls: '' };
  }

  // ---------- Drawing the page ----------

  // To-do first, then High > Medium > Low, then the soonest due date, then the newest.
  function compare(a, b) {
    if (a.done !== b.done) return a.done ? 1 : -1;
    const rank = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (rank) return rank;
    if (a.dueDate !== b.dueDate) {
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return a.dueDate < b.dueDate ? -1 : 1;
    }
    return b.id - a.id;
  }

  function render() {
    const total = state.tasks.length;
    const done = state.tasks.filter((t) => t.done).length;
    const active = total - done;
    const percent = total ? Math.round((done / total) * 100) : 0;

    // Header
    els.ringFill.style.strokeDashoffset = String(RING_LENGTH * (1 - percent / 100));
    els.ringPercent.textContent = percent + '%';
    els.ring.classList.toggle('complete', total > 0 && done === total);
    els.ring.setAttribute('aria-label', done + ' of ' + total + ' tasks done');
    if (!state.loaded) els.mood.textContent = 'Loading...';
    else if (!total) els.mood.textContent = 'No tasks yet.';
    else if (done === total) els.mood.textContent = 'All ' + total + ' tasks done.';
    else els.mood.textContent = active + ' to do, ' + done + ' done.';

    // Tabs and counts
    document.querySelector('[data-count="all"]').textContent = total;
    document.querySelector('[data-count="active"]').textContent = active;
    document.querySelector('[data-count="done"]').textContent = done;
    els.tabs.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === state.filter)));
    els.clearDone.hidden = done === 0;
    els.clearDone.textContent = 'Clear completed (' + done + ')';

    // List
    const visible = state.tasks
      .filter((t) => state.filter === 'all' || (state.filter === 'done' ? t.done : !t.done))
      .sort(compare);
    els.list.replaceChildren(...visible.map(card));

    // Empty message
    els.empty.hidden = !state.loaded || visible.length > 0;
    if (state.filter === 'done') els.emptyText.textContent = 'No finished tasks.';
    else if (state.filter === 'active' && total) els.emptyText.textContent = 'Nothing left to do.';
    else els.emptyText.textContent = 'No tasks yet. Type one above and press Enter.';
  }

  function card(task) {
    const li = els.template.content.firstElementChild.cloneNode(true);
    li.dataset.priority = task.priority;
    li.classList.toggle('done', task.done);

    const check = li.querySelector('.check');
    check.setAttribute('aria-pressed', String(task.done));
    check.setAttribute('aria-label', (task.done ? 'Mark as not done: ' : 'Mark as done: ') + task.title);
    check.addEventListener('click', () => toggleDone(task));

    const title = li.querySelector('.title');
    const edit = li.querySelector('.title-edit');
    title.textContent = task.title;

    const startEdit = () => {
      state.editingId = task.id;
      title.hidden = true;
      edit.hidden = false;
      edit.value = task.title;
      edit.focus();
      edit.select();
    };
    title.addEventListener('dblclick', startEdit);
    li.querySelector('.edit').addEventListener('click', startEdit);
    li.querySelector('.edit').setAttribute('aria-label', 'Rename: ' + task.title);

    let finished = false;
    edit.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finished = true;
        rename(task, edit.value);
      } else if (e.key === 'Escape') {
        finished = true;
        state.editingId = null;
        render();
      }
    });
    edit.addEventListener('blur', () => {
      if (!finished) {
        finished = true;
        rename(task, edit.value);
      }
    });

    const notes = li.querySelector('.notes');
    if (task.notes) {
      notes.textContent = task.notes;
      notes.hidden = false;
    }

    const priority = li.querySelector('.priority');
    priority.textContent = PRIORITY_LABEL[task.priority] || task.priority;
    priority.classList.add(task.priority);

    const due = dueInfo(task);
    if (due) {
      const tag = li.querySelector('.due');
      tag.textContent = due.text;
      if (due.cls) tag.classList.add(due.cls);
      tag.hidden = false;
    }

    const del = li.querySelector('.delete');
    del.setAttribute('aria-label', 'Delete: ' + task.title);
    del.addEventListener('click', () => remove(task));

    if (state.editingId === task.id) setTimeout(startEdit);
    return li;
  }

  // ---------- Start ----------

  els.today.textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  els.form.addEventListener('submit', addTask);
  els.clearDone.addEventListener('click', clearCompleted);
  els.tabs.forEach((b) => b.addEventListener('click', () => setFilter(b.dataset.filter)));

  // Press N anywhere (outside a text box) to start typing a new task.
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      els.title.focus();
    }
  });

  render();
  load();
})();
