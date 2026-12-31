"""Run the pinned atto-source.js host copy fixture, never a saved receipt."""
import json
from pathlib import Path
import subprocess
import sys
from test_detached_copy import detached


def check(path):
    run = subprocess.run(
        ["node", str(Path(__file__).with_name("observe_worker.mjs")), path],
        check=True, capture_output=True, timeout=30, text=True,
    )
    data = json.loads(run.stdout)
    if set(data) != {"sender", "a", "b", "siblingAlias", "senderAlias", "split"}:
        raise ValueError("incomplete observation set")
    graphs = {key: [(identity, tag.encode(), tuple(edges))
                    for identity, tag, edges in rows] for key, rows in data.items()}
    source = graphs["sender"]
    if len(source) != 5 or not detached(source, graphs["a"], graphs["b"]):
        raise ValueError("invalid detached fanout")
    # Repair just the backing identity. This must turn each negative into
    # a valid copy, so a malformed observation cannot count as rejection.
    for name, donor in (("siblingAlias", "a"), ("senderAlias", "sender")):
        repaired = graphs[name].copy()
        if len(repaired) != 5 or repaired[3] != graphs[donor][3]:
            raise ValueError("missing donor buffer: " + name)
        repaired[3] = graphs["b"][3]
        if not detached(source, graphs["a"], repaired):
            raise ValueError("invalid backing control: " + name)
    split = graphs["split"]
    expected = [(source[0][1], (1, 5, 0))]
    for offset in (0, 4):
        expected.extend((tag, tuple(i + offset for i in edges))
                        for _, tag, edges in source[1:])
    if [(tag, edges) for _, tag, edges in split] != expected or len({r[0] for r in split}) != 9:
        raise ValueError("invalid split control")
    for control in ("siblingAlias", "senderAlias", "split"):
        if detached(source, graphs["a"], graphs[control]):
            raise ValueError("undetected fault: " + control)
    print("Worker host copy passed: two copies, three rejected controls")


if __name__ == "__main__":
    check(sys.argv[1])
