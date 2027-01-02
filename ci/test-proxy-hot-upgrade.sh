#!/usr/bin/env bash
# Replace the worker of a running reverse proxy while 64 clients load it.
# Needs atto-deploy (ATTO_DEPLOY), proxy-lab (PROXY_LAB) and the guest's
# data_plane.atto (PROXY_GUEST). The guest's own ports must be free. It runs on a
# JIT host: a NativeAOT host cannot load a compiled program.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ATTO_DEPLOY:?}" "${PROXY_LAB:?}" "${PROXY_GUEST:?}"
work="${1:-$(mktemp -d)}" carriers="${ATTO_ROOT_CARRIERS:-4}"
mkdir -p "$work/src/v1" "$work/src/v2"
work=$(cd "$work" && pwd -P)
export DOTNET="${DOTNET:-dotnet}"
"$DOTNET" build compiler/Ores.Net.Compiler -c Release -o "$work/compiler" --nologo -v q -m:4
"$DOTNET" build runtime/Ores.Net.Runtime.Http -c Release -o "$work/runtime" --nologo -v q -m:4
cp "$PROXY_GUEST" "$work/src/v1/data_plane.atto"
sed 's/"X-Proxy-Version", "1"/"X-Proxy-Version", "2"/' "$PROXY_GUEST" > "$work/src/v2/data_plane.atto"
if cmp -s "$work/src/v1/data_plane.atto" "$work/src/v2/data_plane.atto"; then echo "the guest sends no X-Proxy-Version 1" >&2; exit 1; fi
for version in v1 v2; do
  sh scripts/compile-shared-program.sh "$work/compiler" "$work/runtime" "$work/src/$version/data_plane.atto" "$work/$version"
done
# The first version again, with a main program that opens the deploy socket.
cat > "$work/v1.net/Main.cs" <<'C'
using Ores.Net.Runtime.Http;
using Oreslang.Generated;
var actorOperator = new SourceActorOperator
{
    Deploy = new SourceActorDeploy(Environment.GetEnvironmentVariable("ATTO_DEPLOY_SOCKET")!, ProgramActors.Versions, SourceActorImage.LoadAsync)
        { Http = ProgramActors.HttpVersions, Drain = TimeSpan.FromSeconds(5) }
};
return (int)await actorOperator.RunAsync(NominalProgram.RunAsync);
C
sdk=$("$DOTNET" --list-sdks | tail -1 | sed 's/^\([^ ]*\) \[\(.*\)\]$/\2\/\1/')
"$DOTNET" "$sdk/Roslyn/bincore/csc.dll" -shared "@$work/v1.net/build.rsp"
# A Unix socket path must be short, and its directory private.
private=$(mktemp -d /tmp/atto-up.XXXXXX)
trap 'rm -rf "$private"' EXIT
image="$work/v2.net/Program.dll"
digest=$(shasum -a 256 "$image" | cut -d' ' -f1)
cat > "$private/swap.sh" <<S
set -e
change() { "$ATTO_DEPLOY" "\$@" --socket "$private/ctl" --cohort ReverseWorker; }
change stage --image "$image" --sha256 $digest
change traffic --percent 50
change traffic --percent 100
for attempt in 1 2 3 4 5 6 7 8 9 10; do change promote && exit 0; sleep 0.3; done
exit 1
S
# proxy-lab fails unless both versions answered and no request failed.
ATTO_DEPLOY_SOCKET="$private/ctl" ATTO_ROOT_CARRIERS="$carriers" "$PROXY_LAB" load --proxy 127.0.0.1:18180 \
  --target /a/bytes/1024 --size 1024 --clients 64 --secs "${SECONDS_OF_LOAD:-6}" --with-origin --halfway "bash $private/swap.sh" \
  -- "$(command -v "$DOTNET")" "$work/v1.net/Program.dll" --allow-net-listen=127.0.0.1:18180 \
  --allow-net-connect=127.0.0.1:18181 --allow-net-connect=127.0.0.1:18182
echo "ATTO_NET_PROXY_HOT_UPGRADE_PASS carriers=$carriers"
