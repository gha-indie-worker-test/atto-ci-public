inductive Op where
  | const : Int → Op
  | add : Op

def depthStep (d : Nat) (op : Op) : Option Nat :=
  match op with
  | .const _ => some (d + 1)
  | .add => if d ≥ 2 then some (d - 1) else none

theorem add_zero_rejected : depthStep 0 .add = none := by decide
