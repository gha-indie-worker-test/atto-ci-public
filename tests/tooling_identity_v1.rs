//! Host reference model only. Run: rustc --edition=2021 --test tests/tooling_identity_v1.rs -o /tmp/atto-tooling-model && /tmp/atto-tooling-model
//! Not a wire parser, real digest/authentication verifier, or guest conformance result.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Binding {
    schema: u8,
    compiler: u8,
    source: u8,
    config: u8,
    profile: u8,
    artifact: u8,
    manifest: u8,
    map: u8,
}
fn join(expected: Binding, actual: Binding, authenticated: bool, unambiguous: bool) -> bool {
    authenticated && unambiguous && expected.schema == 1 && actual.schema == 1
        && expected == actual
        && [actual.compiler, actual.source, actual.config, actual.profile,
            actual.artifact, actual.manifest, actual.map].iter().all(|v| *v != 0)
}
#[test]
fn exact_binding_exhaustive_binary_domain() {
    let expected = Binding { schema: 1, compiler: 1, source: 1, config: 1,
        profile: 1, artifact: 1, manifest: 1, map: 1 };
    let mut accepted = 0;
    for mask in 0..256u16 {
        let v = |i: u32| if mask & (1u16 << i) == 0 { 1 } else { 2 };
        let actual = Binding { schema: v(0), compiler: v(1), source: v(2),
            config: v(3), profile: v(4), artifact: v(5), manifest: v(6), map: v(7) };
        for auth in [false, true] {
            for unique in [false, true] {
                let result = join(expected, actual, auth, unique);
                assert_eq!(result, mask == 0 && auth && unique);
                accepted += usize::from(result);
            }
        }
    }
    assert_eq!(accepted, 1);
    let missing = Binding { map: 0, ..expected };
    assert!(!join(missing, missing, true, true));
    let future = Binding { schema: 2, ..expected };
    assert!(!join(future, future, true, true));
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Stream { boot: u8, actor: u8, incarnation: u8, seq: u8 }
fn contiguous(previous: Stream, next: Stream, loss: bool) -> bool {
    !loss && previous.boot == next.boot && previous.actor == next.actor
        && previous.incarnation == next.incarnation
        && previous.seq.checked_add(1) == Some(next.seq)
}
#[test]
fn stream_identity_and_sequence() {
    for boot in 1..=2 {
        for actor in 1..=2 {
            for incarnation in 1..=2 {
                for seq in [0, 1, 2, 254, 255] {
                    let previous = Stream { boot: 1, actor: 1, incarnation: 1, seq: 1 };
                    let next = Stream { boot, actor, incarnation, seq };
                    for loss in [false, true] {
                        assert_eq!(contiguous(previous, next, loss),
                            boot == 1 && actor == 1 && incarnation == 1 && seq == 2 && !loss);
                    }
                }
            }
        }
    }
    let last = Stream { boot: 1, actor: 1, incarnation: 1, seq: 255 };
    assert!(!contiguous(last, Stream { seq: 0, ..last }, false));
}
#[test]
fn bounded_counter_never_wraps_and_reports_overflow() {
    for count in 0..=u8::MAX {
        let next = count.saturating_add(1);
        let saturated = count.checked_add(1).is_none();
        assert!(next >= count);
        assert_eq!(saturated, count == u8::MAX);
        if !saturated { assert_eq!(next - count, 1); }
    }
}

// Independent stream identity and sticky loss reference; a gap invalidates
// continuity until an explicitly new observation session, never by a later hit.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Event { instance: u8, boot: u8, stream: u8, seq: u8 }
fn extend(previous: Event, next: Event, lost: bool, prior_gap: bool) -> bool {
    !prior_gap && !lost && previous.instance != 0 && previous.boot != 0
        && previous.stream != 0 && previous.instance == next.instance
        && previous.boot == next.boot && previous.stream == next.stream
        && previous.seq.checked_add(1) == Some(next.seq)
}
#[test]
fn independent_stream_and_sticky_gap() {
    for instance in 0..=2 {
        for boot in 0..=2 {
            for stream in 0..=2 {
                for seq in 0..=3 {
                    for lost in [false,true] {
                        for prior_gap in [false,true] {
                            let a = Event { instance:1, boot:1, stream:1, seq:1 };
                            let b = Event { instance, boot, stream, seq };
                            assert_eq!(extend(a,b,lost,prior_gap),
                                (instance,boot,stream,seq,lost,prior_gap)==(1,1,1,2,false,false));
                        }
                    }
                }
            }
        }
    }
    for seq in 0..=u8::MAX {
        let a=Event {instance:1,boot:1,stream:1,seq:u8::MAX};
        assert!(!extend(a,Event{seq,..a},false,false));
    }
    for missing in 0..3 {
        let a=Event{instance: u8::from(missing!=0),boot:u8::from(missing!=1),
            stream:u8::from(missing!=2),seq:0};
        assert!(!extend(a,Event{seq:1,..a},false,false));
    }
}
