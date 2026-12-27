#include <stdint.h>
int32_t oreslang_scalar_entry(int64_t a,int64_t b,int64_t c,int64_t d,int64_t *out){
    int64_t value;
    if(__builtin_mul_overflow(a,b,&value)){
#ifdef WRONG_INNER
        value=-91;
#else
        value=73;
#endif
    }
#ifdef EAGER_ZERO
    if(!d)return 2;
#endif
    if(__builtin_add_overflow(value,c,&value)||(value==INT64_MIN&&d==-1)){
#ifdef WRONG_OUTER
        *out=73;
#else
        *out=-91;
#endif
        return 0;
    }
    if(!d){
#ifdef CATCH_ZERO
        *out=-91;return 0;
#elif defined(WRITE_FAIL)
        *out=0;
#endif
        return 2;
    }
    *out=value/d;return 0;
}
