import { isProjectSourcePath, MAX_PROJECT_FILES } from '../src/compiler.js';
import { MAX_BACKUP_BYTES } from '../src/saved-programs.js';

export const PROJECT_STORAGE_KEY = 'atto.playground.project.v1';
export const MANIFEST_PATH = '.atto.pkg.toml';
const FORMAT = 'atto.project.v1';
const encoder = new TextEncoder();

// A rename must not collide with any other file (case-insensitively) or with
// a file/folder prefix; the file's own current path does not count.
export function checkRenamePath(path, existingPaths, currentPath) {
  checkNewPath(path, existingPaths.filter(existing => existing !== currentPath), false);
}

export function checkNewPath(path, existingPaths, adding = true) {
  if (!isProjectSourcePath(path)) {
    throw new Error('Use a project-relative .atto path such as src/helpers.atto.');
  }
  const candidate = path.toLowerCase();
  for (const previous of existingPaths) {
    const existing = previous.toLowerCase();
    if (existing === candidate || existing.startsWith(candidate + '/') || candidate.startsWith(existing + '/')) {
      throw new Error('That file path conflicts with an existing file.');
    }
  }
  if (adding && existingPaths.length >= MAX_PROJECT_FILES) {
    throw new Error(`This project can contain up to ${MAX_PROJECT_FILES} source files.`);
  }
}

export function serializeProject(files, manifest) {
  const all = [...files, [MANIFEST_PATH, manifest]];
  const length = all.reduce((total, [path, source]) => total + path.length + source.length, 0);
  if (length > MAX_BACKUP_BYTES) throw new Error('Project backup exceeds 512 KiB.');
  const json = JSON.stringify({
    format: FORMAT, entry: files[0][0], files: all.map(([path, source]) => ({path, source}))
  }, null, 2);
  if (encoder.encode(json).length > MAX_BACKUP_BYTES) throw new Error('Project backup exceeds 512 KiB.');
  return json;
}

// Files may have been renamed, moved, added or deleted since the starter
// project. The entry is the first source record and must match `entry`.
// `_starterPaths` is accepted for older callers and no longer constrains layout.
export function readProject(raw, _starterPaths) {
  if (raw.length > MAX_BACKUP_BYTES || encoder.encode(raw).length > MAX_BACKUP_BYTES) {
    throw new Error('Saved project exceeds 512 KiB.');
  }
  const project = JSON.parse(raw);
  if (project?.format !== FORMAT || typeof project.entry !== 'string' ||
      !Array.isArray(project.files) || project.files.length < 2 ||
      project.files.length > MAX_PROJECT_FILES + 1) {
    throw new Error('Saved project format is invalid.');
  }
  const paths = [];
  const files = [];
  let manifest;
  for (const file of project.files) {
    if (typeof file?.source !== 'string') throw new Error('Saved project contains an invalid file.');
    if (file.path === MANIFEST_PATH) {
      if (manifest !== undefined) throw new Error('Saved project contains duplicate manifests.');
      manifest = file.source;
    } else {
      checkNewPath(file.path, paths);
      paths.push(file.path);
      files.push([file.path, file.source]);
    }
  }
  if (manifest === undefined || paths[0] !== project.entry) {
    throw new Error('Saved project is missing its manifest or entry file.');
  }
  return {files, manifest};
}
