// Cooperative same-origin writers serialize the compare-and-write operation.
export async function saveProjectAtomically(storage, locks, key, expected, data) {
  if (!locks || typeof locks.request !== 'function') {
    throw new Error('Safe browser saving is unavailable. Download or export JSON to keep your edits.');
  }
  return locks.request(key, {mode: 'exclusive'}, () => {
    if (storage.getItem(key) !== expected) {
      throw new Error('Another tab saved this project. Download your edits before reloading.');
    }
    storage.setItem(key, data);
    return data;
  });
}
