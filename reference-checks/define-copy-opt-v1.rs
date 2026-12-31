//! Standalone Rust replay of a bounded six-cell scheduling model.
//! Not compiler execution; scan-based schedule, independent payload oracle.
const N:usize=6;
fn old(i:usize)->u64 {0xfedcba9876543210u64 ^ (i as u64).wrapping_mul(0x123456789abcdef)}
fn run(map:[Option<usize>;N],reverse:bool,cap:usize,mutant:u8)->Option<([u64;N],usize)> {
    let mut pending=map;let mut uses=[0usize;N];let mut v=std::array::from_fn(old);
    for i in 0..N {if pending[i]==Some(i){pending[i]=None;}if let Some(s)=pending[i]{uses[s]+=1;}}
    let order=|j:usize|if reverse{N-1-j}else{j};
    let mut saves=0;
    while pending.iter().any(Option::is_some) {
        if let Some(d)=(0..N).map(order).find(|&i|pending[i].is_some()&&(mutant==1||uses[i]==0)) {
            let s=pending[d].take().unwrap();v[d]=v[s];uses[s]-=1;continue;
        }
        if cap==0{return None;}
        let pivot=(0..N).map(order).find(|&i|pending[i].is_some()).unwrap();
        let tmp=v[pivot];let mut d=pivot;saves+=1;
        loop {let s=pending[d].take().unwrap();uses[s]-=1;
            v[d]=if s==pivot&&mutant!=2{tmp}else{v[s]};
            if s==pivot{break;}d=s;
        }
    }
    Some((v,saves))
}
fn main(){
    let mut cases=0;let mut acyclic=0;let mut cyclic=0;let mut max_saves=0;let mut naive=0;let mut no_snapshot=0;
    for mut code in 0..117649usize {
        let map=std::array::from_fn(|_|{let x=code%7;code/=7;x.checked_sub(1)});
        let want=std::array::from_fn(|i|old(map[i].unwrap_or(i)));
        for reverse in [false,true] {
            let (got,s)=run(map,reverse,1,0).unwrap();assert_eq!(got,want);
            let zero=run(map,reverse,0,0);assert_eq!(zero.is_some(),s==0);
            if let Some((out,_))=zero{assert_eq!(out,want);}
            if s==0{acyclic+=1;}else{cyclic+=1;max_saves=max_saves.max(s);}
            naive+=usize::from(run(map,reverse,1,1).unwrap().0!=want);
            no_snapshot+=usize::from(run(map,reverse,1,2).unwrap().0!=want);
            cases+=1;
        }
    }
    assert_eq!((cases,acyclic,cyclic,max_saves,naive,no_snapshot),(235298,131072,104226,3,187170,104226));
    println!("RUST_COPY_OPT_PASS cases={cases} acyclic={acyclic} cyclic={cyclic} max_cycle_saves={max_saves} naive_defects={naive} no_snapshot_defects={no_snapshot}");
}
