/* Native/Wasm executable reference; not Atto compiler output. */
#include <stdint.h>
#define LIMIT UINT64_C(4294967296)
#define INVALID LIMIT
uint64_t checked_start(uint32_t base, uint64_t extent, uint32_t offset, uint32_t width) {
    if (!width || extent > LIMIT || (uint64_t)base + extent > LIMIT ||
        offset > extent || width > extent - offset) return INVALID;
    return (uint64_t)base + offset;
}
static uint8_t storage[64];
void reset_storage(void) { for (unsigned i = 0; i < 64; ++i) storage[i] = 0xa5; }
uint32_t peek_byte(uint32_t i) { return i < 64 ? storage[i] : 256; }
static int cell_ok(uint32_t off, uint32_t width) {
    return (width == 1 || width == 2 || width == 4 || width == 8) &&
        off % width == 0 && checked_start(0, sizeof storage, off, width) != INVALID;
}
/* Explicit little-endian reference encoding, independent of target-native ABI. */
uint32_t store_cell(uint32_t off, uint32_t width, uint64_t value) {
    if (!cell_ok(off, width)) return 0;
    for (uint32_t i = 0; i < width; ++i) storage[off + i] = (uint8_t)(value >> (8 * i));
    return 1;
}
uint64_t load_cell(uint32_t off, uint32_t width) {
    if (!cell_ok(off, width)) return 0; /* status is tested independently */
    uint64_t value = 0;
    for (uint32_t i = 0; i < width; ++i) value |= (uint64_t)storage[off + i] << (8 * i);
    return value;
}
#ifdef NATIVE_DRIVER
#include <stdio.h>
#include <inttypes.h>
int main(void) {
    char kind;
    while (scanf(" %c", &kind) == 1) {
        uint32_t base, off, width;
        uint64_t extent, value;
        if (kind == 'g') {
            if (scanf("%" SCNu32 " %" SCNu64 " %" SCNu32 " %" SCNu32, &base, &extent, &off, &width) != 4) return 2;
            printf("%" PRIu64 "\n", checked_start(base, extent, off, width));
        } else if (kind == 'm') {
            if (scanf("%" SCNu32 " %" SCNu32 " %" SCNu64, &off, &width, &value) != 3) return 2;
            reset_storage();
            uint32_t ok = store_cell(off, width, value);
            printf("%" PRIu32 ":%" PRIu64 ":", ok, load_cell(off, width));
            for (uint32_t i = 0; i < 64; ++i) printf("%02x", (unsigned)peek_byte(i));
            putchar('\n');
        } else return 2;
    }
    return ferror(stdin) || ferror(stdout) ? 3 : 0;
}
#endif
