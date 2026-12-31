// Host-only abstract model. One allocation generation, no real device access.
#[derive(Clone,Copy)]
struct Loan { id:u64, start:usize, end:usize, write:bool, pending:bool }
struct Allocation { size:usize, generation:u64, loans:Vec<Loan>, used:std::collections::BTreeSet<u64> }
impl Allocation {
    fn admit(&mut self, x:Loan)->bool {
        if self.used.contains(&x.id) || x.start>x.end || x.end>self.size || self.loans.iter().any(|y|
            y.id==x.id || (x.start<x.end && y.start<y.end && x.start<y.end && y.start<x.end && (x.write||y.write))) {return false}
        self.used.insert(x.id); self.loans.push(x); true
    }
    fn release(&mut self,id:u64)->bool {
        let Some(i)=self.loans.iter().position(|x|x.id==id && !x.pending) else{return false};
        self.loans.remove(i); true
    }
    fn complete(&mut self,g:u64,id:u64)->bool {
        if g!=self.generation{return false}
        let Some(x)=self.loans.iter_mut().find(|x|x.id==id) else{return false};
        x.pending=false; true
    }
    fn recycle(&mut self)->bool {
        if !self.loans.is_empty(){return false}
        let Some(g)=self.generation.checked_add(1) else{return false};
        self.generation=g; self.used.clear(); true
    }
}
#[test] fn retention() {
    let mut a=Allocation{size:8,generation:0,loans:vec![],used:Default::default()};
    let x=Loan{id:1,start:0,end:4,write:true,pending:true};
    assert!(a.admit(x));
    assert!(a.admit(Loan{id:2,start:4,end:8,..x}));
    assert!(!a.admit(Loan{id:3,start:3,end:5,..x}));
    assert!(!a.release(1)); assert!(!a.recycle());
    assert!(a.complete(0,1)); assert!(a.release(1)); assert!(!a.admit(x));
    assert!(!a.recycle()); assert!(a.complete(0,2)); assert!(a.release(2));
    assert!(a.recycle()); assert!(a.admit(x)); assert!(!a.complete(0,1));
    assert!(!a.release(1));
}
#[test] fn generation_exhaustion() {
    let mut a=Allocation{size:8,generation:u64::MAX,loans:vec![],used:Default::default()};
    assert!(!a.recycle());
}
