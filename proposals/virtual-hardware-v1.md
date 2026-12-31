# Virtual hardware v1

**Status: Draft.** The initial target is a software simulator for a single clock domain. The language contract defines observable device behavior and leaves the underlying storage and lowering to each target.

## Declarations

~~~atto
define device Counter as
  input Clock clk
  input bool reset
  input bool enable

  state {
    let u8 count: 0
  }
  output u8 value = count

  on rising(clk) {
    if reset {
      next count = 0
    } else if enable {
      next count = wrapping_add(count, 1)
    }
  }
end
~~~

- `device`, `input`, `output`, and `next` are contextual. `Clock` is a built-in port type, and `rising` names the edge trigger.
- A device declares its inputs, a state block, its outputs, and one rising-edge block, in that order. Its sole `Clock` input names that block's trigger. Data ports and state fields have distinct names within the device. Each instance owns its state, initialized from the declared literals.
- Data values are `bool` and fixed-width unsigned integers from `u1` through `u64`. Decimal literals acquire a width from a typed operand or enclosing expression context. Reject ambiguous widths, implicit conversions, and out-of-range literals and constant results. `+` and `-` are checked. `wrapping_add` and `wrapping_sub` explicitly reduce results modulo the operand width. `eq` and `neq` compare operands of the same type and produce `bool`.
- Output expressions are pure and read data inputs and current state. An edge block uses `if`/`else` and `next field = expression` to compute new state. The compiler rejects multiple potential writes to the same field along a path. Alternatives of one conditional can write the same field. An update is optional, and a field holds its value on any path without one.
- A clock-edge block is bounded and synchronous. Its admitted operations are expressions, conditionals, and next-state writes. Driver I/O enters the model through typed endpoint adapters.

## Clock semantics

1. Settle combinational connections and sample the inputs for every device on the clock. Each input has at most one connection driver. A circuit rejects combinational cycles, and a feedback path through clocked state is valid.
2. Evaluate device edge blocks against the sampled inputs and pre-edge state. Each `next` stages a value, so subsequent expressions in the block still read pre-edge state.
3. Settle combinational outputs for the pending state and publish the edge. All staged state becomes visible together. If evaluation raises checked arithmetic overflow, the clock count, every device's prior state, and pending external strobes remain intact. The host can correct the stimulus and retry the same edge.

Reset is an explicit input. The edge block defines how reset affects state and how it takes precedence over other inputs. Devices attached to one clock step together. Identical initial state, topology, and ordered input stimulus produce identical observations.

## Software lowering and device access

A software backend can lower the checked device definition to a class with private per-instance state plus operations for typed input, output, and clock-edge evaluation. Its simulator owns the edge commit across instances. The source declaration exposes ports, and a host or firmware adapter owns bus addresses, access widths, and interrupt delivery. A memory-mapped adapter specifies its alignment, register widths, access permissions, command timing, and register side effects. A strobe with accompanying data levels is accepted or rejected as one input operation.

## Acceptance target

An unchanged firmware driver should be able to program a virtual peripheral through its public register map and observe the expected reset, data, and interrupt behavior. Start with a timer and record ordered input operations, bus responses, and interrupt edges in virtual time. Replay the trace from reset and compare it against an independent reference model. A future RTL target for the same device should reproduce the same observations at the defined sampling points.
