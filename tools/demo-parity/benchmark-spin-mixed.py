#!/usr/bin/env python3
"""Benchmark the actual Spin mixed actor application with identical wire inputs."""
import argparse
import concurrent.futures
import hashlib
import http.client
import json
import os
from pathlib import Path
import platform
import queue
import signal
import statistics
import subprocess
import sys
import threading
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness
from harness import percentile


def rss_kib(pid):
    result = subprocess.run(['ps', '-o', 'rss=', '-p', str(pid)], capture_output=True, text=True)
    try:
        return int(result.stdout.strip())
    except ValueError:
        return None


def benchmark(args):
    payload = 'Atto mixed HTTP — café 😀\n'.encode()
    binary = args.binary.resolve(strict=True)
    harness.require_carrier_option(args.backend, 'http', binary, args.grants)
    command, env, carriers = harness.launch(args.backend, 'http', binary, args.carriers, args.grants, args.actors)
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                               text=True, env=env, start_new_session=True)
    lines, errors = queue.Queue(), []
    def read_output():
        for line in process.stdout:
            lines.put(line.strip())
        lines.put(None)
    def read_errors():
        for line in process.stderr:
            errors.append(line)
    readers = [threading.Thread(target=read_output, daemon=True),
               threading.Thread(target=read_errors, daemon=True)]
    for reader in readers:
        reader.start()
    try:
        line = lines.get(timeout=30)
        if line is None or not line.isdecimal() or not 0 < int(line) <= 65535:
            raise RuntimeError(f'Invalid guest listener announcement {line!r}: {errors}')
        port = int(line)
        def request(conn, mode):
            started = time.perf_counter_ns()
            if mode == 'shared':
                conn.request('GET', '/hello')
                expected = b'hello from shared actor'
            else:
                conn.request('POST', '/echo', body=payload)
                expected = payload
            response = conn.getresponse()
            status, header, body = response.status, response.getheader('X-Actor-Mode'), response.read()
            if (status, header, body) != (200, mode, expected):
                raise RuntimeError(f'Incorrect guest reply: {mode} {status} {header!r} {body[:200]!r}')
            return (time.perf_counter_ns() - started) / 1e6

        def client(mode, count):
            samples = []
            conn = None
            original_socket = None
            try:
                for _ in range(count):
                    if not args.reuse or conn is None:
                        conn = http.client.HTTPConnection('127.0.0.1', port, timeout=10)
                    samples.append(request(conn, mode))
                    if args.reuse:
                        if not conn.sock:
                            raise RuntimeError('Persistent HTTP socket closed by guest')
                        if original_socket is None:
                            original_socket = conn.sock
                        elif conn.sock is not original_socket:
                            raise RuntimeError('Persistent HTTP socket replaced by guest')
                    else:
                        conn.close()
                        conn = None
            finally:
                if conn is not None:
                    conn.close()
            return samples

        totals = {}
        for mode in ('shared', 'isolated'):
            client(mode, args.warmup)
            completed = []
            quotas = [args.requests // args.concurrency + (i < args.requests % args.concurrency)
                      for i in range(args.concurrency)]
            phase_started = time.time()
            started = time.perf_counter()
            with concurrent.futures.ThreadPoolExecutor(max_workers=args.concurrency) as pool:
                for result in pool.map(lambda count: client(mode, count), quotas):
                    completed.extend(result)
            seconds = time.perf_counter() - started
            completed.sort()
            totals[mode] = {
                'requests': len(completed), 'elapsed_seconds': seconds,
                'requests_per_second': len(completed) / seconds,
                'p50_ms': statistics.median(completed),
                'p95_ms': percentile(completed, .95), 'p99_ms': percentile(completed, .99),
                'rss_kib_after_phase': rss_kib(process.pid),
                'epoch_start': phase_started, 'epoch_end': time.time(),
            }
        process.send_signal(signal.SIGTERM)
        process.wait(timeout=15)
        for reader in readers:
            reader.join(timeout=2)
        harness.require_orderly_stop(args.backend, process.returncode)
        if errors:
            raise RuntimeError(f'Guest wrote errors during the benchmark: {errors}')
        return {
            'backend': args.backend, 'compiler_commit': args.compiler_commit,
            'demo_commit': args.demo_commit, 'carriers': carriers,
            'command': command, 'binary_sha256': hashlib.sha256(binary.read_bytes()).hexdigest(),
            'platform': platform.platform(), 'host_cpu_count': os.cpu_count(),
            'requests_per_mode': args.requests, 'concurrency': args.concurrency,
            'warmup_per_mode': args.warmup,
            'connection': 'persistent HTTP/1.1 per client' if args.reuse else 'fresh HTTP/1.1 per request',
            'guest_exit': process.returncode, 'shutdown_requested': 'SIGTERM', 'results': totals,
        }
    except Exception as failure:
        status = process.poll()
        if status is not None:
            for reader in readers:
                reader.join(timeout=1)
        raise RuntimeError(f"Spin guest benchmark failed (exit={status}, stderr={errors[-20:]})") from failure
    finally:
        if process.poll() is None:
            harness.kill_tree(process.pid)
            process.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--backend', required=True, choices=harness.BACKENDS)
    parser.add_argument('--compiler-commit', required=True, type=harness.commit_id)
    parser.add_argument('--demo-commit', required=True, type=harness.commit_id)
    parser.add_argument('--carriers', type=int, default=4)
    parser.add_argument('--requests', type=int, default=200)
    parser.add_argument('--concurrency', type=int, default=8)
    parser.add_argument('--warmup', type=int, default=30)
    parser.add_argument('--reuse', action='store_true')
    parser.add_argument('--actors', type=int, default=256, help='native HTTP actor capacity')
    parser.add_argument('binary', type=Path, help='compiled guest; the runner adds its carrier arguments')
    parser.add_argument('grants', nargs=argparse.REMAINDER, help='--allow-* grants for the guest')
    args = parser.parse_args()
    if min(args.carriers, args.requests, args.concurrency, args.actors) < 1 or args.warmup < 0:
        parser.error('positive carriers, requests, concurrency and actors required')
    print(json.dumps(benchmark(args), indent=2))


if __name__ == '__main__':
    main()
