/* HOST_MODEL_ONLY: C reference, not emitted Atto code or a guest ABI. */
#include <stdint.h>
#include <stddef.h>
#ifndef __wasm__
#include <stdio.h>
#endif

typedef struct { uint8_t tag; uint64_t value; uint32_t flags; } Mixed;
_Static_assert(sizeof(Mixed) == 24 && _Alignof(Mixed) == 8, "reference ABI");
_Static_assert(offsetof(Mixed, tag) == 0 && offsetof(Mixed, value) == 8 && offsetof(Mixed, flags) == 16, "field offsets");
static const uint8_t offsets[] = {0, 8, 16};
static const uint8_t widths[] = {1, 8, 4};
static int store(uint8_t *bytes, uint64_t capacity, uint64_t count,
                 int64_t index, unsigned field, uint64_t value) {
    if (index < 0 || (uint64_t)index >= count || field >= 3 || count > capacity / 24) return 0;
    unsigned width = widths[field];
    if (width < 8 && value >> (width * 8)) return 0;
    uint64_t start = (uint64_t)index * 24 + offsets[field];
    for (unsigned b = 0; b < width; ++b) bytes[start + b] = (uint8_t)(value >> (8 * b));
    return 1;
}
static uint64_t get(const uint8_t *bytes, unsigned row, unsigned field) {
    uint64_t v = 0;
    for (unsigned b = 0; b < widths[field]; ++b)
        v |= (uint64_t)bytes[row * 24 + offsets[field] + b] << (8 * b);
    return v;
}
static uint64_t expected(Mixed row, unsigned field) {
    switch (field) { case 0: return row.tag; case 1: return row.value; default: return row.flags; }
}
static void update(Mixed *row, unsigned field, uint64_t v) {
    switch (field) { case 0: row->tag = (uint8_t)v; break; case 1: row->value = v; break; default: row->flags = (uint32_t)v; }
}
static void init(uint8_t *bytes, Mixed *rows) {
    for (unsigned i = 0; i < 72; ++i) bytes[i] = 0xa5;
    for (unsigned i = 0; i < 3; ++i) {
        rows[i].tag = (uint8_t)(i + 1); rows[i].value = UINT64_MAX - i; rows[i].flags = 0x12345678u + i;
        for (unsigned f = 0; f < 3; ++f) (void)store(bytes, 72, 3, i, f, expected(rows[i], f));
    }
}
static int matches(const uint8_t *bytes, const Mixed *rows) {
    for (unsigned i = 0; i < 3; ++i) {
        for (unsigned f = 0; f < 3; ++f) if (get(bytes, i, f) != expected(rows[i], f)) return 0;
        for (unsigned b = 1; b < 8; ++b) if (bytes[24*i+b] != 0xa5) return 0;
        for (unsigned b = 20; b < 24; ++b) if (bytes[24*i+b] != 0xa5) return 0;
    }
    return 1;
}
int run_layout_checks(void) {
    uint8_t bytes[72]; Mixed rows[3]; int passed = 0;
    const uint64_t patterns[] = {0, 1, 0x55, 0xaa, 0x7fffffffffffffffULL, UINT64_MAX};
    for (unsigned i = 0; i < 3; ++i) for (unsigned f = 0; f < 3; ++f)
        for (unsigned p = 0; p < 6; ++p) {
            init(bytes, rows);
            uint64_t v = patterns[p];
            if (f == 0) v &= UINT8_MAX;
            if (f == 2) v &= UINT32_MAX;
            Mixed whole = rows[i]; update(&whole, f, v); rows[i] = whole;
            if (!store(bytes, sizeof(bytes), 3, i, f, v) || !matches(bytes, rows)) return -1;
            ++passed;
        }
    init(bytes, rows);
#define DENY(cap,n,i,f,v) do { if (store(bytes,cap,n,i,f,v) || !matches(bytes,rows)) return -2; ++passed; } while (0)
    DENY(72,3,-1,0,0); DENY(72,3,3,0,0); DENY(72,3,INT64_MAX,0,0);
    DENY(72,3,0,3,0); DENY(72,3,0,0,256); DENY(72,3,0,2,UINT64_C(4294967296));
    DENY(71,3,0,1,0); DENY(72,UINT64_MAX,0,1,0); DENY(72,0,0,1,0);
#undef DENY
    return passed;
}
#ifndef __wasm__
int main(void) { int n = run_layout_checks(); printf("HOST_MODEL_ONLY cases=%d\n", n); return n == 63 ? 0 : 1; }
#endif
