# Placement cases for tracker #2

**ISO-002 (placement).** Trusted SHARED and ISOLATED actors may run directly under OresVM with zero TenantVMs. An untrusted actor may execute only inside exactly one live, authorized TenantVM incarnation. Every tenant-hosted actor is bound to exactly one such incarnation during execution. Neither dispatch mode establishes trust or tenant membership.

Run on both single and multi guest profiles with AOT guests. Start direct SHARED and ISOLATED controls before provisioning any tenants. Count tenant creation and active bindings, instrument guest entry and broker decisions. Use two tenants with matching generation numbers and distinct authority. Create parent and siblings in one tenant with equal numeric offsets and distinct sentinels. Check sentinel integrity and progress after each refusal. Use controlled barriers for pin release, stale delivery and migration. A timeout or crash never establishes denial.

Record backend, commit and profiles.single and profiles.multi keyed by case ID. Each row has status EXECUTED, observed outcome and trace artifact reference. Preserve FAILED, UNSUPPORTED and NOT_EXECUTED gaps. Retain commands, guest identity, host counters and event ordering for independent review. This fixture supplies expected outcomes only.
