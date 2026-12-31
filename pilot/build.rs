#![forbid(unsafe_code)]
use atto_assembly::structured::{self, Function, Instruction::{self,*}};
use std::{env, fs, path::PathBuf, process::Command};

// Closed ASCII grammar for a trusted synchronous, host-free fixture.
// Limit source length and nesting before recursive descent.
struct Parser<'a> {
    rest: &'a str,
    code: Vec<Instruction>,
}
impl Parser<'_> {
    fn eat(&mut self, token: &str) -> bool {
        self.rest = self.rest.trim_start();
        if let Some(tail) = self.rest.strip_prefix(token) {
            self.rest = tail;
            true
        } else { false }
    }

    fn expression(&mut self, min: u8, depth: u8) -> Option<i32> {
        if depth > 32 { return None; }
        let mut lhs = if self.eat("(") {
            let value = self.expression(0,depth+1)?;
            if !self.eat(")") { return None; }
            value
        } else {
            let len = self.rest.bytes().take_while(u8::is_ascii_digit).count();
            let value = self.rest[..len].parse::<i32>().ok()?;
            self.rest = &self.rest[len..];
            self.code.push(Const(value));
            value
        };
        loop {
            self.rest = self.rest.trim_start();
            let (prec,op) = match self.rest.as_bytes().first() {
                Some(b'+') => (1,2),
                Some(b'-') => (1,3),
                Some(b'*') => (2,4),
                _ => break,
            };
            if prec < min { break; }
            self.rest = &self.rest[1..];
            let rhs = self.expression(prec+1,depth+1)?;
            lhs = match op {
                2 => lhs.checked_add(rhs)?,
                3 => lhs.checked_sub(rhs)?,
                _ => lhs.checked_mul(rhs)?,
            };
            self.code.push(Binary(op));
        }
        Some(lhs)
    }
}

fn compile(source: &str) -> Option<Vec<u8>> {
    if source.len() > 1024 || !source.is_ascii() { return None; }
    let mut p = Parser { rest:source, code:vec![Const(0)] };
    for token in ["pub ", "fnc ", "main", "(", ")", ":", "int", "{", "return "] {
        if !p.eat(token) { return None; }
    }
    p.expression(0,0)?;
    if !p.eat(";") || !p.eat("}") || !p.rest.trim().is_empty() { return None; }
    p.code.extend([Store,Const(0),Load]);
    structured::encode(&[Function {parameters:0,locals:0,instructions:p.code}]).ok()
}

fn main() {
    assert_eq!(env::var("HOST").unwrap(),env::var("TARGET").unwrap());
    println!("cargo:rerun-if-changed=program.atto");
    for bad in ["2147483647 + 1", "7 / 0", "unknown", "true"] {
        assert!(compile(&format!("pub fnc main(): int {{ return {bad}; }}")).is_none());
    }
    assert!(compile("pub fnc main(): int { return 42; } trailing").is_none());
    assert!(compile("pub fnc main(): int { return 2147483647 + 1 - 1; }").is_none());
    let b = compile(include_str!("program.atto")).expect("unsupported Atto subset");
    assert_eq!(structured::encode(&structured::decode(&b).unwrap()).unwrap(),b);
    let obj = atto_assembly_cranelift::compile_with_limit(&b,64).unwrap();
    let dir = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    fs::write(dir.join("program.atab"),b).unwrap();
    fs::write(dir.join("program.o"),obj).unwrap();
    assert!(Command::new("ar").current_dir(&dir).args(["rcs","libguest.a","program.o"]).status().unwrap().success());
    println!("cargo:rustc-link-search=native={}",dir.display());
    println!("cargo:rustc-link-lib=static=guest");
}
