#!/usr/bin/env python3
"""Prove pipe-backpressured ordinary source output parks a single carrier frame."""
import argparse
import concurrent.futures
import http.client
import os
from pathlib import Path
import queue
import subprocess
import sys
import tempfile
import threading
import time


SOURCE = """
fnc publish(String text): void {
  stdio.println(text);
  return;
}
define actor Loud as
  susp receive(ActorMail<String> mail): void {
    val request = http.claim(mail.value);
    let String message = "";
    for (let int i = 0; i < 1024; set i++) {
      set message <- message + "ABCD";
    }
    for (let int i = 0; i < 128; set i++) {
      publish(message);
    }
    await request.respond(200, "text/plain", "loud");
    self.end();
    return;
  }
end
define class ReplyCounter as pub let int count = 0; end
fnc quiet_reply(mut ReplyCounter counter, take! HttpExchange mut exchange): Future<void> {
  set counter.count <- counter.count + 1;
  val String body = counter.count == 1 ? "quiet" : "unexpected";
  return exchange.respond(200, "text/plain", body);
}
define actor Quiet as
  susp receive(ActorMail<String> mail): void {
    val request = http.claim(mail.value);
    val counter = new ReplyCounter();
    await quiet_reply(borrow! counter, take! request);
    self.end();
    return;
  }
end
pub susp fnc main(): void {
  val server = http.listen("127.0.0.1", 0, 32, 1024, 30000);
  val loud = http.handler("Loud");
  val quiet = http.handler("Quiet");
  stdio.println(server.port);
  loop {
    val request = await server.accept();
    if request.target eq "/__stop" do
      await request.respond(200, "text/plain", "stop");
      break;
    fi
    if request.target eq "/loud" do loud.dispatch(borrow! request);
    else quiet.dispatch(borrow! request);
    fi
  }
  await server.shutdown(1000);
  return;
}
"""


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("rid")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--dotnet", default=os.environ.get("DOTNET", "dotnet"))
    args = parser.parse_args()
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    builder = Path(__file__).resolve().with_name("build-native-source.py")
    with tempfile.TemporaryDirectory(prefix="atto-net-stdout-guest-") as temporary:
        root = Path(temporary).resolve()
        (root / ".atto.pkg.toml").write_text(
            '[package]\nname="@atto-test.stdout.parking"\nversion="0.1.0"\n'
            '[source]\nroots=["."]\nimport_paths=[]\n[entrypoints]\nmain="main.atto"\n')
        source = root / "main.atto"
        source.write_text(SOURCE)
        subprocess.run([sys.executable, str(builder), args.rid, str(source),
                        "--root", str(root), "--out", str(out), "--dotnet", args.dotnet], check=True)
    binary = out / "AttoGuest"
    env = dict(os.environ, DOTNET_PROCESSOR_COUNT="1")
    with tempfile.TemporaryFile(mode="w+t") as errors:
        proc = subprocess.Popen([str(binary)], stdout=subprocess.PIPE, stderr=errors, env=env, text=True)
        lines = queue.Queue()
        records = []

        def read_port():
            lines.put(proc.stdout.readline())

        threading.Thread(target=read_port, daemon=True).start()
        reader = None
        try:
            port = int(lines.get(timeout=20))

            def request(path):
                connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
                try:
                    connection.request("GET", path)
                    response = connection.getresponse()
                    return response.status, response.read()
                finally:
                    connection.close()

            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
                loud = pool.submit(request, "/loud")
                time.sleep(0.3)
                assert not loud.done(), "loud actor should park while stdout pipe is full"
                assert request("/quiet") == (200, b"quiet"), "one-carrier unrelated HTTP work blocked"
                # Only now let the physical writer make progress.
                def read_logs():
                    for line in proc.stdout:
                        records.append(line.rstrip("\n"))
                reader = threading.Thread(target=read_logs, daemon=True)
                reader.start()
                assert loud.result(timeout=15) == (200, b"loud")
            assert request("/__stop") == (200, b"stop")
            assert proc.wait(timeout=12) == 0
            reader.join(timeout=2)
            assert records == ["ABCD" * 1024] * 128, f"output records {len(records)}"
            receipt = "ATTO_NET_SOURCE_STDOUT_CARRIER_PASS records=128 bytes_per_record=4097 root_carriers=1 quiet_progress=1\n"
            (out / "run.log").write_text(receipt)
            print(receipt, end="")
        except BaseException:
            errors.seek(0)
            print(errors.read(), file=sys.stderr)
            raise
        finally:
            if proc.poll() is None:
                proc.terminate()
                try: proc.wait(timeout=5)
                except subprocess.TimeoutExpired: proc.kill(); proc.wait(timeout=5)


if __name__ == "__main__":
    main()
