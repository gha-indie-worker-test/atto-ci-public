// Compile beside the exact merged ledger source, not a reimplementation.
mod multi_pool_reservation_ledger_v1;
use multi_pool_reservation_ledger_v1::{Ledger, LedgerError};
const V: [u64;5] = [0,1,2,1u64<<63,u64::MAX];
fn request(a: u64,b: u64,m: u32)->[Option<u64>;2] {
    [(m&1!=0).then_some(a),(m&2!=0).then_some(b)]
}
fn charge(r: [Option<u64>;2])->[u64;2] { [r[0].unwrap_or(0),r[1].unwrap_or(0)] }
fn fits(u:[u64;2],d:[u64;2],c:[u64;2],m:u32)->bool {
    m!=0 && (u[0] as u128+d[0] as u128)<=c[0] as u128 && (u[1] as u128+d[1] as u128)<=c[1] as u128
}
fn main(){
    let (mut histories,mut second_accepted,mut both)=(0u64,0u64,0u64);
    for c0 in V { for c1 in V { for a0 in V { for a1 in V { for b0 in V { for b1 in V { for m in 0..4 { for n in 0..4 {
        let cap=[c0,c1]; let zero=[0;2]; let l=Ledger::<2,2>::new(cap);
        let ar=request(a0,a1,m); let br=request(b0,b1,n);
        let x=charge(ar);let y=charge(br);
        let ok1=fits(zero,x,cap,m);let t=l.reserve(ar);assert_eq!(t.is_ok(),ok1);
        let u=if ok1{x}else{zero};assert_eq!(l.used().unwrap(),u);
        let ok2=fits(u,y,cap,n);let v=l.reserve(br);assert_eq!(v.is_ok(),ok2);
        let w=if ok2{[u[0]+y[0],u[1]+y[1]]}else{u};assert_eq!(l.used().unwrap(),w);
        if ok2 {second_accepted+=1;}
        if ok1&&ok2 {both+=1;assert_eq!(l.reserve([Some(0);2]).unwrap_err(),LedgerError::Exhausted);assert_eq!(l.used().unwrap(),w);}
        if histories&1==0 {
            if let Ok(ref r)=t {l.acknowledge_reclaim(r).unwrap();assert_eq!(l.acknowledge_reclaim(r),Err(LedgerError::InvalidReceipt));assert_eq!(l.used().unwrap(),if ok2{y}else{zero});}
            if let Ok(ref r)=v {l.acknowledge_reclaim(r).unwrap();}
        } else {
            if let Ok(ref r)=v {l.acknowledge_reclaim(r).unwrap();assert_eq!(l.acknowledge_reclaim(r),Err(LedgerError::InvalidReceipt));assert_eq!(l.used().unwrap(),u);}
            if let Ok(ref r)=t {l.acknowledge_reclaim(r).unwrap();}
        }
        assert_eq!(l.used().unwrap(),zero);let z=l.reserve([Some(0);2]).unwrap();
        if let Ok(ref r)=t {assert_eq!(l.acknowledge_reclaim(r),Err(LedgerError::InvalidReceipt));}
        if let Ok(ref r)=v {assert_eq!(l.acknowledge_reclaim(r),Err(LedgerError::InvalidReceipt));}
        l.acknowledge_reclaim(&z).unwrap();assert_eq!(l.used().unwrap(),zero);histories+=1;
    }}}}}}}}
    assert_eq!((histories,second_accepted,both),(250000,86569,33594));
    println!("LEDGER_TWO_SLOTS_PASS histories={} second_accepted={} both={}",histories,second_accepted,both);
}
