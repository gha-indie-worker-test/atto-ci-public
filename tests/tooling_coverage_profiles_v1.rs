//! Bounded reference for explicit coverage profile negotiation; not a Wasm parser.
//! Admission to semantic review is not proof of retained probes or certification.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Profile { FunctionGetter32, LegacyMutable64, FullSiteGetter64 }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Export { FunctionGetter32, LegacyMutable64, FullSiteGetter64 }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Manifest { Absent, Verified, UnverifiedOrMismatch }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Scope { ArtifactObservation, SemanticReview }

fn admit(p: Profile, e: Export, exact_artifact: bool, independent_inventory: bool,
         manifest: Manifest, scope: Scope) -> bool {
    if !exact_artifact || !independent_inventory || manifest == Manifest::UnverifiedOrMismatch {
        return false;
    }
    match (p, e, scope) {
        (Profile::FunctionGetter32, Export::FunctionGetter32, Scope::ArtifactObservation) =>
            manifest == Manifest::Absent,
        (Profile::LegacyMutable64, Export::LegacyMutable64, Scope::ArtifactObservation) => true,
        (Profile::FullSiteGetter64, Export::FullSiteGetter64, Scope::ArtifactObservation) => true,
        (Profile::FullSiteGetter64, Export::FullSiteGetter64, Scope::SemanticReview) =>
            manifest == Manifest::Verified,
        _ => false,
    }
}

#[test]
fn profile_cross_product() {
    use Profile::*;
    use Manifest::*;
    use Scope::*;
    let profiles = [FunctionGetter32, LegacyMutable64, FullSiteGetter64];
    let exports = [Export::FunctionGetter32, Export::LegacyMutable64, Export::FullSiteGetter64];
    // Table oracle for matched profile, exact artifact and independent inventory.
    // Columns: absent observation/review, verified observation/review,
    // unverified observation/review.
    let expected = [
        [true,false,false,false,false,false],
        [true,false,true,false,false,false],
        [true,false,true,true,false,false],
    ];
    let mut accepted = 0;
    let mut total = 0;
    for (i,p) in profiles.into_iter().enumerate() {
        for (j,e) in exports.into_iter().enumerate() {
            for exact in [false,true] {
                for inventory in [false,true] {
                    for (m,manifest) in [Absent,Verified,UnverifiedOrMismatch].into_iter().enumerate() {
                        for (s,scope) in [ArtifactObservation,SemanticReview].into_iter().enumerate() {
                            let want = exact && inventory && i == j && expected[i][2*m+s];
                            let got = admit(p,e,exact,inventory,manifest,scope);
                            assert_eq!(got,want);
                            accepted += usize::from(got);
                            total += 1;
                        }
                    }
                }
            }
        }
    }
    assert_eq!(total,216);
    assert_eq!(accepted,6);
}
