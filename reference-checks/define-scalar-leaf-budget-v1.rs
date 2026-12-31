//! Standalone Rust port of the historical bounded scalar-leaf reference.
//! No compiler/guest execution or dependency on external crates.
#[derive(Clone, Copy)]
enum Defect { None, EraseUnsupported, Wrap, Dedup, Exclusive }

fn add(a: Option<u8>, b: Option<u8>, limit: u8, defect: Defect) -> Option<u8> {
    let (Some(a), Some(b)) = (a,b) else {
        return if matches!(defect, Defect::EraseUnsupported) { Some(0) } else { None };
    };
    let mut sum = a + b; // both inputs are <= 7 in this reduced model
    if matches!(defect, Defect::Wrap) { sum &= 7; }
    if matches!(defect, Defect::Dedup) && a == b { sum = a; }
    let ok = if matches!(defect, Defect::Exclusive) { sum < limit }
        else { sum <= limit && sum <= 7 };
    ok.then_some(sum)
}
fn oracle(a: Option<u8>, b: Option<u8>, c: Option<u8>, limit: u8) -> Option<u8> {
    let total = u16::from(a?) + u16::from(b?) + u16::from(c?);
    (total <= u16::from(limit)).then_some(total as u8)
}
fn main() {
    let mut cases = 0u32;
    let mut mutants = [0u32;4];
    let defects = [Defect::EraseUnsupported,Defect::Wrap,Defect::Dedup,Defect::Exclusive];
    for limit in 1..=7u8 {
        let inputs: Vec<Option<u8>> = std::iter::once(None).chain((0..=limit).map(Some)).collect();
        for &a in &inputs { for &b in &inputs { for &c in &inputs {
            let want = oracle(a,b,c,limit);
            assert_eq!(add(add(a,b,limit,Defect::None),c,limit,Defect::None),want);
            for (i,&defect) in defects.iter().enumerate() {
                if add(add(a,b,limit,defect),c,limit,defect) != want { mutants[i]+=1; }
            }
            cases+=1;
        }}}
    }
    assert_eq!(cases,2016);
    assert_eq!(mutants,[1267,646,200,119]);
    println!("RUST_LEAF_REFERENCE_PASS cases={cases} erase={} wrap={} dedup={} exclusive={}",mutants[0],mutants[1],mutants[2],mutants[3]);
}
