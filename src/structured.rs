//! Checked, bounded inlining for the experimental structured profile.
#[derive(Clone, Copy, Debug)]
pub enum Step {
    Const(i32), Binary(u8), Get(u16), Set(u16),
    If, Else, End, Load, Store,
    /// v4. Runs until a `BreakIf` inside it, at any nesting of conditionals, sees nonzero.
    Loop, BreakIf, EndLoop,
    /// v4 host calls. Actors are named by a slot in a table the guest cannot address.
    Spawn(u8), Send, Stop,
}

/// Number of actor slots each v4 actor owns.
pub const ACTOR_SLOTS: u32 = 16;

/// A validated v4 program.
#[derive(Clone, Debug)]
pub struct Program {
    /// Guest memory in bytes, a power of two from 256 to 1 MiB.
    pub memory: u32,
    pub steps: Vec<Step>,
}
use Step::*;

struct Function {
    params: usize,
    host: bool,
    code: Vec<Step>,
}
/// Block tag for a loop. Repeat counts stop at 32 and conditionals use 0.
const LOOP: usize = usize::MAX;
type Check<T> = Result<T, &'static str>;

fn byte(input: &mut &[u8]) -> Check<u8> {
    let (n, tail) = input.split_first().ok_or("truncated")?;
    *input = tail;
    Ok(*n)
}

/// Earlier functions only. Fixed disjoint local banks are safe without recursion.
/// Each control boundary has an empty relative stack. Both arms are validated.
pub fn plan(bytes: &[u8]) -> Check<Vec<Step>> {
    if bytes.len() > 65536 || !bytes.starts_with(b"ATAB\x03") { return Err("header"); }
    functions(&bytes[5..], false)
}

/// v4 adds a declared memory size, loops and host calls. It runs only inside a tenant VM, because
/// a loop may never end and only a host that can interrupt it may run it.
pub fn plan_tenant(bytes: &[u8]) -> Check<Program> {
    if bytes.len() > 65536 || !bytes.starts_with(b"ATAB\x04") { return Err("header"); }
    let mut src = &bytes[5..];
    let log2 = byte(&mut src)?;
    if !(8..=20).contains(&log2) { return Err("memory size"); }
    Ok(Program { memory: 1 << log2, steps: functions(src, true)? })
}

fn functions(mut src: &[u8], v4: bool) -> Check<Vec<Step>> {
    let count = byte(&mut src)? as usize;
    if !(1..=16).contains(&count) { return Err("function count"); }
    let mut functions: Vec<Function> = Vec::new();
    for index in 0..count {
        let params = byte(&mut src)? as usize;
        let locals = byte(&mut src)? as usize;
        if params + locals > 16 || (index+1 == count && params != 0) { return Err("arity"); }
        // Explicit i32 parameter, local and result tags, then sync/no-host effect byte.
        for _ in 0..=params+locals {
            if byte(&mut src)? != 1 { return Err("type"); }
        }
        let host = match byte(&mut src)? { 0 => false, 1 if v4 => true, _ => return Err("effect") };
        let slot = |n: usize| (index*16+n) as u16;
        let mut code = Vec::new();
        for n in (0..params).rev() { code.push(Set(slot(n))); }
        for n in params..params+locals { code.extend([Const(0),Set(slot(n))]); }
        let mut depth = 0usize;
        let mut blocks = Vec::new();
        loop {
            let op = byte(&mut src)?;
            let (take,give) = match op {
                1 => {
                    let mut raw = [0;4];
                    for b in &mut raw { *b = byte(&mut src)?; }
                    code.push(Const(i32::from_le_bytes(raw)));
                    (0,1)
                }
                2..=26 => { code.push(Binary(op)); (2,1) }
                0x20 | 0x21 => {
                    let n = byte(&mut src)? as usize;
                    if n >= params+locals { return Err("local"); }
                    if op == 0x20 { code.push(Get(slot(n))); (0,1) }
                    else { code.push(Set(slot(n))); (1,0) }
                }
                0x22 => {
                    let f = functions.get(byte(&mut src)? as usize).ok_or("call")?;
                    if depth != f.params { return Err("call stack"); }
                    if f.host && !host { return Err("effect"); }
                    code.extend_from_slice(&f.code);
                    (f.params,1)
                }
                0x23 if depth == 1 => { blocks.push((0,0)); code.push(If); (1,0) }
                0x24 if depth == 0 && blocks.last() == Some(&(0,0)) => {
                    blocks.pop(); blocks.push((0,1)); code.push(Else); (0,0)
                }
                0x25 if depth == 0 => {
                    match blocks.pop().ok_or("end")? {
                        (0,1) => code.push(End),
                        (0,_) => return Err("missing else"),
                        (LOOP,0) => return Err("loop without exit"),
                        (LOOP,_) => code.push(EndLoop),
                        (times,start) => {
                            let end = code.len();
                            if end == start || (end-start)*(times-1)+end > 4096 { return Err("repeat budget"); }
                            for _ in 1..times { code.extend_from_within(start..end); }
                        }
                    }
                    (0,0)
                }
                0x26 if depth == 0 => {
                    let n = byte(&mut src)? as usize;
                    if !(1..=32).contains(&n) { return Err("repeat count"); }
                    blocks.push((n,code.len())); (0,0)
                }
                0x27 if v4 && depth == 0 => { blocks.push((LOOP,0)); code.push(Loop); (0,0) }
                0x28 if v4 && depth == 1 => {
                    blocks.iter_mut().rev().find(|b| b.0 == LOOP).ok_or("break outside loop")?.1 += 1;
                    code.push(BreakIf); (1,0)
                }
                0x30 => { code.push(Load); (1,1) }
                0x31 => { code.push(Store); (2,0) }
                0x40 if host => { let kind = byte(&mut src)?; code.push(Spawn(kind)); (1,1) }
                0x41 if host => { code.push(Send); (2,1) }
                0x42 if host => { code.push(Stop); (1,1) }
                255 if depth == 1 && blocks.is_empty() => break,
                _ => return Err("invalid instruction or control stack"),
            };
            depth = depth.checked_sub(take).ok_or("underflow")? + give;
            if depth > 256 || code.len() > 4096 || blocks.len() > 32 { return Err("budget"); }
        }
        functions.push(Function { params, host, code });
    }
    if !src.is_empty() { return Err("trailing data"); }
    Ok(functions.pop().ok_or("entry")?.code)
}
