import init, {Project} from './webos/native/cuepool.js';

const pattern = /^[a-f0-9]{64}$/;
const extension = '.qproj';
const limit = 2 * 1024 * 1024;
const utf8 = new TextDecoder('utf-8', {fatal:true});
let engine;

function element(tag, text = '', properties = {}) {
  const node = Object.assign(document.createElement(tag), properties);
  node.textContent = text;
  return node;
}

function workspacePath(value) {
  const path = String(value).replace(/^\//, '');
  if (path.split('/').some(part => !part || part === '.' || part === '..' || /[\\\x00-\x1f]/.test(part))) {
    throw Error('Choose a show in your Files workspace.');
  }
  if (!path.toLowerCase().endsWith(extension)) throw Error('Choose a .qproj show.');
  return path;
}

export function mount(host) {
  const session = host.session();
  const owner = host.storage.workspaceOwner();
  const abort = new AbortController();
  const {signal} = abort;
  const app = element('section', '', {className:'window-content cuepool-app'});
  const style = element('link', '', {rel:'stylesheet', href:new URL('./webos/workspace.css', import.meta.url).href});
  const toolbar = element('div', '', {className:'cuepool-toolbar'});
  const status = element('div', 'Opening CuePool…', {className:'cuepool-status'});
  status.setAttribute('role', 'status');
  const board = element('div', '', {className:'cuepool-board'});
  const listPane = element('section', '', {className:'cuepool-rundown'});
  const table = element('table');
  const body = element('tbody');
  const headings = element('tr');
  for (const name of ['Cue', 'Name', 'Type']) {
    headings.append(element('th', name, {scope:'col'}));
  }
  const head = element('thead');
  head.append(headings);
  table.append(head, body);
  table.setAttribute('aria-label', 'Cue list');
  const empty = element('p', 'Add a text cue or marker to start your show.', {className:'cuepool-empty'});
  const editor = element('section', '', {className:'cuepool-editor'});
  const detail = element('fieldset');
  const preview = element('pre', '', {className:'cuepool-preview', hidden:true});
  preview.setAttribute('aria-label', 'Text preview');
  const limitation = element('p', 'Show playback, media and device output are available in native CuePool.', {className:'cuepool-note'});
  let ctx, binding, project, view, pending, unregister;
  let selected = -1, dirty = false, readyToEdit = false, paused = false;
  const buttons = [];

  function check() {
    if (signal.aborted || session !== host.session() || owner !== host.storage.workspaceOwner() || (ctx && !ctx.valid())) {
      throw new DOMException('This Files session ended.', 'AbortError');
    }
    if (paused) throw Error('Files are being transferred.');
  }

  function notify(message) { status.textContent = message; }
  function run(action) {
    if (pending) return;
    const task = Promise.resolve().then(action);
    pending = task;
    updateControls();
    task.catch(error => {
      if (!signal.aborted) notify(error.status === 409
        ? 'Show changed in Files. Use Save as to keep your edits.'
        : error.message || String(error));
    }).finally(() => { pending = null; updateControls(); });
  }
  function button(parent, label, action, enabled = () => true) {
    const node = element('button', label, {type:'button', disabled:true});
    node.addEventListener('click', () => run(action), {signal});
    buttons.push([node, enabled]);
    parent.append(node);
    return node;
  }
  function field(parent, label, node) {
    const wrapper = element('label', label);
    node.setAttribute('aria-label', label);
    wrapper.append(node);
    parent.append(wrapper);
    return node;
  }

  button(toolbar, 'New show', newShow);
  button(toolbar, 'Open', open);
  button(toolbar, 'Save', () => save(false), () => view?.editable);
  button(toolbar, 'Save as', () => save(true), () => view?.editable);
  const title = field(editor, 'Show title', element('input', '', {type:'text', maxLength:240}));
  detail.append(element('legend', 'Cue details'));
  const name = field(detail, 'Cue name', element('input', '', {type:'text', maxLength:240}));
  const description = field(detail, 'Description', element('textarea', '', {rows:2, maxLength:4096}));
  const settings = element('div', '', {className:'cuepool-settings'});
  const trigger = field(settings, 'Trigger', element('select'));
  for (const [label,value] of [['Go','Go'], ['With last','WithLast'], ['After last','AfterLast']]) {
    trigger.append(element('option', label, {value}));
  }
  const delay = field(settings, 'Delay (hh:mm:ss)', element('input', '', {type:'text', maxLength:18}));
  const enabled = field(settings, 'Enabled', element('input', '', {type:'checkbox'}));
  detail.append(settings);
  const cueText = field(detail, 'Cue text', element('textarea', '', {rows:3, maxLength:65536}));
  const aside = element('div', '', {className:'cuepool-cue-tools'});
  button(aside, 'Add text cue', () => addCue(true), () => view?.editable);
  button(aside, 'Add marker', () => addCue(false), () => view?.editable);
  button(aside, 'Preview text', showPreview, () => view?.cues[selected]?.text != null);
  listPane.append(aside, table, empty);
  editor.append(detail, preview, limitation);
  board.append(listPane, editor);
  app.append(style, toolbar, board, status);

  function updateControls() {
    const blocked = !readyToEdit || !!pending || paused;
    for (const [node, allowed] of buttons) node.disabled = blocked || !allowed();
    title.disabled = blocked || !view?.editable;
    detail.disabled = blocked || !view?.editable || selected < 0;
    body.querySelectorAll('button').forEach(node => { node.disabled = blocked; });
  }

  const fields = new Map([
    [name, 'name'], [description, 'description'], [trigger, 'trigger'], [delay, 'delay'],
    [enabled, 'enabled'], [cueText, 'text'],
  ]);
  for (const node of [title, ...fields.keys()]) {
    node.addEventListener('input', () => {
      dirty = true;
      notify('Unsaved show changes');
    }, {signal});
  }
  function edit(change) {
    project.edit(JSON.stringify(change));
    view = JSON.parse(project.view());
  }
  function commitInputs() {
    check();
    if (!view?.editable) return;
    if (title.value !== view.title) edit({kind:'title', title:title.value});
    const cue = view.cues[selected];
    if (!cue) return;
    const changes = {};
    for (const [node, key] of fields) {
      if (cue[key] === null) continue;
      const value = key === 'enabled' ? node.checked : node.value;
      if (value !== cue[key]) changes[key] = value;
    }
    if (Object.keys(changes).length) edit({kind:'cue', index:selected, ...changes});
  }
  function render(index, focus = false) {
    selected = index;
    title.value = view.title;
    table.hidden = !view.cues.length;
    empty.hidden = Boolean(view.cues.length);
    const rows = document.createDocumentFragment();
    view.cues.forEach((cue, i) => {
      const row = element('tr');
      const id = element('td', cue.qid);
      const cell = element('td');
      const item = element('button', cue.name || 'Untitled cue', {type:'button'});
      item.setAttribute('aria-label', cue.qid + ' ' + (cue.name || 'Untitled cue'));
      if (i === selected) item.setAttribute('aria-current', 'true');
      if (cue.parent !== null) item.dataset.child = '';
      item.addEventListener('click', () => run(() => {
        commitInputs();
        render(i, true);
      }));
      cell.append(item);
      row.append(id, cell, element('td', cue.cue_type));
      rows.append(row);
    });
    body.replaceChildren(rows);
    const cue = view.cues[selected];
    for (const [node, key] of fields) {
      if (key === 'enabled') node.checked = cue?.enabled ?? false;
      else node.value = cue?.[key] ?? '';
    }
    cueText.parentElement.hidden = cue?.text == null;
    preview.hidden = true;
    updateControls();
    if (focus) {
      const current = body.querySelector('[aria-current]');
      requestAnimationFrame(() => current?.focus({preventScroll:true}));
    }
  }

  function replace(next) {
    const snapshot = JSON.parse(next.view());
    project?.free();
    project = next;
    view = snapshot;
    dirty = false;
    render(view.cues.length ? 0 : -1);
  }
  function addCue(text) {
    commitInputs();
    edit({kind:'add', text});
    dirty = true;
    render(view.cues.length - 1);
    notify('Unsaved show changes');
  }
  function showPreview() {
    commitInputs();
    render(selected);
    preview.textContent = view.cues[selected]?.text || 'Empty text cue';
    preview.hidden = false;
  }
  function discard() {
    return !dirty || host.ui.confirm('Discard the unsaved show changes?', {confirmLabel:'Discard', signal});
  }
  async function newShow() {
    if (!(await discard())) return;
    check();
    replace(Project.create());
    binding = null;
    host.desktop.updateAccountFileBinding(host.w, {owner, path:null, sha256:null});
    notify('New show');
  }
  function bind(path, sha256) {
    if (!pattern.test(sha256)) throw Error('Files did not confirm the show revision.');
    binding = {path, sha256};
    host.desktop.updateAccountFileBinding(host.w, {owner, ...binding});
  }
  async function load(path, expected) {
    check();
    const file = await ctx.files.read(path, {signal});
    check();
    if (expected && expected !== file.sha256) throw Error('The show changed in Files. Reopen its current revision.');
    if (!pattern.test(file.sha256)) throw Error('Files did not confirm the show revision.');
    if (file.data.byteLength > limit) throw Error('This show exceeds the 2 MiB project limit.');
    replace(Project.open(utf8.decode(file.data)));
    bind(path, file.sha256);
    const label = path.split('/').at(-1);
    notify(view.editable ? 'Opened ' + label : 'Opened ' + label + ' · Read-only format ' + view.version);
  }
  async function open() {
    check();
    if (!(await discard())) return;
    const picked = await host.storage.pickWorkspaceFile({extensions:[extension], signal});
    if (picked) await load(workspacePath(picked));
  }
  async function save(copy) {
    commitInputs();
    if (!view.editable) return;
    let path = binding?.path;
    if (copy || !path) {
      const folder = await host.storage.pickWorkspaceFile({foldersOnly:true, signal});
      if (!folder) return;
      let filename = await host.ui.prompt('File name', {
        title:'Save CuePool show', value:'Show.qproj', confirmLabel:'Save', signal,
      });
      if (filename == null) return;
      filename = filename.trim();
      if (!filename || /[/\\\x00-\x1f]/.test(filename)) throw Error('Enter one show file name.');
      if (!filename.toLowerCase().endsWith(extension)) filename += extension;
      path = workspacePath((folder === '/' ? '' : folder + '/') + filename);
    }
    check();
    const data = new Blob([project.document()], {type:'application/json'});
    const receipt = await ctx.files.write(path, data, binding?.path === path ? binding.sha256 : null, {signal});
    check();
    bind(path, receipt.sha256);
    dirty = false;
    render(selected);
    notify('Saved ' + path.split('/').at(-1));
  }

  const ready = (async () => {
    engine ??= init().catch(error => { engine = undefined; throw error; });
    await engine;
    check();
    ctx = await host.storage.workspaceFileContext();
    check();
    if (ctx.owner !== owner) throw Error('This editor belongs to another Files workspace.');
    unregister = ctx.registerFileWriter?.(async () => {
      if (pending) await pending;
      if (dirty) throw Error('Save your CuePool show before transferring Files.');
      paused = true;
      app.inert = true;
      updateControls();
      return () => { paused = false; app.inert = false; updateControls(); };
    });
    const file = host.w.launchContext;
    if (file) {
      if (file.storage !== 'account' || file.owner !== owner) throw Error('Open a show from your Files.');
      await load(workspacePath(file.path), file.restore ? null : file.sha256);
    } else {
      replace(Project.create());
      notify('CuePool is ready');
    }
    readyToEdit = true;
    updateControls();
  })();
  ready.catch(error => notify(error.message || String(error)));
  return {
    element:app, ready, focus:() => title.focus(),
    inspect:() => ({path:binding?.path ?? null, cues:view?.cues.length ?? 0, dirty}),
    async requestClose() {
      if (pending) await pending.catch(() => {});
      return discard();
    },
    dispose() {
      abort.abort();
      unregister?.();
      project?.free();
    },
  };
}
