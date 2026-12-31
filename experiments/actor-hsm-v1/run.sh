set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fetch() {
  mkdir "$tmp/$1"
  curl --fail --silent --show-error --location --max-time 120 "https://codeload.github.com/atto-lang/atto-source.$1/tar.gz/$2" -o "$tmp/$1.tar.gz"
  tar -xzf "$tmp/$1.tar.gz" --strip-components=1 -C "$tmp/$1"
}
fetch java 0c21a9871f95f0873f055dedbf4e93f0f85cce49
fetch js a84264838a9597c54b863cae555b63883f5781c3
mkdir "$tmp/parser" "$tmp/classes"
ln -s "$tmp/java/src/main/java/dev" "$tmp/parser/dev"
java -m jdk.compiler/com.sun.tools.javac.Main -proc:none -sourcepath "$tmp/parser" -d "$tmp/classes" Inspect.java
JAVA_CLASSES="$tmp/classes" JS_FRONTEND="$tmp/js/src/compiler.mjs" node probe.mjs
cp measure.rs "$tmp/"
cd "$tmp"
curl -fsSL https://raw.githubusercontent.com/atto-lang/atto-common-source/a8beb29247a6f6d25ce26d169e005c3023884d41/experiments/transition-v1/machine.rs -o machine.rs
echo '603a31cefbb21f30283efe5b7b790dc5d1359823df0b96baeec412d8beeaa8cb  machine.rs' | sha256sum -c -
rustc --test --edition=2021 machine.rs -o reference
./reference
rustc -O --edition=2021 measure.rs -o measure
./measure
