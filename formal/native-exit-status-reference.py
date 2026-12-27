"""Handwritten native reference only; not compiler-generated Atto IR."""
import pathlib
import subprocess
import tempfile

CASES = [(0, 0), (1, 1), (42, 42), (255, 255), (256, 1), (-1, 1),
         (4294967296, 1), (9223372036854775807, 1), (-9223372036854775808, 1)]


def main():
    with tempfile.TemporaryDirectory() as temp:
        root = pathlib.Path(temp)
        runs = 0
        for value, expected in CASES:
            ir = root / 'guest.ll'
            exe = root / 'guest'
            ir.write_text(f'''target triple = "x86_64-unknown-linux-gnu"
define internal i64 @helper() {{
entry:
  ret i64 {value}
}}
define internal i64 @guest() {{
entry:
  %x = call i64 @helper()
  ret i64 %x
}}
define i32 @main() {{
entry:
  %v = call i64 @guest()
  %ok = icmp ule i64 %v, 255
  %n = trunc i64 %v to i32
  %status = select i1 %ok, i32 %n, i32 1
  ret i32 %status
}}
''', encoding='utf-8')
            for opt in ('-O0', '-O2'):
                subprocess.run(['clang', opt, '-x', 'ir', str(ir), '-o', str(exe)],
                               check=True, timeout=20)
                result = subprocess.run([str(exe)], capture_output=True, timeout=5)
                if (result.returncode, result.stdout, result.stderr) != (expected, b'', b''):
                    raise RuntimeError(f'{value} {opt}: unexpected result {result}')
                runs += 1
        print(f'HOST_REFERENCE_ONLY: {runs} native executions passed')


if __name__ == '__main__':
    main()
