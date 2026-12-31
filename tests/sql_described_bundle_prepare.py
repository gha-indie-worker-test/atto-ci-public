"""Qualify the fixed synthetic Java SQL described-bundle witness, not arbitrary SQL."""
import ctypes as C
import ctypes.util
import hashlib
import json
import sys
from pathlib import Path

FIXTURES = [
    ('select a.id as aid,b.id as bid from a left join b on a.id=b.id',
     'SELECT a.id AS aid, b.id AS bid FROM a LEFT JOIN b ON a.id = b.id', False, [], [('aid','INT',False),('bid','INT',True)]),
    ('update a set v=:value where id=:id', 'UPDATE a SET v = ? WHERE id = ?', True, [('value','TEXT',True),('id','INT',False)], []),
    ('select id from a where id=:x or id=:x', 'SELECT id FROM a WHERE id = ? OR id = ?', False, [('x','INT',False),('x','INT',False)], [('id','INT',False)]),
    ("select v from a where v='é😀'", "SELECT v FROM a WHERE v = 'é😀'", False, [], [('v','TEXT',True)]),
]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def frame(fields):
    return b''.join(str(len(b)).encode('ascii')+b':'+b for b in (f.encode('utf-8') for f in fields))


def expected_files():
    schema = digest(frame(['atto.sql.logical-schema.v1','2','a','2','id','INT','0','0','v','TEXT','1','0','b','1','id','INT','0','0']))
    provider = digest(b'atto.sql.portable.v1')
    options = digest(b'atto.sql.checked-payload.no-options.v1')
    files, entries = {}, []
    for i,(source,sql,mutates,params,columns) in enumerate(FIXTURES,1):
        identity = str(i)*64
        fields = ['atto.sql.checked-metadata.v1',sql,str(int(mutates)),str(len(params))]
        for name,kind,nullable in params:
            fields.extend([name,kind,str(int(nullable))])
        fields.append(str(len(columns)))
        for name,kind,nullable in columns:
            fields.extend([name,kind,str(int(nullable))])
        payload, metadata = source.encode('utf-8'), frame(fields)
        p,m = identity+'.payload',identity+'.metadata'
        files[p],files[m] = payload,metadata
        entries.append(dict(file=p,literal=identity,metadata=digest(metadata),metadata_file=m,metadata_size=len(metadata),options=options,payload=digest(payload),provider=provider,schema=schema,size=len(payload)))
    files['manifest.json'] = (json.dumps(dict(entries=entries,version=2),sort_keys=True,separators=(',',':'))+'\n').encode('ascii')
    return files


def check_bundle(root):
    expected = expected_files()
    if root.is_symlink() or not root.is_dir() or {p.name for p in root.iterdir()} != set(expected):
        raise ValueError('inventory disagreement')
    for name,data in expected.items():
        p=root/name
        if p.is_symlink() or not p.is_file() or p.stat().st_size != len(data) or p.read_bytes() != data:
            raise ValueError('fixture byte disagreement: '+name)


def prepare_fixtures():
    lib=C.CDLL(ctypes.util.find_library('sqlite3'))
    ptr=C.c_void_p
    def api(name,restype,args):
        f=getattr(lib,'sqlite3_'+name); f.restype=restype; f.argtypes=args; return f
    open_db=api('open',C.c_int,[C.c_char_p,C.POINTER(ptr)])
    close=api('close',C.c_int,[ptr])
    exec_sql=api('exec',C.c_int,[ptr,C.c_char_p,ptr,ptr,ptr])
    prepare=api('prepare_v3',C.c_int,[ptr,C.c_char_p,C.c_int,C.c_uint,C.POINTER(ptr),ptr])
    finalize=api('finalize',C.c_int,[ptr])
    count=api('bind_parameter_count',C.c_int,[ptr])
    cols=api('column_count',C.c_int,[ptr])
    name=api('column_name',C.c_char_p,[ptr,C.c_int])
    readonly=api('stmt_readonly',C.c_int,[ptr])
    changes=api('total_changes',C.c_int,[ptr])
    version=api('libversion',C.c_char_p,[])
    db=ptr()
    def require(value):
        if not value:
            raise AssertionError('SQLite metadata mismatch')
    try:
        require(open_db(b':memory:',C.byref(db))==0)
        require(exec_sql(db,b"CREATE TABLE a(id INTEGER NOT NULL,v TEXT); CREATE TABLE b(id INTEGER NOT NULL); INSERT INTO a VALUES(1,'original');",None,None,None)==0)
        before=changes(db)
        for _,sql,mutates,params,columns in FIXTURES:
            stmt=ptr()
            try:
                require(prepare(db,sql.encode('utf-8'),-1,4,C.byref(stmt),None)==0 and bool(stmt))
                require(count(stmt)==len(params) and cols(stmt)==len(columns))
                require(bool(readonly(stmt)) == (not mutates))
                require([name(stmt,i).decode('utf-8') for i in range(len(columns))]==[c[0] for c in columns])
                # No sqlite3_step on any candidate statement.
            finally:
                if stmt:
                    require(finalize(stmt)==0)
            require(changes(db)==before)
        require(exec_sql(db,b"UPDATE a SET v='control' WHERE id=1",None,None,None)==0 and changes(db)==before+1)
        print('SQLite '+version().decode()+': 4 prepared descriptors, matching bind counts, column labels and mutation classification; zero candidate executions; mutation control passed')
    finally:
        if db:
            require(close(db)==0)


if __name__=='__main__':
    check_bundle(Path(sys.argv[1]))
    prepare_fixtures()
