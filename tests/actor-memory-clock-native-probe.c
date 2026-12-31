/* Native test shim; newline/tab framing is fixture-only, not a wire ABI. */
#include "../src/actor-memory-clock-v1.h"
#include <stdio.h>
#include <string.h>
#include <inttypes.h>
#include <stdlib.h>

int main(void) {
    char line[256];
    while (fgets(line, sizeof line, stdin)) {
        char *end = strchr(line, '\n');
        if (!end) return 2;
        *end = '\0';
        char *candidate = strchr(line, '\t');
        if (!candidate) return 2;
        *candidate++ = '\0';
        char *flags_text = strchr(candidate, '\t');
        if (!flags_text) return 2;
        *flags_text++ = '\0';
        char *flag_end;
        unsigned long flags = strtoul(flags_text, &flag_end, 10);
        if (*flag_end || flags > UINT32_MAX) return 2;
        atto_memory_clock_v1 state = {0, 0};
        if (strcmp(line, "-") != 0) {
            if (!atto_memory_clock_parse_v1((const unsigned char *)line,
                                           strlen(line), &state.tick)) return 2;
            state.initialized = 1;
        }
        int accepted = atto_memory_clock_admit_v1(&state,
            (const unsigned char *)candidate, strlen(candidate), (uint32_t)flags);
        if (printf("%d\t%" PRIu32 "\t%" PRIu64 "\n", accepted,
                   state.initialized, state.tick) < 0) return 2;
    }
    return ferror(stdin) ? 2 : 0;
}
