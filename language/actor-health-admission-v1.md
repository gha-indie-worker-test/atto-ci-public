# Actor health and ordinary admission v1

Candidate normative extension to [actor job envelopes](actor-job-envelope-v1.md).
The requirements apply per incarnation. Internal names do not prescribe source syntax.

## Authority and transitions

The runtime owns lifecycle, health, gate and incarnation outside guest memory.
Snapshots confer no authority. An actor begins Created with Unknown health and
closed admission. The allowed lifecycle edges are exhaustive for this profile.

| From | To |
| --- | --- |
| Created | Initializing, Terminating |
| Initializing | Running, Faulted, Terminating |
| Running | Draining, Faulted, Terminating |
| Draining | Faulted, Terminating |
| Faulted | Quarantined |
| Quarantined | Terminating |
| Terminating | Terminated |
| Terminated | none |

Only Running can admit ordinary work. Successful initialization establishes
Healthy. Healthy allows normal admission. Degraded requires an explicit
restricted allow policy, default deny. Unknown and Unhealthy deny. A trusted
health check may change health while Running. An authenticated panic atomically
sets Faulted, Unhealthy and closed, irrevocable for that incarnation. A panic
during termination preserves closure and terminal progress. Handled errors
alone do not imply panic. Replacement starts with a fresh non-reused identity.
Remote suspicion is not authority to declare a new live owner.

## Admission and failure ordering

Every ordinary ingress, including Proxy delivery, groups, pipelines, timers and
async callbacks initiating new work, must check the target binding, permission,
lifecycle, health, capacity and budget at commit. Commit and closure are
linearizable. Preparation and a producer credit are not admission. If closure
wins, return a typed denial, mint no receipt, preserve sender ownership and
release provisional credits exactly once. If admission wins, retain a settlement
obligation even after failure. A lost remote acknowledgement can be indeterminate.
An admission receipt never guarantees handler success.

Invalid or stale identity cannot close another actor. For authorized local sends,
terminal closure takes precedence over overload. A panic-fenced live record
reports unhealthy even when full. A retired record may report terminated.
An authenticated panic closes DATA before attempting bounded trusted CONTROL.
Failure to notify, missing supervisors and CONTROL acknowledgement cannot reopen
DATA. Preserve bounded failure evidence independently of guest allocation.
Guest code cannot create CONTROL authority or catch its own panic.

## Containment and settlement

Quarantine revokes new guest execution permits. Already running code must reach
a safe stop or the protection domain must be destroyed. No new guest handler
starts in quarantine. Earlier admissions require completion, cancellation,
failure or explicit durable recovery. Cleanup may run on trusted paths.
Late callbacks may settle only their own outstanding loan once. They cannot
execute against a replacement. Never reclaim storage while any execution or
borrow can access it. A replacement can overlap old cleanup only with independent
storage and fenced authority. Supervisor replacement alone does not restart
children under preserve policy. Strictly isolated actors share no guest backing
storage, including immutable data.

## Acceptance

Race preparation and commit against panic. Exercise saturated DATA, unavailable
CONTROL, duplicate and stale notices, peer progress, old I/O completion after
replacement and conservation of credits. Distinguish abstract schedules,
host runtime tests and compiled guest evidence. This document certifies none
of those tiers by itself.
