//! Public independent HOST_ONLY reference for ARCH15–18, not compiler extraction.
//! A located inventory is an explicit assumption of complete enumeration of
//! unresolved outgoing DATA sources. Unlocated uncertainty cannot prove a cut.
//! The graph identity is opaque, supplied by the caller; equality is not authentication.
#![forbid(unsafe_code)]
use std::collections::VecDeque;

const MAX_NODES: usize = 4096;
const MAX_EDGES: usize = 65536;
const MAX_IDENTITY_BYTES: usize = 16 * 1024 * 1024;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Coverage {
  Complete,
  Located(Vec<usize>),
  Unlocated,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Query { pub source: usize, pub target: usize, pub excluded: Option<usize> }

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Facts {
  count: usize,
  edges: Vec<(usize, usize)>,
  coverage: Coverage,
  identity: Vec<u8>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BoundCut {
  facts: Facts,
  query: Query,
  members: Vec<usize>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Verdict {
  Proved(BoundCut),
  Refuted(Vec<usize>),
  Uncertified,
  Invalid,
}

impl Facts {
  pub fn new(count: usize, mut edges: Vec<(usize,usize)>, coverage: Coverage, identity: Vec<u8>) -> Option<Self> {
    if count > MAX_NODES || edges.len() > MAX_EDGES || identity.is_empty() ||
        identity.len() > MAX_IDENTITY_BYTES || edges.iter().any(|&(a,b)| a>=count || b>=count) {
      return None;
    }
    edges.sort_unstable();
    if edges.windows(2).any(|w| w[0]==w[1]) { return None; }
    let coverage=match coverage {
      Coverage::Located(mut sources) => {
        if sources.len()>count || sources.iter().any(|&s| s>=count) { return None; }
        sources.sort_unstable();
        if sources.windows(2).any(|w| w[0]==w[1]) { return None; }
        Coverage::Located(sources)
      }
      other => other,
    };
    Some(Self {count,edges,coverage,identity})
  }

  fn valid_query(&self,q:Query)->bool {
    q.source < self.count && q.target < self.count && q.source != q.target &&
      q.excluded.is_none_or(|x| x<self.count && x!=q.source && x!=q.target)
  }

  fn unknown(&self,source:usize)->bool {
    match &self.coverage {
      Coverage::Complete => false,
      Coverage::Located(xs) => xs.binary_search(&source).is_ok(),
      Coverage::Unlocated => true,
    }
  }

  pub fn check_cut(&self,q:Query,members:&[usize])->bool {
    if !self.valid_query(q) || members.len()>self.count ||
        members.windows(2).any(|w| w[0]>=w[1]) { return false; }
    let mut inside=vec![false;self.count];
    for &v in members {
      if v>=self.count || q.excluded==Some(v) || self.unknown(v) { return false; }
      inside[v]=true;
    }
    inside[q.source] && !inside[q.target] &&
      self.edges.iter().all(|&(a,b)| !inside[a] || q.excluded==Some(b) || inside[b])
  }

  pub fn check_path(&self,q:Query,path:&[usize])->bool {
    if !self.valid_query(q) || path.is_empty() || path.len()>self.count ||
       path.first()!=Some(&q.source) || path.last()!=Some(&q.target) { return false; }
    let mut seen=vec![false;self.count];
    for &v in path {
      if v>=self.count || q.excluded==Some(v) || seen[v] { return false; }
      seen[v]=true;
    }
    path.windows(2).all(|w| self.edges.binary_search(&(w[0],w[1])).is_ok())
  }

  pub fn classify(&self,q:Query)->Verdict {
    if !self.valid_query(q) { return Verdict::Invalid; }
    let mut adj=vec![Vec::new();self.count];
    for &(a,b) in &self.edges { if q.excluded!=Some(a) && q.excluded!=Some(b) { adj[a].push(b); } }
    let mut parent=vec![None;self.count];
    let mut queue=VecDeque::from([q.source]);
    parent[q.source]=Some(q.source);
    while let Some(v)=queue.pop_front() {
      if v==q.target {
        let mut path=vec![v];
        let mut at=v;
        while at!=q.source {
          let Some(prev)=parent[at] else {return Verdict::Uncertified;};
          at=prev; path.push(at);
        }
        path.reverse();
        return if self.check_path(q,&path) {Verdict::Refuted(path)} else {Verdict::Uncertified};
      }
      for &w in &adj[v] {
        if parent[w].is_none() {parent[w]=Some(v);queue.push_back(w);}
      }
    }
    let members:Vec<_>=parent.iter().enumerate().filter_map(|(i,p)|p.map(|_|i)).collect();
    if self.check_cut(q,&members) {
      Verdict::Proved(BoundCut {facts:self.clone(),query:q,members})
    } else { Verdict::Uncertified }
  }
}

impl BoundCut {
  pub fn members(&self)->&[usize] { &self.members }
  // Recheck the certificate independently of traversal and bind every fact,
  // including unrelated edges, coverage and caller-supplied graph identity.
  pub fn verify(&self,facts:&Facts,q:Query)->bool {
    self.query==q && self.facts==*facts && facts.check_cut(q,&self.members)
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  fn q(source:usize,target:usize,excluded:Option<usize>)->Query {Query{source,target,excluded}}
  fn facts(edges:Vec<(usize,usize)>,coverage:Coverage)->Facts {
    Facts::new(3,edges,coverage,b"graph-v1".to_vec()).unwrap()
  }
  fn closure(edges:&[(usize,usize)],query:Query)->bool {
    let mut m=[[false;3];3];
    for (i,row) in m.iter_mut().enumerate() {row[i]=true;}
    for &(a,b) in edges {if query.excluded!=Some(a)&&query.excluded!=Some(b) {m[a][b]=true;}}
    for k in 0..3 {for i in 0..3 {for j in 0..3 {m[i][j]|=m[i][k]&&m[k][j];}}}
    m[query.source][query.target]
  }
  #[test]
  fn exhaustive_completion_and_certificate_equivalence() {
    let pairs:Vec<_>=(0..3).flat_map(|a|(0..3).filter(move|&b|b!=a).map(move|b|(a,b))).collect();
    let(mut queries,mut completions,mut cuts,mut accepted,mut unsafe_cuts)=(0,0,0,0,0);
    for mask in 0..64usize {for u in 0..8usize {
      let edges:Vec<_>=pairs.iter().enumerate().filter(|(i,_)|mask&(1<<i)!=0).map(|(_,e)|*e).collect();
      let unknown:Vec<_>=(0..3).filter(|i|u&(1<<i)!=0).collect();
      let optional:Vec<_>=pairs.iter().filter(|e|unknown.contains(&e.0)&&!edges.contains(e)).copied().collect();
      let f=facts(edges.clone(),Coverage::Located(unknown));
      let no_unknown=facts(edges.clone(),Coverage::Complete);
      for &(s,t) in &pairs {for excluded in [None,(0..3).find(|&v|v!=s&&v!=t)] {
        let query=q(s,t,excluded);
        let(mut any,mut all)=(false,true);
        for extra in 0..(1usize<<optional.len()) {
          let mut complete=edges.clone();
          complete.extend(optional.iter().enumerate().filter(|(i,_)|extra&(1<<i)!=0).map(|(_,e)|*e));
          let found=closure(&complete,query); any|=found; all&=found; completions+=1;
        }
        match f.classify(query) {
          Verdict::Proved(c)=>{assert!(!any);assert!(c.verify(&f,query));},
          Verdict::Refuted(p)=>{assert!(all);assert!(f.check_path(query,&p));},
          Verdict::Uncertified=>assert!(any&&!all),
          Verdict::Invalid=>panic!("valid query rejected"),
        }
        let mut found=false;
        for bits in 0..8usize {
          let members:Vec<_>=(0..3).filter(|i|bits&(1<<i)!=0).collect();
          if f.check_cut(query,&members) {found=true;accepted+=1;}
          else if no_unknown.check_cut(query,&members) {unsafe_cuts+=1;}
          cuts+=1;
        }
        assert_eq!(found,!any);
        queries+=1;
      }}
    }}
    assert_eq!((queries,cuts,accepted,unsafe_cuts),(6144,49152,1344,1728));
    println!("SCOPED_RUST_PASS queries={queries} completions={completions} cuts={cuts} accepted={accepted} unsafe_cuts={unsafe_cuts}");
  }
  #[test]
  fn invalid_and_stale_certificates_fail_closed() {
    let query=q(0,2,Some(1));
    let f=facts(vec![(0,1),(1,2)],Coverage::Located(vec![1]));
    let Verdict::Proved(c)=f.classify(query) else {panic!("expected cut");};
    assert_eq!(c.members(),&[0]);
    assert!(c.verify(&f,query));
    assert!(!c.verify(&f,q(0,2,None)));
    assert!(!c.verify(&facts(vec![(0,1),(1,2)],Coverage::Complete),query));
    let stale=Facts::new(3,vec![(0,1),(1,2)],Coverage::Located(vec![1]),b"changed".to_vec()).unwrap();
    assert!(!c.verify(&stale,query));
    assert!(!c.verify(&facts(vec![(0,1),(1,2),(1,0)],Coverage::Located(vec![1])),query));
    assert_eq!(facts(vec![],Coverage::Unlocated).classify(query),Verdict::Uncertified);
    assert!(matches!(facts(vec![(0,2)],Coverage::Unlocated).classify(query),Verdict::Refuted(_)));
    assert_eq!(f.classify(q(0,0,None)),Verdict::Invalid);
    assert_eq!(f.classify(q(0,2,Some(0))),Verdict::Invalid);
    for bad in [vec![],vec![0,0],vec![0,1],vec![0,2],vec![0,9],vec![2,0]] {assert!(!f.check_cut(query,&bad));}
    assert!(Facts::new(3,vec![(0,3)],Coverage::Complete,vec![1]).is_none());
    assert!(Facts::new(3,vec![(0,1),(0,1)],Coverage::Complete,vec![1]).is_none());
    assert!(Facts::new(3,vec![],Coverage::Located(vec![0,0]),vec![1]).is_none());
    assert!(Facts::new(3,vec![],Coverage::Located(vec![3]),vec![1]).is_none());
    assert!(Facts::new(3,vec![],Coverage::Complete,vec![]).is_none());
  }
}
