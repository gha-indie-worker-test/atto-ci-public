#![allow(dead_code)]
mod frontend;
fn main(){
    let path=std::env::args().last().unwrap();
    let input=std::fs::read_to_string(path).unwrap();
    if let Err(e)=frontend::parse(&input){eprintln!("{e}");std::process::exit(1)}
    println!("parsed");
}
