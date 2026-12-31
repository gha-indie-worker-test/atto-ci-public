/- A deliberately small unbounded-natural/Boolean reference calculus.
   Not Atto i64 overflow semantics, typing, ownership or compiler refinement.
   Total structural step; none means either a value or a stuck ill-typed term. -/
namespace AttoCore

inductive Value where
  | nat (n : Nat)
  | bool (b : Bool)
  deriving Repr, DecidableEq

inductive Expr where
  | lit (v : Value)
  | ite (c : Expr) (t : Expr) (e : Expr)
  | add (a : Expr) (b : Expr)
  deriving Repr, DecidableEq

def step : Expr → Option Expr
  | .lit _ => none
  | .ite (.lit (.bool true)) t _ => some t
  | .ite (.lit (.bool false)) _ e => some e
  | .ite c t e => (step c).map (fun c' => .ite c' t e)
  | .add (.lit (.nat n)) (.lit (.nat m)) => some (.lit (.nat (n + m)))
  | .add (.lit (.nat n)) b => (step b).map (fun b' => .add (.lit (.nat n)) b')
  | .add a b => (step a).map (fun a' => .add a' b)

def Step (a b : Expr) : Prop := step a = some b

inductive Reaches : Expr → Expr → Prop where
  | refl (e : Expr) : Reaches e e
  | tail {a b c : Expr} : Step a b → Reaches b c → Reaches a c

theorem step_deterministic {a b c : Expr} (h₁ : Step a b) (h₂ : Step a c) : b = c :=
  Option.some.inj (h₁.symm.trans h₂)

theorem step_lit (v : Value) : step (.lit v) = none := rfl

theorem value_has_no_successor (v : Value) (e : Expr) : ¬ Step (.lit v) e := by
  simp [Step, step]

example : step (.ite (.lit (.bool true)) (.lit (.nat 42)) (.lit (.nat 0))) =
    some (.lit (.nat 42)) := rfl
example : step (.ite (.lit (.bool false)) (.lit (.nat 0)) (.lit (.nat 42))) =
    some (.lit (.nat 42)) := rfl
example : step (.add (.lit (.nat 20)) (.add (.lit (.nat 20)) (.lit (.nat 2)))) =
    some (.add (.lit (.nat 20)) (.lit (.nat 22))) := rfl
example : step (.add (.lit (.bool true)) (.lit (.bool false))) = none := rfl
example : step (.add (.lit (.nat 1)) (.lit (.bool true))) = none := rfl
example : Reaches (.add (.lit (.nat 20)) (.lit (.nat 22))) (.lit (.nat 42)) :=
  .tail rfl (.refl _)

end AttoCore
