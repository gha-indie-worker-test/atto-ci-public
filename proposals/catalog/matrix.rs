use std::io::{self,Write};
fn main() {
    let mut stdout=io::BufWriter::new(io::stdout().lock());
    for year in [2013,2014,2015] {
        for rev in [2,3,4] {
            for a in [0,7,8,9,42] {
                for b in [0,7,8,9,42] {
                    for (sa,sb) in [(0,99),(1,1),(99,0)] {
                        let valid=|id:i32| rev==3 && [(7,2014),(8,2015),(9,2014)].contains(&(id,year));
                        let expected=if valid(a) && (!valid(b)||sa>=sb){a}else if valid(b){b}else{0};
                        let src=include_str!("catalog.atto").replace("2014, 3, 8, 99, 7, 1",&format!("{year}, {rev}, {a}, {sa}, {b}, {sb}"));
                        let bytes=atto_compiler::compile(&src).unwrap();
                        stdout.write_all(&(bytes.len() as u32).to_le_bytes()).unwrap();
                        stdout.write_all(&[expected as u8]).unwrap();
                        stdout.write_all(&bytes).unwrap();
                    }
                }
            }
        }
    }
}
