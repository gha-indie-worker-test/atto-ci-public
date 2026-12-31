#!/usr/bin/env python3
"""Run a native source guest against an independent real loopback peer."""
import argparse
from pathlib import Path
import select
import socket
import subprocess
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools/demo-parity"))
import harness
from harness import require

GRANT = "--allow-net-listen=127.0.0.1:0"
GREETING = bytes([0, 255, 13, 10])
PAYLOAD = bytes([1, 0, 255, 13, 10, 2, 128])


def exact(peer, size):
    result = bytearray()
    while len(result) < size:
        chunk = peer.recv(size - len(result))
        require(chunk, "premature EOF")
        result.extend(chunk)
    return bytes(result)


def exchange(command, env):
    guest = subprocess.Popen(command, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                             start_new_session=True)
    try:
        require(select.select([guest.stdout], [], [], 15)[0], "listener did not announce")
        port = int(guest.stdout.readline())
        with socket.create_connection(("127.0.0.1", port), timeout=5) as peer:
            require(exact(peer, len(GREETING)) == GREETING, "wrong greeting")
            peer.sendall(PAYLOAD[:2])
            time.sleep(.02)
            peer.sendall(PAYLOAD[2:])
            peer.shutdown(socket.SHUT_WR)
            require(exact(peer, len(PAYLOAD)) == PAYLOAD, "echo differs from the sent bytes")
            require(peer.recv(1) == b"", "bytes after the echo")
        stdout, stderr = guest.communicate(timeout=10)
        require((guest.returncode, stdout, stderr) == (0, b"", b""),
                f"guest failed: {(guest.returncode, stdout, stderr)}")
    finally:
        if guest.poll() is None:
            harness.kill_tree(guest.pid)
            guest.wait()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--backend", required=True, choices=harness.BACKENDS)
    p.add_argument("--carriers", required=True, type=int, choices=(1, 4))
    p.add_argument("binary", type=Path, help="compiled guest executable; this script adds its options")
    a = p.parse_args()
    binary = a.binary.resolve(strict=True)
    harness.require_carrier_option(a.backend, "cli", binary, [GRANT])
    command, env, carriers = harness.launch(a.backend, "cli", binary, a.carriers, [GRANT])
    exchange(command, env)
    named = harness.require_denied_listener(a.backend, harness.run([x for x in command if x != GRANT], 10, env))
    reason = "permission named by the runtime" if named else "runtime gave no reason; only the grant differed"
    print(f"PASS binary split, independent half progress, EOF, and denied listener ({reason}); "
          f"carriers={a.carriers} passed as {carriers['passed_as']}")


if __name__ == "__main__":
    main()
