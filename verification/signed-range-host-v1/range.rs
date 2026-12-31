use std::io::{self, BufRead};

fn main() {
    let (mut n, mut m1, mut m2, mut m3) = (0usize, 0usize, 0usize, 0usize);
    for line in io::stdin().lock().lines() {
        let line = line.expect("input read");
        let mut fields = line.split_whitespace();
        let x: i64 = fields.next().unwrap().parse().unwrap();
        let l: i64 = fields.next().unwrap().parse().unwrap();
        let h: i64 = fields.next().unwrap().parse().unwrap();
        let e = match fields.next() { Some("0") => false, Some("1") => true, _ => panic!("oracle bit") };
        assert!(fields.next().is_none());
        let (ux, ul, uh) = (x as u64, l as u64, h as u64);
        let d = ux.wrapping_sub(ul);
        let s = uh.wrapping_sub(ul);
        let sign = 1u64 << 63;
        assert_eq!(l <= h && d <= s, e, "distance case {n}");
        assert_eq!((ul ^ sign) <= (ux ^ sign) && (ux ^ sign) <= (uh ^ sign), e, "bias case {n}");
        m1 += usize::from((d <= s) != e);
        m2 += usize::from((l <= h && d < s) != e);
        m3 += usize::from((ul <= ux && ux <= uh) != e);
        n += 1;
    }
    println!("cases={n} mutation_missing_guard={m1} mutation_exclusive={m2} mutation_unsigned={m3}");
    assert_eq!((n, m1, m2, m3), (14096, 4717, 136, 3732));
}
