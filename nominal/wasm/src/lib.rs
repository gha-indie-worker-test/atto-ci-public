//! WebAssembly for checked Atto programs with classes, interfaces and generics.
//!
//! `atto-nominal-source` reads and checks the program, with the same rules as the
//! Cranelift and LLVM compilers; this crate only writes code. Anything that needs a
//! host beyond printing and the clock, such as actors and HTTP, is refused.
mod asm;
mod runtime;

use asm::{Function, Import, Kind, Module, Signature};
use atto_nominal_source::{Binary, ERROR_SCHEMA, Instruction, LoopScratch, ProcessOp, Program, Ty, Unary, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write;

/// 256 MiB. A program that needs more traps.
const MAX_PAGES: u32 = 4096;
const INVALID_SCALAR: &str = "invalid Unicode scalar";

pub fn compile(program: &Program) -> Result<Vec<u8>, String> {
    module(program)?.assemble()
}

/// The generated functions as text.
pub fn listing(program: &Program) -> Result<String, String> {
    Ok(module(program)?.listing())
}

fn unsupported<T>(what: &str) -> Result<T, String> {
    Err(format!("E_NOMINAL_WASM_UNSUPPORTED: {what} is not compiled to WebAssembly yet"))
}

/// Programs and literals met while writing functions.
struct Output<'a> {
    program: &'a Program,
    texts: BTreeMap<String, u32>,
    data: Vec<(u32, Vec<u8>)>,
    next: u32,
    imports: BTreeSet<&'static str>,
    wanted: BTreeSet<usize>,
    /// Per written function: whether it throws by itself, and the calls whose
    /// errors leave it.
    throws: BTreeMap<usize, (bool, BTreeSet<usize>)>,
}

impl Output<'_> {
    fn text(&mut self, value: &str) -> u32 {
        if let Some(address) = self.texts.get(value) {
            return *address;
        }
        let address = self.next;
        let mut bytes = (value.len() as u64).to_le_bytes().to_vec();
        bytes.extend_from_slice(value.as_bytes());
        self.next += (bytes.len() as u32).next_multiple_of(8);
        self.data.push((address, bytes));
        self.texts.insert(value.into(), address);
        address
    }
}

const IMPORTS: [(&str, &[Kind], Option<Kind>); 4] = [
    ("print_str", &[Kind::I32, Kind::I32], None),
    ("print_newline", &[], None),
    ("monotonic_ns", &[], Some(Kind::I64)),
    ("unix_ms", &[], Some(Kind::I64)),
];

fn module(program: &Program) -> Result<Module, String> {
    let mut output = Output {
        program,
        texts: BTreeMap::new(),
        data: Vec::new(),
        next: runtime::DATA_START.next_multiple_of(8),
        imports: BTreeSet::new(),
        wanted: BTreeSet::from([program.entry]),
        throws: BTreeMap::new(),
    };
    let invalid = output.text(INVALID_SCALAR);
    let mut functions = runtime::functions(ERROR_SCHEMA, invalid);
    let mut written = BTreeMap::new();
    while let Some(index) = output.wanted.iter().find(|index| !written.contains_key(*index)).copied() {
        written.insert(index, emit(&mut output, index)?);
    }
    // A call that can throw is followed by a test. Which ones can is known only now.
    let mut throwing: BTreeSet<usize> = (output.throws.iter())
        .filter_map(|(index, (own, _))| own.then_some(*index))
        .collect();
    loop {
        let before = throwing.len();
        for (index, (_, calls)) in &output.throws {
            if !calls.is_disjoint(&throwing) {
                throwing.insert(*index);
            }
        }
        if throwing.len() == before {
            break;
        }
    }
    for (_, mut function) in written {
        function.body = resolve_checks(&function.body, &throwing);
        functions.push(function);
    }
    let mut body = format!("call {} ", function_name(program.entry));
    if throwing.contains(&program.entry) {
        body += "global.get thrown if uncaught unreachable end";
    }
    functions.push(Function {
        name: "main".into(),
        signature: Signature {
            parameters: vec![],
            result: Some(Kind::I64),
        },
        parameters: vec![],
        locals: vec![],
        body,
    });
    let pages = (output.next >> 16) + 1;
    Ok(Module {
        imports: (IMPORTS.iter().filter(|(name, ..)| output.imports.contains(name)))
            .map(|(name, parameters, result)| Import {
                name,
                signature: Signature {
                    parameters: parameters.to_vec(),
                    result: *result,
                },
            })
            .collect(),
        functions,
        globals: vec![("heap", output.next as i32), ("thrown", 0)],
        data: output.data,
        pages,
        max_pages: MAX_PAGES,
        export: ("main".into(), "main"),
    })
}

/// `?<function>:<handler>` after a call becomes a test, or nothing.
fn resolve_checks(body: &str, throwing: &BTreeSet<usize>) -> String {
    let mut out = String::with_capacity(body.len());
    for word in body.split_whitespace() {
        let Some((function, handler)) = word.strip_prefix('?').and_then(|check| check.split_once(':')) else {
            out.push_str(word);
            out.push(' ');
            continue;
        };
        if function.parse().is_ok_and(|function| throwing.contains(&function)) {
            let _ = match handler {
                "" => write!(out, "global.get thrown if leave i64.const 0 return end "),
                _ => write!(out, "global.get thrown if leave br {handler} end "),
            };
        }
    }
    out
}

fn function_name(index: usize) -> String {
    format!("f{index}")
}

struct Lower<'a, 'b> {
    output: &'a mut Output<'b>,
    body: String,
    /// Locals that only live between two instructions of one expression.
    scratch: usize,
    loops: usize,
    labels: usize,
    breaks: Vec<String>,
    continues: Vec<String>,
    handlers: Vec<String>,
    throws: bool,
    calls: BTreeSet<usize>,
}

macro_rules! put {
    ($lower:expr, $($format:tt)*) => {{ let _ = write!($lower.body, $($format)*); $lower.body.push(' '); }};
}

fn emit(output: &mut Output, index: usize) -> Result<Function, String> {
    let program = output.program;
    let function = &program.functions[index];
    if function.suspends || function.actor.is_some() {
        return unsupported("a suspending function or an actor");
    }
    let mut lower = Lower {
        output,
        body: String::new(),
        scratch: 0,
        loops: 0,
        labels: 0,
        breaks: Vec::new(),
        continues: Vec::new(),
        handlers: Vec::new(),
        throws: false,
        calls: BTreeSet::new(),
    };
    lower.statements(&function.body)?;
    put!(lower, "i64.const 0");
    let Lower {
        body,
        scratch,
        loops,
        throws,
        calls,
        ..
    } = lower;
    output.throws.insert(index, (throws, calls));
    let mut locals: Vec<(String, Kind)> = (function.parameters..function.locals)
        .map(|local| (format!("v{local}"), Kind::I64))
        .collect();
    locals.extend((0..scratch).map(|index| (format!("t{index}"), Kind::I64)));
    locals.extend((0..loops).map(|index| (format!("n{index}"), Kind::I64)));
    locals.push(("p".into(), Kind::I32));
    Ok(Function {
        name: function_name(index),
        signature: Signature {
            parameters: vec![Kind::I64; function.parameters],
            result: Some(Kind::I64),
        },
        parameters: (0..function.parameters).map(|local| format!("v{local}")).collect(),
        locals,
        body,
    })
}

impl Lower<'_, '_> {
    fn label(&mut self, kind: &str) -> String {
        self.labels += 1;
        format!("{kind}{}", self.labels)
    }

    /// Moves `count` values from the stack to scratch locals, the last one to `t{count-1}`.
    fn take(&mut self, count: usize) {
        self.scratch = self.scratch.max(count);
        for index in (0..count).rev() {
            put!(self, "local.set t{index}");
        }
    }

    fn all(&mut self, values: &[Value]) -> Result<(), String> {
        values.iter().try_for_each(|value| self.value(value))
    }

    fn fail_if(&mut self) {
        put!(self, "if failed unreachable end");
    }

    /// An object with the values on the stack as its fields.
    fn object(&mut self, schema: i64, fields: usize) {
        self.take(fields);
        put!(
            self,
            "i32.const {} call alloc local.tee p i64.const {schema} i64.store",
            8 + 8 * fields
        );
        for index in 0..fields {
            put!(self, "local.get p local.get t{index} i64.store offset={}", 8 + 8 * index);
        }
        put!(self, "local.get p i64.extend_i32_u");
    }

    fn call(&mut self, function: usize) {
        self.output.wanted.insert(function);
        let handler = self.handlers.last().cloned().unwrap_or_default();
        if handler.is_empty() {
            self.calls.insert(function);
        }
        put!(self, "call {} ?{function}:{handler}", function_name(function));
    }

    fn import(&mut self, name: &'static str) {
        self.output.imports.insert(name);
        put!(self, "call {name}");
    }

    fn condition(&mut self, value: &Value) -> Result<(), String> {
        self.value(value)?;
        put!(self, "i32.wrap_i64");
        Ok(())
    }

    fn value(&mut self, value: &Value) -> Result<(), String> {
        match value {
            Value::Int(value) => put!(self, "i64.const {value}"),
            Value::Text(text) => {
                let address = self.output.text(text);
                put!(self, "i64.const {address}");
            }
            Value::Local(index) => put!(self, "local.get v{index}"),
            Value::Unary(Unary::Not, operand) => {
                self.value(operand)?;
                put!(self, "i64.const 1 i64.xor");
            }
            Value::Unary(Unary::Negate, operand) => {
                self.value(operand)?;
                self.take(1);
                put!(self, "local.get t0 i64.const {} i64.eq", i64::MIN);
                self.fail_if();
                put!(self, "i64.const 0 local.get t0 i64.sub");
            }
            Value::Binary(op, left, right) => self.binary(*op, left, right)?,
            Value::Choose(condition, yes, no) => {
                self.condition(condition)?;
                put!(self, "if choose =>i64");
                self.value(yes)?;
                put!(self, "else");
                self.value(no)?;
                put!(self, "end");
            }
            Value::New(class, _, fields) => {
                self.all(fields)?;
                self.object(*class as i64 + 1, fields.len());
            }
            Value::Product(schema, fields) => {
                self.all(fields)?;
                self.object(*schema, fields.len());
            }
            Value::Sum(schema, tag, payload) => {
                put!(self, "i64.const {schema} i64.const {tag}");
                match payload {
                    Some(payload) => self.value(payload)?,
                    None => put!(self, "i64.const 0"),
                }
                put!(self, "call sum");
            }
            Value::SumTest(_, tag, sum) => {
                self.value(sum)?;
                put!(self, "i32.wrap_i64 i64.load offset=8 i64.const {tag} i64.eq i64.extend_i32_u");
            }
            Value::SumUnwrap(_, tag, sum) => {
                self.value(sum)?;
                self.take(1);
                put!(self, "local.get t0 i32.wrap_i64 i64.load offset=8 i64.const {tag} i64.ne");
                self.fail_if();
                put!(self, "local.get t0 i32.wrap_i64 i64.load offset=16");
            }
            Value::SumUnwrapOr(_, sum, fallback) => {
                self.value(sum)?;
                self.value(fallback)?;
                self.take(2);
                put!(
                    self,
                    "local.get t0 i32.wrap_i64 i64.load offset=16 local.get t1 \
                     local.get t0 i32.wrap_i64 i64.load offset=8 i64.const 1 i64.eq select"
                );
            }
            Value::InterfaceCast(object) => self.value(object)?,
            Value::InterfaceCall(targets, receiver, arguments) => {
                self.value(receiver)?;
                self.all(arguments)?;
                let count = arguments.len() + 1;
                self.take(count);
                let done = self.label("called");
                put!(self, "block {done} =>i64");
                for (class, function) in targets.list() {
                    put!(self, "local.get t0 i32.wrap_i64 i64.load i64.const {} i64.eq if class", class + 1);
                    (0..count).for_each(|index| put!(self, "local.get t{index}"));
                    self.call(function);
                    put!(self, "br {done} end");
                }
                put!(self, "unreachable end");
            }
            Value::Field(_, field, object) | Value::TextField(_, field, object) => {
                self.value(object)?;
                put!(self, "i32.wrap_i64 i64.load offset={}", 8 + 8 * field);
            }
            Value::Call(function, arguments) => {
                self.all(arguments)?;
                self.call(*function);
            }
            Value::CallOrdered(function, arguments, slots) => {
                self.all(arguments)?;
                self.take(arguments.len());
                for slot in 0..arguments.len() {
                    let at = slots.iter().position(|known| *known == slot).ok_or("E_NOMINAL_ARGUMENT_ORDER")?;
                    put!(self, "local.get t{at}");
                }
                self.call(*function);
            }
            Value::ProductIndex(_, count, product, index) => {
                self.value(product)?;
                self.value(index)?;
                self.take(2);
                put!(self, "local.get t1 i64.const {count} i64.ge_u");
                self.fail_if();
                put!(
                    self,
                    "local.get t0 i32.wrap_i64 local.get t1 i32.wrap_i64 i32.const 3 i32.shl i32.add i64.load offset=8"
                );
            }
            Value::ArrayNew(elements) => {
                self.all(elements)?;
                self.take(elements.len());
                // `t` may be used again by an enclosing value only after this.
                let array = elements.len();
                self.scratch = self.scratch.max(array + 1);
                put!(self, "call array_new local.set t{array}");
                for index in 0..elements.len() {
                    put!(self, "local.get t{array} local.get t{index} call array_add");
                }
                put!(self, "local.get t{array}");
            }
            Value::ArraySize(array) => {
                self.value(array)?;
                put!(self, "i32.wrap_i64 i64.load");
            }
            Value::ArrayGet(array, index) => {
                self.value(array)?;
                self.value(index)?;
                put!(self, "call array_get");
            }
            Value::ArrayGetCopy(schema, array, index) => {
                self.value(array)?;
                self.value(index)?;
                self.take(2);
                put!(self, "local.get t1 local.get t0 i32.wrap_i64 i64.load i64.lt_u if some =>i64");
                put!(
                    self,
                    "i64.const {schema} i64.const 1 local.get t0 local.get t1 call array_get call sum else"
                );
                put!(self, "i64.const {schema} i64.const 0 i64.const 0 call sum end")
            }
            Value::ArrayAdd(array, element, _) | Value::FlatArrayAdd(_, array, element) => {
                self.value(array)?;
                self.value(element)?;
                put!(self, "call array_add i64.const 0");
            }
            Value::ArraySet(array, index, element, _) | Value::FlatArraySet(_, array, index, element) => {
                self.value(array)?;
                self.value(index)?;
                self.value(element)?;
                put!(self, "call array_set i64.const 0");
            }
            Value::ArrayPop(schema, array) => {
                self.value(array)?;
                put!(self, "i64.const {schema} call array_pop");
            }
            Value::TextLength(text) => {
                self.value(text)?;
                put!(self, "call text_length");
            }
            Value::TextCodepoints(text) => {
                self.value(text)?;
                put!(self, "call text_codepoints");
            }
            Value::TextFromCodepoints(schema, array) => {
                self.value(array)?;
                put!(self, "i64.const {schema} call text_from_codepoints");
            }
            Value::StartsWith(text, part) => self.pair(text, part, "text_starts")?,
            Value::TextContains(text, part) => self.pair(text, part, "text_contains")?,
            Value::TextSplit(text, part) => self.pair(text, part, "text_split")?,
            Value::Replace(text, part, with) => {
                self.value(text)?;
                self.pair(part, with, "text_replace")?;
            }
            Value::ToText(ty, value) => {
                self.value(value)?;
                self.append_text(*ty)?;
            }
            Value::Print(ty, stderr, newline, value) => {
                if *stderr {
                    return unsupported("printing to stderr");
                }
                self.value(value)?;
                self.append_text(*ty)?;
                self.take(1);
                put!(
                    self,
                    "local.get t0 i32.wrap_i64 i32.const 8 i32.add local.get t0 i32.wrap_i64 i32.load"
                );
                self.import("print_str");
                if *newline {
                    self.import("print_newline");
                }
                put!(self, "i64.const 0");
            }
            Value::Process(ProcessOp::UniqueId) => return unsupported("process.unique_id"),
            Value::Process(ProcessOp::MonotonicNs) => self.import("monotonic_ns"),
            Value::Process(ProcessOp::UnixMs) => self.import("unix_ms"),
            Value::Block(code, result) => {
                self.statements(code)?;
                self.value(result)?;
            }
            Value::Http(..) | Value::HttpServe(..) => return unsupported("HTTP"),
            Value::Cli(..) | Value::CliStaticSelect(..) | Value::CliMixedSelect(..) => {
                return unsupported("a host input, file or actor operation");
            }
            Value::TaskSpawn(..) | Value::TaskSpawnV2(..) | Value::TaskSpawnV3(..) | Value::ChannelNew(..) => {
                return unsupported("a task or channel");
            }
            Value::SuspCall(..) | Value::TrapAwait(..) | Value::Await(..) => return unsupported("await"),
            Value::StreamSink(..) | Value::PipeOpen(..) => return unsupported("a stream"),
            Value::StateGuard(..) | Value::ActorInline(..) => return unsupported("actor state"),
            Value::Row(..) => return Err("E_NOMINAL_ROW_PLACE".into()),
        }
        Ok(())
    }

    fn pair(&mut self, left: &Value, right: &Value, function: &str) -> Result<(), String> {
        self.value(left)?;
        self.value(right)?;
        put!(self, "call {function}");
        Ok(())
    }

    fn append_text(&mut self, ty: Ty) -> Result<(), String> {
        match ty {
            Ty::Text => {}
            Ty::Int => put!(self, "call text_from_int"),
            Ty::Bool => {
                let (yes, no) = (self.output.text("true"), self.output.text("false"));
                put!(self, "i32.wrap_i64 if choose =>i64 i64.const {yes} else i64.const {no} end");
            }
            _ => return unsupported("this value as text"),
        }
        Ok(())
    }

    fn binary(&mut self, op: Binary, left: &Value, right: &Value) -> Result<(), String> {
        if matches!(op, Binary::And | Binary::Or) {
            self.condition(left)?;
            put!(self, "if choose =>i64");
            if op == Binary::Or {
                put!(self, "i64.const 1 else");
                self.value(right)?;
            } else {
                self.value(right)?;
                put!(self, "else i64.const 0");
            }
            put!(self, "end");
            return Ok(());
        }
        self.value(left)?;
        self.value(right)?;
        match op {
            Binary::Add | Binary::Sub => {
                // It overflowed when the sign cannot come from these operands.
                self.take(2);
                self.scratch = self.scratch.max(3);
                let (code, other) = if op == Binary::Add { ("add", "t2") } else { ("sub", "t1") };
                put!(self, "local.get t0 local.get t1 i64.{code} local.set t2");
                put!(self, "local.get t0 local.get {other} i64.xor");
                match op {
                    Binary::Add => put!(self, "local.get t1 local.get t2 i64.xor"),
                    _ => put!(self, "local.get t0 local.get t2 i64.xor"),
                }
                put!(self, "i64.and i64.const 0 i64.lt_s");
                self.fail_if();
                put!(self, "local.get t2");
            }
            Binary::Mul => put!(self, "call mul"),
            // These trap on zero, and division also on the one quotient that does not fit.
            Binary::Div => put!(self, "i64.div_s"),
            Binary::Rem => put!(self, "i64.rem_s"),
            Binary::Mod => put!(self, "call mod"),
            Binary::BitAnd => put!(self, "i64.and"),
            Binary::BitXor => put!(self, "i64.xor"),
            Binary::ShiftLeft | Binary::LogicalShiftRight | Binary::ArithmeticShiftRight => {
                self.take(2);
                put!(self, "local.get t1 i64.const 63 i64.gt_u");
                self.fail_if();
                let code = match op {
                    Binary::ShiftLeft => "shl",
                    Binary::LogicalShiftRight => "shr_u",
                    _ => "shr_s",
                };
                put!(self, "local.get t0 local.get t1 i64.{code}");
            }
            Binary::Eq | Binary::Ne | Binary::Lt | Binary::Le | Binary::Gt | Binary::Ge => {
                let code = match op {
                    Binary::Eq => "eq",
                    Binary::Ne => "ne",
                    Binary::Lt => "lt_s",
                    Binary::Le => "le_s",
                    Binary::Gt => "gt_s",
                    _ => "ge_s",
                };
                put!(self, "i64.{code} i64.extend_i32_u");
            }
            Binary::Concat => put!(self, "call text_concat"),
            Binary::TextEq => put!(self, "call text_equal"),
            Binary::TextNe => put!(self, "call text_equal i64.const 1 i64.xor"),
            Binary::And | Binary::Or => unreachable!(),
        }
        Ok(())
    }

    /// The body of a loop, with `continue` leaving `round` and `break` leaving `exit`.
    fn round(&mut self, body: &[Instruction], round: &str, exit: &str) -> Result<(), String> {
        self.breaks.push(exit.into());
        self.continues.push(round.into());
        put!(self, "block {round}");
        self.statements(body)?;
        put!(self, "end");
        self.breaks.pop();
        self.continues.pop();
        Ok(())
    }

    fn statements(&mut self, code: &[Instruction]) -> Result<(), String> {
        for instruction in code {
            match instruction {
                Instruction::Cover(_) => {}
                Instruction::Let(index, value) | Instruction::Set(index, value) => {
                    self.value(value)?;
                    put!(self, "local.set v{index}");
                }
                Instruction::SetField(_, field, ty, object, value, moved) => {
                    self.value(object)?;
                    self.value(value)?;
                    self.take(2);
                    let offset = 8 + 8 * field;
                    if matches!(ty, Ty::Array(_)) {
                        // One array cannot be both the old and the new owner.
                        self.scratch = self.scratch.max(3);
                        put!(
                            self,
                            "local.get t0 i32.wrap_i64 i64.load offset={offset} local.tee t2 local.get t1 i64.eq"
                        );
                        self.fail_if();
                        if !moved {
                            put!(self, "local.get t2 call array_drop");
                        }
                    }
                    put!(self, "local.get t0 i32.wrap_i64 local.get t1 i64.store offset={offset}");
                }
                Instruction::For(init, condition, step, body, scratch) => {
                    if *scratch != LoopScratch::None {
                        return unsupported("a loop over host input");
                    }
                    let (exit, next, round) = (self.label("exit"), self.label("next"), self.label("round"));
                    self.statements(init)?;
                    put!(self, "block {exit} loop {next}");
                    self.condition(condition)?;
                    put!(self, "i32.eqz br_if {exit}");
                    self.round(body, &round, &exit)?;
                    self.statements(step)?;
                    put!(self, "br {next} end end");
                }
                Instruction::ForEach(array, counter, element, source, body) => {
                    let (exit, next, round) = (self.label("exit"), self.label("next"), self.label("round"));
                    // The length when the loop starts.
                    let length = self.loops;
                    self.loops += 1;
                    self.value(source)?;
                    put!(self, "local.tee v{array} i32.wrap_i64 i64.load local.set n{length}");
                    put!(self, "i64.const 0 local.set v{counter} block {exit} loop {next}");
                    put!(self, "local.get v{counter} local.get n{length} i64.ge_u br_if {exit}");
                    put!(self, "local.get v{array} local.get v{counter} call array_get local.set v{element}");
                    self.round(body, &round, &exit)?;
                    put!(
                        self,
                        "local.get v{counter} i64.const 1 i64.add local.set v{counter} br {next} end end"
                    );
                }
                Instruction::Loop(body, _) => {
                    let (exit, next, round) = (self.label("exit"), self.label("next"), self.label("round"));
                    put!(self, "block {exit} loop {next}");
                    self.round(body, &round, &exit)?;
                    put!(self, "br {next} end end");
                }
                Instruction::Break | Instruction::Continue => {
                    let targets = if matches!(instruction, Instruction::Break) {
                        &self.breaks
                    } else {
                        &self.continues
                    };
                    let target = targets.last().cloned().ok_or("E_NOMINAL_LOOP_TARGET")?;
                    put!(self, "br {target}");
                }
                Instruction::Try(body, failure, catch) => {
                    let (handler, done) = (self.label("catch"), self.label("tried"));
                    put!(self, "block {done} block {handler}");
                    self.handlers.push(handler);
                    let tried = self.statements(body);
                    self.handlers.pop();
                    tried?;
                    put!(self, "br {done} end i32.const 0 global.set thrown i64.const 0 local.set v{failure}");
                    self.statements(catch)?;
                    put!(self, "end");
                }
                Instruction::Throw(message) => {
                    self.value(message)?;
                    put!(self, "drop i32.const 1 global.set thrown");
                    match self.handlers.last() {
                        Some(handler) => put!(self, "br {handler}"),
                        None => {
                            self.throws = true;
                            put!(self, "i64.const 0 return");
                        }
                    }
                }
                Instruction::Panic(message) => {
                    self.value(message)?;
                    put!(self, "drop unreachable");
                }
                Instruction::Return(value) => {
                    match value {
                        Some(value) => self.value(value)?,
                        None => put!(self, "i64.const 0"),
                    }
                    put!(self, "return");
                }
                Instruction::If(condition, yes, no) => {
                    self.condition(condition)?;
                    put!(self, "if choose");
                    self.statements(yes)?;
                    if !no.is_empty() {
                        put!(self, "else");
                        self.statements(no)?;
                    }
                    put!(self, "end");
                }
                Instruction::Eval(value) => {
                    self.value(value)?;
                    put!(self, "drop");
                }
            }
        }
        Ok(())
    }
}
