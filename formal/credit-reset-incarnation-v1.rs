use std::{io::Write,process::{Command,Stdio}};
const MODEL:&str=include_str!("CreditResetIncarnationV1.smt2");
const EXPECTED:&str=include_str!("CreditResetIncarnationV1.expected");
fn solve(s:&str)->Vec<String>{
  let mut child=Command::new("timeout").args(["30","z3","-in","-smt2"])
      .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap();
  child.stdin.take().unwrap().write_all(s.as_bytes()).unwrap();
  let out=child.wait_with_output().unwrap();
  assert!(out.status.success()&&out.stderr.is_empty());
  let text=String::from_utf8(out.stdout).unwrap();
  assert!(text.ends_with('\n'));
  let rows:Vec<_>=text.lines().map(str::to_owned).collect();
  let labels:Vec<_>=EXPECTED.lines().step_by(2).collect();
  assert_eq!(rows.len(),labels.len()*2);
  for (i,label) in labels.iter().enumerate(){assert_eq!(&rows[i*2],label);assert!(matches!(rows[i*2+1].as_str(),"sat"|"unsat"));}
  rows
}
fn main(){
  assert_eq!(solve(MODEL),EXPECTED.lines().collect::<Vec<_>>());
  for (old,new,label) in [
    ("(= receipt-incarnation incarnation) (= receipt-generation generation)","(= receipt-generation generation)","stale-receipt-cannot-retire"),
    ("(and (= op 2) reset-authorized (not live)","(and (= op 2) reset-authorized","reset-only-after-drain-and-authority"),
    ("(and (= op 2) reset-authorized (not live)","(and (= op 2) (not live)","reset-only-after-drain-and-authority"),
    ("(< incarnation max-incarnation)))","true))","exhausted-incarnation-denies-reset"),
  ]{
    assert_eq!(MODEL.matches(old).count(),1,"{old}");
    let rows=solve(&MODEL.replacen(old,new,1));
    let i=rows.iter().position(|x|x==label).unwrap();
    assert_eq!(rows[i+1],"sat","{old}");
    println!("RESET_MUTANT_DETECTED {label}");
  }
  println!("RESET_INCARNATION_MODEL_PASS 8 UNSAT 4 SAT 4 MUTANTS MODEL_ONLY");
}
