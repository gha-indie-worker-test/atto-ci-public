"""Independent real-socket oracle for the compiled actor byte client fixture."""
import argparse
import concurrent.futures
import contextlib
import http.client
import http.server
from pathlib import Path
import selectors
import signal
import subprocess
import sys
import tempfile
import threading
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools/demo-parity"))
import harness
from harness import require

LISTEN = "--allow-net-listen=127.0.0.1:0"
CONNECT = "--allow-net-connect=127.0.0.1:18083"

PAYLOAD = bytes((0, 255, 128, 65, 10, 13, 1, 2, 3, 254))
lock = threading.Lock()
connections = 0
requests = []
active = set()
hold_next = threading.Event()
held = threading.Event()
release = threading.Event()


class Origin(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def setup(self):
        global connections
        super().setup()
        with lock:
            connections += 1
            self.identity = connections
            active.add(self.identity)

    def finish(self):
        try:
            super().finish()
        finally:
            with lock:
                active.discard(self.identity)

    def do_GET(self):
        with lock:
            requests.append((self.identity, self.path))
        if hold_next.is_set():
            hold_next.clear()
            held.set()
            release.wait(5)
        self.send_response(200)
        self.send_header("X-Repeat", "first")
        self.send_header("X-Repeat", "second")
        self.send_header("Transfer-Encoding", "chunked")
        self.end_headers()
        try:
            for part in (PAYLOAD[:2], PAYLOAD[2:7], PAYLOAD[7:]):
                self.wfile.write(f"{len(part):x}\r\n".encode() + part + b"\r\n")
            self.wfile.write(b"0\r\n\r\n")
        except (BrokenPipeError, ConnectionResetError):
            pass

    def log_message(self, *_):
        pass


def request(port):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    try:
        connection.request("GET", "/")
        reply = connection.getresponse()
        return reply.status, reply.read()
    finally:
        connection.close()


@contextlib.contextmanager
def guest(backend, command, env):
    with tempfile.TemporaryFile(mode="w+") as log:
        child = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=log, text=True, env=env,
                                 start_new_session=True)
        try:
            with selectors.DefaultSelector() as selector:
                selector.register(child.stdout, selectors.EVENT_READ)
                if not selector.select(20):
                    raise TimeoutError("compiled fixture did not publish a port")
            port = int(child.stdout.readline().strip())
            if not 1 <= port <= 65535:
                raise ValueError("invalid guest listen port")
            yield port
            # Only a run whose checks passed is judged on its shutdown, so a
            # shutdown error cannot replace the first failure.
            require(child.poll() is None, f"guest exited before shutdown: {child.returncode}")
            child.send_signal(signal.SIGTERM)
            try:
                child.wait(timeout=8)
            except subprocess.TimeoutExpired:
                raise TimeoutError("guest did not physically retire") from None
            harness.require_orderly_stop(backend, child.returncode)
        finally:
            if child.poll() is None:
                harness.kill_tree(child.pid)
                child.wait()
            child.stdout.close()
            log.seek(0)
            print(log.read(), end="", file=sys.stderr)


def await_idle():
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        with lock:
            if not active:
                return
        time.sleep(.02)
    raise ValueError("upstream socket remained active after guest retirement")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", required=True, choices=harness.BACKENDS)
    parser.add_argument("--carriers", required=True, type=int, choices=(1, 4))
    parser.add_argument("binary", type=Path, help="compiled guest executable; this script adds its options")
    args = parser.parse_args()
    binary = args.binary.resolve(strict=True)
    harness.require_carrier_option(args.backend, "http", binary, [LISTEN, CONNECT])
    command, env, carriers = harness.launch(args.backend, "http", binary, args.carriers, [LISTEN, CONNECT])
    origin = http.server.ThreadingHTTPServer(("127.0.0.1", 18083), Origin)
    thread = threading.Thread(target=origin.serve_forever, daemon=True)
    thread.start()
    try:
        with guest(args.backend, command, env) as port:
            require(request(port) == (200, PAYLOAD), "wrong status or body")
            require(request(port) == (200, PAYLOAD), "wrong status or body")
            with lock:
                require(len(requests) == 2 and requests[0][0] == requests[1][0], "sequential requests did not reuse the pooled connection")
                first_connection = requests[-1][0]

            # One physical origin connection is occupied while another
            # source actor requests checkout through the bounded pool.
            hold_next.set()
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as workers:
                first = workers.submit(request, port)
                require(held.wait(3), "first checkout never reached origin")
                second = workers.submit(request, port)
                try:
                    time.sleep(.1)
                    require(not second.done(), "second checkout settled before release")
                    with lock:
                        require(len(requests) == 3 and len(active) == 1, "pool opened a second connection")
                finally:
                    release.set()
                require(first.result(timeout=6) == (200, PAYLOAD), "first checkout: wrong status or body")
                require(second.result(timeout=6) == (200, PAYLOAD), "second checkout: wrong status or body")
            with lock:
                require(len(requests) == 4 and all(x[0] == first_connection for x in requests), "waiting checkout did not reuse the connection")

            time.sleep(2.2)
            require(request(port) == (200, PAYLOAD), "wrong status or body")
            with lock:
                require(requests[-1][0] != first_connection, "idle connection did not expire")
            print(f"HTTP_BYTE_POOL_SOURCE_PASS carriers={args.carriers} passed as {carriers['passed_as']}")
        await_idle()
        with lock:
            previous = connections, len(requests)
        with guest(args.backend, [arg for arg in command if arg != CONNECT], env) as port:
            require(request(port)[0] == 502, "request without a connect grant was not refused")
        with lock:
            require((connections, len(requests)) == previous, "guest reached the origin without a connect grant")
        await_idle()
        print("HTTP_BYTE_POOL_PERMISSION_PRECONNECT_PASS")
    finally:
        release.set()
        origin.shutdown()
        origin.server_close()


if __name__ == "__main__":
    main()
