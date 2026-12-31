/- Abstract ownership model; not a proof of runtime memory implementation. -/
namespace AttoOwnership
abbrev Actor := Nat
abbrev Cell := Nat
abbrev Owners := Cell → Actor
def transfer (o : Owners) (c : Cell) (src dst : Actor) : Owners :=
  fun x => if x = c ∧ o c = src then dst else o x
theorem transfer_target (o : Owners) (c : Cell) (src dst : Actor)
    (h : o c = src) : transfer o c src dst c = dst := by
  simp [transfer, h]
theorem sender_loses_ownership (o : Owners) (c : Cell) (src dst : Actor)
    (h : o c = src) (hne : dst ≠ src) : transfer o c src dst c ≠ src := by
  rw [transfer_target o c src dst h]
  exact hne
theorem unrelated_cell_unchanged (o : Owners) (c x : Cell) (src dst : Actor)
    (h : x ≠ c) : transfer o c src dst x = o x := by
  simp [transfer, h]
theorem unauthorized_transfer (o : Owners) (c : Cell) (src dst : Actor)
    (h : o c ≠ src) : transfer o c src dst = o := by
  funext x
  simp [transfer, h]
abbrev Heap := Actor → Nat
def write (h : Heap) (a : Actor) (v : Nat) : Heap :=
  fun x => if x = a then v else h x
theorem isolated_write (h : Heap) (a b : Actor) (v : Nat)
    (hne : b ≠ a) : write h a v b = h b := by
  simp [write, hne]
theorem independent_writes_commute (h : Heap) (a b : Actor) (v w : Nat)
    (hne : a ≠ b) : write (write h a v) b w = write (write h b w) a v := by
  funext x
  by_cases ha : x = a
  · subst x
    simp [write, hne]
  · by_cases hb : x = b
    · subst x
      simp [write, Ne.symm hne]
    · simp [write, ha, hb]
end AttoOwnership
