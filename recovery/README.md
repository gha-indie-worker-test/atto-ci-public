# Recovery registry and checkpoint procedure

`registry.json` inventories preserved commit refs and archived files. `qualification-20261212.json` records fresh standalone reference-model execution and is separate from production evidence.

## Checkpoint before ending a development session

1. Inspect worktree changes, untracked source, stashes, and detached commits. Review intended additions for secrets, generated credentials, and unrelated data; never publish those.
2. Preserve unfinished intended changes on a dedicated non-production branch in the authorized source repository. Do not force-update existing refs or move private source between organizations without authorization.
3. Verify the remote commit and relevant blob hashes; record original repository, original commit (if available), branch, changed paths, and dependencies. If writing is denied, record the blocker rather than bypassing access controls.
4. Separate historical receipts, fresh standalone tests, implementation qualification, and CI status. Keep failures and missing dependencies explicit. Never convert skipped or unavailable checks into passes.
5. Reconcile with the current target branch in a separate integration PR, preserving semantics and upstream changes. Require meaningful tests at the exact candidate head, including negative controls where appropriate. Archive branches are not merge candidates merely because they were preserved.
6. Record remaining work and next action, and verify that the checkpoint is remotely retrievable.

## Integration queue

- First qualify the remaining archived models and identify canonical counterparts already on main.
- Reconcile the six original AttoLang candidate commits individually with current main; compare behavioral deltas rather than merging historical branch histories blindly.
- Add shared conformance fixtures before backend-specific parity claims.
- Keep any inaccessible historical artifacts in the unresolved inventory until recovered or explicitly dispositioned.
