#!/usr/bin/env bash
# Closed root TaskFuture/Future NativeAOT guest gate.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${EXPECTED_HEAD:?pin exact source head}"
[[ "$EXPECTED_HEAD" =~ ^[a-f0-9]{40}$ && "$(git rev-parse HEAD)" == "$EXPECTED_HEAD" ]]
[[ -z "$(git status --porcelain --untracked-files=no)" ]]
[[ "$(uname -s)" == Linux && "$(uname -m)" == x86_64 ]]
root="$(pwd -P)"
fixture_dir="$root/tests/fixtures/portable-task-v2-pilot"
[[ ! -L "$fixture_dir/taskfuture-int.atto" && "$(git hash-object --no-filters "$fixture_dir/taskfuture-int.atto")" == "32aa66ebc3ee9418d1da088393bb66762a67a881" ]]
[[ ! -L "$fixture_dir/future-int.atto" && "$(git hash-object --no-filters "$fixture_dir/future-int.atto")" == "63d69d589614250aa191510fee2990e7f3499aef" ]]
[[ ! -L "$fixture_dir/taskfuture-string.atto" && "$(git hash-object --no-filters "$fixture_dir/taskfuture-string.atto")" == "29eea1fc75ae3bd79a7156a06efa3318a94a4c63" ]]
[[ ! -L "$fixture_dir/reject-double-await.atto" && "$(git hash-object --no-filters "$fixture_dir/reject-double-await.atto")" == "bb866b2baf700a85e1c105b623c485aaa4189bbe" ]]
[[ ! -L "$fixture_dir/reject-const-taskfuture.atto" && "$(git hash-object --no-filters "$fixture_dir/reject-const-taskfuture.atto")" == "34eb2855945e9196f522fdb7e34ad609cd971d43" ]]
[[ ! -L "$fixture_dir/taskfuture-cooperate-int.atto" && "$(git hash-object --no-filters "$fixture_dir/taskfuture-cooperate-int.atto")" == "1eb520cb2648b631b08a346ddfb043667bd8dfad" ]]
timed_source="$root/examples/task-i64-timer.atto"
[[ ! -L "$timed_source" && "$(git hash-object --no-filters "$timed_source")" == "73c22de47fadbb93cead32d9d36f5d2ba19b6953" ]]
channel_source="$root/examples/task-i64-channel.atto"
[[ ! -L "$channel_source" && "$(git hash-object --no-filters "$channel_source")" == "5b41e19833748fb880fc1efa38c1d15988ed9618" ]]
rendezvous_source="$root/examples/task-i64-rendezvous.atto"
[[ ! -L "$rendezvous_source" && "$(git hash-object --no-filters "$rendezvous_source")" == "0364f80b630f17d9ca5759c1454429db366fb824" ]]
channel_futures_source="$root/examples/task-i64-channel-futures.atto"
[[ ! -L "$channel_futures_source" && "$(git hash-object --no-filters "$channel_futures_source")" == "5dbe349f3a4636d372bec6885935a27b607250d5" ]]
select_source="$root/examples/task-i64-select.atto"
[[ ! -L "$select_source" && "$(git hash-object --no-filters "$select_source")" == "c60aa90aafc748650993d303550fff606c3cd7df" ]]
critical_source="$root/examples/task-i64-critical.atto"
[[ ! -L "$critical_source" && "$(git hash-object --no-filters "$critical_source")" == "b343c1f0697316c5b70d0cdfd73f5c2bd6284150" ]]
iterator_source="$root/examples/async-iterator-i64.atto"
[[ ! -L "$iterator_source" && "$(git hash-object --no-filters "$iterator_source")" == "64bd9e0c76a2ac279fe4554a8a68809f22bbb7fa" ]]
exhaustion_source="$root/examples/async-iterator-i64-exhaustion.atto"
[[ ! -L "$exhaustion_source" && "$(git hash-object --no-filters "$exhaustion_source")" == "62b750d2c76f67ae9ec11ac6b98cf1def57d8aa7" ]]
udp_source="$root/examples/task-i64-udp.atto"
[[ ! -L "$udp_source" && "$(git hash-object --no-filters "$udp_source")" == "e1626fee5db585f4627ab9be21dd956b5fd5b67c" ]]
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
# Require successful process termination, not merely expected stdout before a failure.
run_guest() {
  local app="$1" out="$2" handoffs="${3:-0}" timers="${4:-0}" status=0
  timeout 15s "$app" >"$out/guest.out" 2>"$out/guest.err" || status=$?
  [[ "$status" == 0 ]] || return 1
  # This closed Linux host emits exactly one value and one lifecycle line.
  # Reject duplicate/contradictory receipts and extra or incomplete output.
  printf '42\n' | cmp -s - "$out/guest.out" || return 1
  {
    printf '%s\n' 'TASK_I64_RECEIPT; producers=1; observer_distinct=True; producer_body_retired=True'
    if [[ "$handoffs" != 0 || "$timers" != 0 ]]; then printf 'TASK_I64_COOPERATE_HANDOFFS=%s\n' "$handoffs"; fi
    if [[ "$timers" != 0 ]]; then printf 'TASK_I64_TIMER_HANDOFFS=%s\n' "$timers"; fi
  } | cmp -s - "$out/guest.err" || return 1
  cat "$out/guest.err"
}
# Synthetic gate regression only; never counts as a compiled guest.
mkdir "$work/gate-control"
cat >"$work/gate-control/bad" <<'CONTROL'
#!/usr/bin/env bash
printf '42\n'
printf '%s\n' 'TASK_I64_RECEIPT; producers=1; observer_distinct=True; producer_body_retired=True' >&2
exit 7
CONTROL
chmod +x "$work/gate-control/bad"
if run_guest "$work/gate-control/bad" "$work/gate-control"; then
  echo "guest gate accepted nonzero exit" >&2
  exit 1
fi
sed 's/exit 7/exit 0/' "$work/gate-control/bad" >"$work/gate-control/good"
chmod +x "$work/gate-control/good"
run_guest "$work/gate-control/good" "$work/gate-control" >/dev/null
sed 's/observer_distinct=True/observer_distinct=False/' "$work/gate-control/good" >"$work/gate-control/bad-receipt"
chmod +x "$work/gate-control/bad-receipt"
if run_guest "$work/gate-control/bad-receipt" "$work/gate-control"; then
  echo "guest gate accepted incorrect physical receipt" >&2
  exit 1
fi
# Each control preserves exit zero and mutates just the output contract.
for name in duplicate contradictory extra-stdout missing-lf extra-stderr; do
  control="$work/gate-control/$name"
  cat >"$control" <<'CONTROL'
#!/usr/bin/env bash
printf '42\n'
printf '%s\n' 'TASK_I64_RECEIPT; producers=1; observer_distinct=True; producer_body_retired=True' >&2
CONTROL
  case "$name" in
    duplicate) printf '%s\n' "printf '%s\\n' 'TASK_I64_RECEIPT; producers=1; observer_distinct=True; producer_body_retired=True' >&2" >>"$control";;
    contradictory) printf '%s\n' "printf '%s\\n' 'TASK_I64_RECEIPT; producers=1; observer_distinct=True; producer_body_retired=False' >&2" >>"$control";;
    extra-stdout) printf '%s\n' "printf '\\n'" >>"$control";;
    missing-lf) sed -i "s/printf '42\\\\n'/printf '42'/" "$control";;
    extra-stderr) printf '%s\n' "printf 'warning\\n' >&2" >>"$control";;
  esac
  chmod +x "$control"
  if run_guest "$control" "$work/gate-control"; then
    echo "guest gate accepted $name output" >&2
    exit 1
  fi
done
echo CLOSED_TASK_NATIVEAOT_GATE_CONTROL_PASS
project=compiler/Ores.Net.Compiler/Ores.Net.Compiler.csproj
host=host/Ores.Net.TaskI64NativeHost/Ores.Net.TaskI64NativeHost.csproj
dotnet publish "$project" -c Release -r linux-x64 --self-contained true -p:PublishAot=true -o "$work/compiler" -warnaserror
compiler="$work/compiler/oresnet"
bash verification/assert-linux-native-release.sh "$compiler"
compiler_sha="$(sha256sum "$compiler" | cut -d' ' -f1)"
for name in taskfuture-int future-int taskfuture-cooperate-int task-i64-timer task-i64-channel task-i64-rendezvous task-i64-channel-futures task-i64-select async-iterator-i64 async-iterator-i64-exhaustion task-i64-udp task-i64-critical; do
  out="$work/$name"; mkdir "$out"
  source="$fixture_dir/$name.atto"
  action=task-i64
  case "$name" in
    task-i64-timer) source="$timed_source";;
    task-i64-channel) source="$channel_source"; action=channel-task-i64;;
    task-i64-rendezvous) source="$rendezvous_source"; action=channel-task-i64;;
    task-i64-channel-futures) source="$channel_futures_source"; action=channel-task-i64;;
    task-i64-select) source="$select_source"; action=channel-task-i64;;
    async-iterator-i64) source="$iterator_source"; action=async-iterator-i64;;
    async-iterator-i64-exhaustion) source="$exhaustion_source"; action=async-iterator-i64;;
    task-i64-udp) source="$udp_source"; action=udp-task-i64;;
    task-i64-critical) source="$critical_source"; action=critical-task-i64;;
  esac
  fixture_sha="$(sha256sum "$source" | cut -d' ' -f1)"
  "$compiler" "check-$action" "$source"
  "$compiler" "compile-$action" "$source" --out "$out/OresGenerated.dll"
  [[ -s "$out/OresGenerated.dll" && ! -L "$out/OresGenerated.dll" ]]
  scheduled=false; timed=false; channel=false; iterator=false; udp=false; critical=false; handoffs=0; timers=0
  case "$name" in
    taskfuture-cooperate-int) scheduled=true; handoffs=3;;
    task-i64-timer) timed=true; handoffs=1; timers=2;;
    task-i64-channel|task-i64-rendezvous|task-i64-channel-futures|task-i64-select) channel=true;;
    async-iterator-i64|async-iterator-i64-exhaustion) iterator=true;;
    task-i64-udp) udp=true;;
    task-i64-critical) critical=true;;
  esac
  dotnet clean "$host" -p:ScheduledTaskI64="$scheduled" -p:TimedTaskI64="$timed" -p:ChannelTaskI64="$channel" -p:AsyncIteratorI64="$iterator" -p:UdpTaskI64="$udp" -p:CriticalTaskI64="$critical" -c Release -r linux-x64 "-p:GeneratedAssembly=$out/OresGenerated.dll"
  dotnet publish "$host" -p:ScheduledTaskI64="$scheduled" -p:TimedTaskI64="$timed" -p:ChannelTaskI64="$channel" -p:AsyncIteratorI64="$iterator" -p:UdpTaskI64="$udp" -p:CriticalTaskI64="$critical" -c Release -r linux-x64 --self-contained true -p:PublishAot=true "-p:GeneratedAssembly=$out/OresGenerated.dll" -o "$out/app" -warnaserror
  app="$out/app/oreslang-task-i64"
  bash verification/assert-linux-native-release.sh "$app"
  if [[ "$udp" == true ]]; then
    python3 ci/test-udp-task-i64-loopback.py "$app" --include-timeout
    ATTO_ROOT_CARRIERS=10 python3 ci/test-udp-task-i64-loopback.py "$app" --include-timeout --single-threaded --round-robin
  elif [[ "$critical" == true ]]; then
    ATTO_ROOT_CARRIERS=1 timeout 15s "$app" >"$out/single.out" 2>"$out/single.err"
    ATTO_ROOT_CARRIERS=2 timeout 15s "$app" --prove-contended >"$out/contended.out" 2>"$out/contended.err"
    ATTO_ROOT_CARRIERS=2 timeout 15s "$app" --prove-cancelled >"$out/cancelled.out" 2>"$out/cancelled.err"
    printf '42\n' | cmp -s - "$out/single.out"
    cmp -s "$out/single.out" "$out/contended.out"
    [[ ! -s "$out/cancelled.out" ]]
    printf '%s\n' 'CRITICAL_I64_RECEIPT; lock_parks=0; claims=2; releases=2; timer_parks=1; both_frames_retired=True' | cmp -s - "$out/single.err"
    printf '%s\n' 'CRITICAL_I64_RECEIPT; lock_parks=1; claims=2; releases=2; timer_parks=1; both_frames_retired=True' | cmp -s - "$out/contended.err"
    printf '%s\n' 'CRITICAL_I64_CANCELLED_WHILE_HELD' | cmp -s - "$out/cancelled.err"
    cat "$out/single.err" "$out/contended.err" "$out/cancelled.err"
    fault="$out/fault"
    mkdir "$fault"
    sed -e 's/item + 2/9223372036854775807 + item/' -e 's/sum + 2/9223372036854775807 + sum/' "$source" >"$fault/input.atto"
    "$compiler" compile-critical-task-i64 "$fault/input.atto" --out "$fault/OresGenerated.dll"
    dotnet clean "$host" -p:CriticalTaskI64=true -c Release -r linux-x64 "-p:GeneratedAssembly=$fault/OresGenerated.dll"
    dotnet publish "$host" -p:CriticalTaskI64=true -c Release -r linux-x64 --self-contained true -p:PublishAot=true "-p:GeneratedAssembly=$fault/OresGenerated.dll" -o "$fault/app" -warnaserror
    bash verification/assert-linux-native-release.sh "$fault/app/oreslang-task-i64"
    ATTO_ROOT_CARRIERS=2 timeout 15s "$fault/app/oreslang-task-i64" --prove-faulted >"$fault/guest.out" 2>"$fault/guest.err"
    [[ ! -s "$fault/guest.out" ]]
    printf '%s\n' 'CRITICAL_I64_FAULT_REVOKED_WAITER' | cmp -s - "$fault/guest.err"
    cat "$fault/guest.err"
  elif [[ "$channel" == true ]]; then
    timeout 15s "$app" >"$out/guest.out" 2>"$out/guest.err"
    printf '42\n' | cmp -s - "$out/guest.out"
    case "$name" in
      task-i64-channel)
        printf '%s\n' 'CHANNEL_I64_RECEIPT; read_parks=2; write_parks=1; join_parks=1; timer_parks=1; both_frames_retired=True'
        ;;
      task-i64-rendezvous)
        printf '%s\n' 'CHANNEL_I64_RECEIPT; read_parks=1; write_parks=1; join_parks=1; timer_parks=1; both_frames_retired=True'
        printf '%s\n' 'CHANNEL_I64_RENDEZVOUS_TRANSFERS=2'
        ;;
      task-i64-channel-futures)
        printf '%s\n' 'CHANNEL_I64_RECEIPT; read_parks=0; write_parks=0; join_parks=1; timer_parks=1; both_frames_retired=True'
        printf '%s\n' 'CHANNEL_I64_PENDING_SUBMISSIONS; reads=1; writes=1'
        ;;
      task-i64-select)
        printf '%s\n' 'CHANNEL_I64_RECEIPT; read_parks=1; write_parks=1; join_parks=1; timer_parks=1; both_frames_retired=True'
        printf '%s\n' 'CHANNEL_I64_RENDEZVOUS_TRANSFERS=2'
        printf '%s\n' 'CHANNEL_I64_SELECT; winners=3; revoked_losers=3'
        ;;
    esac | cmp -s - "$out/guest.err"
    cat "$out/guest.err"
    if [[ "$name" == task-i64-select ]]; then
      ATTO_ROOT_CARRIERS=1 timeout 15s "$app" >"$out/single.out" 2>"$out/single.err"
      cmp -s "$out/guest.out" "$out/single.out"
      cmp -s "$out/guest.err" "$out/single.err"
      ATTO_ROOT_CARRIERS=2 timeout 15s "$app" --prove-parallel >"$out/parallel.out" 2>"$out/parallel.err"
      cmp -s "$out/guest.out" "$out/parallel.out"
      { cat "$out/guest.err"; printf '%s\n' 'CHANNEL_I64_PARALLEL_ROOTS=2'; } | cmp -s - "$out/parallel.err"
      tail -n 1 "$out/parallel.err"
      ATTO_ROOT_CARRIERS=2 timeout 15s "$app" --scheduler-mode=3 --prove-parallel >"$out/steal.out" 2>"$out/steal.err"
      cmp -s "$out/guest.out" "$out/steal.out"
      { cat "$out/parallel.err"; printf '%s\n' 'ROOT_I64_SCHEDULER=work-stealing'; } | cmp -s - <(head -n -1 "$out/steal.err")
      grep -Eq '^ROOT_I64_STOLEN_TURNS=[0-9]+$' "$out/steal.err"
      ATTO_ROOT_CARRIERS=10 timeout 15s "$app" --single-threaded --scheduler-mode=3 >"$out/steal-caller.out" 2>"$out/steal-caller.err"
      cmp -s "$out/guest.out" "$out/steal-caller.out"
      grep -Fxq 'ROOT_I64_CALLER; carriers=1; spawned=0' "$out/steal-caller.err"
      grep -Fxq 'ROOT_I64_STOLEN_TURNS=0' "$out/steal-caller.err"
      printf '%s\n' 'ROOT_I64_WORK_STEALING_GUEST_PASS'
    fi
  elif [[ "$iterator" == true ]]; then
    timeout 15s "$app" >"$out/guest.out" 2>"$out/guest.err"
    printf '42\n' | cmp -s - "$out/guest.out"
    case "$name" in
      async-iterator-i64)
        printf '%s\n' 'ITERATOR_I64_RECEIPT; demand_parks=2; yield_parks=2; timer_parks=1; consumer_cooperations=1; both_frames_retired=True'
        ;;
      async-iterator-i64-exhaustion)
        printf '%s\n' 'ITERATOR_I64_RECEIPT; demand_parks=3; yield_parks=2; timer_parks=0; consumer_cooperations=0; both_frames_retired=True'
        ;;
    esac | cmp -s - "$out/guest.err"
    cat "$out/guest.err"
  else
    run_guest "$app" "$out" "$handoffs" "$timers"
  fi
  if [[ "$udp" != true ]]; then
    ATTO_ROOT_CARRIERS=10 timeout 15s "$app" --single-threaded --scheduler-mode=2 >"$out/caller.out" 2>"$out/caller.err"
    printf '42\n' | cmp -s - "$out/caller.out"
    grep -Fxq 'ROOT_I64_CALLER; carriers=1; spawned=0' "$out/caller.err"
    grep -Fxq 'ROOT_I64_SCHEDULER=round-robin' "$out/caller.err"
    printf 'ROOT_I64_CALLER_PASS|case=%s\n' "$name"
  fi
  [[ "$(sha256sum "$source" | cut -d' ' -f1)" == "$fixture_sha" ]]
  [[ "$(sha256sum "$compiler" | cut -d' ' -f1)" == "$compiler_sha" ]]
  printf 'CLOSED_TASK_NATIVEAOT_PASS|head=%s|case=%s|value=42|compiler_sha256=%s|fixture_sha256=%s|cil_sha256=%s|artifact_sha256=%s\n' "$EXPECTED_HEAD" "$name" "$compiler_sha" "$fixture_sha" "$(sha256sum "$out/OresGenerated.dll" | cut -d' ' -f1)" "$(sha256sum "$app" | cut -d' ' -f1)"
done
for name in reject-double-await reject-const-taskfuture taskfuture-string; do
  out="$work/$name"; mkdir "$out"
  source="$fixture_dir/$name.atto"
  for action in check-task-i64 compile-task-i64; do
    args=("$action" "$source")
    if [[ "$action" == compile-task-i64 ]]; then args+=(--out "$out/OresGenerated.dll"); fi
    status=0
    timeout 30s "$compiler" "${args[@]}" >"$out/compile.log" 2>&1 || status=$?
    [[ "$status" == 1 && ! -e "$out/OresGenerated.dll" && ! -L "$out/OresGenerated.dll" ]]
    case "$name" in
      reject-double-await) grep -Fq E_TASK_RESULT_CONSUMED "$out/compile.log";;
      reject-const-taskfuture) grep -Fq E_CONST "$out/compile.log";;
      taskfuture-string) grep -Fq 'Unsupported Task-i64 source character' "$out/compile.log";;
    esac
  done
  printf 'CLOSED_TASK_NATIVEAOT_REJECT|head=%s|case=%s|no_artifact=yes\n' "$EXPECTED_HEAD" "$name"
done
out="$work/reject-iterator-foreign-pull"
mkdir "$out"
sed 's/await stream.next()/await foreign.next()/' "$iterator_source" >"$out/input.atto"
status=0
timeout 30s "$compiler" compile-async-iterator-i64 "$out/input.atto" --out "$out/OresGenerated.dll" >"$out/compile.log" 2>&1 || status=$?
[[ "$status" == 1 && ! -e "$out/OresGenerated.dll" && ! -L "$out/OresGenerated.dll" ]]
grep -Fq "expected 'stream'" "$out/compile.log"
printf 'CLOSED_TASK_NATIVEAOT_REJECT|head=%s|case=reject-iterator-foreign-pull|no_artifact=yes\n' "$EXPECTED_HEAD"
out="$work/reject-udp-nonloopback"
mkdir "$out"
sed 's/127\.0\.0\.1/192.0.2.1/' "$udp_source" >"$out/input.atto"
status=0
timeout 30s "$compiler" compile-udp-task-i64 "$out/input.atto" --out "$out/OresGenerated.dll" >"$out/compile.log" 2>&1 || status=$?
[[ "$status" == 1 && ! -e "$out/OresGenerated.dll" && ! -L "$out/OresGenerated.dll" ]]
grep -Fq 'Unsupported Task-i64 source character' "$out/compile.log"
printf 'CLOSED_TASK_NATIVEAOT_REJECT|head=%s|case=reject-udp-nonloopback|no_artifact=yes\n' "$EXPECTED_HEAD"
for name in suspend cooperate nested foreign escape; do
  out="$work/reject-critical-$name"
  mkdir "$out"
  case "$name" in
    suspend) replacement='await sleep(1ms);'; diagnostic=E_GUARD_SUSPEND;;
    cooperate) replacement='rt cooperate;'; diagnostic=E_GUARD_SUSPEND;;
    nested) replacement='critical gate {}'; diagnostic=E_GUARD_REENTRANT;;
    foreign) replacement='item = item + 2;'; diagnostic=E_LOCK_DOMAIN;;
    escape) replacement='item = gate;'; diagnostic=E_GUARD_ESCAPE;;
  esac
  sed "s/item = item + 2;/$replacement/" "$critical_source" >"$out/input.atto"
  if [[ "$name" == foreign ]]; then
    sed -i 's/critical gate/critical foreign/g' "$out/input.atto"
  fi
  status=0
  timeout 30s "$compiler" compile-critical-task-i64 "$out/input.atto" --out "$out/OresGenerated.dll" >"$out/compile.log" 2>&1 || status=$?
  [[ "$status" == 1 && ! -e "$out/OresGenerated.dll" && ! -L "$out/OresGenerated.dll" ]]
  grep -Fq "$diagnostic" "$out/compile.log"
  printf 'CLOSED_TASK_NATIVEAOT_REJECT|head=%s|case=reject-critical-%s|no_artifact=yes\n' "$EXPECTED_HEAD" "$name"
done
[[ "$(sha256sum "$compiler" | cut -d' ' -f1)" == "$compiler_sha" ]]
[[ -z "$(git status --porcelain --untracked-files=no)" ]]
