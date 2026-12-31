//! Reference arithmetic for the fixed-alignment weighted stack model.
//! Inputs must already be established frame/edge bounds. This does not
//! derive machine frame sizes or authorize execution of any artifact.
pub fn weighted_stack_bound(frame: u32, children: &[(u32, u32)], cap: u32) -> Option<u32> {
    let aligned = frame.checked_add(15)? & !15;
    let mut peak = 0;
    for &(edge, child) in children {
        peak = peak.max(edge.checked_add(child)?);
    }
    let bound = aligned.checked_add(peak)?;
    (bound <= cap).then_some(bound)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Independent widened arithmetic: no use of the implementation's
    // alignment mask, checked-add operations, or overflow guards.
    fn oracle(frame: u32, children: &[(u32,u32)], cap: u32) -> Option<u32> {
        let aligned = ((u64::from(frame) + 15) / 16) * 16;
        let peak = children.iter().map(|&(e,c)| u64::from(e)+u64::from(c)).max().unwrap_or(0);
        let total = aligned + peak;
        if total <= u64::from(cap) { Some(total as u32) } else { None }
    }

    #[test]
    fn explicit_boundary_cases() {
        assert_eq!(weighted_stack_bound(0,&[],0),Some(0));
        assert_eq!(weighted_stack_bound(17,&[(8,24),(4,12)],64),Some(64));
        assert_eq!(weighted_stack_bound(17,&[(8,24),(4,12)],63),None);
        assert_eq!(weighted_stack_bound(u32::MAX-15,&[],u32::MAX),Some(u32::MAX-15));
        assert_eq!(weighted_stack_bound(u32::MAX-14,&[],u32::MAX),None);
        assert_eq!(weighted_stack_bound(0,&[(u32::MAX,1)],u32::MAX),None);
        assert_eq!(weighted_stack_bound(16,&[(u32::MAX,0)],u32::MAX),None);
    }

    #[test]
    fn independent_widened_boundary_matrix() {
        let values = [0,1,7,8,15,16,17,31,32,64,u32::MAX-15,u32::MAX];
        let mut count = 0;
        for frame in values { for edge in values { for child in values { for cap in values {
            let children = [(edge,child)];
            assert_eq!(weighted_stack_bound(frame,&children,cap), oracle(frame,&children,cap));
            count += 1;
        }}}}
        assert_eq!(count,20_736);
        println!("WEIGHTED_STACK_BOUNDARY_PASS cases={count}");
    }

    #[test]
    fn deterministic_multichild_composition() {
        let mut seed = 0x9e3779b9u32;
        let mut next = || {
            seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; seed
        };
        for i in 0..100_000 {
            // Alternate full-range values and bounded values so the corpus
            // exercises both admission and denial, rather than only overflow.
            let mask = if i % 2 == 0 { u32::MAX } else { 0xffff };
            let frame = next() & mask;
            let children = [(next() & mask,next() & mask),(next() & mask,next() & mask),(next() & mask,next() & mask)];
            let cap = next() & mask;
            let result = weighted_stack_bound(frame,&children,cap);
            assert_eq!(result,oracle(frame,&children,cap));
            let reversed = [children[2],children[1],children[0]];
            assert_eq!(result,weighted_stack_bound(frame,&reversed,cap));
        }
        println!("WEIGHTED_STACK_MULTICHILD_PASS cases=100000");
    }
}
