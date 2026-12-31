# RIR2 modular regions and INV2 inverse witnesses

Experimental interoperability profile for the existing emitters. Extends
[reversible computation](foundations-reversible-computation-v1.md). This
profile adds no source keyword. It does not imply that every target implements
the profile or that arbitrary code can be undone.

## Wire format

A program is exactly one ASCII header and 1 through 256 rows. Every line ends
in one LF byte including the last. No BOM, CR, whitespace padding, comments,
extensions or trailing data. The total size is 17 through 1547 bytes.
The header consists of RIR2, one space, width, one space and arity.
Width is 08, 16, 32 or 64. Arity is a two-digit decimal from 02 through 16.
Each row consists of one lowercase opcode and two consecutive two-digit
decimal slot indices, destination first. Require distinct indices below arity.
Validate the entire input before emitting a usable artifact.

## Domain and inverse

A region owns an ordered tuple of arity unsigned words of the same width.
The caller provides private live storage, initialized and free of aliases.
High bits outside the selected width must be zero. An unchecked low-level ABI
requires a caller that establishes these preconditions. A checked entry must
reject invalid state before mutation. A raw pointer alone establishes neither
bounds nor ownership.

Let D and S be the prior destination and source. All arithmetic below is
modulo 2 raised to width. All unmentioned slots retain their previous values.

| Opcode | Update | Inverse opcode |
| --- | --- | --- |
| a | D becomes D + S | s |
| s | D becomes D − S | a |
| x | D becomes D XOR S | x |
| w | Exchange D and S | w |

The inverse witness uses INV2 in place of RIR2 with identical width and arity.
Reverse the row order, substitute the inverse opcodes and preserve operand
order. Reject any other encoding even if extensionally equivalent. Addition
and subtraction cancel with a retained source. XOR by the same source twice
cancels. Two exchanges restore both words. Induction on the row sequence
therefore gives both inverse identities over the whole tuple. A checker must
bind the witness to the expected program independently of the emitter.
This argument does not establish that an arbitrary binary implements its rows.

## Compiler boundary

Establish type, ownership, mutability, initialization and effect constraints
before erasing names. Every write needs a mutable destination and exchange
needs two mutable slots. Only explicit modular updates and width-preserving
bit operations qualify. A checked signed overflow must keep its trap. Reject
loss of information, aliased slots, escaping references, suspension, I/O,
publication, volatile state and unknown calls in a strict region. The region
starts after initialization and ends before projecting a return value.
Preserve the complete output tuple for inverse execution.

A composite can lower only after proving a permanent one-to-one mapping from
live fields to compatible slots. A sum needs its discriminant and active shape
preserved. Branches, loops and calls have no wire opcodes here. Flatten only
when static expansion preserves effects and fits the bounds. Otherwise report
an unsupported region. Never silently substitute execution of an interpreter.

## Actor recovery boundary

A serial transition may operate on a private copy of sealed state with a
retained immutable input. Require a quiescent checkpoint, matching schema and
code version, and ordered replay inputs scoped to the same actor incarnation.
Recover on an isolated branch in reverse delivery order. On a missing or
duplicate event, wrong incarnation or failed validation, discard the branch
without mutating the live actor. Publication requires a separate authorized,
fenced commit. Recovery never retracts externally visible messages, payments
or I/O. Compensation requires its own contract. Count retained inputs,
checkpoints and history separately. No actor requirement applies to Mini.

## Evidence

Run the adjacent vectors with an independent implementation. Report source
acceptance, kernel generation, artifact checking, execution and mailbox
behavior separately. Preserve unsupported and unexecuted results. Record
source revision, toolchain, target ABI and actual comparison extent. A host
reference does not fill a compiler result.
