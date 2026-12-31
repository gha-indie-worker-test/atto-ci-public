//! Proposed bounded, in-memory Architecture IR v1; not a wire format.
//! Node IDs are canonical sorted ASCII identifiers; edge indices are graph-local.
//! Extraction completeness is caller-supplied metadata, not an attestation.
#![forbid(unsafe_code)]

pub const MAX_NODES: usize = 4096;
pub const MAX_EDGES: usize = 65536;
pub const MAX_ID_BYTES: usize = 128;

#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub enum EdgeKind { Data, Build, Rollout }

#[derive(Clone, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub struct Edge {
    pub from: usize,
    pub to: usize,
    pub kind: EdgeKind,
    // Opaque versioned protocol identity; compatibility belongs to the registry.
    pub protocol: Option<String>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Extraction { Complete, Incomplete, Unknown }

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum GraphError { Limit, InvalidId, NodeOrder, Endpoint, Protocol, DuplicateEdge }

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Graph {
    nodes: Vec<String>,
    edges: Vec<Edge>,
    extraction: Extraction,
}

fn valid_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= MAX_ID_BYTES &&
        s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.' | b':' | b'/'))
}

impl Graph {
    /// The caller must sort the node table and resolve edge indices against that table.
    /// Never silently sort nodes and thereby reinterpret an edge.
    pub fn new(nodes: Vec<String>, mut edges: Vec<Edge>, extraction: Extraction)
        -> Result<Self, GraphError>
    {
        if nodes.len() > MAX_NODES || edges.len() > MAX_EDGES {
            return Err(GraphError::Limit);
        }
        if nodes.iter().any(|s| !valid_id(s)) { return Err(GraphError::InvalidId); }
        if nodes.windows(2).any(|w| w[0] >= w[1]) { return Err(GraphError::NodeOrder); }
        for e in &edges {
            if e.from >= nodes.len() || e.to >= nodes.len() { return Err(GraphError::Endpoint); }
            match (e.kind, e.protocol.as_deref()) {
                (EdgeKind::Data, Some(p)) if valid_id(p) => {},
                (EdgeKind::Build | EdgeKind::Rollout, None) => {},
                _ => return Err(GraphError::Protocol),
            }
        }
        edges.sort_unstable();
        if edges.windows(2).any(|w| w[0] == w[1]) { return Err(GraphError::DuplicateEdge); }
        Ok(Self { nodes, edges, extraction })
    }
    pub fn nodes(&self) -> &[String] { &self.nodes }
    pub fn edges(&self) -> &[Edge] { &self.edges }
    pub fn extraction(&self) -> Extraction { self.extraction }

    /// Proposed canonical v1 identity bytes (not a decoder or signature).
    /// Counts and endpoints are u32 big-endian; identifiers use u16
    /// byte lengths. All conversions fit the constructor's bounded limits.
    pub fn canonical_bytes(&self) -> Vec<u8> {
        fn id(out: &mut Vec<u8>, value: &str) {
            out.extend_from_slice(&(value.len() as u16).to_be_bytes());
            out.extend_from_slice(value.as_bytes());
        }
        let mut out = b"ATTO-ARCH\0\x01".to_vec();
        out.push(match self.extraction {
            Extraction::Complete => 0, Extraction::Incomplete => 1, Extraction::Unknown => 2,
        });
        out.extend_from_slice(&(self.nodes.len() as u32).to_be_bytes());
        for node in &self.nodes { id(&mut out, node); }
        out.extend_from_slice(&(self.edges.len() as u32).to_be_bytes());
        for e in &self.edges {
            out.extend_from_slice(&(e.from as u32).to_be_bytes());
            out.extend_from_slice(&(e.to as u32).to_be_bytes());
            out.push(match e.kind { EdgeKind::Data => 0, EdgeKind::Build => 1, EdgeKind::Rollout => 2 });
            // Empty protocol is unambiguous: DATA identities are nonempty.
            id(&mut out, e.protocol.as_deref().unwrap_or(""));
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn data(from: usize, to: usize) -> Edge {
        Edge { from, to, kind: EdgeKind::Data, protocol: Some("orders.v1".into()) }
    }
    fn nodes() -> Vec<String> { vec!["a".into(), "b".into()] }
    #[test] fn canonical_edges() {
        let g = Graph::new(nodes(), vec![data(1, 0), data(0, 1)], Extraction::Complete).unwrap();
        assert_eq!(g.edges(), &[data(0, 1), data(1, 0)]);
    }
    #[test] fn reject_unsorted_or_duplicate_nodes() {
        for bad in [vec!["b".into(), "a".into()], vec!["a".into(), "a".into()]] {
            assert_eq!(Graph::new(bad, vec![], Extraction::Complete), Err(GraphError::NodeOrder));
        }
    }
    #[test] fn reject_wrong_endpoint_and_duplicate_edge() {
        assert_eq!(Graph::new(nodes(), vec![data(0, 2)], Extraction::Complete), Err(GraphError::Endpoint));
        assert_eq!(Graph::new(nodes(), vec![data(0, 1), data(0, 1)], Extraction::Complete), Err(GraphError::DuplicateEdge));
    }
    #[test] fn reject_malformed_identity_and_protocol() {
        assert_eq!(Graph::new(vec!["a\n".into()], vec![], Extraction::Complete), Err(GraphError::InvalidId));
        let mut e = data(0, 1);
        e.protocol = None;
        assert_eq!(Graph::new(nodes(), vec![e], Extraction::Complete), Err(GraphError::Protocol));
        let mut e = data(0, 1);
        e.kind = EdgeKind::Build;
        assert_eq!(Graph::new(nodes(), vec![e], Extraction::Complete), Err(GraphError::Protocol));
    }
    #[test] fn incomplete_remains_incomplete() {
        let g = Graph::new(nodes(), vec![], Extraction::Incomplete).unwrap();
        assert_eq!(g.extraction(), Extraction::Incomplete);
    }

    #[test] fn canonical_identity_golden_and_sensitivity() {
        let empty = Graph::new(vec![], vec![], Extraction::Complete).unwrap();
        assert_eq!(empty.canonical_bytes(), b"ATTO-ARCH\0\x01\0\0\0\0\0\0\0\0\0".to_vec());
        let a = Graph::new(nodes(), vec![data(0, 1), data(1, 0)], Extraction::Complete).unwrap();
        let b = Graph::new(nodes(), vec![data(1, 0), data(0, 1)], Extraction::Complete).unwrap();
        assert_eq!(a.canonical_bytes(), b.canonical_bytes());
        let c = Graph::new(nodes(), vec![data(0, 1), data(1, 0)], Extraction::Unknown).unwrap();
        assert_ne!(a.canonical_bytes(), c.canonical_bytes());
        let mut changed = data(0,1); changed.protocol = Some("orders.v2".into());
        let d = Graph::new(nodes(), vec![changed, data(1,0)], Extraction::Complete).unwrap();
        assert_ne!(a.canonical_bytes(), d.canonical_bytes());
        let e = Graph::new(nodes(), vec![data(0,1)], Extraction::Complete).unwrap();
        assert_ne!(a.canonical_bytes(), e.canonical_bytes());
        let left = Graph::new(vec!["a".into(), "bc".into()], vec![], Extraction::Complete).unwrap();
        let right = Graph::new(vec!["ab".into(), "c".into()], vec![], Extraction::Complete).unwrap();
        assert_ne!(left.canonical_bytes(), right.canonical_bytes());
    }
    #[test] fn limits() {
        assert_eq!(Graph::new(vec!["x".into(); MAX_NODES + 1], vec![], Extraction::Complete), Err(GraphError::Limit));
    }
}
