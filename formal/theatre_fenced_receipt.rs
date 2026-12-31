//! Host-only safe Rust reference. Atomic payload words deliberately avoid unsafe access.
use std::sync::atomic::{AtomicU64, Ordering::{Acquire, AcqRel, Relaxed}};
const MASK:u64=(1<<20)-1;
const PHASE:u64=3<<40;
const WRITING:u64=1<<40;
const READY:u64=2<<40;
const CLOSED:u64=1<<42;
const ISSUED:u64=255<<44;
const PINS:u64=255<<52;
fn identity(s:u64)->u64 {s&((1<<40)-1)}
pub struct Ledger {state:AtomicU64, data:[AtomicU64;8]}
#[derive(Clone,Copy)]
pub struct Ticket<'a> {owner:&'a Ledger,id:u64}
#[must_use = "dropping the pin releases the reader obligation"]
pub struct Pin<'a> {owner:&'a Ledger,id:u64,reader:u32}
impl Default for Ledger {fn default()->Self {Self::new()}}
impl Ledger {
    pub fn new()->Self {Self{state:AtomicU64::new(1),data:std::array::from_fn(|_|AtomicU64::new(0))}}
    fn change(&self,mut f:impl FnMut(u64)->Option<u64>)->Option<(u64,u64)> {
        let mut old=self.state.load(Acquire);
        loop {let next=f(old)?;match self.state.compare_exchange_weak(old,next,AcqRel,Acquire) {Ok(_)=>return Some((old,next)),Err(actual)=>old=actual}}
    }
    pub fn publish(&self,base:u64)->Option<Ticket<'_>> {
        let (_,reserved)=self.change(|s|if s&(PHASE|CLOSED)!=0||(s>>20)&MASK==MASK {None} else {Some((s+(1<<20))|WRITING)})?;
        let id=identity(reserved);
        for (i,v) in self.data.iter().enumerate(){v.store(base.wrapping_add(i as u64),Relaxed);}
        let (_,done)=self.change(|s|{assert_eq!(identity(s),id);assert_eq!(s&PHASE,WRITING);Some((s&!PHASE)|if s&CLOSED!=0{0}else{READY})}).expect("writer completion");
        if done&PHASE==READY{Some(Ticket{owner:self,id})}else{None}
    }
    pub fn acquire<'a>(&'a self,t:&Ticket<'_>,reader:u32)->Option<Pin<'a>> {
        if !std::ptr::eq(self,t.owner)||reader>=8{return None;}
        let issued=1u64<<(44+reader);let held=1u64<<(52+reader);
        self.change(|s|if identity(s)!=t.id||s&PHASE!=READY||s&(CLOSED|issued)!=0{None}else{Some(s|issued|held)})?;
        Some(Pin{owner:self,id:t.id,reader})
    }
    pub fn close(&self){self.state.fetch_or(CLOSED,AcqRel);}
    pub fn retire(&self)->bool {
        self.change(|s|if s&PHASE!=READY||s&PINS!=0||(s&CLOSED==0&&s&ISSUED!=ISSUED){None}else{Some(s&!(PHASE|ISSUED))}).is_some()
    }
    pub fn rotate(&self)->bool {
        self.change(|s|if s&CLOSED==0||s&PHASE!=0||s&MASK==MASK{None}else{Some((s&MASK)+1)}).is_some()
    }
}
impl Pin<'_>{
    pub fn read(&self,index:usize)->Option<u64>{self.owner.data.get(index).map(|v|v.load(Relaxed))}
}
impl Drop for Pin<'_>{
    fn drop(&mut self){
        let held=1u64<<(52+self.reader);
        assert!(self.owner.change(|s|if identity(s)==self.id&&s&PHASE==READY&&s&held!=0{Some(s&!held)}else{None}).is_some());
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scoped_ownership_and_fences(){
        let l=Ledger::new();let other=Ledger::new();
        for n in 0..500u64 {
            let t=l.publish(n*16).unwrap();let f=other.publish(0).unwrap();
            assert_eq!(t.id,f.id);assert!(l.acquire(&f,0).is_none());assert!(other.acquire(&t,0).is_none());
            other.close();assert!(other.retire()&&other.rotate());
            let p=l.acquire(&t,0).unwrap();assert!(l.acquire(&t,0).is_none());
            std::thread::scope(|scope|{scope.spawn(move || {assert_eq!(p.read(7),Some(n*16+7));});});
            l.close();assert!(l.retire()&&l.rotate());let next=l.publish(n*16+8).unwrap();
            assert!(l.acquire(&t,0).is_none());
            let p=l.acquire(&next,0).unwrap();l.close();assert!(!l.retire()&&!l.rotate());assert_eq!(p.read(0),Some(n*16+8));drop(p);
            assert!(l.retire()&&l.rotate());
            // Advance the foreign ledger once to maintain equal domain identities.
            other.close();assert!(other.rotate());
        }
    }
    #[test]
    fn unwind_releases_pin(){
        let l=Ledger::new();let t=l.publish(17).unwrap();let p=l.acquire(&t,0).unwrap();
        let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {let _p=p;panic!("intentional");}));
        assert!(result.is_err());l.close();assert!(l.retire()&&l.rotate());
    }
}
