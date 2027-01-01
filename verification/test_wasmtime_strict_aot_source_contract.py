#!/usr/bin/env python3
"""Offline structural gates for the .NET Native AOT + Wasmtime prototype.

These tests inspect checked-out source only. They do NOT certify compilation,
a functioning native binary, execution of untrusted guests or a security
sandbox. Run a real published Native AOT binary as a separate release gate.
"""
from __future__ import annotations

import json
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUNNER = "verification/Ores.Net.WasmtimeAotRunner"
BUILDER = "verification/Ores.Net.WasmtimeAotBuilder"
PROBE = "verification/Ores.Net.WasmtimeProbe"
PROFILE = "fuel-stack262144-mem64off-reftypesoff-multimemoryoff-threadsoff"
VERSION = "50.0.1"  # known affected version: synthetic-only; release must not promote it


def read(path: str) -> str:
    return (ROOT / path).read_text(encoding="utf-8")


def project(path: str) -> ET.Element:
    return ET.fromstring(read(path))


class StrictFullAotSourceContract(unittest.TestCase):
    def test_all_experimental_binaries_require_native_aot(self) -> None:
        for name in (RUNNER, BUILDER, PROBE):
            with self.subTest(name=name):
                # Keep exact file names explicit; accidentally testing a
                # different project should not pass.
                filename = {
                    RUNNER: "Ores.Net.WasmtimeAotRunner.csproj",
                    BUILDER: "Ores.Net.WasmtimeAotBuilder.csproj",
                    PROBE: "Ores.Net.WasmtimeProbe.csproj",
                }[name]
                root = project(f"{name}/{filename}")
                for key in ("PublishAot", "SelfContained", "IsAotCompatible"):
                    self.assertEqual(root.findtext(f"./PropertyGroup/{key}"), "true")
                ref = root.find("./ItemGroup/PackageReference[@Include='Wasmtime']")
                self.assertIsNotNone(ref)
                self.assertEqual(ref.attrib["Version"], VERSION)
                self.assertIn('StrictNativeAot.targets', read(f"{name}/{filename}"))

    def test_precompiled_runtime_does_not_compile_guest(self) -> None:
        for source in (read(f"{RUNNER}/Program.cs"),
                       read(f"{RUNNER}/TrustedAotArtifact.cs")):
            for forbidden in ("Module.FromText(", "Module.FromBytes(",
                              "Module.FromFile(", "Module.FromStream(",
                              "Module.FromTextFile(", "Module.FromTextStream(",
                              "Module.ConvertText(", "Module.Validate("):
                self.assertNotIn(forbidden, source)
            self.assertNotIn("Module.DeserializeFile(", source)
            self.assertNotIn(".Serialize(", source)

    def test_compilation_is_in_trusted_builder_only(self) -> None:
        builder = read(f"{BUILDER}/Program.cs")
        self.assertIn("Module.FromText(engine", builder)
        self.assertIn("module.Serialize()", builder)
        runtime = read(f"{RUNNER}/Program.cs")
        self.assertIn('Module.Deserialize(engine, "signed-synthetic-ci-guest", artifact)', runtime)
        self.assertLess(runtime.index("TrustedAotArtifact.Verify("),
                        runtime.index("Module.Deserialize("))

    def test_builder_never_overwrites_existing_artifacts(self) -> None:
        source = read(f"{BUILDER}/Program.cs")
        self.assertIn("Directory.EnumerateFileSystemEntries(dir).Any()", source)
        self.assertIn("FileAttributes.ReparsePoint", source)
        self.assertIn("FileMode.CreateNew", source)
        self.assertNotIn("File.WriteAllBytes(", source)

    def test_engine_profile_signed_and_agreed(self) -> None:
        builder = read(f"{BUILDER}/Program.cs")
        runner = read(f"{RUNNER}/Program.cs")
        verifier = read(f"{RUNNER}/TrustedAotArtifact.cs")
        self.assertIn(PROFILE, builder)
        self.assertIn(PROFILE, verifier)
        for source in (builder, runner, read(f"{PROBE}/Program.cs")):
            for line in (".WithFuelConsumption(true)",
                         ".WithMemory64(false)",
                         ".WithReferenceTypes(false)",
                         ".WithMultiMemory(false)",
                         ".WithWasmThreads(false)"):
                self.assertIn(line, source)

    def test_native_artifact_reader_is_stream_bounded(self) -> None:
        gate = read(f"{RUNNER}/TrustedAotArtifact.cs")
        runner = read(f"{RUNNER}/Program.cs")
        # A previous FileInfo + ReadAllBytes implementation allowed an
        # oversized allocation if the file grew between the two calls.
        self.assertIn("using var stream = new FileStream(", gate)
        self.assertIn("FileShare.Read", gate)
        self.assertIn("int remaining = maxLength - checked((int)output.Length)", gate)
        self.assertIn("remaining + 1", gate)
        self.assertIn("long observedLength = stream.Length", gate)
        self.assertIn("capacity: (int)observedLength", gate)
        self.assertEqual(gate.count("stream.Length;"), 1)
        self.assertIn("stream.Read(buffer.AsSpan(0, toRead))", gate)
        self.assertIn("output.ToArray()", gate)
        self.assertNotIn("File.ReadAllBytes(", gate)
        for scenario in (
            "bounded file reader changed valid bytes",
            "oversized file before native artifact deserialization",
            "empty file before native artifact deserialization",
            "malformed PEM public key before native-code admission",
            "signed schema_version with invalid JSON type",
            "signed artifact_size with invalid JSON type",
        ):
            self.assertIn(scenario, runner)

    def test_signed_json_parser_is_strict_and_bounded(self) -> None:
        gate = read(f"{RUNNER}/TrustedAotArtifact.cs")
        self.assertIn("JsonDocumentOptions", gate)
        self.assertIn("MaxDepth = 8", gate)
        self.assertIn("AllowTrailingCommas = false", gate)
        self.assertIn("JsonCommentHandling.Disallow", gate)
        self.assertIn("Malformed signed AOT policy metadata", gate)
        self.assertIn("Invalid trusted AOT signer key", gate)

    def test_known_vulnerable_engine_is_synthetic_opt_in_only(self) -> None:
        for name in (RUNNER, BUILDER):
            source = read(f"{name}/Program.cs")
            self.assertIn('GetEnvironmentVariable("ORES_WASMTIME_SYNTHETIC_CI_ONLY") != "1"', source)
            self.assertIn("WASMTIME_SYNTHETIC_PROBE_NOT_AUTHORIZED", source)
            self.assertIn("return 78;", source)
        workflow = read(".github/workflows/wasmtime-strict-aot.yml")
        self.assertIn("Reject synthetic executables without explicit CI opt-in", workflow)
        self.assertEqual(workflow.count("ORES_WASMTIME_SYNTHETIC_CI_ONLY: '1'"), 2)
        self.assertIn("test \"$builder_status\" -eq 78", workflow)
        self.assertIn("test \"$runner_status\" -eq 78", workflow)

    def test_aot_signature_verified_before_native_code_load(self) -> None:
        runner = read(f"{RUNNER}/Program.cs")
        gate = read(f"{RUNNER}/TrustedAotArtifact.cs")
        self.assertIn("RSA.Create(3072)", runner)  # wrong-signer negative test
        self.assertLess(gate.index("verifier.VerifyData("),
                        gate.index("JsonDocument.Parse("))
        self.assertIn("RSASignaturePadding.Pss", gate)
        self.assertIn("FixedTimeEquals(approvedDigest, actualDigest)", gate)
        self.assertIn("!seen.Add(property.Name)", gate)
        self.assertIn('guest_kind").GetString() != "synthetic-ci-only"', gate)
        self.assertIn("MaxArtifactBytes = 16 * 1024 * 1024", gate)
        self.assertIn("Module.Deserialize(", runner)

    def test_bounded_artifact_and_two_store_memory_witness(self) -> None:
        verifier = read(f"{RUNNER}/TrustedAotArtifact.cs")
        runner = read(f"{RUNNER}/Program.cs")
        builder = read(f"{BUILDER}/Program.cs")
        self.assertNotIn("File.ReadAllBytes(", verifier)
        self.assertIn("maxLength + 1", verifier)
        self.assertIn("output.Length != observedLength", verifier)
        self.assertIn("oversized signed-artifact input", runner)
        self.assertIn("empty signed-artifact input", runner)
        self.assertIn("invalid artifact read limit rejected", runner)
        for name in ('write_byte', 'read_byte'):
            self.assertIn(f'(export "{name}")', builder)
            self.assertIn(f'("{name}")', runner)
        self.assertIn("neighbor linear memory remains independent", runner)

    def test_source_local_exact_sha_runner_is_manual_and_fail_closed(self) -> None:
        script = read("verification/wasmtime-c-api/run_source_local_strict_aot.sh")
        for marker in (
            "expected_head=$1",
            "git rev-parse HEAD",
            "git rev-parse 'HEAD^{tree}'",
            "git status --porcelain --untracked-files=all",
            "SOURCE_LOCAL_EXACT_HEAD=",
            "SOURCE_LOCAL_EXACT_TREE=",
            "python3 verification/test_wasmtime_strict_aot_source_contract.py",
            "bash verification/wasmtime-c-api/test_preflight.sh",
            "NET_WASMTIME_TRUSTED_AOT_BUILDER_PASS",
            "NET_WASMTIME_STRICT_AOT_RUNTIME_PASS",
            "NET_WASMTIME_STRICT_AOT_E2E_PASS",
            "env -u ORES_WASMTIME_SYNTHETIC_CI_ONLY",
        ):
            self.assertIn(marker, script)
        for forbidden in ("GITHUB_TOKEN", "actions/checkout", "curl ",
                          "git clone", "ssh-agent", "workflow_dispatch"):
            self.assertNotIn(forbidden, script)

    def test_native_binary_inspection_rejects_failed_ldd(self) -> None:
        # ldd | grep under a single leading ! can pass when ldd itself
        # exits nonzero. Require a standalone (or pipefail-protected)
        # successful ldd before checking that CLR libraries are absent.
        local = read("verification/wasmtime-c-api/run_source_local_strict_aot.sh")
        workflow = read(".github/workflows/wasmtime-strict-aot.yml")
        self.assertIn("ldd \"$executable\" > \"$work/dependencies.txt\"", local)
        self.assertIn("not found", local)
        self.assertNotIn("! ldd ", local)
        self.assertIn("git clean -ndx", local)
        self.assertIn("tracked_status=$(git status --porcelain --untracked-files=all)", local)
        self.assertIn("ignored_status=$(git clean -ndx)", local)
        self.assertIn('ldd "$RUNNER_TEMP/aot-builder/oresnet-wasmtime-aot-builder" | tee', workflow)
        self.assertIn('ldd "$RUNNER_TEMP/aot-runner/oresnet-wasmtime-aot-runner" | tee', workflow)
        self.assertIn("not found", workflow)
        self.assertNotIn("! ldd ", workflow)

    def test_adversarial_negative_cases_stay_wired(self) -> None:
        runner = read(f"{RUNNER}/Program.cs")
        for case in ("swappedArtifact", "changedManifest", "badSignature",
                     "wrongIssuer", "duplicated signed JSON key",
                     "invalid compiler source identity", "memory out-of-bounds",
                     "fuel exhaustion", "neighbor survived",
                     "synthetic test signer cannot authorize production guest",
                     "signed artifact from unapproved Wasmtime native engine"):
            self.assertIn(case, runner)

    def test_untrusted_runtime_admission_remains_denied(self) -> None:
        source = read("runtime/Ores.Net.Runtime/OresVmHost.cs")
        marker = "if (isolation == IsolationMode.WasmtimeSandbox)"
        self.assertIn(marker, source)
        self.assertIn("throw new InvalidOperationException", source[
            source.index(marker):source.index(marker)+200])
        self.assertIn("if (isolation != IsolationMode.TrustedInProcess)", source)
        self.assertIn("WasmtimeSandbox", read(
            "verification/Ores.Net.Tests/WasmtimeTenantAdmissionTests.cs"))

    def test_windows_cet_block_is_not_disabled(self) -> None:
        for name in (RUNNER, PROBE):
            source = read(f"{name}/Program.cs")
            self.assertIn("OperatingSystem.IsWindows()", source)
            self.assertIn("return 78", source)
            self.assertNotIn("/CETCOMPAT:NO", source)
            self.assertNotIn("SetProcessMitigationPolicy", source)

    def test_private_transfer_stays_deny_by_default(self) -> None:
        policy = json.loads(read("contracts/private-ci-security.v1.json"))
        transfer = policy["source_transfer"]
        for key in ("default_deny", "private_destination_only",
                    "require_destination_approval_on_protected_source_main",
                    "require_independent_security_code_owner_review",
                    "require_exact_source_commit_and_complete_git_tree",
                    "require_destination_blob_tree_commit_ref_attestation",
                    "never_infer_approval_from_actions_minutes"):
            self.assertIs(transfer[key], True)

    def test_patched_compiler_free_c_abi_candidate_is_pinned(self) -> None:
        build = read("verification/wasmtime-c-api/build_compiler_free_50_0_2.sh")
        self.assertIn(
            "f9a93b049a23bef9a33cfa3888f32af33a178749", build)
        self.assertIn("readonly RELEASE_TAG=v50.0.2", build)
        self.assertIn("refs/tags/", build)
        self.assertIn("git -C \"$source_dir\" status --porcelain", build)
        for token in (
            "cargo build -p wasmtime-c-api --release --no-default-features",
            "--features disable-logging --locked",
            "wasmtime-(cranelift|winch)",
            "sha256sum",
            "build-receipt.txt",
            "git_tree=",
            "WASMTIME_50_0_2_COMPILER_FREE_C_API_BUILD_CANDIDATE_PASS",
            "wasmtime_module_deserialize",
            "wasmtime_store_new",
            "wasmtime_instance_new",
            "wasmtime_context_set_fuel",
            "c-api-exports.txt",
        ):
            self.assertIn(token, build)
        self.assertNotIn("GITHUB_TOKEN", build)
        self.assertNotIn("git clone", build)

    def test_compiler_free_build_never_reuses_checkout_target_artifacts(self) -> None:
        build = read("verification/wasmtime-c-api/build_compiler_free_50_0_2.sh")
        self.assertIn('readonly trusted_target_dir="$output_dir/cargo-target"', build)
        self.assertIn('export CARGO_TARGET_DIR="$trusted_target_dir"', build)
        self.assertIn('export CARGO_INCREMENTAL=0', build)
        self.assertIn('readonly lib="$trusted_target_dir/release/libwasmtime.so"', build)
        self.assertIn('echo "cargo_target_dir=$trusted_target_dir"', build)
        self.assertNotIn('readonly lib="$source_dir/target/', build)
        self.assertLess(
            build.index("readonly trusted_target_dir="),
            build.index("cargo build -p wasmtime-c-api --release"),
        )

    def test_compiler_free_c_abi_excludes_source_compiler(self) -> None:
        script = read("verification/wasmtime-c-api/build_compiler_free_50_0_2.sh")
        fixture = read("verification/wasmtime-c-api/probe_store_abi.c")
        self.assertIn("grep -Fxq wasmtime_module_new", script)
        self.assertIn("raw-Wasm compiler entrypoint unexpectedly exported", script)
        for symbol in ("wasmtime_module_deserialize", "wasmtime_store_new",
                       "wasmtime_instance_new", "wasmtime_context_set_fuel"):
            self.assertIn(symbol, script)
        self.assertIn("cc -std=c11 -Wall -Wextra -Werror", script)
        self.assertIn("probe_store_abi.c", script)
        self.assertIn("WASMTIME_COMPILER_FREE_C_ABI_STORE_PASS", script)
        self.assertIn("WASMTIME_COMPILER_FREE_C_ABI_STORE_PASS", fixture)
        self.assertIn("wasmtime_store_new(", fixture)
        self.assertIn("wasmtime_store_delete(", fixture)
        self.assertIn("wasm_engine_delete(", fixture)
        self.assertNotIn("wasmtime_module_new(", fixture)
        self.assertNotIn("wasmtime_module_deserialize(", fixture)

    def test_upstream_preflight_is_noncompiling_and_deny_by_default(self) -> None:
        preflight = read("verification/wasmtime-c-api/test_preflight.sh")
        self.assertIn("bash -n \"$builder\"", preflight)
        for phrase in (
            "expect_exit 64 bash \"$builder\"",
            "expect_exit 65 bash \"$builder\"",
            "CARGO_SENTINEL",
            "WASMTIME_COMPILER_FREE_PREFLIGHT_PASS",
            "git -C \"$work/foreign-checkout\" tag v50.0.2",
        ):
            self.assertIn(phrase, preflight)
        self.assertNotIn("cargo build", preflight)

    def test_workflows_pin_same_repo_and_exact_sha(self) -> None:
        for workflow in ("wasmtime-strict-aot.yml", "wasmtime-nativeaot-probe.yml"):
            with self.subTest(workflow=workflow):
                source = read(".github/workflows/" + workflow)
                self.assertIn("1448702222", source)
                self.assertIn("test \"$PR_HEAD_REPO_ID\" = '1448702222'", source)
                self.assertIn("persist-credentials: false", source)
                self.assertIn("git rev-parse HEAD", source)
                self.assertIn("11bd71901bbe5b1630ceea73d27597364c9af683", source)
                self.assertIn("67a3573c9a986a3f9c594539f4ab511d57bb3ce9", source)
                self.assertIn("bash verification/wasmtime-c-api/test_preflight.sh", source)

    def test_strict_workflow_requires_executed_receipts(self) -> None:
        source = read(".github/workflows/wasmtime-strict-aot.yml")
        for token in ("NET_WASMTIME_TRUSTED_AOT_BUILDER_PASS",
                      "NET_WASMTIME_STRICT_AOT_RUNTIME_PASS",
                      "-p:PublishAot=true", "ELF 64-bit"):
            self.assertIn(token, source)


if __name__ == "__main__":
    unittest.main(verbosity=2)
