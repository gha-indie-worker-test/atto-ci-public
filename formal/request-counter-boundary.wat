;; Standalone Wasm reference; success status is separate from all 64-bit values.
(module
 (func (export "increment") (param $x i64) (param $cap i64) (result i32 i64)
   local.get $x local.get $cap i64.lt_u
   if (result i32 i64)
    i32.const 1 local.get $x i64.const 1 i64.add
   else i32.const 0 i64.const 0 end)
 (func (export "release") (param $i i64) (param $r i64) (result i32 i64 i64)
   local.get $r local.get $i i64.lt_u
   if (result i32 i64 i64)
    i32.const 1 local.get $r i64.const 1 i64.add
    local.get $i local.get $r i64.sub i64.const 1 i64.sub
   else i32.const 0 i64.const 0 i64.const 0 end))
