---
layout: whitepaper
title: "Mobile and Desktop Applications"
permalink: /whitepapers/15-mobile-desktop.html
description: "Application logic should be portable even when user interfaces and lifecycles are platform-specific."
---

# Mobile and Desktop Applications

**Technical Papers · Paper 15 · Version 0.5 · 12 December 2026**  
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

## How cross-platform apps share logic today

- **Kotlin Multiplatform** shares business logic in Kotlin across Android, iOS and desktop. Each platform keeps its native UI or uses Compose Multiplatform, which has been stable on iOS since May 2025. This is the closest precedent for an Atto core with native adapters.
- **Flutter** compiles Dart ahead of time to native code and draws its own widgets with its own renderer (Impeller). The UI is shared, and the platform look and feel is emulated.
- **React Native**'s current architecture uses JSI to call native code synchronously from JavaScript, and Fabric for native views. Logic stays in a JavaScript engine (Hermes).
- **Tauri** shares a Rust core and draws its UI in the system webview. **Electron** bundles Chromium and Node.js. Both draw their UI with web technology, which this paper does not require.
- **Lifecycle limits are strict.** On iOS an app gets a short window to finish work after it moves to the background (`beginBackgroundTask`). It is then suspended and may be terminated without notice. On Android, Doze and app standby restrict background work, `WorkManager` schedules deferrable jobs, and the system can kill the process and restore it from saved state. Pending durable work must therefore be persisted, not held in memory.
- **No downloaded code on iOS.** App Store Review Guideline 2.5.2 forbids apps from downloading or executing code that changes their features. iOS also does not let third-party apps create executable memory, so they cannot JIT. In-process actor replacement ([Paper 69](69-rapid-actor-deployment.html)) is therefore not available on iOS; updates go through the store.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Application layers | Keep domain actors behind explicit command and snapshot interfaces. | Embedding OS-specific handles in portable state prevents migration. | Run the same domain fixtures with two target adapters. |
| UI thread | Dispatch UI work through the documented host adapter and keep expensive work off UI-critical paths. | Updating UI state from an arbitrary worker can violate toolkit rules. | Exercise concurrent updates and verify thread policy. |
| Lifecycle | Define save, cancellation and restore behavior at lifecycle transitions. | A background task may continue assuming resources remain available. | Suspend and resume during an in-flight operation. |
| Storage | Use target-specific storage adapters with explicit authorization and errors. | A desktop path assumption can fail in a mobile sandbox. | Test granted, denied and unavailable storage. |
| Networking | Expose cancellation, timeouts and retry contracts without assuming continuous connectivity. | A suspended application may miss a network completion. | Test offline transitions and late replies. |
| Resource usage | Measure idle activity, wakeups and bounded queue behavior. | A busy polling loop may drain power or trigger throttling. | Compare idle, active and suspended workloads. |
| Native interop | Specify ownership and lifetime across FFI boundaries. | A callback can access released application state. | Test callback teardown and application closure. |
| AOT and dynamic code | Document supported AOT or other deployment modes per target. | A desktop hot-loading design may not be permitted on a mobile target. | Build and run under the actual target policy. |
| Accessibility | Expose labels, focus and state changes through appropriate toolkit facilities. | A custom visual component may be unusable with assistive technology. | Test keyboard, screen-reader and relevant mobile navigation. |
| Distribution | Keep target build and release receipts separate from core-library tests. | A successful compiler run may not create an installable application. | Install and launch the packaged artifact on a supported device. |
| Updates | Provide compatible migrations and recovery behavior. | Replacing a binary may leave unreadable application state. | Upgrade from historical persisted fixtures. |
| Evidence | Record device, OS version, ABI, toolchain and supported capabilities. | An emulator or host unit test alone does not certify all native devices. | Publish per-target positive and negative execution receipts. |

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

## Evidence status

Test lifecycle interruption, offline recovery, startup and device resource usage on actual devices. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 05](05-portable-aot-and-backends.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

