#![forbid(unsafe_code)]
use cranelift_codegen::{ir::{types, InstBuilder}, settings::{self, Configurable}};
use cranelift_frontend::{FunctionBuilder, FunctionBuilderContext};
use cranelift_module::{DataDescription, Module, Linkage};
use cranelift_object::{ObjectBuilder, ObjectModule};

use atto_assembly_validator::structured::{self, Step, ACTOR_SLOTS};
fn plan(bytes: &[u8]) -> Result<Vec<Step>, &'static str> {
    if bytes.get(4) == Some(&3) { return structured::plan(bytes); }
    atto_assembly_validator::validate(bytes)?;
    use atto_assembly::Op::*;
    let mut steps = Vec::new();
    for op in atto_assembly::decode(bytes)? {
        steps.push(match op {
            Const(n) => Step::Const(n),
            Return => break,
            Add => Step::Binary(2),
            Sub => Step::Binary(3),
            Mul => Step::Binary(4),
            And => Step::Binary(5),
            Or => Step::Binary(6),
            Xor => Step::Binary(7),
            DivS => Step::Binary(8),
            DivU => Step::Binary(9),
            RemS => Step::Binary(10),
            RemU => Step::Binary(11),
            Shl => Step::Binary(12),
            ShrS => Step::Binary(13),
            ShrU => Step::Binary(14),
            Rotl => Step::Binary(15),
            Rotr => Step::Binary(16),
            Eq => Step::Binary(17),
            Ne => Step::Binary(18),
            LtS => Step::Binary(19),
            LtU => Step::Binary(20),
            LeS => Step::Binary(21),
            LeU => Step::Binary(22),
            GtS => Step::Binary(23),
            GtU => Step::Binary(24),
            GeS => Step::Binary(25),
            GeU => Step::Binary(26),
        });
    }
    Ok(steps)
}

use cranelift_codegen::ir::{condcodes::IntCC as CC, AbiParam, MemFlags, StackSlot, StackSlotData, StackSlotKind, SigRef, Type, Value};

/// How a trap leaves the program: a positive status, or its negation for the tenant VM.
#[derive(Clone, Copy)]
enum Abi { Entry, Tenant }

fn guard(b: &mut FunctionBuilder<'_>, bad: Value, status: i64, abi: Abi) {
    let fail = b.create_block();
    let ok = b.create_block();
    b.ins().brif(bad, fail, &[], ok, &[]);
    b.switch_to_block(fail);
    let code = match abi {
        Abi::Entry => b.ins().iconst(types::I32, status),
        Abi::Tenant => b.ins().iconst(types::I64, -status),
    };
    b.ins().return_(&[code]);
    b.switch_to_block(ok);
}

fn binary(b: &mut FunctionBuilder<'_>, n: u8, x: Value, y: Value, abi: Abi) -> Result<Value,String> {
    if (8..=11).contains(&n) {
        let zero = b.ins().icmp_imm(CC::Equal,y,0);
        guard(b,zero,1,abi);
        if n == 8 {
            let min = b.ins().icmp_imm(CC::Equal,x,i32::MIN as i64);
            let neg = b.ins().icmp_imm(CC::Equal,y,-1);
            let overflow = b.ins().band(min,neg);
            guard(b,overflow,2,abi);
        }
    }
    let y = if (12..=16).contains(&n) { b.ins().band_imm(y,31) } else { y };
    Ok(match n {
        2 => b.ins().iadd(x,y),
        3 => b.ins().isub(x,y),
        4 => b.ins().imul(x,y),
        5 => b.ins().band(x,y),
        6 => b.ins().bor(x,y),
        7 => b.ins().bxor(x,y),
        8 => b.ins().sdiv(x,y),
        9 => b.ins().udiv(x,y),
        10 => {
            let a = b.ins().sextend(types::I64,x);
            let d = b.ins().sextend(types::I64,y);
            let r = b.ins().srem(a,d);
            b.ins().ireduce(types::I32,r)
        }
        11 => b.ins().urem(x,y),
        12 => b.ins().ishl(x,y),
        13 => b.ins().sshr(x,y),
        14 => b.ins().ushr(x,y),
        15 => b.ins().rotl(x,y),
        16 => b.ins().rotr(x,y),
        17..=26 => {
            let cc = [CC::Equal, CC::NotEqual, CC::SignedLessThan, CC::UnsignedLessThan,
                CC::SignedLessThanOrEqual, CC::UnsignedLessThanOrEqual, CC::SignedGreaterThan,
                CC::UnsignedGreaterThan, CC::SignedGreaterThanOrEqual, CC::UnsignedGreaterThanOrEqual];
            let pred = b.ins().icmp(cc[n as usize-17],x,y);
            b.ins().uextend(types::I32,pred)
        }
        _ => return Err("opcode".into()),
    })
}

pub fn compile(bytes: &[u8]) -> Result<Vec<u8>, String> {
    compile_with_limit(bytes, 256)
}

/// Trusted deployment policy may restrict the accessible prefix of v3 memory.
/// The physical stack allocation is 260 bytes: 256 guest bytes plus padding that a masked
/// four-byte access may touch during misspeculation. Charge the full allocation.
/// Cache artifacts by both module identity and limit.
pub fn compile_with_limit(bytes: &[u8], limit: u32) -> Result<Vec<u8>, String> {
    if !(4..=256).contains(&limit) { return Err("invalid memory limit".into()); }
    if bytes.get(4) == Some(&4) { return Err("v4 runs only in a tenant VM".into()); }
    let steps = plan(bytes)?;
    let checked = bytes[4] >= 2;
    if cfg!(target_endian="big") && bytes[4] == 3 { return Err("little endian required".into()); }
    let mut module = object(false)?;
    let mut ctx = module.make_context();
    ctx.func.signature.returns.push(AbiParam::new(types::I32));

    let ptr = module.target_config().pointer_type();
    if checked { ctx.func.signature.params.push(AbiParam::new(ptr)); }
    let symbol = if checked { "atto_entry_checked" } else { "atto_entry" };
    let id = module.declare_function(symbol, Linkage::Export, &ctx.func.signature).map_err(|e| e.to_string())?;
    let mut fbctx = FunctionBuilderContext::new();
    {
        let mut b = FunctionBuilder::new(&mut ctx.func, &mut fbctx);
        let entry = b.create_block();
        b.append_block_params_for_function_params(entry);
        b.switch_to_block(entry);
        let frame = if bytes[4] == 3 {
            let mem = b.create_sized_stack_slot(StackSlotData::new(StackSlotKind::ExplicitSlot,260,2));
            let zero = b.ins().iconst(types::I32,0);
            for i in 0..65 { b.ins().stack_store(zero,mem,i*4); }
            Some(Frame { memory: Memory::Stack(mem), max_offset: limit - 4, mask: 255, slots: slots(&mut b), host: None })
        } else { None };
        let result = body(&mut b, ptr, steps, frame, Abi::Entry)?;
        if checked {
            let out = b.block_params(entry)[0];
            b.ins().store(MemFlags::new(),result,out,0);
            let zero = b.ins().iconst(types::I32,0);
            b.ins().return_(&[zero]);
        } else { b.ins().return_(&[result]); }
        b.seal_all_blocks();
        b.finalize();
    }
    module.define_function(id, &mut ctx).map_err(|e| e.to_string())?;
    module.finish().emit().map_err(|e| e.to_string())
}

fn object(pic: bool) -> Result<ObjectModule, String> {
    let mut flags = settings::builder();
    if pic { flags.set("is_pic", "true").map_err(|e| e.to_string())?; }
    let isa = cranelift_native::builder().map_err(|e| e.to_string())?
        .finish(settings::Flags::new(flags)).map_err(|e| e.to_string())?;
    Ok(ObjectModule::new(ObjectBuilder::new(isa, "atto", cranelift_module::default_libcall_names()).map_err(|e| e.to_string())?))
}

/// Where guest memory lives. The guest supplies only the offset, never the base.
#[derive(Clone, Copy)]
enum Memory { Stack(StackSlot), Base(Value) }
#[derive(Clone, Copy)]
struct Frame {
    memory: Memory,
    max_offset: u32,
    /// Memory size minus one. Four bytes past the memory must also belong to the region.
    mask: i64,
    slots: StackSlot,
    host: Option<Host>,
}

/// What a tenant turn needs for host calls. None of it is reachable by guest loads and stores.
#[derive(Clone, Copy)]
struct Host { api: Value, instance: Value, output: Value, output_ptr: Value, spawn: SigRef, send: SigRef, stop: SigRef }

/// Byte offsets of the calls in `OresVmHostApi`.
const SEND: i32 = 24;
const SPAWN: i32 = 32;
const STOP: i32 = 40;

/// Address of an actor slot. A slot number past the table traps, and the mask keeps a
/// mispredicted check inside the table.
fn actor_slot(b: &mut FunctionBuilder<'_>, host: Host, slot: Value, abi: Abi) -> Value {
    let bad = b.ins().icmp_imm(CC::UnsignedGreaterThanOrEqual,slot,i64::from(ACTOR_SLOTS));
    guard(b,bad,7,abi);
    let slot = b.ins().band_imm(slot,i64::from(ACTOR_SLOTS - 1));
    let slot = b.ins().uextend(types::I64,slot);
    let offset = b.ins().ishl_imm(slot,3);
    b.ins().iadd(host.instance,offset)
}

fn host_call(b: &mut FunctionBuilder<'_>, host: Host, sig: SigRef, field: i32, args: &[Value]) -> Value {
    let f = b.ins().load(types::I64,MemFlags::trusted(),host.api,field);
    let call = b.ins().call_indirect(sig,f,args);
    b.inst_results(call)[0]
}

/// Call the host about the actor in a slot. An empty slot gives 0 without calling.
fn with_actor(b: &mut FunctionBuilder<'_>, at: Value, call: impl FnOnce(&mut FunctionBuilder<'_>, Value) -> Value) -> Value {
    let target = b.ins().load(types::I64,MemFlags::trusted(),at,0);
    let (some, done) = (b.create_block(), b.create_block());
    let result = b.append_block_param(done,types::I32);
    let zero = b.ins().iconst(types::I32,0);
    b.ins().brif(target,some,&[],done,&[zero]);
    b.switch_to_block(some);
    let accepted = call(b,target);
    let accepted = b.ins().icmp_imm(CC::NotEqual,accepted,0);
    let accepted = b.ins().uextend(types::I32,accepted);
    b.ins().jump(done,&[accepted]);
    b.switch_to_block(done);
    result
}

fn slots(b: &mut FunctionBuilder<'_>) -> StackSlot {
    b.create_sized_stack_slot(StackSlotData::new(StackSlotKind::ExplicitSlot,1024,2))
}

fn body(b: &mut FunctionBuilder<'_>, ptr: Type, steps: Vec<Step>, frame: Option<Frame>, abi: Abi) -> Result<Value, String> {
    use Step::*;
    let mut blocks = Vec::new();
    let mut loops = Vec::new();
    let mut stack = Vec::new();
    for op in steps {
        match op {
            Const(n) => stack.push(b.ins().iconst(types::I32,n as i64)),
            Binary(n) => {
                let y = stack.pop().ok_or("rhs")?;
                let x = stack.pop().ok_or("lhs")?;
                stack.push(binary(b,n,x,y,abi)?);
            }
            Get(n) => stack.push(b.ins().stack_load(types::I32,frame.ok_or("frame")?.slots,n as i32*4)),
            Set(n) => {
                let v = stack.pop().ok_or("set")?;
                b.ins().stack_store(v,frame.ok_or("frame")?.slots,n as i32*4);
            }
            If => {
                let cond = stack.pop().ok_or("condition")?;
                let yes = b.create_block();
                let no = b.create_block();
                let join = b.create_block();
                blocks.push((no,join));
                b.ins().brif(cond,yes,&[],no,&[]);
                b.switch_to_block(yes);
            }
            Else => {
                let &(no,join) = blocks.last().ok_or("else")?;
                b.ins().jump(join,&[]);
                b.switch_to_block(no);
            }
            End => {
                let (_,join) = blocks.pop().ok_or("end")?;
                b.ins().jump(join,&[]);
                b.switch_to_block(join);
            }
            Loop => {
                let (header, exit) = (b.create_block(), b.create_block());
                loops.push((header,exit));
                b.ins().jump(header,&[]);
                b.switch_to_block(header);
            }
            BreakIf => {
                let cond = stack.pop().ok_or("condition")?;
                let &(_,exit) = loops.last().ok_or("loop")?;
                let next = b.create_block();
                b.ins().brif(cond,exit,&[],next,&[]);
                b.switch_to_block(next);
            }
            EndLoop => {
                let (header,exit) = loops.pop().ok_or("loop")?;
                b.ins().jump(header,&[]);
                b.switch_to_block(exit);
            }
            Spawn(kind) => {
                let host = frame.and_then(|f| f.host).ok_or("host")?;
                let slot = stack.pop().ok_or("slot")?;
                let at = actor_slot(b,host,slot,abi);
                let kind = b.ins().iconst(types::I32,i64::from(kind));
                let actor = host_call(b,host,host.spawn,SPAWN,&[kind]);
                // A refused spawn leaves the slot as it was.
                let old = b.ins().load(types::I64,MemFlags::trusted(),at,0);
                let kept = b.ins().select(actor,actor,old);
                b.ins().store(MemFlags::trusted(),kept,at,0);
                let spawned = b.ins().icmp_imm(CC::NotEqual,actor,0);
                stack.push(b.ins().uextend(types::I32,spawned));
            }
            Send => {
                let host = frame.and_then(|f| f.host).ok_or("host")?;
                let value = stack.pop().ok_or("message")?;
                let slot = stack.pop().ok_or("slot")?;
                let at = actor_slot(b,host,slot,abi);
                stack.push(with_actor(b,at,|b,target| {
                    // The turn writes its reply here only when it ends, so the space is free now.
                    b.ins().store(MemFlags::new(),value,host.output_ptr,0);
                    let four = b.ins().iconst(types::I32,4);
                    host_call(b,host,host.send,SEND,&[target,host.output,four])
                }));
            }
            Stop => {
                let host = frame.and_then(|f| f.host).ok_or("host")?;
                let slot = stack.pop().ok_or("slot")?;
                let at = actor_slot(b,host,slot,abi);
                stack.push(with_actor(b,at,|b,target| host_call(b,host,host.stop,STOP,&[target])));
            }
            Store | Load => {
                let value = if matches!(op,Store) { Some(stack.pop().ok_or("store")?) } else { None };
                let addr = stack.pop().ok_or("addr")?;
                let frame = frame.ok_or("memory")?;
                let bad = b.ins().icmp_imm(CC::UnsignedGreaterThan,addr,i64::from(frame.max_offset));
                guard(b,bad,3,abi);
                // The branch alone can be mispredicted. Masking keeps even a speculative
                // access inside the memory and its padding.
                let addr = b.ins().band_imm(addr,frame.mask);
                let base = match frame.memory {
                    Memory::Stack(slot) => b.ins().stack_addr(ptr,slot,0),
                    Memory::Base(base) => base,
                };
                let offset = if ptr == types::I32 { addr } else { b.ins().uextend(ptr,addr) };
                let p = b.ins().iadd(base,offset);
                if let Some(v) = value { b.ins().store(MemFlags::new(),v,p,0); }
                else { stack.push(b.ins().load(types::I32,MemFlags::new(),p,0)); }
            }
        }
    }
    let [result] = stack.as_slice() else { return Err("result".into()); };
    Ok(*result)
}

/// `ORES_VM_GUEST_ABI_VERSION` this module targets, from atto-source.llvm `TenantVmGuestAbi.h`.
pub const TENANT_GUEST_ABI: u32 = 4;
/// Follows guest memory. A masked access may touch four of these; 16 keeps the runtime's alignment.
const TENANT_PADDING_BYTES: u32 = 16;
const TENANT_SCRATCH_BYTES: u32 = 64;
const RESTARTABLE: u32 = 1;

/// Compile v3 and v4 programs into one tenant VM guest module. Program `i` becomes actor kind `i`.
///
/// The object exports `ores_vm_guest_module`. Guest memory is the actor's own state region inside
/// the tenant's cage, so it persists between turns and is private to that actor. Each turn takes
/// a four-byte input, placed at offset 0 before the program runs, and replies with the four-byte
/// result. A trap returns the negated status: -1 zero divisor, -2 signed overflow, -3 bounds,
/// -4 input that is not four bytes, -5 no room to reply, -7 actor slot out of range. Stores made
/// before a trap remain.
///
/// A v4 program may loop forever, so the host must be able to interrupt a turn, as `TenantVm`
/// does. It names actors by slot. The references are in the actor's instance memory, outside the
/// cage, where no guest load or store can reach them.
///
/// Every program is validated here. The caller must still bind the object to the module digest,
/// compiler version and target before loading it.
pub fn compile_tenant_module(programs: &[&[u8]]) -> Result<Vec<u8>, String> {
    if !(1..=64).contains(&programs.len()) { return Err("program count".into()); }
    if cfg!(target_endian="big") { return Err("little endian required".into()); }
    let mut module = object(true)?;
    let ptr = module.target_config().pointer_type();
    if ptr != types::I64 { return Err("tenant cages require a 64-bit target".into()); }
    let mut kinds = vec![0u8; programs.len() * 32];
    let mut turns = Vec::new();
    let mut fbctx = FunctionBuilderContext::new();
    for (i, bytes) in programs.iter().enumerate() {
        let program = match bytes.get(4) {
            Some(&3) => structured::Program { memory: 256, steps: plan(bytes)? },
            Some(&4) => structured::plan_tenant(bytes)?,
            _ => return Err("tenant programs must be v3 or v4".into()),
        };
        if program.steps.iter().any(|s| matches!(s, Step::Spawn(kind) if usize::from(*kind) >= programs.len())) {
            return Err("spawn of an unknown kind".into());
        }
        let calls = program.steps.iter().any(|s| matches!(s, Step::Spawn(_) | Step::Send | Step::Stop));
        let mut ctx = module.make_context();
        // host, instance, cage, self, state, input, input_length, output, output_capacity
        for ty in [ptr, ptr, ptr, types::I64, types::I32, types::I32, types::I32, types::I32, types::I32] {
            ctx.func.signature.params.push(AbiParam::new(ty));
        }
        ctx.func.signature.returns.push(AbiParam::new(types::I64));
        let id = module.declare_function(&format!("atto_turn_{i}"), Linkage::Local, &ctx.func.signature).map_err(|e| e.to_string())?;
        {
            let mut b = FunctionBuilder::new(&mut ctx.func, &mut fbctx);
            let entry = b.create_block();
            b.append_block_params_for_function_params(entry);
            b.switch_to_block(entry);
            let params = b.block_params(entry).to_vec();
            let (cage, state, input, input_length, output, capacity) = (params[2], params[4], params[5], params[6], params[7], params[8]);
            let wrong = b.ins().icmp_imm(CC::NotEqual,input_length,4);
            guard(&mut b,wrong,4,Abi::Tenant);
            let short = b.ins().icmp_imm(CC::UnsignedLessThan,capacity,4);
            guard(&mut b,short,5,Abi::Tenant);
            // These three offsets come from the host, not the guest.
            let mut at = |offset| { let wide = b.ins().uextend(ptr,offset); b.ins().iadd(cage,wide) };
            let (memory, input, output_ptr) = (at(state), at(input), at(output));
            let word = b.ins().load(types::I32,MemFlags::new(),input,0);
            b.ins().store(MemFlags::new(),word,memory,0);
            let host = calls.then(|| {
                let mut sig = |params: &[Type], result| {
                    let mut s = module.make_signature();
                    s.params.extend(params.iter().map(|t| AbiParam::new(*t)));
                    s.returns.push(AbiParam::new(result));
                    b.import_signature(s)
                };
                Host {
                    api: params[0], instance: params[1], output, output_ptr,
                    spawn: sig(&[types::I32],types::I64),
                    send: sig(&[types::I64,types::I32,types::I32],types::I32),
                    stop: sig(&[types::I64],types::I32),
                }
            });
            let frame = Frame {
                memory: Memory::Base(memory), max_offset: program.memory - 4,
                mask: i64::from(program.memory - 1), slots: slots(&mut b), host,
            };
            let result = body(&mut b, ptr, program.steps, Some(frame), Abi::Tenant)?;
            b.ins().store(MemFlags::new(),result,output_ptr,0);
            let four = b.ins().iconst(types::I64,4);
            b.ins().return_(&[four]);
            b.seal_all_blocks();
            b.finalize();
        }
        module.define_function(id, &mut ctx).map_err(|e| e.to_string())?;
        let instance = if calls { ACTOR_SLOTS * 8 } else { 0 };
        // OresVmGuestKind: turn, state, heap, scratch, instance, stored, flags
        for (field, value) in [program.memory + TENANT_PADDING_BYTES, 0, TENANT_SCRATCH_BYTES, instance, 0, RESTARTABLE].into_iter().enumerate() {
            let at = i * 32 + 8 + field * 4;
            kinds[at..at + 4].copy_from_slice(&value.to_le_bytes());
        }
        turns.push(id);
    }
    let table = module.declare_data("atto_kinds", Linkage::Local, false, false).map_err(|e| e.to_string())?;
    let mut data = DataDescription::new();
    data.define(kinds.into_boxed_slice());
    data.set_align(8);
    for (i, id) in turns.into_iter().enumerate() {
        let turn = module.declare_func_in_data(id, &mut data);
        data.write_function_addr(i as u32 * 32, turn);
    }
    module.define_data(table, &data).map_err(|e| e.to_string())?;
    // OresVmGuestModule: abi_version, kind_count, kinds
    let header = module.declare_data("ores_vm_guest_module", Linkage::Export, false, false).map_err(|e| e.to_string())?;
    let mut data = DataDescription::new();
    let mut raw = Vec::with_capacity(16);
    raw.extend(TENANT_GUEST_ABI.to_le_bytes());
    raw.extend((programs.len() as u32).to_le_bytes());
    raw.extend([0; 8]);
    data.define(raw.into_boxed_slice());
    data.set_align(8);
    let kinds = module.declare_data_in_data(table, &mut data);
    data.write_data_addr(8, kinds, 0);
    module.define_data(header, &data).map_err(|e| e.to_string())?;
    module.finish().emit().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn rejects_invalid() { assert!(compile(b"ATAB\0\x02\xff").is_err()); }
}

#[test]
fn deployment_limits() {
    let module = b"ATAB\x03\x01\0\0\x01\0\x01\0\0\0\0\x30\xff";
    for limit in [0, 3, 4, 128, 256, 257, u32::MAX] {
        assert_eq!(compile_with_limit(module, limit).is_ok(), (4..=256).contains(&limit));
    }
}
