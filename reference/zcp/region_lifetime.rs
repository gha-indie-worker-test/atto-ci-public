// Standalone host reference oracle; not guest evidence.
#[derive(Clone,Copy,Debug)]
struct Loan { start: usize, end: usize, write: bool }
fn admit(size: usize, live: &[Loan], x: Loan) -> bool {
    x.start <= x.end && x.end <= size && live.iter().all(|y|
        !(x.start < x.end && y.start < y.end && x.start < y.end && y.start < x.end && (x.write || y.write)))
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
enum State { Pending, CancelRequested, Retired }
struct Operation { generation: u64, state: State }
impl Operation {
    fn cancel(&mut self) { if self.state == State::Pending { self.state = State::CancelRequested; } }
    fn retire(&mut self, generation: u64) -> bool {
        if generation != self.generation { return false; }
        self.state = State::Retired; true
    }
    fn reclaimable(&self) -> bool { self.state == State::Retired }
}
#[test] fn regions() {
    let a = Loan {start:0,end:8,write:true};
    assert!(admit(16,&[a],Loan{start:8,end:16,write:true}));
    assert!(!admit(16,&[a],Loan{start:7,end:9,write:false}));
    assert!(admit(16,&[a],Loan{start:4,end:4,write:true}));
    assert!(!admit(16,&[],Loan{start:9,end:8,write:true}));
    assert!(!admit(16,&[],Loan{start:0,end:17,write:true}));
    let r=Loan{write:false,..a};
    assert!(admit(16,&[r],r));
}
#[test] fn cancellation() {
    let mut op=Operation{generation:2,state:State::Pending};
    op.cancel(); assert!(!op.reclaimable());
    assert!(!op.retire(1)); assert!(!op.reclaimable());
    assert!(op.retire(2)); assert!(op.reclaimable());
    op.cancel(); assert!(op.reclaimable());
    assert!(op.retire(2));
}
