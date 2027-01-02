# Sourced by the build scripts for native actor code. Needs $root, the repository.
# Sets rid and oresnet, and gives native_object.
#
# ORESNET may name a built oresnet.dll or oresnet; otherwise it is built here.
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) rid=osx-arm64 ;;
  Darwin-x86_64) rid=osx-x64 ;;
  Linux-x86_64) rid=linux-x64 ;;
  Linux-aarch64) rid=linux-arm64 ;;
  *) echo "no native actor support for $(uname -sm)" >&2; exit 2 ;;
esac
version=10.0.15
ilc="${NUGET_PACKAGES:-$HOME/.nuget/packages}/runtime.$rid.microsoft.dotnet.ilcompiler/$version/tools/ilc"
[[ -x "$ilc" ]] || {
  echo "missing the .NET native compiler $version; get it with:" >&2
  echo "  dotnet restore verification/Ores.Net.ActorImageProbe -r $rid" >&2
  exit 2
}
sdk="$(cd "$root" && dotnet --version)"
sdks="$(dotnet --list-sdks | awk -v want="$sdk" '$1 == want { sub(/^[^[]*\[/, ""); sub(/\]$/, ""); print; exit }')"
csc="$sdks/$sdk/Roslyn/bincore/csc.dll"
[[ -f "$csc" ]] || { echo "missing the C# compiler: $csc" >&2; exit 2; }
case "${ORESNET:-}" in
  '') oresnet=(dotnet run --project "$root/compiler/Ores.Net.Compiler" -c Release --) ;;
  *.dll) oresnet=(dotnet "$ORESNET") ;;
  *) oresnet=("$ORESNET") ;;
esac

# Compiles Actor.cs in the current directory to image.o, with System.cs in place of the .NET
# class library, and lists its functions in exports.txt. The names are fixed, because the
# compilers and the linker record them in their output.
# Expected warnings: an actor without arithmetic, and one that compares a field with itself.
native_object() {
  cp "$root/native/actor-image/System.cs" "$root/native/actor-image/runtime-stubs.c" .
  dotnet "$csc" -nologo -noconfig -nostdlib -unsafe -nowarn:CS0219,CS1718,CS8500 -optimize -target:library -deterministic \
    -pathmap:"$PWD=/image" -runtimemetadataversion:v4.0.30319 -out:image.dll System.cs Actor.cs >&2
  "$ilc" image.dll --systemmodule image --nativelib -O --noscan -o image.o \
    --exportsfile exports.txt --export-unmanaged-entrypoints --generateunmanagedentrypoints:image >&2
}
