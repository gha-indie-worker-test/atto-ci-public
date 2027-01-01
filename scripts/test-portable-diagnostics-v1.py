import hashlib,json,pathlib,subprocess,sys,tempfile
compiler=pathlib.Path(sys.argv[1]).resolve(strict=True)
valid=b'pub fnc main(): int {\n  return 42;\n}\n'
invalid=b'pub fnc main(): int {\n  return nonexistent_symbol;\n}\n'
def blob(b): return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
assert blob(valid)=='91461e385533781a5fc596f5c6f75e963ff14a5d'
assert blob(invalid)=='e65dd35a794dad4d27f853f4231ba9f7e76b0ece'
with tempfile.TemporaryDirectory() as folder:
    root=pathlib.Path(folder)
    cases=[('valid.atto',valid,0),('unresolved.atto',invalid,1),
           ('unicode.atto','// é nonexistent_symbol\r\npub fnc main(): int { return nonexistent_symbol; }\r\n'.encode(),1),
           ('unsupported.atto',b'pub fnc main(): int { return nonexistent_symbol + 1; }',2),
           ('call.atto',b'pub fnc main(): int { return nonexistent_symbol(); }',2),
           ('syntax.atto',b'pub fnc main(): int { return ; }',2),
           ('bom.atto',b'\xef\xbb\xbf'+valid,2),
           ('nul_comment.atto',b'// \0 comment\n'+valid,2),
           ('nul_unresolved.atto',b'// \0 comment\n'+invalid,2),
           ('bad_utf8.atto',b'// \xff\n'+valid,2),
           ('missing.atto',None,2)]
    for file,source,status in cases:
        if source is not None: (root/file).write_bytes(source)
        before={p.name:p.read_bytes() for p in root.iterdir()}
        result=subprocess.run(['dotnet',str(compiler),'--diagnostic-format=jsonl','--check',file],cwd=root,capture_output=True,timeout=15)
        assert result.returncode==status,(file,result.returncode,result.stderr)
        assert result.stdout==b'',(file,result.stdout)
        assert {p.name:p.read_bytes() for p in root.iterdir()}==before
        if status==0: assert result.stderr==b''
        else:
            assert result.stderr.count(b'\n')==1 and result.stderr.endswith(b'\n')
            record=json.loads(result.stderr)
            assert record['schemaVersion']==1
            if status==1:
                start=source.rindex(b'nonexistent_symbol')
                assert record==dict(schemaVersion=1,code='ATTO-E-NAME-UNRESOLVED',severity='error',phase='resolve',message="Cannot resolve name 'nonexistent_symbol'.",subject='nonexistent_symbol',primary=dict(file=file,startByte=start,endByte=start+18),related=[],fixes=[])
            else:
                assert record['code']==('ATTO-E-IO' if file in {'missing.atto','bom.atto','nul_comment.atto','nul_unresolved.atto','bad_utf8.atto'} else 'ATTO-E-CAPABILITY-UNSUPPORTED')
                assert record['primary'] is None and record['subject'] is None
        print('PASS',file)
print('PORTABLE_NET_DIAGNOSTICS_PASS 11')
