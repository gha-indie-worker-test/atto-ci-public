#!/usr/bin/env bash
# Compile several versions of the programs in
# verification/fixtures/general-actor-upgrade-v1 and switch live actors between them.
# Uses the real atto-deploy if ATTO_DEPLOY names it. If ATTO_DEPLOY_CRASH names atto-deploy-crash, every
# moment at which the process or the power can fail while the store is written is tested as well.
# If ATTO_COMMON_SOURCE names a checkout of atto-common-source, its list of edits is tested too.
set -euo pipefail
cd "$(dirname "$0")/.."
work="${1:-$(mktemp -d)}"
mkdir -p "$work"
fixtures=verification/fixtures/general-actor-upgrade-v1
dotnet build compiler/Ores.Net.Compiler -c Release -o "$work/compiler" --nologo -v q
dotnet build verification/Ores.Net.ActorUpgradeProbe -c Release -o "$work/probe" --nologo -v q
dotnet build verification/Ores.Net.ActorCodeProbe -c Release -o "$work/code" --nologo -v q
dotnet "$work/code/Ores.Net.ActorCodeProbe.dll" $fixtures/web.atto
# The edits that every compiler must answer in the same way.
if [[ -n "${ATTO_COMMON_SOURCE:-}" ]]; then
  ATTO_ACTOR_CODE="dotnet $work/compiler/oresnet.dll print-actor-code-v1" node --test "$ATTO_COMMON_SOURCE/tests/actor-code-vectors.test.mjs"
fi

build() { # NAME FIXTURE [SED...]
  local name=$1 source=$fixtures/$2.atto expression
  shift 2
  mkdir -p "$work/source/$name"
  cp "$source" "$work/source/$name/program.atto"
  for expression in "$@"; do
    sed "$expression" "$work/source/$name/program.atto" > "$work/source/$name/next"
    # A replacement that finds nothing would test the wrong program.
    if cmp -s "$work/source/$name/next" "$work/source/$name/program.atto"; then echo "$name: no change by $expression" >&2; return 1; fi
    mv "$work/source/$name/next" "$work/source/$name/program.atto"
  done
  sh scripts/compile-shared-program.sh "$work/compiler" "$work/probe" "$work/source/$name/program.atto" "$work/$name" > "$work/$name.log" 2>&1 ||
    { cat "$work/$name.log" >&2; return 1; }
}
pids=()
start() { build "$@" & pids+=($!); if ((${#pids[@]} % 4 == 0)); then wait "${pids[@]: -4}"; fi; }
label='let String label = "v1";'
start store1 store-v1
start store2 store-v2
# A store whose slow receive has a cleanup and a task with one. The cleanup changes the
# state, and waits if the receive was to take very long.
careful=('s/^        stdio\.println("v1 waits");/        susp defer {\n          stdio.println("v1 closing");\n          self.handle_state(critical-write |s| -> { set s.count <- s.count + 1000; });\n          if ms > 5000 do await process.sleep_async(2000); fi\n          stdio.println("v1 closed");\n        };\n        val helper = task<int> {\n          defer stdio.println("v1 helper closed");\n          await process.sleep_async(ms);\n          return 1;\n        };\n&/'
  's/^        await process\.sleep_async(ms);/&\n        val helped = await helper;/'
  's/^      on Show -> { }/&\n      on FailSlowly -> {\n        susp defer {\n          stdio.println("v1 failing");\n          await process.sleep_async(600);\n          stdio.println("v1 failed");\n        };\n        throw! new Error("asked to fail");\n      }/'
  's/Fail, Show,/Fail, FailSlowly, Show,/'
  's/^    elif text eq "fail"/    elif text eq "longer" do store.send(Step.Slow { ms: 6000 });\n    elif text eq "slow fail" do store.send(Step.FailSlowly);\n&/')
start careful store-v1 "${careful[@]}"
start careful-panics store-v1 "${careful[@]}" 's/^          stdio\.println("v1 closed");/          panic! new Error("cleanup fails");/'
start slow-start store-v1 's/^  on_start(): void { stdio\.println("on_start v1"); }/  susp on_start(): void {\n    stdio.println("on_start v1");\n    await process.sleep_async(1000);\n    stdio.println("v1 started");\n  }/'
start relay1 relay 's/VERSION/v1/'
start relay2 relay 's/VERSION/v2/'
start counter counter
start counter-more counter "s/$label/let int extra = 40; &/" 's/println("one " + label + " " + to_string(count))/println("one " + label + " " + to_string(count) + " " + to_string(self.handle_state(critical-write |s| -> { set s.extra <- s.extra + 1; return s.extra; })))/'
waits='s/  receive(ActorMail/  susp receive(ActorMail/; s/define actor/define serial actor/; s/val by = mail.value;/& await process.sleep_async(500);/'
start numbers counter "$waits"
start numbers-text counter "$waits" 's/ActorMail<int>/ActorMail<String>/' 's/val by = mail.value;/val by = 1;/' 's/counter.send(1)/counter.send("x")/'
# The desk and the till with other messages. In `variants` Old is gone, Fresh is
# new and the others moved.
next='s/desk1/desk2/; s/till1/till2/'
start desk desk
# For the shared rules: the same desk with one more field, and one that is not serial.
more='s/val ActorRef<Till> till;/& let int extra = 4;/' free='s/define serial actor Desk/define actor Desk/'
variants=("$next" 's/^define enum Step .*/define enum Step { Fresh { a: String, b: int, c: String }, Quiet, Add { by: int, note: String }, Sale { ms: int, text: String }, Wait { ms: int } }/' '/ on Old {/d' 's/ on Quiet ->/ on Fresh { a, b, c } -> { stdio.println(a + c + to_string(b)); }\n     &/' 's/Step.Old { text: text }/Step.Quiet/')
start desk-variants desk "${variants[@]}"
start desk-variants-state desk "${variants[@]}" "$more"
start free desk "$free"
start free-variants desk "${variants[@]}" "$free"
start free-variants-state desk "${variants[@]}" "$free" "$more"
# A migration from the desk with one more field that fails.
start desk-variants-fails desk "${variants[@]}" 's/^  state { val ActorRef<Till> till; }/  state { val ActorRef<Till> till; let int other = 1; }\n  upgrade from (ActorRef<Till> till, int extra) as |old, s| -> { s.till = old.till; s.other = Integer.div_trunc(old.extra, old.extra - old.extra); }/'
# A desk whose slow receive has a cleanup. It waits if the receive was to take very long.
start desk-careful desk "$more" 's/^        stdio\.println("desk1 waits");/        susp defer {\n          stdio.println("desk1 closing");\n          if ms > 5000 do await process.sleep_async(2500); fi\n          stdio.println("desk1 closed");\n        };\n&/' \
  's/^    elif text eq "add"/    elif text eq "longer" do desk.send(Step.Wait { ms: 9000 });\n&/'
start desk-payload desk "$next" 's/Add { by: int, note: String }/Add { by: int, note: bool }/' 's/to_string(by) + note/to_string(by) + (note ? "yes" : "no")/' 's/note: "!"/note: true/'
start desk-name desk "$next" 's/Step/Phase/g'
start till-field desk "$next" 's/int scale;/int digits;/' 's/cost\.scale/cost.digits/'
start till-type desk "$next" 's/int scale;/bool scale;/' 's/to_string(mail.value.cost.scale)/(mail.value.cost.scale ? "yes" : "no")/' 's/new Money(5, 2)/new Money(5, true)/'
start till-order desk "$next" 's/pub val int scale;/pub val int SWAP;/; s/pub val int amount;/pub val int scale;/; s/SWAP/amount/'
start till-class desk "$next" 's/Entry/Record/g'
pair="s/^define actor Counter/define class Step as pub val (int, int) by; end\n&/"
start pair2 counter "$pair" 's/ActorMail<int>/ActorMail<Step>/' 's/val by = mail.value;/val by = mail.value.by[0];/' 's/counter.send(1)/counter.send(new Step(tuple(1, 2)))/'
start pair2-next counter "$pair" 's/ActorMail<int>/ActorMail<Step>/' 's/val by = mail.value;/val by = mail.value.by[1];/' 's/counter.send(1)/counter.send(new Step(tuple(1, 2)))/' 's/"one "/"two "/'
start pair3 counter "$pair" 's/(int, int) by/(int, int, int) by/' 's/ActorMail<int>/ActorMail<Step>/' 's/val by = mail.value;/val by = mail.value.by[2];/' 's/counter.send(1)/counter.send(new Step(tuple(1, 2, 3)))/'
start counter-init counter 's/init(int first)/init(int first, bool again)/' 's/Counter(5)/Counter(5, true)/'
start counter-serial counter 's/define actor/define serial actor/'
start lists lists
start lists-next lists 's/"one"/"two"/'
# The columns are other ones now, so the old elements do not fit.
start lists-row lists 's/pub let bool even;/pub let bool odd;/; s/self\.even/self.odd/; s/row\.even/row.odd/'
start lists-words lists 's/let Array<String> words = new Array<String>/let Array<int> words = new Array<int>/; s/words\.add(.*/words.add(1);/; s/words\.set(0, "lost")/words.set(0, 9)/; s/s\.words\[i\] neq "word " + to_string(i + 1)/s.words[i] neq 1/; s/WRONG " + s\.words\[i\]/WRONG"/'
start lists-more lists 's/let Array<int> seen = [^;]*;/& let Array<int> extra = new Array<int>();/'
start counter-retyped counter "s/$label/let int label = 1;/" 's/+ label +/+ to_string(label) +/'
start counter-renamed counter 's/label/title/g'
start counter-wrong-block counter 's/label/title/g' 's/  init(int first)/  upgrade from (int count, String name) as |old, s| -> { s.title = old.name; }\n&/'
start counter-started counter "s/$label/& let int extra = 1;/" 's/set s.count <- first;/& set s.extra <- 2;/'
level='define enum Level { Low, High { size: int } }'
match='match level over on Level.Low -> "low", on Level.High { size } -> "high" + to_string(size) end'
set='set s.count <- s.count + by;'
start level1 counter "s/^define actor Counter/$level\n&/" "s/$label/let Level level = Level.Low;/" "s/$set/& set s.level <- Level.High { size: s.count };/" 's/val label = .*/val level = self.handle_state(critical-read |s| -> s.level);/' "s/+ label +/+ ($match) +/"
start level-inplace counter "s/^define actor Counter/define enum Level { Low, Mid, High { size: int } }\n&/" "s/$label/let Level level = Level.Low;/" 's/val label = .*/val level = self.handle_state(critical-read |s| -> s.level);/' 's/+ label +/+ (match level over on Level.Low -> "low", on Level.Mid -> "mid", on Level.High { size } -> "high" + to_string(size) end) +/'
# The old enum stays as it was, and the block converts to a new one.
start level2 counter "s/^define actor Counter/$level\ndefine enum Height { Flat, Peak { size: int, rest: int } }\n&/" "s/$label/let Height height = Height.Flat;/" 's/  init(int first)/  upgrade from (int count, Level level) as |old, s| -> { s.height = match old.level over on Level.Low -> Height.Flat, on Level.High { size } -> Height.Peak { size: size, rest: 0 } end; }\n&/' 's/val label = .*/val height = self.handle_state(critical-read |s| -> s.height);/' 's/"one " + label +/"two " + (match height over on Height.Flat -> "flat", on Height.Peak { size, rest } -> "peak" + to_string(size) + "\/" + to_string(rest) end) +/'
# A double in the state keeps its exact value, also through a block.
share='s/val label = .*/val share = self.handle_state(critical-read |s| -> s.share);/; s/+ label +/+ to_string(share) +/'
start double1 counter "s/$label/let double share = 0.1;/" "s/$set/& set s.share <- s.share + by \/ 4;/" "$share"
start double2 counter "s/$label/let double tenth = 0.0;/" 's/  init(int first)/  upgrade from (int count, double share) as |old, s| -> { s.tenth = old.share \/ 10; }\n&/' "$share" 's/s\.share/s.tenth/' 's/"one "/"two "/'
# An enum that holds an ActorRef: the same one, another one, and one that names another actor.
start mesh1 mesh
start mesh2 mesh 's/hub1/hub2/g; s/log1/log2/'
peer='on Link.Nobody -> Route.Nowhere, on Link.Peer { to, name } -> Route.Direct { urgent: false, to: to, name: name }'
back='on Route.Nowhere -> Link.Nobody, on Route.Direct { urgent, to, name } -> Link.Peer { to: to, name: name }'
start mesh-route mesh 's/hub1/hub3/g' 's/^define enum Order/define enum Route { Nowhere, Direct { urgent: bool, to: ActorRef<Log>, name: String } }\n&/' \
  "s/let Link link = Link.Nobody; }/let Route route = Route.Nowhere; }\n  upgrade from (Link link) as |old, s| -> { s.route = match old.link over $peer end; }\n  downgrade to (Link link) as |cur, s| -> { s.link = match cur.route over $back end; }/" \
  's/set s\.link <- Link\.Peer { to/set s.route <- Route.Direct { urgent: true, to/; s/s\.link)/s.route)/; s/on Nobody/on Nowhere/; s/on Peer { to, name }/on Direct { urgent, to, name }/; s/name + " " + text/name + (urgent ? "! " : " ") + text/'
start mesh-journal mesh 's/Log/Journal/g'
# For atto-deploy: eight workers, and another type with no actor yet.
start crew crew
start crew-v2 crew 's/"v1 /"v2 /'
start crew-v3 crew 's/"v1 /"v3 /'
# "long" gives one worker a job of four seconds, and "held" one of a minute.
slow=('s/^  receive(ActorMail<int> mail): void using state\.write {/  susp receive(ActorMail<int> mail): void using state.write {\n    if mail.value >= 100 do\n      defer stdio.println("v1 closed");\n      stdio.println("v1 waits");\n      await process.sleep_async(mail.value * 40);\n    fi/'
  's/^    if order eq "new" do/    if order eq "long" do a.send(100); fi\n    if order eq "held" do a.send(1500); fi\n&/')
start slow1 crew "${slow[@]}"
start slow2 crew "${slow[@]}" 's/"v1 /"v2 /'
start slow3 crew "${slow[@]}" 's/"v1 /"v3 /'
start slow-mail crew 's/"v1 /"v2 /' 's/receive(ActorMail<int> mail): void using/receive(ActorMail<String> mail): void using/; s/worker " + to_string(mail\.value)/worker " + mail.value/; s/\.send(\([0-9]\))/.send("\1")/; s/worker\.send(made)/worker.send(to_string(made))/'
jobs=('s/"v1 worker/"v2 worker/' 's/s\.jobs/s.handled/g')
up='upgrade from (int jobs) as |old, s| -> { s.handled = old.jobs; }'
down='downgrade to (int jobs) as |cur, s| -> { s.jobs = cur.handled; }'
start crew-state crew "${jobs[@]}" "s/let int jobs = 0; }/let int handled = 0; } $up $down/"
start crew-state4 crew "${jobs[@]}" 's/"v2 worker/"v4 worker/' "s/let int jobs = 0;/let int handled = 0;/"
start crew-one-way crew "${jobs[@]}" "s/let int jobs = 0; }/let int handled = 0; } $up/"
start crew-fails crew "${jobs[@]}" "s/let int jobs = 0; }/let int handled = 0; } ${up/old.jobs;/Integer.div_trunc(old.jobs, old.jobs - old.jobs);} $down/"
# Takes over from crew-fails, but not from crew.
start crew-after crew "${jobs[@]}" "s/let int jobs = 0;/let int handled = 0;/"
start crew-panics crew 's/stdio\.println("v1 worker.*/if jobs > 0 do panic! new Error("asked to fail"); fi/'
start crew-other crew 's/let int jobs = 0;/let String jobs = "";/' 's/{ set s\.jobs <- s\.jobs + 1; return s\.jobs; }/{ set s.jobs <- "x"; return 1; }/'
start crew-no-late crew 's/actor Late/actor Later/; s/spawn Late/spawn Later/'
start shop shop
start shop-v2 shop 's/"v1 /"v2 /'
up='upgrade from (int asked, String customer) as |old, s| -> { s.total = old.asked; s.customer = old.customer; }'
down='downgrade to (int asked, String customer) as |cur, s| -> { s.asked = cur.total; s.customer = cur.customer; }'
start shop-state shop 's/"v1 /"v2 /; s/set s\.asked <- s\.asked/set s.total <- s.total/; s/to_string(s\.asked)/to_string(s.total)/' "s/let int asked = 0; \(.*\) }/let int total = 0; \1 } $up $down/"
# HTTP actors. The field of web-more has a literal, and that of web-started gets its value from on_start.
start web web
start web-v2 web 's/"v1 /"v2 /'
start web-broken web 's|if target eq "/count/broken" do|if count > 0 do|; s/"v1 /"v2 /'
start web-panics web 's/    val String target = request.target;/&\n    if count > 0 do panic! new Error("asked to fail"); fi/'
start web-more web 's/"v1 /"v3 /; s/let String name = "none";/& let int extra = 41;/; s/to_string(count) + " " + name/& + " " + to_string(self.handle_state(critical-read |s| -> s.extra))/'
start web-started web 's/let String name = "none";/& let int extra = 41;/; s/set s.name <- "started";/& set s.extra <- 42;/'
start web-renamed web '/^define actor Counter/,/^end/s/count\([ ;)]\)/number\1/g'
start web-unary web '/^define actor Fresh/,/^end/c\
define unary http actor Fresh receives HttpRequest sends HttpResponse as\
  susp receive(ActorMail<HttpRequest> mail): HttpResponse {\
    return http.response(200, "text/plain", "v2 fresh");\
  }\
end'
start web-serial web 's/define isolated actor Solo/define serial actor Solo/'
for pid in "${pids[@]}"; do wait "$pid"; done
# The image that an operator's compiler builds, from a source somewhere else. It has the same bytes each time.
mkdir -p "$work/source/crew-built" "$work/crew-built.net"
cp "$work/source/crew-v2/program.atto" "$work/source/crew-built/program.atto"
image() { dotnet "$work/compiler/oresnet.dll" build-actor-image-v1 "$work/source/$1/program.atto" "$work/crew-built.net/$2"; }
pids=()
image crew-v2 Again.dll > "$work/again.sha256" & pids+=($!)
image crew-built Program.dll > "$work/built.sha256" & pids+=($!)
for pid in "${pids[@]}"; do wait "$pid"; done
cmp "$work/again.sha256" "$work/built.sha256"
cmp "$work/crew-built.net/Again.dll" "$work/crew-built.net/Program.dll"
# What each version of the code is called. The probe compares it with a live process.
pids=()
for name in crew crew-built web web-v2; do
  dotnet "$work/compiler/oresnet.dll" print-actor-code-v1 "$work/source/$name/program.atto" > "$work/$name.code" & pids+=($!)
done
for pid in "${pids[@]}"; do wait "$pid"; done
# What the compiler says before an upgrade. The probe compares it with the live answer.
check() { # OLDER NEWER EXPECTED_STATUS
  local status=0
  dotnet "$work/compiler/oresnet.dll" check-actor-upgrade "$work/source/$1/program.atto" "$work/source/$2/program.atto" \
    > "$work/$2.allowed" 2> "$work/$2.refused" || status=$?
  [[ $status == "$3" ]] || { echo "check $1 $2: status $status" >&2; cat "$work/$2.refused" >&2; return 1; }
}
pids=()
for name in init serial retyped renamed wrong-block started; do check counter "counter-$name" 1 & pids+=($!); done
for name in renamed started serial; do check web "web-$name" 1 & pids+=($!); done
check web web-more 0 & pids+=($!)
check counter counter-more 0 & pids+=($!)
check desk desk-variants 0 & pids+=($!)
check desk till-field 0 & pids+=($!)
check counter relay1 1 & pids+=($!)
for pid in "${pids[@]}"; do wait "$pid"; done
echo "E_UPGRADE_ACTOR_REMOVED: actor Counter: not defined by this version" | diff - "$work/relay1.refused"
echo "E_UPGRADE_SEAM_INCOMPATIBLE: actor Solo: the actor kind changed" | diff - "$work/web-serial.refused"
diff - "$work/web-more.allowed" <<'END'
actor Counter: can be upgraded while it runs
actor Solo: can be upgraded while it runs
actor Fresh: can be upgraded while it runs
END
diff - "$work/desk-variants.allowed" <<'END'
actor Till: can be upgraded while it runs
actor Desk: can be upgraded while it runs
actor Desk: the old code finishes queued Step.Old messages; later ones are refused with CLOSED, so upgrade their senders too
actor Desk: Step.Fresh messages are refused until it has switched, so upgrade it before their senders
END
diff - "$work/till-field.allowed" <<'END'
actor Till: can be upgraded while it runs
actor Till: the old code finishes queued Entry messages; later ones are refused with CLOSED, so upgrade their senders too
actor Till: Entry messages are refused until it has switched, so upgrade it before their senders
actor Desk: can be upgraded while it runs
END
# The shared rules, compiled by this compiler, give the published answers.
vectors=(contracts/atto-hot-deploy-v1/upgrade-{wait,cleanup}-vectors-v1.txt)
cp "${vectors[@]}" "$work/"
mkdir -p "$work/source/rules"
cat contracts/atto-hot-deploy-v1/deploy_upgrade.atto "$fixtures/wait-rules.atto" > "$work/source/rules/program.atto"
sh scripts/compile-shared-program.sh "$work/compiler" "$work/probe" "$work/source/rules/program.atto" "$work/rules"
"$work/rules" > "$work/rules.answers"
{ grep -hv "^#" "${vectors[@]}"; echo 0; } | diff - "$work/rules.answers" > /dev/null ||
  { echo "the compiled upgrade rules differ from ${vectors[*]}" >&2; exit 1; }
# An atto-deploy that can run this compiler also releases a source.
if [[ -n "${ATTO_DEPLOY:-}" ]] && "$ATTO_DEPLOY" --help 2>&1 | grep -q atto-net; then export ATTO_NET="$work/compiler/oresnet"; fi
dotnet "$work/probe/Ores.Net.ActorUpgradeProbe.dll" "$work"
