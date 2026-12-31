; Closed Option descriptor nested depth-two refinement. No lexical capture.
(set-logic QF_BV)
(declare-const outer-family Bool)
(declare-const outer-some Bool)
(declare-const inner-family Bool)
(declare-const inner-some Bool)
(declare-const scalar-kind Bool)
(declare-const scalar (_ BitVec 64))
(declare-const literal (_ BitVec 64))
; 0 None; 1 Some(_); 2 Some(None); 3 Some(Some(_)); 4 Some(Some(on literal)).
(declare-const descriptor (_ BitVec 3))
(assert (bvule descriptor #b100))
(define-fun source () Bool
 (and outer-family
  (or (and (= descriptor #b000) (not outer-some))
      (and (= descriptor #b001) outer-some)
      (and (= descriptor #b010) outer-some inner-family (not inner-some))
      (and (= descriptor #b011) outer-some inner-family inner-some)
      (and (= descriptor #b100) outer-some inner-family inner-some scalar-kind (= scalar literal)))))
(define-fun project-outer () Bool
 (and outer-family outer-some (bvuge descriptor #b010)))
(define-fun project-inner () Bool
 (and project-outer inner-family inner-some (= descriptor #b100)))
(define-fun branch () Bool
 (ite outer-family
   (ite (= descriptor #b000) (not outer-some)
     (ite outer-some
       (ite (= descriptor #b001) true
         (ite inner-family
           (ite (= descriptor #b010) (not inner-some)
             (ite inner-some
               (ite (= descriptor #b011) true (and scalar-kind (= scalar literal)))
               false))
           false))
       false))
   false))
(push)(assert (distinct source branch))(check-sat)(pop)
(push)(assert project-outer)(assert (or (not outer-family) (not outer-some) (bvult descriptor #b010)))(check-sat)(pop)
(push)(assert project-inner)(assert (or (not project-outer) (not inner-family) (not inner-some) (distinct descriptor #b100)))(check-sat)(pop)
(push)(assert (= descriptor #b001))(assert (or project-outer project-inner))(check-sat)(pop)
(push)(assert (= descriptor #b100))(assert branch)(assert (or (not scalar-kind) (distinct scalar literal)))(check-sat)(pop)
; Missing inner-family gate can select a wrong-family payload.
(push)(assert (= descriptor #b010))(assert outer-family)(assert outer-some)(assert (not inner-family))(assert (not inner-some))(assert (not branch))(check-sat)(pop)
; Flattening nested None into outer None loses distinct variant identity.
(push)(assert (= descriptor #b010))(assert outer-family)(assert outer-some)(assert inner-family)(assert (not inner-some))(assert branch)(check-sat)(pop)
; Truncated scalar equality is insufficient.
(push)(assert (= descriptor #b100))(assert outer-family)(assert outer-some)(assert inner-family)(assert inner-some)(assert scalar-kind)(assert (= ((_ extract 31 0) scalar) ((_ extract 31 0) literal)))(assert (distinct scalar literal))(assert (not branch))(check-sat)(pop)
