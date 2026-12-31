"""Replay the abstract proof and actual mutation controls via libZ3."""
import ctypes as c
import ctypes.util
import pathlib
import sys
z=c.CDLL(ctypes.util.find_library('z3') or 'libz3.so.4')
def api(name,args,out):
    f=getattr(z,name);f.argtypes=args;f.restype=out;return f
ptr=c.c_void_p
mkcfg=api('Z3_mk_config',[],ptr)
mkctx=api('Z3_mk_context',[ptr],ptr)
delcfg=api('Z3_del_config',[ptr],None)
delctx=api('Z3_del_context',[ptr],None)
evalstr=api('Z3_eval_smtlib2_string',[ptr,c.c_char_p],c.c_char_p)
version=api('Z3_get_full_version',[],c.c_char_p)
def solve(src):
    cfg=mkcfg();ctx=mkctx(cfg);delcfg(cfg)
    try:return evalstr(ctx,src.encode()).decode().splitlines()
    finally:delctx(ctx)
def need(ok,msg):
    if not ok:raise RuntimeError(msg)
p=pathlib.Path(sys.argv[1]) if len(sys.argv)>1 else pathlib.Path(__file__).with_name('atto_dual_credit_u64.smt2')
src=p.read_text();expected=['unsat']*15+['sat']*6
actual=solve(src);need(actual==expected,repr(actual))
print(version().decode(),'BASE 15 UNSAT 6 SAT')
mutants=[
 ('unchecked_bytes','(bvule size (bvsub bc b))','(bvule (bvadd b size) bc)',3),
 ('unchecked_items','(not closed) (bvult i ic)','(not closed) true',4),
 ('closed_admit','(not closed) (bvult i ic)','(bvult i ic)',5),
 ('ticket_wrap','(distinct issued MAX)))','true))',6),
 ('early_refund','(ite settle (bvsub i O) i)','(ite (or settle retire) (bvsub i O) i)',8),
 ('wrong_slot','slot-ok (= receipt t) quiet))','(= receipt t) quiet))',9),
 ('wrong_ticket','slot-ok (= receipt t) quiet))','slot-ok quiet))',9),
 ('not_quiet','slot-ok (= receipt t) quiet))','slot-ok (= receipt t)))',9),
 ('settle_live','(= op #b10) (= p #b10) slot-ok','(= op #b10) (distinct p #b00) slot-ok',10),
 ('blocked_closed_drain','(= op #b10) (= p #b10) slot-ok','(= op #b10) (= p #b10) (not closed) slot-ok',11),
]
for name,old,new,query in mutants:
    need(src.count(old)==1 and old!=new and expected[query-1]=='unsat',name+' target')
    got=solve(src.replace(old,new));need(len(got)==21 and all(x in ('sat','unsat') for x in got) and got[query-1]=='sat',name+' survived '+repr(got))
    print('MUTANT_DETECTED',name,query)
