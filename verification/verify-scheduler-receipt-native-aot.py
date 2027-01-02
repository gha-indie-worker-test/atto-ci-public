#!/usr/bin/env python3
"""Execute the hosted split scheduler contract in compiled Atto source."""

import argparse
from contextlib import closing
import http.client
import json
import os
from pathlib import Path
import resource
import select
import signal
import subprocess
import sys


SPLIT = {"ATTO_CONTROL_CARRIERS": "2", "ATTO_SHARED_CARRIERS": "3", "ATTO_ISOLATED_CARRIERS": "4"}
RECEIPT = "ATTO_SCHEDULER_RECEIPT"
CARRIER_ENV = {"ATTO_ROOT_CARRIERS", RECEIPT, *SPLIT}


def clean_env():
    return {key: value for key, value in os.environ.items() if key not in CARRIER_ENV}


def restricted_output():
    # Keep the guest's pipe output usable but make writes to the regular
    # receipt file fail after its exclusive open succeeded.
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    signal.signal(signal.SIGXFSZ, signal.SIG_IGN)


def no_core_dump():
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))


def verify_denials(binary, out):
    existing = out / "existing-receipt.json"
    existing.write_text("do not overwrite\n")
    symlink = out / "symlink-receipt.json"
    symlink.symlink_to(existing)
    cases = [
        ({"ATTO_CONTROL_CARRIERS": "2"}, "Split scheduling requires"),
        ({**SPLIT, "ATTO_ROOT_CARRIERS": "2"}, "Split scheduling requires"),
        ({**SPLIT, "ATTO_CONTROL_CARRIERS": "0"}, "ATTO_CONTROL_CARRIERS must be an integer"),
        ({**SPLIT, "ATTO_SHARED_CARRIERS": "-1"}, "ATTO_SHARED_CARRIERS must be an integer"),
        ({**SPLIT, "ATTO_ISOLATED_CARRIERS": "1.5"}, "ATTO_ISOLATED_CARRIERS must be an integer"),
        ({**SPLIT, "ATTO_CONTROL_CARRIERS": "257"}, "ATTO_CONTROL_CARRIERS must be an integer"),
        ({"ATTO_CONTROL_CARRIERS": "32", "ATTO_SHARED_CARRIERS": "32",
          "ATTO_ISOLATED_CARRIERS": "1"}, "Split carrier counts must total at most 64"),
        ({RECEIPT: str(out / "disabled.json")}, "requires the complete split carrier triple"),
        ({**SPLIT, RECEIPT: "relative.json"}, "must be an absolute new file path"),
        ({**SPLIT, RECEIPT: str(existing)}, str(existing)),
        ({**SPLIT, RECEIPT: str(symlink)}, str(symlink)),
    ]
    for values, diagnostic in cases:
        result = subprocess.run([str(binary)], env={**clean_env(), **values}, capture_output=True,
                                text=True, timeout=15, preexec_fn=no_core_dump)
        if result.returncode == 0 or result.stdout or diagnostic not in result.stderr:
            raise AssertionError(f"configuration admitted or wrong diagnostic: {values}: {result}")
    if existing.read_text() != "do not overwrite\n" or not symlink.is_symlink() or (out / "disabled.json").exists():
        raise AssertionError("denied receipt mutated an existing file or created an unrequested artifact")
    print(f"ATTO_NET_SPLIT_CONFIG_DENIALS_PASS cases={len(cases)}")


def request(port, method, route, expected, body=None, checkpoint=False):
    with closing(http.client.HTTPConnection("127.0.0.1", port, timeout=10)) as connection:
        connection.request(method, route, body=body)
        response = connection.getresponse()
        actual = response.read()
        if response.status != 200 or actual != expected:
            raise AssertionError(f"wrong response: {route} {response.status} {actual!r}")
        if checkpoint and response.getheader("X-Work-Verified") != "1":
            raise AssertionError(f"cooperative source checkpoint did not execute for {route}")


def verify_receipt(path, completed, *, expect_actor_timers=True):
    data = json.loads(path.read_text())
    assert data["topology"] == "split-control-shared-coarse-isolated", data
    assert data["configured"] == {"control": 2, "shared": 3, "isolated": 4}, data
    assert data["detailed_metrics_captured"] and data["completed"] is completed, data
    assert data["runtime_disposed"] and data["reactor_disposed"] and data["drained"], data
    assert data["actor_timer_reactors_disposed"], data
    assert data["reactor_failure"] is None and data["retirement_failure"] is None, data
    assert not any(data["pending"].values()), data
    ids = set()
    for domain in ("control", "shared", "isolated"):
        pool = data["pools"][domain]
        started = data["started"][domain]
        assert 0 <= data["startup_started"][domain] <= started <= data["configured"][domain], data
        assert started > 0 and len(pool["carrier_ids"]) == started, data
        assert not ids.intersection(pool["carrier_ids"]), data
        ids.update(pool["carrier_ids"])
        assert pool["running"] == pool["queued"] == 0 and pool["work_items"] > 0, pool
        assert pool["work_items"] == sum(carrier["work_items"] for carrier in pool["carriers"]), pool
        assert pool["work_items"] == pool["actor_work_items"] + pool["host_work_items"], pool
        assert pool["io_polls"] == sum(carrier["io_polls"] for carrier in pool["carriers"]), pool
        assert "actor_wake_segments" not in pool and "http_actor_wake_segments" in pool, pool
        if domain == "control":
            assert pool["io_polls"] > 0 and pool["host_work_items"] > 0, pool
            assert pool["owned_timer_reactor"] is None, pool
        else:
            assert pool["http_actor_wake_segments"] > 0 and pool["actor_work_items"] > 0, pool
            if expect_actor_timers:
                assert pool["io_polls"] > 0, pool
                assert pool["owned_timer_reactor"] == {"pending": 0, "disposed": True, "failure": None}, pool
            elif pool["owned_timer_reactor"] is not None:
                assert pool["owned_timer_reactor"] == {"pending": 0, "disposed": True, "failure": None}, pool
    untrusted = data["untrusted_pool"]
    assert untrusted["running"] == untrusted["queued"] == 0, data
    assert not ids.intersection(untrusted["carrier_ids"]), data
    return data


def execute(binary, out, *, fail=False, write_failure=False, spin=False):
    label = ("spin" if spin else "guest-failed" if fail else "guest-success") + ("-receipt-write-failed" if write_failure else "")
    receipt = out / (label + ".json")
    env = {**clean_env(), **SPLIT, RECEIPT: str(receipt)}
    process = subprocess.Popen([str(binary)], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                               text=True, preexec_fn=restricted_output if write_failure else no_core_dump)
    try:
        if not select.select([process.stdout], [], [], 20)[0]:
            raise AssertionError("source listener did not publish its port")
        port = int(process.stdout.readline())
        if spin:
            request(port, "GET", "/hello", b"hello from shared actor")
            request(port, "POST", "/echo", b"isolated echo", body=b"isolated echo")
            process.send_signal(signal.SIGTERM)
        else:
            request(port, "GET", "/shared", b"shared", checkpoint=True)
            request(port, "GET", "/isolated", b"isolated", checkpoint=True)
            request(port, "GET", "/shared-timer", b"shared timer")
            request(port, "GET", "/isolated-timer", b"isolated timer")
            request(port, "GET", "/__fail" if fail else "/__stop", b"failing" if fail else b"stopping")
        stdout, stderr = process.communicate(timeout=15)
    finally:
        if process.poll() is None:
            process.kill()
            process.wait(timeout=5)
    (out / (label + ".log")).write_text(f"status={process.returncode}\nstdout={stdout!r}\nstderr={stderr}\n")
    assert not stdout, stdout
    if fail:
        assert process.returncode != 0 and "GUEST RECEIPT FAILURE" in stderr, stderr
    else:
        assert process.returncode == 0, stderr
    if write_failure:
        assert "ATTO_SCHEDULER_RECEIPT write or final capture failed" in stderr, stderr
        assert receipt.is_file() and receipt.stat().st_size == 0, receipt
    else:
        if not fail:
            assert not stderr, stderr
        verify_receipt(receipt, not fail, expect_actor_timers=not spin)
    print(f"ATTO_NET_SPLIT_RECEIPT_PASS case={label} status={process.returncode}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("rid")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--dotnet", default=os.environ.get("DOTNET", "dotnet"))
    args = parser.parse_args()
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    repo = Path(__file__).resolve().parent
    fixture = repo / "fixtures/hosted-scheduler-receipt-v1"
    target = out / "guest"
    subprocess.run([sys.executable, str(repo / "build-native-source.py"), args.rid,
                    str(fixture / "src/main.atto"), "--root", str(fixture), "--out", str(target),
                    "--dotnet", args.dotnet], check=True)
    binary = target / "AttoGuest"
    verify_denials(binary, out)
    for fail in (False, True):
        for write_failure in (False, True):
            execute(binary, out, fail=fail, write_failure=write_failure)


if __name__ == "__main__":
    main()
