# Typed compound select v1

These are guest inputs for a copy-only buffered int and bool profile.
The nine successful programs must each return integer 42. Thirteen invalid
programs must each fail before emission. cases.json records the expected
JS diagnostic fragments. Other backends may use their own diagnostic
identifiers for the equivalent semantic rejection.

From the JS checkout, pass the absolute path of run-js.mjs to Node 22
or later. The runner reads this directory, invokes the actual local CLI
with --live-select-v1 and loads each emitted module in a fresh process.
A rejected input must leave no artifact. A crash, timeout, unexpected
diagnostic, failed import or wrong guest result fails the run.

The ANY and partial quorum examples require deterministic source-order
choice within a group. Each checks that the remaining channel retains
its value. The examples exercise both Boolean values
across the ALL and full quorum cases. Changing source order must not
change payload types. No guest result here certifies distributed arms,
concurrent cross-thread edits or noncopyable values.

Live-enable and snapshot-clear check that projected groups retain the winning types and code through edits. Disabled-only snapshots and unsafe reads from ANY are rejected.

Batch-membership requires one published version, skips a transient ready arm
and decodes a false Boolean from ordinal 1 at rank 0. The negative cases
reject access after a guard ends and edits targeting a second plan.
