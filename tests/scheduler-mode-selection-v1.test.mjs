// Proposed source-free scheduler selection oracle for atto-cli#45.
// This is NOT production CLI, scheduler execution, or backend parity evidence.
import test from "node:test";
import assert from "node:assert/strict";
const MODES = Object.freeze({"0":"auto","1":"fifo","2":"round-robin","3":"work-stealing","11":"deterministic"});
function selectMode(argv, supported) {
  // Reference only: consume scheduler selection from an already-tokenized run/test invocation.
  // All other arguments remain untouched; no environment lookup or execution.
  let requested = "auto", seen = false, boundary = false;
  const remaining = [];
  for (const arg of argv) {
    if (boundary) { remaining.push(arg); continue; }
    if (arg === "--") { boundary = true; remaining.push(arg); continue; }
    if (arg === "--scheduler-mode") return {error:"E_SCHEDULER_MODE_INVALID"};
    if (!arg.startsWith("--scheduler-mode=")) { remaining.push(arg); continue; }
    if (seen) return {error:"E_SCHEDULER_MODE_DUPLICATE"};
    seen = true;
    const value = arg.slice("--scheduler-mode=".length);
    if (Object.hasOwn(MODES,value)) requested = MODES[value];
    else if (Object.values(MODES).includes(value)) requested = value;
    else return {error:"E_SCHEDULER_MODE_INVALID"};
  }
  if (!supported.includes(requested)) return {error:"E_SCHEDULER_MODE_UNSUPPORTED"};
  return {requested,remaining};
}
const cases = [
  [
    "default",
    [
      "run",
      "main.atto"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "requested": "auto",
      "remaining": [
        "run",
        "main.atto"
      ]
    }
  ],
  [
    "prefix-number",
    [
      "--scheduler-mode=3",
      "run",
      "main.atto"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "requested": "work-stealing",
      "remaining": [
        "run",
        "main.atto"
      ]
    }
  ],
  [
    "suffix-name",
    [
      "run",
      "main.atto",
      "--scheduler-mode=work-stealing"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "requested": "work-stealing",
      "remaining": [
        "run",
        "main.atto"
      ]
    }
  ],
  [
    "guest-boundary",
    [
      "run",
      "main.atto",
      "--",
      "--scheduler-mode=3"
    ],
    [
      "auto",
      "fifo"
    ],
    {
      "requested": "auto",
      "remaining": [
        "run",
        "main.atto",
        "--",
        "--scheduler-mode=3"
      ]
    }
  ],
  [
    "mixed-boundary",
    [
      "run",
      "--scheduler-mode=1",
      "main.atto",
      "--",
      "--scheduler-mode=3"
    ],
    [
      "auto",
      "fifo"
    ],
    {
      "requested": "fifo",
      "remaining": [
        "run",
        "main.atto",
        "--",
        "--scheduler-mode=3"
      ]
    }
  ],
  [
    "preserve-unrelated",
    [
      "run",
      "--backend=llvm",
      "--scheduler-mode=2",
      "main.atto"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "requested": "round-robin",
      "remaining": [
        "run",
        "--backend=llvm",
        "main.atto"
      ]
    }
  ],
  [
    "numeric-auto",
    [
      "test",
      "--scheduler-mode=0"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "requested": "auto",
      "remaining": [
        "test"
      ]
    }
  ],
  [
    "named-fifo",
    [
      "test",
      "--scheduler-mode=fifo"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "requested": "fifo",
      "remaining": [
        "test"
      ]
    }
  ],
  [
    "numeric-deterministic",
    [
      "test",
      "--scheduler-mode=11"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "requested": "deterministic",
      "remaining": [
        "test"
      ]
    }
  ],
  [
    "named-deterministic",
    [
      "test",
      "--scheduler-mode=deterministic"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "requested": "deterministic",
      "remaining": [
        "test"
      ]
    }
  ],
  [
    "unsupported-name",
    [
      "run",
      "--scheduler-mode=work-stealing"
    ],
    [
      "auto",
      "fifo"
    ],
    {
      "error": "E_SCHEDULER_MODE_UNSUPPORTED"
    }
  ],
  [
    "unsupported-id",
    [
      "run",
      "--scheduler-mode=3"
    ],
    [
      "auto",
      "fifo"
    ],
    {
      "error": "E_SCHEDULER_MODE_UNSUPPORTED"
    }
  ],
  [
    "unsupported-default",
    [
      "run"
    ],
    [],
    {
      "error": "E_SCHEDULER_MODE_UNSUPPORTED"
    }
  ],
  [
    "duplicate-same",
    [
      "--scheduler-mode=3",
      "run",
      "--scheduler-mode=work-stealing"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_DUPLICATE"
    }
  ],
  [
    "duplicate-conflict",
    [
      "--scheduler-mode=1",
      "run",
      "--scheduler-mode=2"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_DUPLICATE"
    }
  ],
  [
    "invalid-0",
    [
      "run",
      "--scheduler-mode="
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "invalid-1",
    [
      "run",
      "--scheduler-mode=03"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "invalid-2",
    [
      "run",
      "--scheduler-mode=+3"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "invalid-3",
    [
      "run",
      "--scheduler-mode=-1"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "invalid-4",
    [
      "run",
      "--scheduler-mode=3.0"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "invalid-5",
    [
      "run",
      "--scheduler-mode=3e0"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "invalid-6",
    [
      "run",
      "--scheduler-mode= 3"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "invalid-7",
    [
      "run",
      "--scheduler-mode=3 "
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "invalid-8",
    [
      "run",
      "--scheduler-mode=WORK-STEALING"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "invalid-9",
    [
      "run",
      "--scheduler-mode=4"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "invalid-10",
    [
      "run",
      "--scheduler-mode=999"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "invalid-11",
    [
      "run",
      "--scheduler-mode=__proto__"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "invalid-12",
    [
      "run",
      "--scheduler-mode=constructor"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "invalid-13",
    [
      "run",
      "--scheduler-mode=work_stealing"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "invalid-14",
    [
      "run",
      "--scheduler-mode=3\n"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "bare",
    [
      "run",
      "--scheduler-mode"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ],
  [
    "separate-value",
    [
      "run",
      "--scheduler-mode",
      "3"
    ],
    [
      "auto",
      "fifo",
      "round-robin",
      "work-stealing",
      "deterministic"
    ],
    {
      "error": "E_SCHEDULER_MODE_INVALID"
    }
  ]
];
for (const [name, argv, supported, expected] of cases) {
  test(name, () => {
    const before = [...argv];
    assert.deepEqual(selectMode(argv, supported), expected);
    assert.deepEqual(argv, before);
  });
}
