/* Exercise the compiler's existing ABI. No general allocation or stack claim. */
#include <stdint.h>
#include <stdio.h>
#if defined(ATTO_FORGE)
extern int64_t oresforge_entry(void);
static int one(void) {
    int64_t v = oresforge_entry();
#if defined(ATTO_OVERFLOW)
    (void)v;
    return 0; /* Returning normally is always wrong for this trap fixture. */
#else
    return v == 42;
#endif
}
#elif defined(ATTO_CRANELIFT)
extern int32_t oreslang_scalar_entry(int64_t,int64_t,int64_t,int64_t,int64_t *);
static int one(void) {
    int64_t out = -123456789;
    int32_t s = oreslang_scalar_entry(0,0,0,0,&out);
#if defined(ATTO_OVERFLOW)
    return s == 1 && out == -123456789;
#else
    return s == 0 && out == 42;
#endif
}
#else
#error "select native ABI"
#endif
int main(void) {
    for (unsigned i=0;i<1000;++i) if(!one()) return 1;
#if defined(ATTO_OVERFLOW)
    puts("CHECKED_OVERFLOW_STATUS_PASS calls=1000 output_unchanged=1");
#else
    puts("CHECKED_SUBTRACTION_PASS calls=1000 result=42");
#endif
    return 0;
}
