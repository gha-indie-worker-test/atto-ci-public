# Checked String scalar snapshots (v1 proposal)

**Status: proposed portable target.** The shared Atto standard-library text conversion and strict JSON sources already require a Unicode scalar snapshot. This proposal records the companion checked conversion contract used by the native CLI candidates; the array replacement they also use is in [owned array slot replacement](array-slot-replacement-v1.md); it does not amend the existing Unicode/ownership decisions or certify a backend from parser acceptance.

## String scalar operations

```atto
val source = "café 😀";
val points = source.codepoints();
val Result<String, Error> decoded = String.from_codepoints(borrow! points);
```

`String.codepoints()` creates a fresh, owned `Array<int>` of Unicode scalar values in source order. It is an allocator-facing operation. It does not return UTF-8 bytes, UTF-16 code units, grapheme clusters, or a loan into the String's storage. A valid input containing an astral scalar contributes exactly one element. Embedded U+0000 is a valid scalar and is preserved. No normalization, replacement characters, case mapping, or locale-dependent transformation is implicit.

The elements are the numeric values of the same scalars, in the same order, that iterating or spreading the String yields as `char` under [collection slices and spread](collection-slice-spread-v1.md). `Array<int>` is a numeric snapshot for codecs and parsers, not a second definition of a text element: `str[i]` and `[...str]` keep yielding `char`.

An invalid host String representation must fail at its trusted admission/conversion boundary; it must not expose a lone surrogate as successful portable text.

`String.from_codepoints(borrow! Array<int> points) -> Result<String, Error>` accepts only Unicode scalars in `0..=0x10FFFF`, excluding `0xD800..=0xDFFF`. It validates the input and the representable encoded length before committing an owned UTF-8 String. Empty input returns the empty String. Invalid scalar inputs return an ordinary checked Error; a backend may add a stable diagnostic subtype, but cannot silently substitute U+FFFD, truncate, reinterpret signed elements as bytes, or return a successful empty result. A checked resource failure or fatal allocator outcome follows the existing allocation policy. The borrowed scalar array remains valid and unchanged after either ordinary outcome.

Conversion must obey the existing region, ownership, allocation and effect contracts. Neither operation implies host GC or reflection. AOT code may call a trusted bounded codec operating on the verified scalar and String representations, without exposing raw memory addresses as guest values.

## Acceptance and evidence

Use the same actual guest source for empty and mixed ASCII/multibyte/astral/NUL round trips, invalid scalar integers (negative, surrogates, above Unicode) and independent mutable scalar snapshots. Execute source-compiled AOT artifacts, preserve region and allocation accounting, and verify sanitizer coverage for native profiles. No source-free model or successful typecheck substitutes for guest execution. Tests must retain exact source, compiler and runtime commits and executable identities; each backend reports its own status.

The `atto-common-source` `std/json_text_object` module uses these operations for strict bounded JSON text-object parsing and serialization. The shared fixture is `fixtures/string-scalar-snapshot-v1` in [atto-platform-conformance#2479](https://github.com/atto-lang/atto-platform-conformance/pull/2479). Its execution receipts belong with that fixture; this document certifies no backend.
