#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
dotnet="${DOTNET:-dotnet}"
rid="${1:?Usage: verify-http-actors-native-aot.sh RID}"
case "$rid" in
  win-*) executable=Ores.Net.HttpGuest.exe ;;
  *) executable=Ores.Net.HttpGuest ;;
esac
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cd "$root"

source=verification/Ores.Net.HttpGuest/handlers.atto
compiler=compiler/Ores.Net.Compiler
generated="$work/HttpActors.g.cs"
"$dotnet" run -c Release --project "$compiler" -- emit-http-actors-csharp "$source" --out "$generated"

# The source writes X-Actor-Mode before reading the body and X-Request-Id
# afterwards. Preserve that order in the code linked into the native guest.
awk '
    /"IsolatedEcho" =>/ { echo_handler = 1 }
    echo_handler && /SetResponseHeader.*"X-Actor-Mode"/ { before = NR }
    echo_handler && /string body = exchange.ReadBodyText\(actor\);/ { body = NR }
    echo_handler && /SetResponseHeader.*"X-Request-Id"/ { after = NR }
    echo_handler && /exchange.Respond.*body\);/ { respond = NR }
    END { exit !(before && before < body && body < after && after < respond) }
' "$generated"

# All three suspension spellings lower to the same actor continuation.
sed 's/susp receive/async receive/; s/suspends receive/susp receive/' "$source" >"$work/aliases.atto"
"$dotnet" run -c Release --no-build --project "$compiler" -- \
  emit-http-actors-csharp "$work/aliases.atto" --out "$work/aliases.cs"
cmp "$generated" "$work/aliases.cs"

# Borrowed exchange aliases cannot enter the response suspension profile.
sed 's/await request.respond/val borrow HttpExchange loan = rt borrow request; await request.respond/' \
  "$source" >"$work/loan.atto"
if "$dotnet" run -c Release --no-build --project "$compiler" -- \
  emit-http-actors-csharp "$work/loan.atto" --out "$work/rejected.cs" >"$work/rejected.log" 2>&1; then
  echo "The HTTP compiler admitted a loan across response await" >&2
  exit 1
fi
test ! -e "$work/rejected.cs"
grep -Fq NET_HTTP_ACTOR_UNSUPPORTED "$work/rejected.log"

sed 's/"X-Actor-Mode"/"Content-Length"/' "$source" >"$work/framing.atto"
if "$dotnet" run -c Release --no-build --project "$compiler" -- \
  emit-http-actors-csharp "$work/framing.atto" --out "$work/framing.cs" >"$work/framing.log" 2>&1; then
  echo "The HTTP compiler let an actor override transport-owned framing" >&2
  exit 1
fi
test ! -e "$work/framing.cs"
grep -Fq 'invalid or transport-owned HTTP response header' "$work/framing.log"

# A unary return must match the nominal receives/sends contract. Explicit
# respond/claim cannot co-exist with the typed return authority.
sed 's/receives HttpRequest sends HttpResponse/receives String sends HttpResponse/'   "$source" > "$work/unary-wrong-type.atto"
sed 's/return http.response(200, "text\/plain; charset=utf-8", body);/mail.respond_with(body); return http.response(200, "text\/plain; charset=utf-8", body);/'   "$source" > "$work/unary-double-reply.atto"
for denied in "$work/unary-wrong-type.atto" "$work/unary-double-reply.atto"; do
  if "$dotnet" run -c Release --no-build --project "$compiler" --     emit-http-actors-csharp "$denied" --out "$work/denied-unary.cs" > "$work/denied-unary.log" 2>&1; then
    echo "The HTTP compiler admitted an invalid unary reply contract" >&2
    exit 1
  fi
  test ! -e "$work/denied-unary.cs"
  grep -Fq NET_HTTP_ACTOR_UNSUPPORTED "$work/denied-unary.log"
done

"$dotnet" publish verification/Ores.Net.HttpGuest -c Release -r "$rid" \
  -p:PublishAot=true -p:GeneratedHttpActors="$generated" -o "$work/native"
"$work/native/$executable"
