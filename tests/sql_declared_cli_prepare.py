"""Fixed source fixture: actual Java CLI, generated schema, native SQLite prepare.
No arbitrary SQL input or external database connection.
"""
import ctypes as C
import ctypes.util
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

PREFIX = ('define schema alpha as define table a as pub val int id; '
          'pub val String? name; end end\n')
QUERIES = [
    ('select id from a where id=:x or id=:x', 'SELECT id FROM a WHERE id = ? OR id = ?', False, [('x','INT','0'),('x','INT','0')], [('id','INT','0')]),
    ('update a set name=:n where id=:id', 'UPDATE a SET name = ? WHERE id = ?', True, [('n','TEXT','1'),('id','INT','0')], []),
    ('insert into a(id,name) values(:id,:n)', 'INSERT INTO a (id, name) VALUES (?, ?)', True, [('id','INT','0'),('n','TEXT','1')], []),
    ('delete from a where id=:id', 'DELETE FROM a WHERE id = ?', True, [('id','INT','0')], []),
    ("select name from a where name='é?😀'", "SELECT name FROM a WHERE name = 'é?😀'", False, [], [('name','TEXT','1')]),
]


def require(ok):
    if not ok:
        raise AssertionError('declared SQL CLI qualification')


def digest(data):
    return hashlib.sha256(data).hexdigest()


def frame(fields):
    return b''.join(str(len(b)).encode('ascii')+b':'+b for b in (s.encode('utf-8') for s in fields))


def expected():
    pieces = ['sql<schema=alpha>"'+q[0]+'"' for q in QUERIES]
    source = (PREFIX + ';\n'.join(pieces) + ';\n').encode('utf-8')
    start = len(PREFIX.encode('utf-8'))
    files, entries = {}, []
    for piece,(payload,sql,mutates,params,columns) in zip(pieces,QUERIES):
        end = start+len(piece.encode('utf-8'))
        identity = digest(('atto.checked-source-occurrence.v1\ndemo\nunit.atto\n'+digest(source)+'\n'+str(start)+'\n'+str(end)+'\n').encode('ascii'))
        start=end+2
        fields=['atto.sql.checked-metadata.v1',sql,str(int(mutates)),str(len(params))]
        for p in params: fields.extend(p)
        fields.append(str(len(columns)))
        for c in columns: fields.extend(c)
        metadata=frame(fields); data=payload.encode('utf-8')
        p,m=identity+'.payload',identity+'.metadata'
        files[p],files[m]=data,metadata
        entries.append(dict(file=p,literal=identity,metadata=digest(metadata),metadata_file=m,metadata_size=len(metadata),options=digest(b'atto.sql.named-schema-options.v1\nalpha\n0\n'),payload=digest(data),provider=digest(b'atto.sql.portable.v1'),schema=digest(frame(['atto.sql.logical-schema.v1','1','a','2','id','INT','0','0','name','TEXT','1','0'])),size=len(data)))
    files['manifest.json']=(json.dumps(dict(entries=sorted(entries,key=lambda e:e['literal']),version=2),sort_keys=True,separators=(',',':'))+'\n').encode('ascii')
    return source,files


def prepare(ddl):
    lib=C.CDLL(ctypes.util.find_library('sqlite3')); ptr=C.c_void_p
    def api(name,restype,args):
        f=getattr(lib,'sqlite3_'+name); f.restype=restype; f.argtypes=args; return f
    open_db=api('open',C.c_int,[C.c_char_p,C.POINTER(ptr)])
    close=api('close',C.c_int,[ptr])
    exec_sql=api('exec',C.c_int,[ptr,C.c_char_p,ptr,ptr,ptr])
    prep=api('prepare_v3',C.c_int,[ptr,C.c_char_p,C.c_int,C.c_uint,C.POINTER(ptr),C.POINTER(C.c_char_p)])
    finalize=api('finalize',C.c_int,[ptr])
    count=api('bind_parameter_count',C.c_int,[ptr])
    cols=api('column_count',C.c_int,[ptr])
    name=api('column_name',C.c_char_p,[ptr,C.c_int])
    readonly=api('stmt_readonly',C.c_int,[ptr])
    changes=api('total_changes',C.c_int,[ptr])
    version=api('libversion',C.c_char_p,[])
    db=ptr()
    try:
        require(open_db(b':memory:',C.byref(db))==0)
        require(exec_sql(db,ddl,None,None,None)==0)
        require(exec_sql(db,b"INSERT INTO a VALUES(1,'original')",None,None,None)==0)
        before=changes(db)
        for _,sql,mutates,params,columns in QUERIES:
            stmt=ptr(); tail=C.c_char_p(); sql_bytes=sql.encode('utf-8')
            try:
                require(prep(db,sql_bytes,-1,4,C.byref(stmt),C.byref(tail))==0 and bool(stmt) and tail.value==b'')
                require(count(stmt)==len(params) and cols(stmt)==len(columns))
                require(bool(readonly(stmt)) == (not mutates))
                require([name(stmt,i).decode('utf-8') for i in range(len(columns))]==[c[0] for c in columns])
                # No sqlite3_step for any candidate.
            finally:
                if stmt: require(finalize(stmt)==0)
            require(changes(db)==before)
        require(exec_sql(db,b"UPDATE a SET name='control' WHERE id=1",None,None,None)==0 and changes(db)==before+1)
        return version().decode()
    finally:
        if db: require(close(db)==0)


def verify(classes):
    source,files=expected()
    with tempfile.TemporaryDirectory() as temp:
        root=Path(temp); f=root/'unit.atto'; f.write_bytes(source)
        for flags in ([],['-ea']):
            cmd=['java',*flags,'-cp',classes,'dev.oreslang.compiler.sql.SqlCheckedExportCli']
            ddl=subprocess.check_output(cmd+['--emit-synthetic-ddl','sqlite','alpha',str(f)],timeout=15)
            require(ddl==b'CREATE TABLE "a" ("id" INTEGER NOT NULL, "name" TEXT);\n')
            out=root/('ea' if flags else 'normal')
            subprocess.run(cmd+['--emit-checked-strings','demo','unit.atto',str(f),str(out)],check=True,timeout=15,capture_output=True)
            require({p.name:p.read_bytes() for p in out.iterdir()}==files)
            version=prepare(ddl)
            print(f'SQLite {version}: 11 exact artifact files, 5 prepared candidates, no candidate execution, mutation control passed')


if __name__=='__main__':
    verify(sys.argv[1])
