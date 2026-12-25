---
layout: whitepaper
title: "Mobile and Desktop Applications"
permalink: /whitepapers/15-mobile-desktop.html
description: "Application logic should be portable even when user interfaces and lifecycles are platform-specific."
---

# Mobile and Desktop Applications

**Technical Papers · Paper 15 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Application logic should be portable even when user interfaces and lifecycles are platform-specific.

## The AttoLang direction

Keep actor-owned domain state separate from native UI adapters; model lifecycle cancellation, permissions, background limits and persistence explicitly.

<figure class="wp-figure">
  <img src="/whitepapers/assets/15-mobile-desktop.svg" alt="Portable application core and native host adapters: Portable actor application; Platform-specific adapter; OS UI and device services. Respect platform lifecycle; Test real target packaging." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/15-mobile-desktop.svg" aria-label="Open full-size SVG diagram for paper 15">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

A desktop or mobile application uses a portable actor to maintain document state. The platform adapter receives user input, presents UI state and coordinates storage under the operating system's lifecycle rules. Rendering, file permissions, background execution and signing remain target concerns. The language should not imply that a shared application core makes every native integration portable.

## Application layers

Portable domain logic and platform UI integration have different dependencies.

- **Design obligation:** Keep domain actors behind explicit command and snapshot interfaces.
- **Failure mode:** Embedding OS-specific handles in portable state prevents migration.
- **Proposed evaluation:** Run the same domain fixtures with two target adapters.


## UI thread

Native UI toolkits often impose thread-affinity constraints.

- **Design obligation:** Dispatch UI work through the documented host adapter and keep expensive work off UI-critical paths.
- **Failure mode:** Updating UI state from an arbitrary worker can violate toolkit rules.
- **Proposed evaluation:** Exercise concurrent updates and verify thread policy.


## Lifecycle

Mobile and desktop hosts can suspend, resume or terminate applications.

- **Design obligation:** Define save, cancellation and restore behavior at lifecycle transitions.
- **Failure mode:** A background task may continue assuming resources remain available.
- **Proposed evaluation:** Suspend and resume during an in-flight operation.


## Storage

File paths, application containers and permission systems differ across OSes.

- **Design obligation:** Use target-specific storage adapters with explicit authorization and errors.
- **Failure mode:** A desktop path assumption can fail in a mobile sandbox.
- **Proposed evaluation:** Test granted, denied and unavailable storage.


## Networking

Connectivity, background transfer and platform policy vary by target.

- **Design obligation:** Expose cancellation, timeouts and retry contracts without assuming continuous connectivity.
- **Failure mode:** A suspended application may miss a network completion.
- **Proposed evaluation:** Test offline transitions and late replies.


## Resource usage

Battery, memory and thermal constraints matter on mobile devices.

- **Design obligation:** Measure idle activity, wakeups and bounded queue behavior.
- **Failure mode:** A busy polling loop may drain power or trigger throttling.
- **Proposed evaluation:** Compare idle, active and suspended workloads.


## Native interop

Foreign UI and device APIs may retain callbacks or handles.

- **Design obligation:** Specify ownership and lifetime across FFI boundaries.
- **Failure mode:** A callback can access released application state.
- **Proposed evaluation:** Test callback teardown and application closure.


## AOT and dynamic code

Platform packaging and code-loading policies constrain execution models.

- **Design obligation:** Document supported AOT or other deployment modes per target.
- **Failure mode:** A desktop hot-loading design may not be permitted on a mobile target.
- **Proposed evaluation:** Build and run under the actual target policy.


## Accessibility

Native UI integration needs platform accessibility semantics.

- **Design obligation:** Expose labels, focus and state changes through appropriate toolkit facilities.
- **Failure mode:** A custom visual component may be unusable with assistive technology.
- **Proposed evaluation:** Test keyboard, screen-reader and relevant mobile navigation.


## Distribution

Signing, package manifests and store review are distinct from language compilation.

- **Design obligation:** Keep target build and release receipts separate from core-library tests.
- **Failure mode:** A successful compiler run may not create an installable application.
- **Proposed evaluation:** Install and launch the packaged artifact on a supported device.


## Updates

Application upgrades may change durable state and protocol versions.

- **Design obligation:** Provide compatible migrations and recovery behavior.
- **Failure mode:** Replacing a binary may leave unreadable application state.
- **Proposed evaluation:** Upgrade from historical persisted fixtures.


## Evidence

Portability claims need actual target execution and packaging results.

- **Design obligation:** Record device, OS version, ABI, toolchain and supported capabilities.
- **Failure mode:** An emulator or host unit test alone does not certify all native devices.
- **Proposed evaluation:** Publish per-target positive and negative execution receipts.

## Native application architecture without requiring a webview

A portable application core can expose typed domain commands and immutable presentation snapshots to a native host adapter. Native widgets, drawing surfaces, accessibility trees and OS lifecycle integration remain platform-specific. This architecture does not require a browser or webview, although a separately chosen web-based presentation layer is possible. The core should not depend on the representation of a window handle or device-specific callback.

| Layer | Candidate responsibility |
|---|---|
| Domain actors | Business state, validation, typed outcomes |
| Presentation model | Versioned immutable UI snapshots and user intent |
| Native adapter | UI-thread dispatch, widgets, accessibility and device services |
| Persistence adapter | Authorized storage and recoverable commit |
| Packaging | Target ABI, signing, manifests and installation |

A native UI callback can enqueue a bounded command and return promptly; the domain actor processes it independently. Results return to the UI execution context. A queue of presentation updates can use an explicitly defined coalescing policy for replaceable snapshots, but commands that represent durable user actions must not be dropped merely because a newer snapshot exists. Thread-affine toolkit objects should not be transferred to arbitrary workers as ordinary portable values.

## Worked example: editing while an application is suspended

Suppose a document editor has durable revision 8 and the user requests a save of revision 9. The adapter initiates a storage operation with a stable identity. The OS then suspends the application before its completion is observed. The domain must represent the pending outcome; it cannot assume cancellation or success just because a lifecycle notification arrived.

On resumption or restart, restore the last verified durable revision and reconcile the outstanding save using the storage contract. A late callback from an older window or adapter generation must not overwrite the new presentation state. The saved content may be newer than the last visible UI acknowledgement. An application that stores pending work solely in volatile memory cannot promise recovery after process eviction.

Native callbacks and device handles need scoped leases. Closing a window can revoke its UI authority without immediately ending a foreign callback that retains context. Release resources after the actual lifetime boundary, and prevent stale callbacks from accessing a replacement view. See [Paper 46](46-polyglot-proxy-actors.html) and [Paper 25](25-deterministic-reclamation.html).

## Target profiles and deployment

A fully AOT application can share the portable core across platforms while using different native toolchains, linkers and host bridges. Dynamic loading, hot replacement and executable memory are target-policy questions, not automatic consequences of actor semantics. Some profiles may permit replacement of a supported module; others may require an ordinary signed application update and state migration. Qualification must use the actual target policy and packaging path, not just successful native object generation.

An embedded or mobile background service may face different resource and execution limits from a desktop process. Measure wakeups, CPU time, memory and battery or thermal effects where meaningful. A bounded idle policy should avoid busy polling; background availability must not be promised when the OS can suspend or terminate execution. Network and device permissions can be revoked after initialization, so the adapter must handle denial during an operation as well as at startup.

## Proposed validation plan

Exercise the same domain fixtures against independent host adapters, then test real packaged applications. Include UI-thread violations, denied file access, offline save, suspend during commit, application termination, delayed callbacks, incompatible persisted schemas, keyboard navigation and assistive-technology exposure. Mutate a generation check, discard an accepted save on suspension or perform a UI update from an ineligible context as negative controls.

Record target OS/device, toolchain, architecture, signing/installation outcome, guest or native execution result and supported capabilities. Compare cold start, idle resource use, interaction latency and recovery without confusing emulator behavior with real device qualification. The portable architecture is a proposal, not a claim that an AttoLang native widget toolkit, mobile distribution pipeline or every AOT target is already implemented.

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Test lifecycle interruption, offline recovery, startup and device resource usage on actual devices.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 05](05-portable-aot-and-backends.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
