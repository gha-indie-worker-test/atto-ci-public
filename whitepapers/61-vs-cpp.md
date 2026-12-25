---
layout: whitepaper
title: "AttoLang and C++: Performance and Static Safety"
permalink: /whitepapers/61-vs-cpp.html
description: "C++ gives full native control with RAII, moves and smart pointers, and leaves aliasing, lifetime and data-race errors as undefined behaviour. C++26 adds contracts, reflection, std::execution and library hardening. Atto keeps native control and makes ownership and actor isolation checkable."
---

# AttoLang and C++: Performance and Static Safety

**Technical Papers · Paper 61 · Version 0.5 · 12 December 2026**  
**Status:** Comparison paper. Statements about the other system come from its official documentation as of December 2026; Atto columns describe the design, not implemented or measured behaviour.

## Summary

C++ is the native-performance baseline. RAII ties resources to scopes, move semantics avoid copies, and templates generate specialised code. The language does not check lifetimes or aliasing. Dangling references, use-after-move bugs and data races compile and are undefined behaviour at runtime, found by sanitizers, tests or incidents. C++26 (approved in 2026) adds contracts, static reflection, `std::execution` and a hardened standard library, but no borrow checking. Atto aims at native performance with ownership checked at compile time and actor isolation in the language.

<figure class="wp-figure">
  <img src="/whitepapers/assets/61-vs-cpp.svg" alt="Systems performance and ownership contracts: C++ RAII and explicit resource management; AttoLang static ownership and actors; Shared native workload. Smart pointers and value semantics; Move, borrow and actor state boundaries." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/61-vs-cpp.svg" aria-label="Open full-size SVG diagram for paper 61">Open full-size diagram (SVG)</a></figcaption>
</figure>

## How C++ works

- **RAII.** Destructors run deterministically at scope exit, including during exception unwinding. This is C++'s main resource-safety tool.
- **Moves.** Since C++11, `std::move` casts to an rvalue so resources can be transferred. A moved-from object is left "valid but unspecified", and using it compiles without warning.
- **Smart pointers.** `std::unique_ptr` (single owner) and `std::shared_ptr` (atomic reference count) express ownership by convention. Raw pointers, references, `std::string_view` and `std::span` can still outlive what they point to.
- **Undefined behaviour.** Out-of-bounds access, signed overflow, use-after-free and data races are UB, so the optimiser may assume they never happen. C++26 reclassifies reads of uninitialised variables as *erroneous behaviour*, which is defined but diagnosable. It also adds a *hardened* standard library mode that bounds-checks operations such as `vector::operator[]`.
- **Errors.** Exceptions, or `std::expected` (C++23) for value-based errors. Many codebases build with exceptions disabled.
- **Concurrency.** Threads, atomics and the C++11 memory model. C++20 coroutines are stackless and come with no standard scheduler. C++26 standardises `std::execution` (senders/receivers) as a common async model, though library support is still arriving.
- **Contracts (C++26).** `pre`, `post` and `contract_assert`, checked in *ignore*, *observe*, *enforce* or *quick-enforce* mode.
- **Tooling.** AddressSanitizer, ThreadSanitizer and UBSan find many errors at test time. There is no standard package manager; CMake with vcpkg or Conan is common.

## Where Atto's design differs

| Question | C++ | Atto design |
|---|---|---|
| Use after move | Compiles; object is "valid but unspecified" | Rejected |
| Dangling reference | Compiles; UB at runtime | Rejected by borrow rules |
| Data race | UB; found by TSan if exercised | Prevented by actor isolation |
| Integer overflow | Signed overflow is UB | Defined by the operation (checked, wrapping or saturating) |
| Async model | Coroutines plus a chosen library or `std::execution` | Language-level `suspends`, tasks and actors |
| Failure isolation | Process | Actor, with supervision |
| Contracts | C++26 contracts, runtime-checked | Planned contract and refinement checks ([Paper 30](30-correct-by-construction.html)) |

## Where C++ is ahead

C++ runs most of the world's performance-critical software, with mature compilers (GCC, Clang, MSVC), decades of libraries and full control of layout, allocation and SIMD. Its interop with C and with operating-system APIs is direct. Atto's LLVM backend shares the same code generator but none of that ecosystem.

## A fair test

Implement a market-data fan-out service: one producer, many subscribers and a shared order-book snapshot.

1. Add three known bug classes to the C++ version: a `string_view` into a temporary, a use-after-move, and an unsynchronised counter. Record which ones the compiler, the hardened library, ASan and TSan catch, and which the Atto compiler rejects.
2. Measure throughput, p99 latency, binary size and peak RSS with `-O2`, both with and without the hardened library.
3. Kill one subscriber mid-update and record the effect on the others.

Record compiler versions, flags, sanitizers, Atto backend and commit. No results exist yet.

## References

- [C++ reference: RAII](https://en.cppreference.com/w/cpp/language/raii), [move constructors](https://en.cppreference.com/w/cpp/language/move_constructor), [`std::expected`](https://en.cppreference.com/w/cpp/utility/expected)
- [Herb Sutter, “C++26 is done!” trip report (March 2026)](https://herbsutter.com/2026/03/)
- [P2900 Contracts for C++](https://wg21.link/p2900), [P2996 Reflection for C++26](https://wg21.link/p2996), [P2300 `std::execution`](https://wg21.link/p2300), [P3471 Standard library hardening](https://wg21.link/p3471), [P2795 Erroneous behaviour for uninitialized reads](https://wg21.link/p2795)
- [Clang sanitizers](https://clang.llvm.org/docs/AddressSanitizer.html)
- Related: [Paper 25](25-deterministic-reclamation.html), [Paper 34](34-safe-arithmetic.html), [editorial evidence policy](README.html), [publication status](STATUS.html)
