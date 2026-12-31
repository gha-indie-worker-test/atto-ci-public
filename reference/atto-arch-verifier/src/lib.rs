//! Independent reference verifier over atto-arch's typed in-memory graph.
//! A closed-cut certificate is checked against the supplied graph, never trusted
//! as an extraction attestation or a deployment grant. Reachability is reflexive.
#![forbid(unsafe_code)]
use atto_arch::{EdgeKind, Extraction, Graph};

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Verdict {
    ForbiddenPath(Vec<usize>),
    NoPath(ClosedCut),
    UnknownExtraction,
    InvalidEndpoint,
}
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ClosedCut { pub members: Vec<usize> }

/// In-memory evidence tied to the exact canonical graph and query.
/// This is byte identity, not a signature or trusted extraction attestation.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BoundCut {
    graph_bytes: Vec<u8>,
    source: usize,
    target: usize,
    cut: ClosedCut,
}

impl BoundCut {
    pub fn new(g: &Graph, source: usize, target: usize, cut: ClosedCut) -> Option<Self> {
        if !check_cut(g, source, target, &cut) { return None; }
        Some(Self { graph_bytes: g.canonical_bytes(), source, target, cut })
    }

    pub fn verify(&self, g: &Graph, source: usize, target: usize) -> bool {
        self.source == source && self.target == target &&
            check_cut(g, source, target, &self.cut) &&
            self.graph_bytes == g.canonical_bytes()
    }
}

pub fn check_cut(g: &Graph, source: usize, target: usize, proof: &ClosedCut) -> bool {
    let n = g.nodes().len();
    if g.extraction() != Extraction::Complete || source >= n || target >= n
        || proof.members.len() > n { return false; }
    if proof.members.windows(2).any(|w| w[0] >= w[1]) { return false; }
    let mut inside = vec![false; n];
    for &v in &proof.members {
        if v >= n { return false; }
        inside[v] = true;
    }
    inside[source] && !inside[target] &&
        g.edges().iter().filter(|e| e.kind == EdgeKind::Data)
            .all(|e| !inside[e.from] || inside[e.to])
}

pub fn check_path(g: &Graph, source: usize, target: usize, path: &[usize]) -> bool {
    let n = g.nodes().len();
    if path.is_empty() || path.len() > n || source >= n || target >= n
        || path.first() != Some(&source) || path.last() != Some(&target) { return false; }
    let mut seen = vec![false; n];
    for &v in path {
        if v >= n || seen[v] { return false; }
        seen[v] = true;
    }
    // Edges are sorted lexicographically by from/to/kind/protocol.
    path.windows(2).all(|w| {
        let start = g.edges().partition_point(|e| (e.from, e.to) < (w[0], w[1]));
        g.edges().get(start..).unwrap_or(&[]).iter()
            .take_while(|e| (e.from, e.to) == (w[0], w[1]))
            .any(|e| e.kind == EdgeKind::Data)
    })
}

pub fn verify_forbidden_data_path(g: &Graph, source: usize, target: usize) -> Verdict {
    let n = g.nodes().len();
    if source >= n || target >= n { return Verdict::InvalidEndpoint; }
    let mut adjacency = vec![Vec::new(); n];
    for e in g.edges().iter().filter(|e| e.kind == EdgeKind::Data) {
        adjacency[e.from].push(e.to);
    }
    let mut parent = vec![None; n];
    let mut queue = vec![source];
    parent[source] = Some(source);
    let mut cursor = 0;
    while cursor < queue.len() {
        let v = queue[cursor];
        cursor += 1;
        if v == target {
            let mut path = vec![target];
            let mut p = target;
            while p != source {
                // Every enqueued non-root has a previously visited parent.
                p = match parent[p] { Some(v) => v, None => return Verdict::UnknownExtraction };
                path.push(p);
            }
            path.reverse();
            return Verdict::ForbiddenPath(path);
        }
        for &w in &adjacency[v] {
            if parent[w].is_none() {
                parent[w] = Some(v);
                queue.push(w);
            }
        }
    }
    if g.extraction() != Extraction::Complete { return Verdict::UnknownExtraction; }
    let proof = ClosedCut {
        members: parent.iter().enumerate().filter_map(|(i, p)| p.map(|_| i)).collect(),
    };
    if check_cut(g, source, target, &proof) { Verdict::NoPath(proof) }
    else { Verdict::UnknownExtraction }
}

#[cfg(test)]
mod tests {
    use super::*;
    use atto_arch::Edge;
    fn edge(from: usize, to: usize, kind: EdgeKind) -> Edge {
        Edge { from, to, kind, protocol: (kind == EdgeKind::Data).then(|| "p.v1".into()) }
    }
    fn graph(edges: Vec<Edge>, extraction: Extraction) -> Graph {
        Graph::new(vec!["a".into(), "b".into(), "c".into(), "d".into()], edges, extraction).unwrap()
    }
    #[test]
    fn transitive_and_reflexive_paths() {
        let g = graph(vec![edge(0,1,EdgeKind::Data), edge(1,2,EdgeKind::Data)], Extraction::Complete);
        assert_eq!(verify_forbidden_data_path(&g,0,2), Verdict::ForbiddenPath(vec![0,1,2]));
        assert_eq!(verify_forbidden_data_path(&g,0,0), Verdict::ForbiddenPath(vec![0]));
        assert!(check_path(&g,0,2,&[0,1,2]));
        assert!(!check_path(&g,0,2,&[0,2]));
        assert!(!check_path(&g,0,2,&[0,1,1,2]));
    }
    #[test]
    fn separate_edge_kinds_and_cut() {
        let g = graph(vec![edge(0,1,EdgeKind::Data), edge(1,2,EdgeKind::Build), edge(1,3,EdgeKind::Rollout)], Extraction::Complete);
        let proof = ClosedCut { members: vec![0,1] };
        assert_eq!(verify_forbidden_data_path(&g,0,2), Verdict::NoPath(proof.clone()));
        assert!(check_cut(&g,0,2,&proof));
        for bad in [vec![],vec![0],vec![0,1,2],vec![1,0],vec![0,0,1],vec![0,1,9]] {
            assert!(!check_cut(&g,0,2,&ClosedCut { members: bad }));
        }
        let changed = graph(vec![edge(0,1,EdgeKind::Data), edge(1,2,EdgeKind::Data)], Extraction::Complete);
        assert!(!check_cut(&changed,0,2,&proof));
    }
    #[test]
    fn incomplete_is_not_a_no_path_proof() {
        for extraction in [Extraction::Unknown, Extraction::Incomplete] {
            let g = graph(vec![edge(0,1,EdgeKind::Data)], extraction);
            assert_eq!(verify_forbidden_data_path(&g,0,2), Verdict::UnknownExtraction);
            assert!(!check_cut(&g,0,2,&ClosedCut { members: vec![0,1] }));
            assert_eq!(verify_forbidden_data_path(&g,0,1), Verdict::ForbiddenPath(vec![0,1]));
            assert_eq!(verify_forbidden_data_path(&g,4,0), Verdict::InvalidEndpoint);
        }
    }

    #[test]
    fn bound_cut_rejects_stale_graph_and_query() {
        let g = graph(vec![edge(0,1,EdgeKind::Data)], Extraction::Complete);
        let cut = ClosedCut { members: vec![0,1] };
        let receipt = BoundCut::new(&g,0,2,cut.clone()).unwrap();
        assert!(receipt.verify(&g,0,2));
        assert!(!receipt.verify(&g,0,3));
        assert!(!receipt.verify(&g,1,2));
        // Even a change not affecting the queried DATA path invalidates old identity.
        let changed = graph(vec![edge(0,1,EdgeKind::Data),edge(2,3,EdgeKind::Build)], Extraction::Complete);
        assert!(check_cut(&changed,0,2,&cut));
        assert!(!receipt.verify(&changed,0,2));
        let unknown = graph(vec![edge(0,1,EdgeKind::Data)], Extraction::Unknown);
        assert!(!receipt.verify(&unknown,0,2));
        assert!(BoundCut::new(&unknown,0,2,cut).is_none());
    }
    #[test]
    fn exhaust_four_nodes_against_floyd_warshall() {
        let pairs: Vec<_> = (0..4).flat_map(|a| (0..4).filter(move |&b| a!=b).map(move |b|(a,b))).collect();
        for mask in 0..(1usize << pairs.len()) {
            let mut r = [[false;4];4];
            for i in 0..4 { r[i][i]=true; }
            let mut edges = vec![];
            for (i,&(a,b)) in pairs.iter().enumerate() {
                if mask & (1<<i) != 0 { r[a][b]=true; edges.push(edge(a,b,EdgeKind::Data)); }
            }
            for k in 0..4 { for i in 0..4 { for j in 0..4 {
                let via = r[i][k] && r[k][j]; r[i][j] |= via;
            }}}
            let g = graph(edges, Extraction::Complete);
            for s in 0..4 { for t in 0..4 {
                match verify_forbidden_data_path(&g,s,t) {
                    Verdict::ForbiddenPath(p) => { assert!(r[s][t]); assert!(check_path(&g,s,t,&p)); },
                    Verdict::NoPath(c) => { assert!(!r[s][t]); assert!(check_cut(&g,s,t,&c)); },
                    v => panic!("unexpected verdict {:?}",v),
                }
            }}
        }
    }
}


// Public, independently replayed reference kernel. Origin:
// atto-platform-conformance#2068, exact blob 05e69f19a8f6395b37499c5c4bac164463aec604.
pub mod scoped;

/// Construct a scoped DATA view without changing the legacy reflexive API.
/// A located unresolved-source inventory is caller-supplied, not authenticated.
/// Unknown global extraction cannot be upgraded to located by an ad hoc list.
/// A complete graph cannot simultaneously assert unresolved DATA sources.
/// Graph identity includes all typed relations and protocol identities.
pub fn scoped_data_facts(g: &Graph, located: Option<Vec<usize>>) -> Option<scoped::Facts> {
    let coverage = match (g.extraction(), located) {
        (Extraction::Complete, None) => scoped::Coverage::Complete,
        (Extraction::Complete, Some(xs)) if xs.is_empty() => scoped::Coverage::Complete,
        (Extraction::Incomplete, Some(xs)) if !xs.is_empty() => scoped::Coverage::Located(xs),
        (Extraction::Incomplete | Extraction::Unknown, None) => scoped::Coverage::Unlocated,
        _ => return None,
    };
    let mut edges: Vec<_> = g.edges().iter().filter(|e| e.kind == EdgeKind::Data)
        .map(|e| (e.from,e.to)).collect();
    // Distinct typed protocols can share a vertex pair. Projection deduplicates
    // reachability only; the complete graph identity still binds all protocols.
    edges.sort_unstable();
    edges.dedup();
    scoped::Facts::new(g.nodes().len(),edges,coverage,g.canonical_bytes())
}

#[cfg(test)]
mod scoped_adapter_tests {
    use super::*;
    use atto_arch::Edge;
    fn e(from:usize,to:usize,kind:EdgeKind,protocol:Option<&str>)->Edge {
        Edge{from,to,kind,protocol:protocol.map(str::to_owned)}
    }
    fn g(edges:Vec<Edge>,extraction:Extraction)->Graph {
        Graph::new(vec!["a".into(),"b".into(),"c".into()],edges,extraction).unwrap()
    }
    #[test]
    fn typed_projection_and_stale_identity() {
        let query=scoped::Query{source:0,target:2,excluded:Some(1)};
        let graph=g(vec![e(0,1,EdgeKind::Data,Some("p1")),e(0,1,EdgeKind::Data,Some("p2")),
            e(1,2,EdgeKind::Data,Some("p1")),e(0,2,EdgeKind::Build,None)],Extraction::Incomplete);
        let f=scoped_data_facts(&graph,Some(vec![1])).unwrap();
        let scoped::Verdict::Proved(receipt)=f.classify(query) else {panic!("expected scoped cut");};
        assert!(receipt.verify(&f,query));
        assert!(matches!(f.classify(scoped::Query{excluded:None,..query}),scoped::Verdict::Refuted(_)));
        let changed=g(vec![e(0,1,EdgeKind::Data,Some("p1")),e(1,2,EdgeKind::Data,Some("p1")),
            e(0,2,EdgeKind::Rollout,None)],Extraction::Incomplete);
        let other=scoped_data_facts(&changed,Some(vec![1])).unwrap();
        assert!(!receipt.verify(&other,query));
        assert_eq!(scoped_data_facts(&graph,Some(vec![0])).unwrap().classify(query),scoped::Verdict::Uncertified);
        assert_eq!(scoped_data_facts(&graph,None).unwrap().classify(query),scoped::Verdict::Uncertified);
    }
    #[test]
    fn extraction_consistency_is_not_silently_upgraded() {
        let complete=g(vec![],Extraction::Complete);
        let unknown=g(vec![],Extraction::Unknown);
        let incomplete=g(vec![],Extraction::Incomplete);
        assert!(scoped_data_facts(&complete,Some(vec![1])).is_none());
        assert!(scoped_data_facts(&unknown,Some(vec![1])).is_none());
        assert!(scoped_data_facts(&incomplete,Some(vec![])).is_none());
        assert!(scoped_data_facts(&incomplete,Some(vec![9])).is_none());
        assert!(scoped_data_facts(&incomplete,Some(vec![1,1])).is_none());
        assert!(scoped_data_facts(&complete,None).is_some());
        assert!(scoped_data_facts(&unknown,None).is_some());
    }
}
