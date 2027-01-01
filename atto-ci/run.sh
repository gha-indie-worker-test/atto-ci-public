#!/usr/bin/env bash
set -euo pipefail
case $1 in
  tests) mvn -B -ntp surefire:test -Dtest='EventSourcedActorV1Test,EventSourcedJournalV2Test,EventSourcedActorCliTest,DurableActorCrashTest,StrictAttoNamedFieldWidthTest,DurableActorStoreContractTest,MainExitStatusTest,CompilerCheckModeTest' ;;
  crash) mvn -B -ntp surefire:test -Dtest='DurableActorCrashTest#killsAtRandomMomentsNeverLoseOrRepeatACommand' -DargLine=-Ddurable.crash.kills=60 ;;
  programs)
    cp="target/classes:target/test-classes:$(cat target/cp.txt)"; failed=0
    for m in SqliteCommandPersistenceTestMain ActorRuntimeCommandPersistenceIntegrationTestMain ActorRuntimeEventJournalIntegrationTestMain ActorRuntimePersistenceIntegrationTestMain SqliteCommandIdentityTestMain SqlitePersistenceStoreTestMain CommandReplayProofTestMain BatchPersistenceSidecarTestMain; do
      if timeout 120 java -ea -cp "$cp" dev.oreslang.runtime.persistence.$m; then echo "ok $m"; else echo "FAIL $m"; failed=1; fi
    done; exit $failed ;;
  power|power-control)
    cp="target/classes:target/test-classes:$(cat target/cp.txt)"
    java -cp "$cp" dev.oreslang.launcher.OresMain --event-sourced-actor-v1 src/test/resources/durable-actor/bank_account.atto -o "$PWD/target/bank"
    if [ "$1" = power ]; then
      sudo env "PATH=$PATH" bash scripts/test-durable-actor-power-cut.sh "$cp" "$PWD/target/bank" 60
    else
      # Without syncing, the same test must find lost commands.
      f=dev/oreslang/runtime/persistence/EventSourcedJournalV2.java
      mkdir -p target/unsafe/src target/unsafe/out
      sed -e 's/PRAGMA synchronous=FULL/PRAGMA synchronous=OFF/' -e 's/number("PRAGMA synchronous") != 2/number("PRAGMA synchronous") != 0/' "src/main/java/$f" > target/unsafe/src/EventSourcedJournalV2.java
      [ "$(diff "src/main/java/$f" target/unsafe/src/EventSourcedJournalV2.java | grep -c '^>')" = 2 ]
      javac -proc:none -nowarn -cp "$cp" -d target/unsafe/out target/unsafe/src/EventSourcedJournalV2.java
      if sudo env "PATH=$PATH" bash scripts/test-durable-actor-power-cut.sh "target/unsafe/out:$cp" "$PWD/target/bank" 60 | tee target/control.log; then
        echo "the control did not lose anything, so the test proves nothing"; exit 1
      fi
      grep -q "commands had a reply" target/control.log # It must fail because commands are gone.
    fi ;;
esac
