use atto_assembly_validator::{structured::{plan_tenant, Step}, validate};

fn module(log2: u8, effect: u8, body: &[u8]) -> Vec<u8> {
    let mut b = vec![b'A', b'T', b'A', b'B', 4, log2, 1, 0, 1, 1, 1, effect];
    b.extend_from_slice(body);
    b
}
const ZERO: [u8; 5] = [1, 0, 0, 0, 0];
fn cat(parts: &[&[u8]]) -> Vec<u8> { parts.concat() }

#[test]
fn memory_size_is_declared_and_bounded() {
    let body = cat(&[&ZERO, &[255]]);
    for log2 in 0..=255 {
        let result = plan_tenant(&module(log2, 0, &body));
        assert_eq!(result.is_ok(), (8..=20).contains(&log2));
        if let Ok(p) = result { assert_eq!(p.memory, 1 << log2); }
    }
}

#[test]
fn loops_need_an_exit_and_an_empty_stack() {
    let spin = cat(&[&[0x27], &ZERO, &[0x28, 0x25], &ZERO, &[255]]);
    assert!(validate(&module(8, 0, &spin)).is_ok());
    // An exit may sit inside a conditional, or inside a repeat that is unrolled within the loop.
    let nested = cat(&[&[0x27], &ZERO, &[0x23], &ZERO, &[0x28, 0x24, 0x25, 0x26, 3], &ZERO, &[0x28, 0x25, 0x25], &ZERO, &[255]]);
    let p = plan_tenant(&module(8, 0, &nested)).unwrap();
    assert_eq!(p.steps.iter().filter(|s| matches!(s, Step::BreakIf)).count(), 4);
    for bad in [
        cat(&[&[0x27, 0x25], &ZERO, &[255]]),                       // no exit
        cat(&[&ZERO, &[0x28], &ZERO, &[255]]),                      // exit outside a loop
        cat(&[&[0x27], &ZERO, &[0x28], &ZERO, &[0x25, 255]]),       // value left on the back edge
        cat(&[&ZERO, &[0x27], &ZERO, &[0x28, 0x25, 255]]),          // value held across the loop
        cat(&[&[0x27], &ZERO, &ZERO, &[0x28, 0x25], &ZERO, &[255]]), // exit with two values
        cat(&[&[0x27], &ZERO, &[0x28], &ZERO, &[255]]),             // not closed
        cat(&[&[0x27], &ZERO, &[0x28, 0x24, 0x25], &ZERO, &[255]]), // else without if
    ] { assert!(validate(&module(8, 0, &bad)).is_err(), "{bad:?}"); }
    for end in 0..module(8, 0, &nested).len() { assert!(validate(&module(8, 0, &nested)[..end]).is_err()); }
}

#[test]
fn host_calls_need_the_declared_effect() {
    for call in [cat(&[&ZERO, &[0x40, 7]]), cat(&[&ZERO, &ZERO, &[0x41]]), cat(&[&ZERO, &[0x42]])] {
        let body = cat(&[&call, &[255]]);
        assert!(validate(&module(8, 1, &body)).is_ok());
        assert!(validate(&module(8, 0, &body)).is_err());
        assert!(validate(&module(8, 2, &body)).is_err());
    }
    // A caller must declare the effect of what it calls.
    for (caller, ok) in [(0, false), (1, true)] {
        let mut b = vec![b'A', b'T', b'A', b'B', 4, 8, 2, 0, 0, 1, 1];
        b.extend(cat(&[&ZERO, &[0x42, 255], &[0, 0, 1, caller, 0x22, 0, 255]]));
        assert_eq!(validate(&b).is_ok(), ok);
    }
}

#[test]
fn v3_is_unchanged() {
    for op in [0x27u8, 0x28, 0x40, 0x41, 0x42] {
        let mut b = b"ATAB\x03\x01\0\0\x01\0".to_vec();
        b.extend(cat(&[&ZERO, &[op, 255]]));
        assert!(validate(&b).is_err());
    }
    assert!(validate(b"ATAB\x03\x01\0\0\x01\x01\x01\0\0\0\0\xff").is_err());
}
