// Compile scalar transitions and final state selection from numeric tables.
// No pointer arguments or memory loads in generated code.
use cranelift_codegen::ir::{AbiParam, InstBuilder, condcodes::IntCC, types::I32};
use cranelift_frontend::{FunctionBuilder, FunctionBuilderContext};
use cranelift_jit::{JITBuilder, JITModule};
use cranelift_module::{Linkage, Module, default_libcall_names};
use std::io::{self, Read};

fn main() {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input).unwrap();
    let mut words = input.split_ascii_whitespace();
    let mut next = || words.next().unwrap().parse::<u32>().unwrap();
    let mut module = JITModule::new(JITBuilder::new(default_libcall_names()).unwrap());
    let mut count = 0;
    for index in 0..next() {
        let (n, m) = (next(), next());
        assert!((1..=512).contains(&n) && (1..=512).contains(&m) && n * m <= 16384);
        let bounds: Vec<_> = (0..m).map(|_| next()).collect();
        assert_eq!(bounds.last(), Some(&0x10ffff));
        assert!(bounds.windows(2).all(|v| v[0] < v[1]));
        let mut ctx = module.make_context();
        let mut sig = module.make_signature();
        sig.params.extend([AbiParam::new(I32), AbiParam::new(I32)]);
        sig.returns.push(AbiParam::new(I32));
        let id = module
            .declare_function(&format!("dfa{index}"), Linkage::Local, &sig)
            .unwrap();
        ctx.func.signature = sig;
        let mut bc = FunctionBuilderContext::new();
        let mut b = FunctionBuilder::new(&mut ctx.func, &mut bc);
        let block = b.create_block();
        b.append_block_params_for_function_params(block);
        b.switch_to_block(block);
        let q = b.block_params(block)[0];
        let cp = b.block_params(block)[1];
        let mut output = b.ins().iconst(I32, -1);
        for state in 0..n {
            let result = next();
            assert!(result <= i32::MAX as u32);
            // EOF is one past the last Unicode scalar.
            let mut row = b.ins().iconst(I32, i64::from(result));
            for &hi in bounds.iter().rev() {
                let target = next();
                assert!(target < n);
                let value = b.ins().iconst(I32, i64::from(target));
                let hit = b
                    .ins()
                    .icmp_imm_u(IntCC::UnsignedLessThanOrEqual, cp, i64::from(hi));
                row = b.ins().select(hit, value, row);
            }
            let active = b.ins().icmp_imm_u(IntCC::Equal, q, i64::from(state));
            output = b.ins().select(active, row, output);
        }
        b.ins().return_(&[output]);
        b.seal_all_blocks();
        b.finalize(module.target_config());
        module.define_function(id, &mut ctx).unwrap();
        module.finalize_definitions().unwrap();
        // SAFETY: function signature above is (i32, i32) -> i32 under the
        // native ABI. All calls finish while the owning module is live.
        let step: extern "C" fn(u32, u32) -> u32 =
            unsafe { std::mem::transmute(module.get_finalized_function(id)) };
        for _ in 0..next() {
            let mut q = 0;
            for _ in 0..next() {
                let cp = next();
                assert!(char::from_u32(cp).is_some());
                q = step(q, cp);
                assert!(q < n);
            }
            assert_eq!(step(q, 0x110000), next());
            count += 1;
        }
    }
    assert!(words.next().is_none());
    println!("{count}");
}
