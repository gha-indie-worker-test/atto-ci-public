-- Finite-contract abstraction: sets represented as predicates.
-- No claim about arbitrary program semantics or termination.
structure Contract where
  effects : Nat → Prop
  authority : Nat → Prop
  budget : Nat
  domain : Nat

def Refines (a b : Contract) : Prop :=
  (∀ x, b.effects x → a.effects x) ∧
  (∀ x, b.authority x → a.authority x) ∧
  b.budget ≤ a.budget ∧ b.domain = a.domain

theorem refines_refl (a : Contract) : Refines a a :=
  ⟨fun _ h => h, fun _ h => h, Nat.le_refl _, rfl⟩

theorem refines_trans (a b c : Contract)
    (ab : Refines a b) (bc : Refines b c) : Refines a c := by
  obtain ⟨abe, aba, abb, abd⟩ := ab
  obtain ⟨bce, bca, bcb, bcd⟩ := bc
  exact ⟨fun x h => abe x (bce x h),
    fun x h => aba x (bca x h),
    Nat.le_trans bcb abb, Eq.trans bcd abd⟩
