#!/usr/bin/env bash
set -euo pipefail
case $1 in
  tests) mvn -B -ntp surefire:test -Dtest='EventSourcedActorV1Test,EventSourcedActorCliTest,DurableActorCrashTest,DurableActorStoreContractTest,MainExitStatusTest,CompilerCheckModeTest' ;;
  crash) mvn -B -ntp surefire:test -Dtest='DurableActorCrashTest#killsAtRandomMomentsNeverLoseOrRepeatACommand' -DargLine=-Ddurable.crash.kills=60 ;;
  programs)
    cp="target/classes:target/test-classes:$(cat target/cp.txt)"; failed=0
    for m in SqliteCommandPersistenceTestMain ActorRuntimeCommandPersistenceIntegrationTestMain ActorRuntimeEventJournalIntegrationTestMain ActorRuntimePersistenceIntegrationTestMain SqliteCommandIdentityTestMain SqlitePersistenceStoreTestMain CommandReplayProofTestMain BatchPersistenceSidecarTestMain; do
      if timeout 120 java -ea -cp "$cp" dev.oreslang.runtime.persistence.$m; then echo "ok $m"; else echo "FAIL $m"; failed=1; fi
    done; exit $failed ;;
esac
