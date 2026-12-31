"""Shared rules for the demo parity runners and the replay fixtures.

Checks raise CheckFailed instead of using assert, so python -O cannot remove
them. Children run in their own session, so a timeout can stop everything they
started.
"""
import math
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import tempfile
import threading
import time

BACKENDS = ("llvm", "cranelift", "net")
CARRIER_VARIABLE = "ATTO_ROOT_CARRIERS"


class CheckFailed(Exception):
    """An observed result differs from the required one."""


def require(condition, message):
    if not condition:
        raise CheckFailed(message)


def commit_id(value):
    """argparse type for a full immutable commit."""
    if re.fullmatch(r"[0-9a-f]{40}", value) is None:
        raise ValueError(value)
    return value


def percentile(values, fraction):
    """Nearest-rank percentile, the rule http-text-load.rs also uses."""
    ordered = sorted(values)
    return ordered[max(0, math.ceil(len(ordered) * fraction) - 1)]


# Process control

def _processes():
    listing = subprocess.run(["ps", "-axo", "pid=,ppid=,pgid="], capture_output=True, text=True, check=True)
    return [tuple(map(int, line.split())) for line in listing.stdout.splitlines()]


def _signal(pid, number):
    try:
        os.kill(pid, number)
        return True
    except (ProcessLookupError, PermissionError):
        return False


def kill_tree(root):
    """Kill root, its descendants and their process groups.

    Killing one process group is not enough: GNU timeout, which the Spin
    scripts use, puts itself in a group of its own. Each process is stopped
    before the next listing so that it cannot fork away. root must be a child
    of this process that has not been reaped, and must lead its own session.
    """
    stopped, groups, own_group = set(), {root}, os.getpgrp()
    while True:
        members = {root}
        listing = _processes()
        grew = True
        while grew:
            grew = False
            for pid, parent, group in listing:
                if pid not in members and pid != os.getpid() and (parent in members or group in groups):
                    members.add(pid)
                    grew = True
                if pid in members and group != own_group and group not in groups:
                    groups.add(group)
                    grew = True
        fresh = members - stopped
        if not fresh:
            break
        for pid in fresh:
            _signal(pid, signal.SIGSTOP)
        stopped |= fresh
    for pid in stopped:
        _signal(pid, signal.SIGKILL)


class Result:
    def __init__(self, returncode, stdout, stderr, seconds, timed_out, peak_rss_kib):
        self.returncode, self.stdout, self.stderr = returncode, stdout, stderr
        self.seconds, self.timed_out, self.peak_rss_kib = seconds, timed_out, peak_rss_kib


def run(command, timeout, env=None, stdout=None, stderr=None):
    """Run command to completion and return a Result.

    Output goes to files, so a process that keeps the streams open cannot
    block the runner. peak_rss_kib comes from wait4 on this one child and so
    excludes every other subprocess of the runner. On Linux the counter starts
    at the size of the forking runner; a value not above that is reported as
    None because it does not describe the child.
    """
    command = [str(value) for value in command]
    with open(stdout, "w+b") if stdout else tempfile.TemporaryFile() as out, \
            open(stderr, "w+b") if stderr else tempfile.TemporaryFile() as err:
        started = time.monotonic()
        child = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=out, stderr=err,
                                 env=env, start_new_session=True)
        ended = {}

        def reap():
            _, status, usage = os.wait4(child.pid, 0)
            ended.update(seconds=time.monotonic() - started, usage=usage,
                         code=-os.WTERMSIG(status) if os.WIFSIGNALED(status) else os.WEXITSTATUS(status))

        waiter = threading.Thread(target=reap, daemon=True)
        waiter.start()
        timed_out = False
        try:
            waiter.join(timeout)
            timed_out = waiter.is_alive()
        finally:
            if waiter.is_alive():
                kill_tree(child.pid)
                waiter.join()
            child.returncode = ended["code"]
            # Background processes the command left in its own group.
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                pass
        out.seek(0)
        err.seek(0)
        peak = ended["usage"].ru_maxrss // (1024 if sys.platform == "darwin" else 1)
        if sys.platform != "darwin":
            import resource
            if peak <= resource.getrusage(resource.RUSAGE_SELF).ru_maxrss:
                peak = None
        return Result(ended["code"], out.read(), err.read(), ended["seconds"], timed_out, peak)


def require_orderly_stop(backend, returncode):
    """The one rule for a guest that was asked to stop with SIGTERM.

    Exit 0 is orderly. The .NET process host also reports its own completed
    shutdown as exit 143. A negative code means the signal itself killed the
    process, so nothing was drained, and it never passes.
    """
    allowed = (0, 128 + signal.SIGTERM) if backend == "net" else (0,)
    require(returncode in allowed, f"guest did not stop in an orderly way: exit {returncode}")


# Carrier configuration

def launch(backend, kind, binary, carriers, grants=(), actors=256):
    """Return the command, environment and carrier record for one guest.

    Native guests never read ATTO_ROOT_CARRIERS: the CLI root takes
    --carriers N and the HTTP root takes PORT ACTORS CARRIERS. .NET guests
    read only the variable.
    """
    require(backend in BACKENDS and kind in ("cli", "http"), "unknown backend or guest kind")
    grants = [str(value) for value in grants]
    for value in grants:
        require(value.startswith("--allow-"), f"only --allow-* grants may follow the guest: {value}")
    env = dict(os.environ)
    env.pop(CARRIER_VARIABLE, None)
    count = str(carriers)
    if backend == "net":
        env[CARRIER_VARIABLE] = count
        arguments, via = [], f"{CARRIER_VARIABLE}={count}"
    elif kind == "cli":
        arguments = ["--carriers", count]
        via = " ".join(arguments)
    else:
        arguments = ["0", str(actors), count]
        via = "PORT ACTORS CARRIERS=" + " ".join(arguments)
    return [str(binary), *arguments, *grants], env, {"requested": carriers, "passed_as": via}


CARRIER_ERRORS = {
    ("net", "cli"): r"ATTO_ROOT_CARRIERS must be an integer",
    ("net", "http"): r"ATTO_ROOT_CARRIERS must be an integer",
    ("cli",): r"invalid carrier count",
    ("http",): r"actors/carriers must be positive",
}


def require_carrier_option(backend, kind, binary, grants=()):
    """Show that this executable reads the carrier setting.

    Zero is invalid for every backend. A guest that ignores the setting would
    start normally, and its results could not be labelled with a count.
    """
    command, env, _ = launch(backend, kind, binary, 0, grants)
    result = run(command, 15, env)
    expected = CARRIER_ERRORS.get((backend, kind)) or CARRIER_ERRORS[(kind,)]
    require(not result.timed_out and result.returncode != 0
            and re.search(expected, result.stderr.decode(errors="replace")),
            f"guest does not read the {backend} carrier setting: exit {result.returncode}, "
            f"stderr {result.stderr[-300:]!r}")


# Permission denial

def require_denied_listener(backend, result):
    """Accept only the runtime's own refusal of an ungranted listener.

    Returns whether the runtime named the permission. The native CLI root
    prints only "source root failed" for this error, so there the reason rests
    on the same executable succeeding when just the grant is added.
    """
    stderr = result.stderr.decode(errors="replace").strip()
    require(not result.timed_out, "guest without a listen grant kept running")
    require(result.stdout == b"", f"guest without a listen grant wrote {result.stdout[:200]!r}")
    if backend == "net":
        require(result.returncode == 2 and stderr == "Source listener was not granted",
                f"not a permission denial: exit {result.returncode}, stderr {stderr[-300:]!r}")
        return True
    require(result.returncode == 1 and re.fullmatch(r"source root failed(: TCP listen authority.*)?", stderr),
            f"not a permission denial: exit {result.returncode}, stderr {stderr[-300:]!r}")
    return ":" in stderr


def load(path, name):
    """Import a Python file by path, for example a demo's own probe."""
    import importlib.util
    spec = importlib.util.spec_from_file_location(name, Path(path))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
