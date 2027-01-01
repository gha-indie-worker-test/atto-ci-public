;; Guest ABI v1 fixture guest (hand-written WAT, NOT attoc output).
;; Implements exactly: memory, atto_init, atto_turn, atto_stop; no imports.
;; atto_turn reads the i32 at mailbox_ptr, adds one, writes it back.
(module
  (memory (export "memory") 1 1)
  (global $ready (mut i32) (i32.const 0))
  (func (export "atto_init") (result i32)
    (global.set $ready (i32.const 1))
    (i32.const 0))
  (func (export "atto_turn") (param i32 i32) (result i32)
    (if (result i32) (i32.lt_u (local.get 1) (i32.const 4))
      (then (i32.const 1))
      (else
        (i32.store (local.get 0)
          (i32.add (i32.load (local.get 0)) (i32.const 1)))
        (i32.const 0))))
  (func (export "atto_stop") (result i32)
    (if (result i32) (i32.eqz (global.get $ready))
      (then (i32.const 1))
      (else (i32.const 0)))))
