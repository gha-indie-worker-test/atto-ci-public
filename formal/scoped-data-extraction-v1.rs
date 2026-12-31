//! HOST_ONLY extraction-to-certificate reference. The inventory and producer
//! identity are independent trusted inputs, not authenticated by this module.
//! Compiler HIR/MIR completeness and soundness remain separate obligations.
#![forbid(unsafe_code)]
#[path="scoped-data-certificate-v1.rs"] mod certificate;
use certificate::{Coverage,Facts};
use std::collections::{BTreeMap,BTreeSet};
const MAX_SITES:usize=65536;
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum Relation { Data, Control, Build, Rollout }
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub struct Site {pub id:u64,pub source:usize,pub relation:Relation}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum Observation { Resolved{site:u64,target:usize}, Unresolved{site:u64} }
#[derive(Clone,Debug,PartialEq,Eq)]
pub struct Identity {pub source_tree:[u8;32],pub compiler:[u8;32],pub artifact:[u8;32],pub inventory:[u8;32]}
/// Independently anchored identity + inventory; completeness of the inventory
/// is a trust assumption. A missing observed site is never silently erased.
/// Repeated observations are rejected (one outcome per stable site); this
/// narrow reference models single resolved destination, not multicast.
/// Control/build/rollout cannot become DATA edges by a caller-supplied tag.
pub fn derive(count:usize,anchor:&Identity,claimed:&Identity,complete_inventory:bool,sites:&[Site],observations:&[Observation])->Option<Facts>{
 if anchor!=claimed || count>4096 || sites.len()>MAX_SITES || observations.len()>MAX_SITES {return None;}
 let mut inventory=BTreeMap::new();
 for &site in sites {if site.source>=count||inventory.insert(site.id,site).is_some(){return None;}}
 let mut observed=BTreeMap::new();
 for &obs in observations {
  let id=match obs {Observation::Resolved{site,target}=>{if target>=count{return None;}site},Observation::Unresolved{site}=>site};
  if !inventory.contains_key(&id)||observed.insert(id,obs).is_some(){return None;}
 }
 let mut edges=BTreeSet::new();let mut unknown=BTreeSet::new();
 // Exact canonical serialization of all facts, including non-DATA relations,
 // missing observations and identity. This is binding, not a signature.
 let mut bytes=Vec::new();bytes.extend_from_slice(b"ATTO-HOST-SITE-INVENTORY-V1\0");
 for id in [&anchor.source_tree,&anchor.compiler,&anchor.artifact,&anchor.inventory]{bytes.extend_from_slice(id);}
 bytes.push(u8::from(complete_inventory));bytes.extend_from_slice(&(count as u64).to_be_bytes());
 bytes.extend_from_slice(&(inventory.len() as u64).to_be_bytes());
 for (&id,site) in &inventory {
  bytes.extend_from_slice(&id.to_be_bytes());bytes.extend_from_slice(&(site.source as u64).to_be_bytes());
  bytes.push(match site.relation {Relation::Data=>0,Relation::Control=>1,Relation::Build=>2,Relation::Rollout=>3});
  match observed.get(&id){
   Some(Observation::Resolved{target,..})=>{bytes.push(1);bytes.extend_from_slice(&(*target as u64).to_be_bytes());if site.relation==Relation::Data{edges.insert((site.source,*target));}},
   Some(Observation::Unresolved{..})=>{bytes.push(2);if site.relation==Relation::Data{unknown.insert(site.source);}},
   None=>{bytes.push(3);if site.relation==Relation::Data{unknown.insert(site.source);}},
  }
 }
 let coverage=if !complete_inventory{Coverage::Unlocated}else if unknown.is_empty(){Coverage::Complete}else{Coverage::Located(unknown.into_iter().collect())};
 Facts::new(count,edges.into_iter().collect(),coverage,bytes)
}
#[cfg(test)]
mod tests{
 use super::*;use certificate::{Query,Verdict};
 fn identity()->Identity{Identity{source_tree:[1;32],compiler:[2;32],artifact:[3;32],inventory:[4;32]}}
 fn query()->Query{Query{source:0,target:2,excluded:None}}
 fn reach(edges:&[(usize,usize)])->bool{let mut m=[[false;3];3];for(i,r)in m.iter_mut().enumerate(){r[i]=true;}for &(a,b)in edges{m[a][b]=true;}for k in 0..3{for i in 0..3{for j in 0..3{m[i][j]|=m[i][k]&&m[k][j];}}}m[0][2]}
 #[test]fn exhaustive_single_site_observation_completions(){
  let anchor=identity();let sites=[Site{id:1,source:0,relation:Relation::Data},Site{id:2,source:1,relation:Relation::Data},Site{id:3,source:2,relation:Relation::Data}];
  let(mut cases,mut completions)=(0,0);
  // missing, explicitly unresolved, resolved to each of three targets.
  for n in 0..125usize{let mut x=n;let mut obs=Vec::new();let mut known=Vec::new();let mut unresolved=Vec::new();
   for s in sites{let k=x%5;x/=5;match k{0=>unresolved.push(s.source),1=>{obs.push(Observation::Unresolved{site:s.id});unresolved.push(s.source);},_=>{obs.push(Observation::Resolved{site:s.id,target:k-2});known.push((s.source,k-2));}}}
   let facts=derive(3,&anchor,&anchor,true,&sites,&obs).unwrap();let(mut any,mut all)=(false,true);
   // Each unresolved single-site destination may be any of the 3 vertices.
   for mut z in 0..3usize.pow(unresolved.len() as u32){let mut edges=known.clone();for &s in &unresolved{edges.push((s,z%3));z/=3;}let r=reach(&edges);any|=r;all&=r;completions+=1;}
   match facts.classify(query()){Verdict::Proved(c)=>{assert!(!any);assert!(c.verify(&facts,query()));},Verdict::Refuted(p)=>{assert!(all);assert!(facts.check_path(query(),&p));},Verdict::Uncertified=>{assert!(any&&!all);},Verdict::Invalid=>panic!("valid query rejected")}
   let unlocated=derive(3,&anchor,&anchor,false,&sites,&obs).unwrap();
   assert!(!matches!(unlocated.classify(query()),Verdict::Proved(_)));
   cases+=1;
  }
  assert_eq!((cases,completions),(125,729));
  println!("SITE_INVENTORY_PASS cases={cases} completions={completions}");
 }
 #[test]fn identity_relation_and_omission_controls(){
  let id=identity();let sites=[Site{id:1,source:0,relation:Relation::Data},Site{id:2,source:0,relation:Relation::Control},Site{id:3,source:1,relation:Relation::Build},Site{id:4,source:1,relation:Relation::Rollout}];
  let obs=[Observation::Resolved{site:1,target:1},Observation::Resolved{site:2,target:2}];
  let f=derive(3,&id,&id,true,&sites,&obs).unwrap();
  let Verdict::Proved(c)=f.classify(query()) else{panic!("non-DATA route must not be a bypass");};
  let mut reversed=sites;reversed.reverse();let mut robs=obs;robs.reverse();let same=derive(3,&id,&id,true,&reversed,&robs).unwrap();assert!(c.verify(&same,query()));
  let mut changed=sites;changed[1].relation=Relation::Data;let bypass=derive(3,&id,&id,true,&changed,&obs).unwrap();assert!(matches!(bypass.classify(query()),Verdict::Refuted(_)));assert!(!c.verify(&bypass,query()));
  let missing=derive(3,&id,&id,true,&sites,&obs[1..]).unwrap();assert_eq!(missing.classify(query()),Verdict::Uncertified);
  let unlocated=derive(3,&id,&id,false,&sites,&obs).unwrap();assert_eq!(unlocated.classify(query()),Verdict::Uncertified);
  for field in 0..4{let mut bad=id.clone();match field{0=>bad.source_tree[0]^=1,1=>bad.compiler[0]^=1,2=>bad.artifact[0]^=1,_=>bad.inventory[0]^=1};assert!(derive(3,&id,&bad,true,&sites,&obs).is_none());let changed=derive(3,&bad,&bad,true,&sites,&obs).unwrap();assert!(!c.verify(&changed,query()));}
  assert!(derive(3,&id,&id,true,&sites,&[obs[0],obs[0]]).is_none());
  assert!(derive(3,&id,&id,true,&sites,&[Observation::Unresolved{site:99}]).is_none());
  assert!(derive(3,&id,&id,true,&sites,&[Observation::Resolved{site:1,target:3}]).is_none());
  assert!(derive(3,&id,&id,true,&[sites[0],sites[0]],&obs).is_none());
  assert!(derive(3,&id,&id,true,&[Site{id:9,source:3,relation:Relation::Data}],&[]).is_none());
  assert!(!c.verify(&derive(3,&id,&id,true,&sites,&[obs[0]]).unwrap(),query()));
 }
}
