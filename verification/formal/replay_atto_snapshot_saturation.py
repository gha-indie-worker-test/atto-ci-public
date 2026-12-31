#!/usr/bin/env python3
"""Replay independent abstract SMT model with libZ3, no repository or network needed."""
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
def require(ok,msg):
    if not ok: raise RuntimeError(msg)
p=pathlib.Path(sys.argv[1]) if len(sys.argv)>1 else pathlib.Path(__file__).with_name('atto_snapshot_saturation.smt2')
src=p.read_text()
expected=['unsat']*18+['sat']*5
actual=solve(src)
require(actual==expected,repr(actual))
print(version().decode(), 'BASE 18 UNSAT 5 SAT')
mutants=[('wrap','(ite (= ver maxv) maxv (bvadd ver one))','(bvadd ver one)',3),('admit_at_max','(not c) (distinct ver maxv) (bvult x cap)','(not c) (bvult x cap)',5),('refund_on_retire','(ite settle (bvsub n one) n)','(ite (or settle retire) (bvsub n one) n)',6),('ignore_version','(can-admit n v closed) (= vv v)','(can-admit n v closed) true',9),('block_settle_at_max','(= op #b010) authenticated (distinct debt zero)','(= op #b010) authenticated (distinct v maxv) (distinct debt zero)',7),('block_close_at_max','(= op #b011) (not closed)','(= op #b011) (distinct v maxv) (not closed)',8),('block_retire_at_max','(= op #b001) authenticated (bvult debt n)','(= op #b001) authenticated (distinct v maxv) (bvult debt n)',13)]
for name,old,new,query in mutants:
    require(src.count(old)==1,name+' target not unique')
    got=solve(src.replace(old,new))
    require(len(got)==23 and all(x in ('sat','unsat') for x in got) and got[query-1]=='sat',name+' survived: '+repr(got))
    print('MUTANT_DETECTED',name,query)
