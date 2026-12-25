// Pure project path helpers for renaming, moving and deleting files in
// /play/create. Paths are canonical project-relative logical names
// ("src/lib/math.atto"), never URLs. Only the `from <source>` specifier of
// import declarations and exact quoted manifest values are rewritten.

function dirOf(path) {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? [] : path.slice(0, slash).split('/');
}

/** Resolve an import specifier written in `fromPath` to a project path, or null. */
export function resolveSpec(fromPath, spec) {
  if (typeof spec !== 'string') return null;
  if (spec.startsWith('+')) return spec.length > 1 ? spec.slice(1) : null; // project root
  if (!spec.startsWith('./') && !spec.startsWith('../')) return null; // pkg, builtin, URL
  const parts = dirOf(fromPath);
  for (const part of spec.split('/')) {
    if (part === '.' || part === '') continue;
    if (part === '..') {
      if (!parts.length) return null; // escapes the project root
      parts.pop();
    } else parts.push(part);
  }
  return parts.join('/');
}

/** Shortest relative specifier from `fromPath`'s folder to `toPath`. */
export function relativeSpec(fromPath, toPath) {
  const from = dirOf(fromPath);
  const to = toPath.split('/');
  let common = 0;
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++;
  const up = from.length - common;
  const rest = to.slice(common).join('/');
  return up === 0 ? './' + rest : '../'.repeat(up) + rest;
}

// `import ... from <source>;` declarations, including multi-line mixed lists.
// Quoted sources ('./x.atto', "+src/x.atto") and the unquoted project-root
// form (`from +src/x.atto;`) are recognized.
const IMPORT_DECL = /(^|\n)([ \t]*import\b[^;]*?\bfrom\s*)(?:(['"])([^'"\n]*)\3|(\+[A-Za-z0-9_./-]+))/g;

function specifiers(source) {
  return [...source.matchAll(IMPORT_DECL)].map(m => m[4] ?? m[5]);
}

function rewriteImports(source, oldSelf, newSelf, oldPath, newPath) {
  let changed = 0;
  const text = source.replace(IMPORT_DECL, (whole, lead, head, quote, quoted, bare) => {
    const spec = quoted ?? bare;
    const target = resolveSpec(oldSelf, spec);
    if (target === null) return whole;
    const moved = target === oldPath ? newPath : target;
    // Project-root specifiers do not depend on the importer's location.
    const next = spec.startsWith('+') ? '+' + moved : relativeSpec(newSelf, moved);
    if (next === spec) return whole;
    changed++;
    return lead + head + (quote ?? '') + next + (quote ?? '');
  });
  return {text, changed};
}

/**
 * Rename (or move) `oldPath` to `newPath` across a project snapshot of
 * [path, source] records. Returns records in the same order, the updated
 * manifest, and how many files had import specifiers rewritten.
 */
export function renameInProject(files, manifest, oldPath, newPath) {
  if (!files.some(([path]) => path === oldPath)) throw new Error(`No file named ${oldPath}.`);
  let updatedFiles = 0;
  const next = files.map(([path, source]) => {
    const self = path === oldPath ? newPath : path;
    const {text, changed} = rewriteImports(source, path, self, oldPath, newPath);
    if (changed) updatedFiles++;
    return [self, text];
  });
  const escaped = oldPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const nextManifest = manifest.replace(new RegExp(`(["'])${escaped}\\1`, 'g'), (_, q) => q + newPath + q);
  return {files: next, manifest: nextManifest, updatedFiles, manifestUpdated: nextManifest !== manifest};
}

/** Project files (other than `path`) whose imports resolve to `path`. */
export function importersOf(files, path) {
  return files.filter(([self, source]) => self !== path &&
    specifiers(source).some(spec => resolveSpec(self, spec) === path)).map(([self]) => self);
}
