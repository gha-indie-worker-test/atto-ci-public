//! An actor's private heap is reclaimed after every receive.
//!
//! atto-spec chapter 27: memory a turn no longer needs is reclaimed at a
//! deterministic point and scrubbed before it is reused. In this profile actor
//! fields and mail are `int` or `bool`, so nothing a receive allocates can
//! outlive it. Without the reclaim an actor that joins Strings fails with
//! panic 3 (heap exhausted) after a few thousand messages.
use std::io::Write;
use std::process::{Command, Stdio};

/// Runs `main`, then `turns` receives on the first spawned actor with the mail
/// values 0, 1, 2, ... A failing turn prints `panic <code> at <turn>`.
/// `held` is the number of nonzero bytes after the literals: what the last
/// receive left behind in the actor's memory.
const HOST: &str = r#"
const fs = require('node:fs');
const turns = Number(process.argv[1]);
const bytes = fs.readFileSync(0);
if (!WebAssembly.validate(bytes)) throw Error('invalid guest wasm');
const module = new WebAssembly.Module(bytes);
const actors = [];
let line = '', last = '', printed = 0;
const text = new TextDecoder();
function start() {
  const h = {}, seen = new Set();
  let ticket = 0n;
  const atto = {
    print_i64: v => { line += v; },
    print_bool: v => { line += v ? 'true' : 'false'; },
    print_f64: v => { line += v; },
    print_str: (p, n) => { line += text.decode(new Uint8Array(h.inst.exports.memory.buffer, p, n)); },
    print_newline: () => { last = line; line = ''; printed++; },
    actor_spawn: type => { const inst = start(); inst.exports.actor_init(type); actors.push({type, inst}); return actors.length - 1; },
    actor_send: () => {},
    // The rule of tests/browser/state-runtime.mjs: an address is registered once.
    state_register: p => { if (seen.has(p)) throw Error('state pointer reused'); seen.add(p); },
    state_enter: () => ++ticket,
    state_leave: () => {},
  };
  const need = WebAssembly.Module.imports(module).map(i => [i.name, atto[i.name]]);
  h.inst = new WebAssembly.Instance(module, {atto: Object.fromEntries(need)});
  return h.inst;
}
const main = start();
const result = main.exports.main?.();
if (!actors.length) { const inst = start(); inst.exports.actor_init(0); actors.push({type: 0, inst}); }
const {type, inst} = actors[0];
const memory = new Uint8Array(inst.exports.memory.buffer);
const fresh = memory.slice();
let outcome = 'ok';
for (let i = 0; i < turns; i++) {
  try { inst.exports.actor_receive(type, BigInt(i), BigInt(i)); }
  catch (e) { outcome = `panic ${inst.exports.panic_code.value} at ${i}`; break; }
}
let held = 0;
for (let i = 0; i < memory.length; i++) if (memory[i] !== fresh[i]) held++;
console.log(`${outcome} | main ${result} | printed ${printed} | last ${last} | held ${held}`);
"#;

fn run(source: &str, turns: u32) -> String {
    let wasm = atto_compiler::compile(source).unwrap_or_else(|e| panic!("does not compile: {e}"));
    let mut node = Command::new("node")
        .args(["-e", HOST, &turns.to_string()])
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped())
        .spawn().expect("node is required for guest tests");
    node.stdin.take().unwrap().write_all(&wasm).unwrap();
    let out = node.wait_with_output().unwrap();
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8(out.stdout).unwrap().trim().to_owned()
}

const JOIN: &str = r#"
define actor Log as
  let int count = 0;
  receive(ActorMail<int> mail): void {
    val String kind = mail.value < 500 ? "low" : "high";
    self.handle_state(critical-write |s| -> { s.count = s.count + 1; });
    stdio.println("a message that carries a " + kind + " number");
  }
end
pub fnc main(): int { val a = spawn Log(); a.send(1); return 0; }
"#;

#[test]
fn strings_joined_in_a_receive_are_reclaimed_after_it() {
    // Joins about 7 MB in total through a 1 MiB memory.
    assert_eq!(run(JOIN, 100_000),
        "ok | main 0 | printed 100000 | last a message that carries a high number | held 0");
}

#[test]
fn a_receive_that_reads_its_string_after_many_turns_sees_its_own_text() {
    // Growing text: the size differs per turn, so a wrong mark or a missed
    // byte would show as another turn's text.
    let source = r#"
define actor Grow as
  receive(ActorMail<int> mail): void {
    let String s = "x";
    for (let int i = 0; i < 40; i = i + 1) { s = s + "ab"; }
    stdio.println(s);
  }
end
pub fnc main(): int { val a = spawn Grow(); a.send(1); return 0; }
"#;
    assert_eq!(run(source, 5_000),
        format!("ok | main 0 | printed 5000 | last x{} | held 0", "ab".repeat(40)));
}

#[test]
fn one_receive_still_fails_when_it_needs_more_than_the_memory() {
    // Reclaiming between turns must not hide exhaustion inside one turn.
    let source = r#"
define actor Big as
  receive(ActorMail<int> mail): void {
    let String s = "0123456789abcdef";
    for (let int i = 0; i < 20; i = i + 1) { s = s + s; }
    stdio.println("unreachable");
  }
end
pub fnc main(): int { val a = spawn Big(); a.send(1); return 0; }
"#;
    let out = run(source, 1);
    assert!(out.starts_with("panic 3 at 0 | main 0 | printed 0 "), "{out}");
}

/// An actor that joins Strings, beside other features of the same module.
fn beside(rest: &str) -> String {
    let actor = JOIN.split("pub fnc main").next().unwrap();
    run(&format!("{rest}\n{actor}\n{}", if rest.contains(" main()") { "" } else {
        "pub fnc main(): int { val a = spawn Log(); a.send(1); return 0; }"
    }), 50_000)
}

const JOINED: &str = "printed 50000 | last a message that carries a high number | held 0";

#[test]
fn an_actor_is_reclaimed_beside_a_generator() {
    let out = beside(r#"
fnc *gen values(): Generator<int> { yield 20; yield 22; }
pub fnc main(): int {
  val a = spawn Log(); a.send(1);
  let sum = 0;
  for value in values() do
    sum += value;
  done
  return sum;
}"#);
    assert_eq!(out, format!("ok | main 42 | {JOINED}"));
}

#[test]
fn an_actor_is_reclaimed_beside_a_suspending_main() {
    // The host drives a task main through another ABI; here only the actor runs.
    let out = beside(r#"
susp fnc work(int n): int { await sleeper(1ms); return n; }
pub susp fnc main(): int { val a = spawn Log(); a.send(1); val x = await work(2); return x; }"#);
    assert_eq!(out, format!("ok | main undefined | {JOINED}"));
}

const COUNTER: &str = r#"
define state container Counter as
  state { let int count: 0; }
  pub increment(int amount): void {
    handle_state(critical |s| -> { s.count = s.count + amount; });
  }
end"#;

#[test]
fn an_actor_is_reclaimed_beside_a_state_container() {
    assert_eq!(beside(COUNTER), format!("ok | main 0 | {JOINED}"));
}

#[test]
fn an_actor_cannot_create_a_state_container() {
    // The host refuses a container address that comes back without being
    // retired. If actors may create containers one day, the reclaim has to
    // retire them first (reclaims_after_receive in src/wasm.rs).
    let error = atto_compiler::compile(&format!(r#"{COUNTER}
define actor Log as
  receive(ActorMail<int> mail): void {{ val counter = new Counter(); counter.increment(2); }}
end
pub fnc main(): int {{ val a = spawn Log(); a.send(1); return 0; }}"#)).unwrap_err();
    assert!(error.to_string().contains("E_ISOLATION"), "{error}");
}
