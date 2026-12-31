#include <cstdint>
#include <cstdio>
#ifdef ATTO_PATTERN_STRING_RUNTIME
#include "NativeStringRegion.h"
#endif
extern "C" std::int64_t __oreslang_guest_main();
int main(int argc, char** argv) {
  if (argc != 2) return 64;
  #ifdef ATTO_PATTERN_STRING_RUNTIME
  if (ores_string_region_begin(1) != 0) return 67;
  #endif
  const auto result = __oreslang_guest_main();
  #ifdef ATTO_PATTERN_STRING_RUNTIME
  if (ores_string_region_end() != 0) return 68;
  #endif
  FILE* out = std::fopen(argv[1], "wb");
  if (!out) return 65;
  const bool ok = std::fprintf(out, "%lld\n", static_cast<long long>(result)) > 0;
  const int closed = std::fclose(out);
  return ok && closed == 0 && std::fflush(stdout) == 0 ? 0 : 66;
}
