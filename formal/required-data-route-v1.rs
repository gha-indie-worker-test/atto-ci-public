//! HOST_ONLY: explicit required-route conjunction, not a change to the
//! language meaning of a universal "only through" / no-bypass assertion.
//! Assumes sound known DATA edges and complete unresolved-source inventory.
#![forbid(unsafe_code)]
#[path="scoped-data-certificate-v1.rs"] mod certificate;
use certificate::{Facts,Query,Verdict,BoundCut};
#[derive(Clone,Debug,PartialEq,Eq)]
pub enum RequiredRoute {
    Proved { path:Vec<usize>, no_bypass:BoundCut },
    Bypass(Vec<usize>),
    Missing(BoundCut),
    Uncertified,
    Invalid,
}
/// Claim: a route exists AND every route passes the required gateway.
/// A known bypass refutes even incomplete extraction. Missing full route
/// refutes only when independently certified; a missing projected path
/// alone is insufficient. Unknown facts may leave a false claim uncertified.
pub fn required_route(f:&Facts,source:usize,target:usize,gateway:usize)->RequiredRoute {
    let all=Query{source,target,excluded:None};
    let projected=Query{source,target,excluded:Some(gateway)};
    let bypass=f.classify(projected);
    match bypass {
        Verdict::Invalid=>RequiredRoute::Invalid,
        Verdict::Refuted(path)=>RequiredRoute::Bypass(path),
        other=>match (f.classify(all),other) {
            (Verdict::Proved(cut),_)=>RequiredRoute::Missing(cut),
            (Verdict::Refuted(path),Verdict::Proved(no_bypass))=>
                if path.contains(&gateway) && f.check_path(all,&path) && no_bypass.verify(f,projected) {
                    RequiredRoute::Proved{path,no_bypass}
                } else {RequiredRoute::Uncertified},
            _=>RequiredRoute::Uncertified,
        }
    }
}
pub fn verify(f:&Facts,source:usize,target:usize,gateway:usize,result:&RequiredRoute)->bool{
    let all=Query{source,target,excluded:None};
    let projected=Query{source,target,excluded:Some(gateway)};
    if matches!(f.classify(projected),Verdict::Invalid){return false;}
    match result{
        RequiredRoute::Proved{path,no_bypass}=>path.contains(&gateway)&&f.check_path(all,path)&&no_bypass.verify(f,projected),
        RequiredRoute::Bypass(path)=>f.check_path(projected,path),
        RequiredRoute::Missing(cut)=>cut.verify(f,all),
        _=>false,
    }
}
#[cfg(test)]
mod tests{
 use super::*;use certificate::Coverage;
 fn facts(edges:Vec<(usize,usize)>,u:Vec<usize>)->Facts{Facts::new(3,edges,Coverage::Located(u),vec![1]).unwrap()}
 fn reach(edges:&[(usize,usize)],excluded:Option<usize>)->bool{
  let mut m=[[false;3];3];for(i,r)in m.iter_mut().enumerate(){r[i]=true;}
  for &(a,b) in edges{if excluded!=Some(a)&&excluded!=Some(b){m[a][b]=true;}}
  for k in 0..3{for i in 0..3{for j in 0..3{m[i][j]|=m[i][k]&&m[k][j];}}}m[0][2]
 }
 #[test]fn exhaustive_required_route(){
  let pairs:Vec<_>=(0..3).flat_map(|a|(0..3).filter(move|&b|a!=b).map(move|b|(a,b))).collect();
  let(mut cases,mut completions,mut proved,mut refuted,mut unknown,mut vacuous)=(0,0,0,0,0,0);
  for mask in 0..64usize{for u in 0..8usize{
   let known:Vec<_>=pairs.iter().enumerate().filter(|(i,_)|mask&(1<<i)!=0).map(|(_,e)|*e).collect();
   let unresolved:Vec<_>=(0..3).filter(|i|u&(1<<i)!=0).collect();
   let optional:Vec<_>=pairs.iter().filter(|e|unresolved.contains(&e.0)&&!known.contains(e)).copied().collect();
   let f=facts(known.clone(),unresolved);
   let(mut any,mut all)=(false,true);
   for extra in 0..(1usize<<optional.len()){
    let mut complete=known.clone();complete.extend(optional.iter().enumerate().filter(|(i,_)|extra&(1<<i)!=0).map(|(_,e)|*e));
    let good=reach(&complete,None)&&!reach(&complete,Some(1));any|=good;all&=good;completions+=1;
   }
   let r=required_route(&f,0,2,1);
   match &r{
    RequiredRoute::Proved{..}=>{assert!(all);assert!(verify(&f,0,2,1,&r));proved+=1;},
    RequiredRoute::Bypass(_)|RequiredRoute::Missing(_)=>{assert!(!any);assert!(verify(&f,0,2,1,&r));refuted+=1;},
    RequiredRoute::Uncertified=>{assert!(!all);unknown+=1;},
    RequiredRoute::Invalid=>panic!("valid query rejected"),
   }
   if matches!(f.classify(Query{source:0,target:2,excluded:Some(1)}),Verdict::Proved(_))&&!matches!(r,RequiredRoute::Proved{..}){vacuous+=1;}
   cases+=1;
  }}
  assert_eq!(cases,512);assert!(proved>0&&refuted>0&&unknown>0&&vacuous>0);
  println!("REQUIRED_ROUTE_PASS cases={cases} completions={completions} proved={proved} refuted={refuted} uncertified={unknown} vacuous_controls={vacuous}");
 }
 #[test]fn negative_certificates_and_unknown(){
  let f=facts(vec![(0,1),(1,2)],vec![]);let r=required_route(&f,0,2,1);
  assert!(matches!(r,RequiredRoute::Proved{..}));assert!(verify(&f,0,2,1,&r));
  assert!(!verify(&f,0,2,0,&r));assert!(!verify(&f,2,0,1,&r));
  let disconnected=facts(vec![],vec![]);assert!(matches!(required_route(&disconnected,0,2,1),RequiredRoute::Missing(_)));assert!(!verify(&disconnected,0,2,1,&r));
  let bypass=facts(vec![(0,2)],vec![1]);assert!(matches!(required_route(&bypass,0,2,1),RequiredRoute::Bypass(_)));assert!(!verify(&bypass,0,2,1,&r));
  let unknown=facts(vec![(0,1),(1,2)],vec![0]);assert_eq!(required_route(&unknown,0,2,1),RequiredRoute::Uncertified);
  assert_eq!(required_route(&f,0,2,2),RequiredRoute::Invalid);
 }
}
