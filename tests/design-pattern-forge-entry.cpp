#include <cstdint>
#include <cstdio>
extern "C" std::int64_t oresforge_entry();
int main(int argc, char** argv) {
  if (argc != 2) return 64;
  const auto result = oresforge_entry();
  FILE* out = std::fopen(argv[1], "wb");
  if (!out) return 65;
  const bool ok = std::fprintf(out, "%lld\n", static_cast<long long>(result)) > 0;
  const int closed = std::fclose(out);
  return ok && closed == 0 && std::fflush(stdout) == 0 ? 0 : 66;
}
