//! Link only trusted objects generated from the adjacent closed guest.
extern "C" {
    fn atto_checkpoint_step(pc: i64, state: i64, mail: i64, out: *mut i64) -> i64;
}
fn check(pc: i64, state: i64, mail: i64, want: (i64, i64)) {
    let mut output = 31337;
    // SAFETY: the trusted scalar profile receives one aligned i64 output
    // pointer for the duration of this call. It never retains the pointer.
    let status = unsafe { atto_checkpoint_step(pc, state, mail, &mut output) };
    assert_eq!(
        (status, output),
        want,
        "pc={pc}, state={state}, mail={mail}"
    );
}
fn main() {
    let values = [
        i64::MIN,
        i64::MIN + 1,
        -42,
        -1,
        0,
        1,
        42,
        i64::MAX - 1,
        i64::MAX,
    ];
    let mut cases = 0;
    for state in values {
        for mail in values {
            let next = if cfg!(subtract) {
                state.checked_sub(mail)
            } else {
                state.checked_add(mail)
            };
            check(0, state, mail, next.map(|n| (1, n)).unwrap_or((-2, 31337)));
            check(1, state, mail, (0, state));
            check(-1, state, mail, (-1, 31337));
            check(2, state, mail, (-1, 31337));
            cases += 4;
        }
    }
    println!("PASS {cases} native ABI cases");
}
