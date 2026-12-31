#!/usr/bin/env python3
"""Measure actual compiled Pingora requests, latency and socket reuse."""
import argparse
import concurrent.futures
import hashlib
import http.client
import http.server
import json
from pathlib import Path
import statistics
import subprocess
import sys
import tempfile
import threading
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness
from harness import percentile


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--backend", required=True, choices=harness.BACKENDS)
    p.add_argument("--compiler-commit", required=True, type=harness.commit_id)
    p.add_argument("--runtime-commit", type=harness.commit_id)
    p.add_argument("--demo-root", type=Path, required=True)
    p.add_argument("--demo-commit", required=True, type=harness.commit_id)
    p.add_argument("--carriers", type=int, choices=(1, 4), required=True)
    p.add_argument("--clients", type=int, default=8)
    p.add_argument("--requests-per-client", type=int, default=128)
    p.add_argument("--mode", choices=("persistent", "fresh"), default="persistent")
    p.add_argument("binary", type=Path)
    args = p.parse_args()
    if not 1 <= args.clients <= 16 or not 1 <= args.requests_per_client <= 4096:
        p.error("bounded clients and request count required")
    root = args.demo_root.resolve()
    head = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
    if head != args.demo_commit:
        p.error("demo checkout differs from recorded commit")
    for relative in ("tests/wire.py", "guest/v0/main.atto"):
        committed = subprocess.check_output(["git", "-C", str(root), "show", f"HEAD:{relative}"])
        if (root / relative).read_bytes() != committed:
            p.error(f"source differs from recorded revision: {relative}")
    wire = harness.load(root / "tests/wire.py", "proxy_wire_fixture")
    binary = args.binary.resolve(strict=True)
    grants = ["--allow-net-listen=127.0.0.1:18080", "--allow-net-connect=127.0.0.1:18081"]
    harness.require_carrier_option(args.backend, "http", binary, grants)
    command, env, carriers = harness.launch(args.backend, "http", binary, args.carriers, grants)

    origin = http.server.ThreadingHTTPServer(("127.0.0.1", 18081), wire.Origin)
    origin_thread = threading.Thread(target=origin.serve_forever, daemon=True)
    origin_thread.start()
    peak_rss = 0
    sampling_done = threading.Event()
    start = None
    origin_start = None
    def start_measurement():
        nonlocal start, origin_start
        with wire.lock:
            origin_start = len(wire.hits)
        start = time.perf_counter_ns()
    barrier = threading.Barrier(args.clients + 1, action=start_measurement)

    def measure_client():
        persistent = http.client.HTTPConnection("127.0.0.1", 18080, timeout=20) if args.mode == "persistent" else None
        elapsed = []
        original_socket = None
        def send():
            nonlocal original_socket
            conn = persistent or http.client.HTTPConnection("127.0.0.1", 18080, timeout=20)
            try:
                before = time.perf_counter_ns()
                conn.request("GET", "/blob")
                result = conn.getresponse()
                payload = result.read()
                after = time.perf_counter_ns()
                if (result.status != 200 or payload != wire.PAYLOAD or
                        result.getheader("Content-Type") != "application/octet-stream" or
                        result.getheader("Cache-Control") != "no-store" or
                        result.getheader("X-Content-Type-Options") != "nosniff"):
                    raise ValueError(f"unexpected actual proxy response {result.status}, bytes={len(payload)}")
                if persistent is not None:
                    # http.client reconnects silently after the peer closes.
                    if original_socket is None:
                        original_socket = conn.sock
                    if conn.sock is None or conn.sock is not original_socket:
                        raise ValueError("proxy closed or replaced the persistent connection")
                return after - before
            finally:
                if persistent is None:
                    conn.close()
        try:
            for _ in range(4):
                send()
            barrier.wait(timeout=60)
            for _ in range(args.requests_per_client):
                elapsed.append(send())
            return elapsed
        except BaseException:
            barrier.abort()
            raise
        finally:
            if persistent is not None:
                persistent.close()

    def sample(pid):
        nonlocal peak_rss
        while not sampling_done.is_set():
            sample_result = subprocess.run(["ps", "-o", "rss=", "-p", str(pid)],
                                           capture_output=True, text=True)
            if sample_result.returncode == 0 and sample_result.stdout.strip():
                peak_rss = max(peak_rss, int(sample_result.stdout.strip()))
            sampling_done.wait(.1)

    guest = None
    with tempfile.TemporaryFile(mode="w+") as log:
        try:
            starting = time.perf_counter_ns()
            guest = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT, env=env)
            wire.readiness(guest)
            startup = (time.perf_counter_ns() - starting) / 1e9
            poller = threading.Thread(target=sample, args=(guest.pid,), daemon=True)
            poller.start()
            with concurrent.futures.ThreadPoolExecutor(max_workers=args.clients) as pool:
                futures = [pool.submit(measure_client) for _ in range(args.clients)]
                try:
                    barrier.wait(timeout=60)
                except threading.BrokenBarrierError:
                    # A failed client broke the barrier; report its error.
                    errors = [future.exception(timeout=60) for future in futures]
                    raise next((e for e in errors if e and not isinstance(e, threading.BrokenBarrierError)),
                               errors[0]) from None
                latencies = [value for future in futures for value in future.result()]
            finish = time.perf_counter_ns()
            sampling_done.set()
            poller.join()
            with wire.lock:
                hits = wire.hits[origin_start:]
                physical = len({item[2] for item in hits})
            if len(hits) != len(latencies) or any(item[0] != "/blob" or item[1] is not None for item in hits):
                raise ValueError("origin and successful proxy request counts differ")
            drain_start = time.perf_counter_ns()
            wire.stop_guest(guest)
            if not wire.wait_origin_retired():
                raise ValueError("upstream connections did not physically retire")
            drain = (time.perf_counter_ns() - drain_start) / 1e9
        except BaseException:
            log.seek(0)
            print(log.read(), file=sys.stderr)
            raise
        finally:
            sampling_done.set()
            if guest is not None and guest.poll() is None:
                wire.stop_guest(guest)
            origin.shutdown()
            origin.server_close()

    seconds = (finish - start) / 1e9
    print(json.dumps({"backend": args.backend, "compiler_commit": args.compiler_commit,
        "runtime_commit": args.runtime_commit, "demo_commit": head, "binary_sha256": digest(binary),
        "command": command, "carriers": carriers, "clients": args.clients,
        "mode": args.mode, "requests": len(latencies), "body_bytes": len(wire.PAYLOAD),
        "elapsed_seconds": seconds, "requests_per_second": len(latencies) / seconds,
        "body_mib_per_second": len(latencies) * len(wire.PAYLOAD) / seconds / 1048576,
        "latency_p50_ms": statistics.median(latencies) / 1e6,
        "latency_p95_ms": percentile(latencies, .95) / 1e6,
        "latency_p99_ms": percentile(latencies, .99) / 1e6,
        "origin_requests": len(hits), "distinct_origin_connections": physical,
        "startup_seconds": startup, "drain_seconds": drain,
        "sampled_peak_rss_kib": peak_rss, "exact_body_verified": True}, indent=2))


if __name__ == "__main__":
    main()
