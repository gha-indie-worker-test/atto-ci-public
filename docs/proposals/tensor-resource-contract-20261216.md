# P0: Specify affine tensor and device resource ownership

Status: proposed; implementation and qualification NOT_EXECUTED.

Define affine device buffer handles with explicit move, borrow and release. In-flight DMA holds a lease until completion; cancellation cannot release early. No mutable alias across actors. Specify checked shape/stride arithmetic, explicit alloc and suspend effects, CPU fallback and single-thread semantics. Acceptance: reject use-after-move, double release and escaping borrow; test cancellation during DMA and overflow across compiler backends.

Architecture: preserve zero-GC capable execution, explicit effects, AOT and actor isolation. Do not claim backend parity until executable evidence exists.
