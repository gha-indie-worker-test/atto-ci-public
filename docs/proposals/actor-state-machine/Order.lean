/- Experimental model, not normative Atto semantics. Lean execution pending.
   Abstract serial macrosteps only; no claim about concurrent handlers or runtime. -/
namespace AttoOrder
inductive State where
  | created | paid | shipped | delivered | cancelled
  deriving DecidableEq, Repr
inductive Msg where
  | pay | ship | deliver | cancel | refund
  deriving DecidableEq, Repr
def step : State → Msg → State
  | .created, .pay => .paid
  | .created, .cancel => .cancelled
  | .paid, .ship => .shipped
  | .paid, .refund => .cancelled
  | .shipped, .deliver => .delivered
  | s, _ => s
def run : State → List Msg → State
  | s, [] => s
  | s, m :: ms => run (step s m) ms
theorem cancelled_absorbing (ms : List Msg) :
    run .cancelled ms = .cancelled := by
  induction ms with
  | nil => rfl
  | cons m ms ih =>
    cases m <;> exact ih
theorem delivered_absorbing (ms : List Msg) :
    run .delivered ms = .delivered := by
  induction ms with
  | nil => rfl
  | cons m ms ih =>
    cases m <;> exact ih
theorem delivery_requires_shipped (s : State) (m : Msg)
    (h : step s m = .delivered) :
    s = .shipped ∨ s = .delivered := by
  cases s <;> cases m <;> simp_all [step]
example : run .created [.ship, .deliver] = .created := rfl
example : run .created [.pay, .ship, .deliver] = .delivered := rfl
example : run .created [.cancel, .pay, .ship] = .cancelled := rfl
end AttoOrder
