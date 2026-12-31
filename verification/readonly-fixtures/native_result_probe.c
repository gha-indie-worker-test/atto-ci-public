/* Independent result probe for the exact linked readonly fixture object.
 * No claim about allocation behavior, physical stack size or arbitrary guests. */
#include <stdint.h>
#include <stdio.h>
#if defined(ATTO_FORGE)
extern int64_t oresforge_entry(void);
static int result_ok(void) { return oresforge_entry() == 42; }
#elif defined(ATTO_CRANELIFT)
extern int32_t oreslang_scalar_entry(int64_t, int64_t, int64_t, int64_t, int64_t *);
static int result_ok(void) {
    int64_t out = -1;
    int32_t status = oreslang_scalar_entry(0, 0, 0, 0, &out);
    return status == 0 && out == 42;
}
#else
#error "select exact native guest ABI"
#endif
int main(void) {
    for (unsigned i = 0; i < 1000; ++i)
        if (!result_ok()) return 1;
    puts("READONLY_OBJECT_EXECUTION_PASS calls=1000 result=42");
    return 0;
}
