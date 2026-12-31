import { createWorkerTask } from '../src/worker-task.js';
import { encodeProjectPackageV1, encodeProjectV1, MAX_PROJECT_FILES, projectDiagnosticOffset } from '../src/compiler.js';
import { renderHighlighted, tokenizeToml } from '../src/syntax-highlight.js';
import { checkNewPath, checkRenamePath, MANIFEST_PATH, PROJECT_STORAGE_KEY, readProject, serializeProject } from './project-backup.js';
import { importersOf, renameInProject } from './project-paths.js';
import { projectZip } from './project-zip.js';
import { saveProjectAtomically } from './project-save.js';

// Compile the current editor snapshot in workers and save only on explicit request.
const fileGrid = document.querySelector('#project-files');
const editors = [...document.querySelectorAll('textarea[data-project-file]')];
const starterPaths = editors.map(editor => editor.dataset.projectFile);
const starterSources = editors.map(editor => editor.defaultValue);
const starterManifest = document.querySelector('#package-manifest').defaultValue;
const manifest = document.querySelector('#package-manifest');
const newPath = document.querySelector('#new-file-path');
const addFile = document.querySelector('#add-project-file');
const save = document.querySelector('#save-project');
const downloadZip = document.querySelector('#download-project');
const fileStatus = document.querySelector('#project-file-status');
const redraw = new WeakMap();
const check = document.querySelector('#check-project');
const compile = document.querySelector('#compile-project');
const run = document.querySelector('#run-project');
const status = document.querySelector('#project-status');
const exportButton = document.querySelector('#export-project');
const exportStatus = document.querySelector('#export-status');
const output = document.querySelector('#project-output');
const locations = document.querySelector('#project-diagnostics');
const profile = document.querySelector('#project-profile');
const groupedExample = document.querySelector('#load-grouped');
const transitiveExample = document.querySelector('#load-transitive');
const packageExample = document.querySelector('#load-package');
const moduleExample = document.querySelector('#load-module');
const allKindsExample = document.querySelector('#load-all-kinds');
// Module, namespace, fnc and class imports across folders in one program
// (atto-spec static-imports-v2). Package manifest profile; main() returns 42.
const allKindsFiles = [
  ['main.atto', 'use namespace demo;\nimport module Lib as L from "./lib/lib.atto";\nimport namespace math, fnc one from "./math.atto";\nimport fnc double as twice from "./math.atto";\nimport class Point from "./shapes/point.atto";\n\npub fnc main(): int {\n  let p: Point = new Point();\n  return p.x + one() + one() + L.answer() - twice(21) + math.double(0);\n}'],
  ['math.atto', 'use namespace math;\n\nfnc add(int a, int b): int { return a + b; }\npub fnc double(int x): int { return add(x, x); }\npub fnc one(): int { return 1; }'],
  ['lib/lib.atto', 'export pub module Lib;\ndefine module Lib as\n  fnc base(): int { return 21; }\n  pub fnc twice(int x): int { return x + x; }\n  pub fnc answer(): int { return twice(base()); }\nend'],
  ['shapes/point.atto', 'use namespace shapes;\n\npub define class Point as\n  pub int x: 40;\nend']
];
const allKindsManifest = '[package]\nname = "playground-demo"\nversion = "0.1.0"\n';
const transitiveSources = [
  'use namespace demo;\nimport * as math from "./math.atto";\nimport * as fee from "./fee.atto";\nimport * as bonus from "./bonus.atto";\npub fnc main(): int { return math.double(20) + fee.amount() + bonus.amount(); }',
  'use namespace math;\nimport * as tax from "./tax.atto";\nfnc twice(int x): int { return x+x; }\npub fnc double(int x): int { return twice(x) + tax.amount(); }',
  'use namespace fee;\nimport * as tax from "./tax.atto";\nimport * as discount from "./discount.atto";\npub fnc amount(): int { return tax.amount()+discount.amount(); }',
  'use namespace tax;\npub fnc amount(): int { return 1; }',
  'use namespace discount;\npub fnc amount(): int { return 0; }',
  editors[5].defaultValue
];
const packageSources = editors.map(editor => editor.defaultValue);
packageSources[0] = packageSources[0].replace('import * as bonus from "./bonus.atto";',
  "import namespace bonus from pkg 'playground-demo';");
packageSources[1] = 'use namespace math;\n\npub fnc double(int x): int {\n  return x + x;\n}';
const moduleSources = editors.map(editor => editor.defaultValue);
moduleSources[0] = 'use namespace demo;\nimport module Lib as math from "./math.atto";\n\npub fnc main(): int { return math.twice(21); }';
moduleSources[1] = 'export pub module Lib;\ndefine module Lib as\n  pub fnc twice(int x): int { return x+x; }\nend';
const moduleManifest = '[package]\nname = "playground-demo"\nversion = "0.1.0"\n';
const groupedImports = {
  direct: [
    ['main.atto', 'import fnc (twice as double, bonus) from "./math.atto";\n\npub fnc main(): int { return double(20) + bonus(); }'],
    ['math.atto', 'use namespace math;\n\npub fnc twice(int n): int { return n + n; }\npub fnc bonus(): int { return 2; }'],
  ],
  package: [
    ['main.atto', 'import class (Point as P), fnc (twice as double, bonus) from "./math.atto";\n\npub fnc main(): int { let point = new P(); return double(point.x) + bonus(); }'],
    ['math.atto', 'use namespace math;\n\npub define class Point as pub int x: 20; end\npub fnc twice(int n): int { return n + n; }\npub fnc bonus(): int { return 2; }'],
  ],
};
const task = createWorkerTask();
const compilerURL = new URL('../src/compiler-worker.js', import.meta.url);
const runnerURL = new URL('../src/runner-worker.js', import.meta.url);
const profiles = {
  direct: 'project-v1',
  transitive: 'project-transitive-v1',
  package: 'project-package-v1'
};
const supported = new Set();
let busy = false, generation = 0;
let groupedProfile = null;
let savedProject = null;
function controls() {
  const fenced = task.isFenced();
  check.disabled = busy || fenced;
  profile.disabled = busy || fenced || !supported.size;
  for (const option of profile.options) option.disabled = !supported.has(option.value);
  groupedExample.disabled = busy || fenced || groupedProfile === null;
  transitiveExample.disabled = busy || fenced || !supported.has('transitive');
  packageExample.disabled = busy || fenced || !supported.has('package');
  moduleExample.disabled = packageExample.disabled;
  allKindsExample.disabled = busy || fenced || !supported.has('all-kinds');
  compile.disabled = busy || fenced || !supported.has(profile.value);
  run.disabled = compile.disabled;
  addFile.disabled = newPath.disabled = editors.length >= MAX_PROJECT_FILES;
}
function message(state, title, detail = '') {
  status.dataset.state = state;
  status.textContent = title;
  output.textContent = detail;
  locations.replaceChildren();
}
function snapshot() {
  return editors.map(e => [e.dataset.projectFile, e.value]);
}
function same(files) {
  return files.length === editors.length && files.every(([name, value],i) =>
    editors[i].dataset.projectFile === name && editors[i].value === value);
}
function diagnostic(result) {
  return result?.diagnostics?.map(d => String(d.message)).join('\n') || 'Unknown compiler error';
}
function showLocations(result, files, token) {
  for (const d of result?.diagnostics ?? []) {
    const i = d.fileIndex;
    if (!Number.isInteger(i) || i < 0 || i >= files.length ||
        !Number.isInteger(d.line) || d.line < 1 ||
        !Number.isInteger(d.column) || d.column < 1) continue;
    const [path, source] = files[i];
    const offset = projectDiagnosticOffset(source, d.line, d.column);
    if (offset === null) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = path + ':' + d.line + ':' + d.column;
    button.addEventListener('click', () => {
      if (token !== generation || !same(files)) return;
      editors[i].focus();
      editors[i].setSelectionRange(offset, offset);
    });
    locations.append(button);
  }
}
async function act(kind) {
  const selectedProfile = profile.value;
  if (busy || task.isFenced() || (kind !== 'check' && !supported.has(selectedProfile))) return;
  const token = ++generation;
  busy = true;
  controls();
  const current = () => token === generation;
  let files;
  try {
    if (kind === 'check') {
      supported.clear();
      groupedProfile = null;
      message('checking', 'Checking verified compiler capability…');
      const result = await task.request(compilerURL, {
        kind: 'project-capability-v1', groupedImports, manifest: moduleManifest,
      }, 10000, 'Compiler check');
      if (!current()) return;
      if (!result?.ok) throw new Error(diagnostic(result));
      if (result.supportsProjectV1 === true) supported.add('direct');
      if (result.supportsProjectTransitiveV1 === true) supported.add('transitive');
      if (result.supportsProjectPackageV1 === true) {
        supported.add('package');
        // Probe, do not assume: older package compilers reject typed class
        // and mixed selections. Enable the example only if it really links.
        const probe = await task.request(compilerURL, {kind: profiles.package, files: allKindsFiles,
          entry: 0, manifest: allKindsManifest}, 10000, 'Import kinds check');
        if (!current()) return;
        if (probe?.ok === true) supported.add('all-kinds');
      }
      if (supported.has(result.groupedProfile)) groupedProfile = result.groupedProfile;
      if (!supported.has(selectedProfile)) profile.value = supported.values().next().value ?? 'direct';
      if (supported.size) {
        message('ready', supported.has('package') ? 'Project compiler ready.' :
          'Project compiler ready for file imports. Manifest editing and export are available. Package compilation requires a newer compiler.');
      } else {
        message('unsupported', 'Pinned compiler has no project-file-map ABI. Syntax preview only.');
      }
      return;
    }
    files = snapshot();
    const request = {kind: profiles[selectedProfile], files, entry: 0};
    if (selectedProfile === 'package') {
      request.manifest = manifest.value;
      encodeProjectPackageV1(files, 0, request.manifest);
    } else {
      encodeProjectV1(files, 0);
    }
    message('compiling', 'Compiling project…');
    const compiled = await task.request(compilerURL, request, 10000, 'Project compilation');
    if (!current() || !same(files)) return;
    if (!compiled?.ok) {
      message('error','Project compilation rejected.',diagnostic(compiled));
      showLocations(compiled, files, token);
      return;
    }
    if (!(compiled.wasm instanceof Uint8Array) || !WebAssembly.validate(compiled.wasm))
      throw new Error('Invalid compiled artifact');
    if (kind === 'compile') {
      message('compiled','Project compiled.',String(compiled.wasm.byteLength)+' bytes of Wasm');
      return;
    }
    message('running','Executing project…');
    const result = await task.request(runnerURL,{wasm:compiled.wasm},3000,'Project execution');
    if (!current() || !same(files)) return;
    if (!result?.ok) {
      message('error','Project execution rejected.',String(result?.message ?? 'Unknown execution error'));
      return;
    }
    const printed = String(result.stdout ?? '') + (result.truncated ? '\n[output truncated]\n' : '');
    message('success','Project executed.',printed+'main() → '+String(result.value));
  } catch (error) {
    if (current()) message('error','Project operation failed.',String(error?.message ?? error));
  } finally {
    if (current()) {
      if (files && !same(files)) message('changed','Project changed; build again.');
      busy = false;
      controls();
    }
  }
}
function invalidateProject() {
  ++generation;
  task.cancel();
  busy = false;
  message('changed','Project changed; build again.');
  controls();
}
function installHighlight(editor, tokenize) {
  const wrap = document.createElement('div');
  wrap.className = 'project-editor';
  const layer = document.createElement('pre');
  layer.className = 'project-syntax';
  layer.setAttribute('aria-hidden', 'true');
  editor.wrap = 'off';
  const syncScroll = () => {
    layer.scrollTop = editor.scrollTop;
    layer.scrollLeft = editor.scrollLeft;
  };
  const render = () => {
    if (editor.value.length > 65536) layer.textContent = editor.value;
    else renderHighlighted(editor.value, layer, tokenize);
    syncScroll();
  };
  editor.before(wrap);
  wrap.append(layer, editor);
  redraw.set(editor, render);
  editor.addEventListener('scroll', syncScroll);
  editor.addEventListener('input', () => {
    render();
    invalidateProject();
  });
  render();
}
function setSource(editor, source) {
  editor.value = source;
  redraw.get(editor)();
}
function appendFile(path, source = '') {
  const panel = document.createElement('article');
  panel.className = 'panel';
  const label = document.createElement('label');
  const editor = document.createElement('textarea');
  editor.id = 'file-' + editors.length;
  editor.dataset.projectFile = path;
  editor.spellcheck = false;
  editor.autocomplete = 'off';
  editor.autocapitalize = 'off';
  editor.rows = 12;
  editor.value = source;
  label.htmlFor = editor.id;
  label.textContent = path;
  panel.append(label, editor);
  fileGrid.append(panel);
  installHighlight(editor);
  editors.push(editor);
  decorateFile(editor);
  renumber();
  return editor;
}
// Each source panel carries an editable path with Rename and Delete. Element
// ids stay file-<index> in current order so diagnostics address the right
// editor; the entry (index 0) can be renamed or moved but never deleted.
function panelOf(editor) { return editor.closest('article'); }
function labelOf(editor) { return panelOf(editor).querySelector('label'); }
function decorateFile(editor) {
  const row = document.createElement('div');
  row.className = 'file-actions';
  const input = document.createElement('input');
  Object.assign(input, {type: 'text', className: 'file-path', value: editor.dataset.projectFile,
    maxLength: 256, spellcheck: false, autocomplete: 'off', autocapitalize: 'off'});
  const rename = document.createElement('button');
  Object.assign(rename, {type: 'button', className: 'rename-file', textContent: 'Rename'});
  const remove = document.createElement('button');
  Object.assign(remove, {type: 'button', className: 'delete-file', textContent: 'Delete'});
  row.append(input, rename, remove);
  labelOf(editor).after(row);
  const apply = () => renameFile(editor, input.value.trim());
  rename.addEventListener('click', apply);
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); apply(); }
    if (event.key === 'Escape') input.value = editor.dataset.projectFile;
  });
  remove.addEventListener('click', () => deleteFile(editor));
}
function renumber() {
  editors.forEach((editor, index) => {
    editor.id = 'file-' + index;
    const label = labelOf(editor);
    label.htmlFor = editor.id;
    label.textContent = editor.dataset.projectFile;
    const panel = panelOf(editor);
    const input = panel.querySelector('.file-path');
    if (input) {
      input.value = editor.dataset.projectFile;
      input.setAttribute('aria-label', 'Path of ' + editor.dataset.projectFile);
    }
    const remove = panel.querySelector('.delete-file');
    if (remove) {
      remove.disabled = index === 0;
      remove.title = index === 0 ? 'The entry file cannot be deleted' : '';
    }
  });
}
function renameFile(editor, path) {
  const previous = editor.dataset.projectFile;
  if (path === previous) return;
  try {
    checkRenamePath(path, editors.map(e => e.dataset.projectFile), previous);
    const result = renameInProject(snapshot(), manifest.value, previous, path);
    result.files.forEach(([next, source], index) => {
      editors[index].dataset.projectFile = next;
      if (editors[index].value !== source) setSource(editors[index], source);
    });
    if (result.manifestUpdated) setSource(manifest, result.manifest);
    renumber();
    invalidateProject();
    const notes = [];
    if (result.updatedFiles) notes.push(`updated imports in ${result.updatedFiles} file${result.updatedFiles === 1 ? '' : 's'}`);
    if (result.manifestUpdated) notes.push('updated .atto.pkg.toml');
    fileStatus.textContent = `Renamed ${previous} to ${path}` + (notes.length ? `; ${notes.join(' and ')}.` : '.');
  } catch (error) {
    panelOf(editor).querySelector('.file-path').value = previous;
    fileStatus.textContent = error.message;
  }
}
function deleteFile(editor) {
  const index = editors.indexOf(editor);
  if (index <= 0) return;
  const path = editor.dataset.projectFile;
  const users = importersOf(snapshot(), path);
  const warning = users.length ? `\n\nStill imported by: ${users.join(', ')}.` : '';
  if (!window.confirm(`Delete ${path}?${warning}`)) return;
  panelOf(editor).remove();
  editors.splice(index, 1);
  renumber();
  invalidateProject();
  fileStatus.textContent = `Deleted ${path}. ${editors.length} of ${MAX_PROJECT_FILES} source files.` +
    (users.length ? ` Update the imports in ${users.join(', ')}.` : '');
}
// Replace every source panel (restore and examples); keep the manifest
// unless one is supplied.
function replaceProject(files, manifestText) {
  for (const editor of editors) panelOf(editor).remove();
  editors.length = 0;
  for (const [path, source] of files) appendFile(path, source);
  if (manifestText !== undefined) setSource(manifest, manifestText);
  renumber();
}
// Examples are written against the starter layout; restore it first so a
// renamed or deleted starter file cannot misalign them.
// A file without an example source keeps its current text when it still
// exists at its starter path.
function starterFiles(sources) {
  const current = new Map(snapshot());
  return starterPaths.map((path, index) =>
    [path, sources[index] ?? current.get(path) ?? starterSources[index]]);
}
function createFile() {
  const path = newPath.value.trim();
  try {
    checkNewPath(path, editors.map(editor => editor.dataset.projectFile));
    const editor = appendFile(path);
    newPath.value = '';
    invalidateProject();
    fileStatus.textContent = `Added ${path}. ${editors.length} of ${MAX_PROJECT_FILES} source files.`;
    editor.focus();
  } catch (error) {
    fileStatus.textContent = error.message;
  }
}

for (const editor of editors) { installHighlight(editor); decorateFile(editor); }
renumber();
installHighlight(manifest, tokenizeToml);
try {
  savedProject = localStorage.getItem(PROJECT_STORAGE_KEY);
  if (savedProject !== null) {
    const stored = readProject(savedProject, starterPaths);
    replaceProject(stored.files, stored.manifest);
    fileStatus.textContent = 'Restored your saved project.';
  }
} catch (error) {
  fileStatus.textContent = 'Could not restore the project. ' + error.message;
}
addFile.addEventListener('click', createFile);
newPath.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.isComposing && !addFile.disabled) {
    event.preventDefault();
    createFile();
  }
});
save.addEventListener('click', async () => {
  if (save.disabled) return;
  save.disabled = true;
  try {
    const data = serializeProject(snapshot(), manifest.value);
    savedProject = await saveProjectAtomically(localStorage, navigator.locks,
      PROJECT_STORAGE_KEY, savedProject, data);
    fileStatus.textContent = 'Saved in this browser.';
  } catch (error) {
    fileStatus.textContent = 'Could not save the project. ' + error.message;
  } finally {
    save.disabled = false;
  }
});
function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}
downloadZip.addEventListener('click', () => {
  try {
    const files = snapshot();
    serializeProject(files, manifest.value);
    download(projectZip([...files, [MANIFEST_PATH, manifest.value]]), 'atto-project.zip');
    fileStatus.textContent = 'Project ZIP download requested.';
  } catch (error) {
    fileStatus.textContent = 'Could not download the project. ' + error.message;
  }
});
profile.addEventListener('change', invalidateProject);
groupedExample.addEventListener('click', () => {
  if (groupedExample.disabled) return;
  const replaceManifest = groupedProfile === 'package';
  const changes = replaceManifest ? 'main.atto, math.atto, and the manifest' : 'main.atto and math.atto';
  if (!window.confirm(`Replace ${changes} with the grouped imports example?`)) return;
  profile.value = groupedProfile;
  replaceProject(starterFiles(groupedImports[groupedProfile].map(([, source]) => source)));
  if (replaceManifest) setSource(manifest, moduleManifest);
  invalidateProject();
});
transitiveExample.addEventListener('click', () => {
  if (transitiveExample.disabled || !window.confirm('Replace the starter files with the transitive example?')) return;
  profile.value = 'transitive';
  replaceProject(starterFiles(transitiveSources));
  invalidateProject();
});
packageExample.addEventListener('click', () => {
  if (packageExample.disabled || !window.confirm('Replace the starter files and manifest with the package example?')) return;
  profile.value = 'package';
  replaceProject(starterFiles(packageSources), starterManifest);
  invalidateProject();
});
moduleExample.addEventListener('click', () => {
  if (moduleExample.disabled || !window.confirm('Replace the starter files and manifest with the module example?')) return;
  profile.value = 'package';
  replaceProject(starterFiles(moduleSources), moduleManifest);
  invalidateProject();
});
allKindsExample.addEventListener('click', () => {
  if (allKindsExample.disabled || !window.confirm('Replace the project and manifest with the all import kinds example?')) return;
  profile.value = 'package';
  replaceProject(allKindsFiles, allKindsManifest);
  invalidateProject();
  fileStatus.textContent = 'Loaded module, namespace, fnc and class imports across three folders.';
});
// Export does not require a compiler, and is separate from compilation state.
exportButton.addEventListener('click', () => {
  try {
    const json = serializeProject(snapshot(), manifest.value);
    download(new Blob([json], {type:'application/json'}), 'demo.atto-project.json');
    exportStatus.textContent = 'Project export requested. No source was sent to a server.';
  } catch (error) {
    exportStatus.textContent = 'Export rejected: ' + String(error?.message ?? error);
  }
});
save.disabled = downloadZip.disabled = false;
exportButton.disabled = false;
check.addEventListener('click', () => act('check'));
compile.addEventListener('click', () => act('compile'));
run.addEventListener('click', () => act('run'));
controls();
