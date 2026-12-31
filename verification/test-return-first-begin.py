#!/usr/bin/env python3
"""Actual compiler and full-width managed guest receipts."""
import pathlib,subprocess,tempfile,sys,itertools
root=pathlib.Path.cwd()
dll=str(pathlib.Path(sys.argv[1]).resolve(strict=True))
host=root/"host/Ores.Net.NativeHost/Ores.Net.NativeHost.csproj"
def run(*args):
    return subprocess.run(args,capture_output=True,timeout=120)
def ok(r):
    if r.returncode!=0: raise RuntimeError((r.args,r.returncode,r.stdout,r.stderr))
with tempfile.TemporaryDirectory() as tmp:
    work=pathlib.Path(tmp)
    positives=0
    for header,end in itertools.product(["int <- main()","int• main()","fnc int <- main()","fnc int• main()"],["end","end.","end;"]):
        d=work/str(positives);d.mkdir()
        src=d/"main.atto";src.write_text(header+"\nbegin\n return 42;\n"+end+"\n",encoding="utf-8")
        out=d/"OresGenerated.dll"
        ok(run("dotnet",dll,"check",str(src)))
        ok(run("dotnet",dll,"compile",str(src),"--out",str(out)))
        assert out.is_file() and out.stat().st_size
        ok(run("dotnet","build",str(host),"-c","Release","-t:Rebuild","-p:PublishAot=false","-p:SelfContained=false","-p:PublishTrimmed=false","-p:GeneratedAssembly="+str(out),"-o",str(d/"host")))
        r=run("dotnet",str(d/"host/oreslang-app.dll"))
        assert r.returncode==0 and r.stdout==b"42\n" and not r.stderr,(header,end,r)
        positives+=1
    neg=["int <- main() begin return 42; end","int <- main()\nbegin return 42;\nend","int <- main()\nbegin\nreturn 42;","int <- main()\nbegin\nreturn 42;\nend..","int <- main()\nbegin\nreturn 42;\nend; extra","int < - main()\nbegin\nreturn 42;\nend","fnc int <- main() -> int\nbegin\nreturn 42;\nend","pub fnc main(): int\nbegin\nreturn 42;\nend"]
    for i,source in enumerate(neg):
        src=work/f"reject-{i}.atto";src.write_text(source,encoding="utf-8")
        out=work/f"reject-{i}.dll"
        r=run("dotnet",dll,"compile",str(src),"--out",str(out))
        assert r.returncode==1 and not r.stdout and r.stderr and not out.exists(),(source,r)
    assert positives==12
    print("RETURN_FIRST_BEGIN_PASS managed=12 negative=8")
