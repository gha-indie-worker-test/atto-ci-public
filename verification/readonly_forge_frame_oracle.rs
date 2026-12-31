//! Closed Forge readonly fixture prologue/epilogue evidence.
//! Not a general machine-code analyzer; excludes host caller and traps.
use std::{env,fs,io::Read,path::Path,process::ExitCode};
const LIMIT:u64=1024*1024;
fn expected(fixture:&str)->Option<usize>{
    match fixture{"ordinary"|"leaf"=>Some(16),"wide"=>Some(32),_=>None}
}
fn check(arch:&str,fixture:&str,asm:&str)->Result<usize,String>{
    let aligned=expected(fixture).ok_or("unknown fixture")?;
    let lines:Vec<_>=asm.lines().map(str::trim).filter(|l|!l.is_empty()).collect();
    let roots:Vec<_>=lines.iter().enumerate().filter_map(|(i,l)|(*l=="oresforge_entry:").then_some(i)).collect();
    if roots.len()!=1{return Err("missing or duplicate root".into())}
    let i=roots[0];
    let body=&lines[i+1..];
    let (entry,exit,peak):(Vec<String>,Vec<String>,usize)=match arch{
        "x86_64"=>(vec!["pushq %r12".into(),"pushq %r13".into(),format!("subq ${}, %rsp",aligned+8),"movq %rsp, %r12".into()],
                    vec![format!("addq ${}, %rsp",aligned+8),"popq %r13".into(),"popq %r12".into(),"ret".into()],aligned+32),
        "arm64"=>(vec!["stp x29, x30, [sp, #-16]!".into(),"stp x19, x20, [sp, #-16]!".into(),format!("sub sp, sp, #{aligned}"),"mov x19, sp".into()],
                   vec![format!("add sp, sp, #{aligned}"),"ldp x19, x20, [sp], #16".into(),"ldp x29, x30, [sp], #16".into(),"ret".into()],aligned+32),
        _=>return Err("unknown architecture".into())
    };
    if !body.starts_with(&entry.iter().map(String::as_str).collect::<Vec<_>>()){
        return Err("unexpected fixture prologue".into())
    }
    let end=body.iter().position(|l|*l==".Lro_overflow:").ok_or("missing overflow label")?;
    if !body[..end].ends_with(&exit.iter().map(String::as_str).collect::<Vec<_>>()){
        return Err("unexpected fixture epilogue".into())
    }
    // Inspect only the emitted fixture's expected frame patterns; helper
    // instruction semantics and every machine-code stack effect are not proved.
    Ok(peak)
}
fn run()->Result<(),String>{
    let a:Vec<_>=env::args_os().collect();
    if a.len()!=4{return Err("usage: forge-frame-oracle ARCH FIXTURE ASSEMBLY".into())}
    let arch=a[1].to_str().ok_or("invalid arch")?;
    let fixture=a[2].to_str().ok_or("invalid fixture")?;
    let mut bytes=Vec::new();
    fs::File::open(Path::new(&a[3])).map_err(|e|e.to_string())?.take(LIMIT+1).read_to_end(&mut bytes).map_err(|e|e.to_string())?;
    if bytes.len() as u64>LIMIT{return Err("assembly exceeds limit".into())}
    let asm=String::from_utf8(bytes).map_err(|_|"invalid UTF-8")?;
    let peak=check(arch,fixture,&asm)?;
    println!("FORGE_FRAME_PATTERN_PASS arch={arch} fixture={fixture} modeled_guest_peak_bytes={peak}");
    Ok(())
}
fn main()->ExitCode{match run(){Ok(())=>ExitCode::SUCCESS,Err(e)=>{eprintln!("{e}");ExitCode::FAILURE}}}
#[cfg(test)]
mod tests{
    use super::*;
    const X:&str="oresforge_entry:\npushq %r12\npushq %r13\nsubq $24, %rsp\nmovq %rsp, %r12\ncall .Lro_0\naddq $24, %rsp\npopq %r13\npopq %r12\nret\n.Lro_overflow:\nud2\n";
    const A:&str="oresforge_entry:\nstp x29, x30, [sp, #-16]!\nstp x19, x20, [sp, #-16]!\nsub sp, sp, #16\nmov x19, sp\nbl .Lro_0\nadd sp, sp, #16\nldp x19, x20, [sp], #16\nldp x29, x30, [sp], #16\nret\n.Lro_overflow:\nbrk #0\n";
    #[test]fn known_patterns(){assert_eq!(check("x86_64","ordinary",X),Ok(48));assert_eq!(check("arm64","leaf",A),Ok(48));assert_eq!(check("arm64","wide",&A.replace("sub sp, sp, #16","sub sp, sp, #32").replace("add sp, sp, #16","add sp, sp, #32")),Ok(64));}
    #[test]fn inconsistent_patterns(){for x in [X.replace("subq $24","subq $16"),X.replace("addq $24","addq $16"),format!("{X}\noresforge_entry:")]{assert!(check("x86_64","ordinary",&x).is_err())}assert!(check("arm64","ordinary",X).is_err());assert!(check("x86_64","unknown",X).is_err());}
}
