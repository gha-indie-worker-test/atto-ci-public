#!/usr/bin/env python3
"""Strict local libZ3 replay; each mutant must flip a baseline safety query."""
import ctypes as c
import ctypes.util
import pathlib
import sys
z=c.CDLL(ctypes.util.find_library('z3') or 'libz3.so.4')
def api(name,args,out):
    f=getattr(z,name); f.argtypes=args; f.restype=out; return f
ptr=c.c_void_p
mkcfg=api('Z3_mk_config',[],ptr)
mkctx=api('Z3_mk_context',[ptr],ptr)
delcfg=api('Z3_del_config',[ptr],None)
delctx=api('Z3_del_context',[ptr],None)
evalstr=api('Z3_eval_smtlib2_string',[ptr,c.c_char_p],c.c_char_p)
version=api('Z3_get_full_version',[],c.c_char_p)
def solve(src):
    cfg=mkcfg(); ctx=mkctx(cfg); delcfg(cfg)
    try: return evalstr(ctx,src.encode()).decode().splitlines()
    finally: delctx(ctx)
def need(ok,msg):
    if not ok: raise RuntimeError(msg)
p=pathlib.Path(sys.argv[1]) if len(sys.argv)>1 else pathlib.Path(__file__).with_name('atto_startup_stop_induction.smt2')
src=p.read_text()
expected=['unsat']*15+['sat']*5
actual=solve(src)
need(actual==expected,repr(actual))
print(version().decode(),'BASE 15 UNSAT 5 SAT')
mutants=[
 ('reserve_after_stop','(not (stopped s)) (> (u s) 0) (= t (reserve s))','(> (u s) 0) (= t (reserve s))',6),
 ('commit_after_stop','(not (stopped s)) (> (r s) 0) (= t (commit s))','(> (r s) 0) (= t (commit s))',5),
 ('untrusted_success','ok (> (f s) 0) (= t (success s))','(> (f s) 0) (= t (success s))',9),
 ('untrusted_failure','ok (> (f s) 0) (= t (failure s))','(> (f s) 0) (= t (failure s))',9),
 ('untrusted_exit','ok (stopped s) (> (l s) 0) (= t (exit s))','(stopped s) (> (l s) 0) (= t (exit s))',9),
 ('early_return','(not (returned s)) (= (debt s) 0) (= t (ret s))','(not (returned s)) (= (l s) 0) (= t (ret s))',2),
 ('refund_success','(- (f s) 1) (+ (l s) 1) (e s) (a s) (k s)','(- (f s) 1) (+ (l s) 1) (e s) (+ (a s) 1) (k s)',2),
 ('rank_forgets_inflight','(* 2 (f s)) (l s) (ite (returned s) 0 1)','(f s) (l s) (ite (returned s) 0 1)',11),
 ('cancel_committed','(stopped s) (> (r s) 0) (= t (cancel-r s))','(stopped s) (> (f s) 0) (= t (st (u s) (r s) (- (f s) 1) (l s) (e s) (+ (a s) 1) (k s) (stopped s) (returned s)))',15),
]
for name,old,new,query in mutants:
    need(src.count(old)==1 and old!=new and expected[query-1]=='unsat',name+' target')
    got=solve(src.replace(old,new))
    need(len(got)==20 and all(x in ('sat','unsat') for x in got) and got[query-1]=='sat',name+' survived: '+repr(got))
    print('MUTANT_DETECTED',name,query)
