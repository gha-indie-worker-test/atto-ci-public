using System.Globalization;

namespace Ores.Net.Runtime;

/// <summary>Trusted launcher options shared by the typed source compiler and runtime.</summary>
public static class SourceWorkersPolicy
{
    public const int MaximumChildren = 4096;

    public static bool RequireExplicitSupervisor() => Environment.GetEnvironmentVariable("ATTO_REQUIRE_EXPLICIT_SUPERVISOR") switch
    {
        null or "0" => false,
        "1" => true,
        _ => throw new FormatException("E_SPAWN_POLICY: ATTO_REQUIRE_EXPLICIT_SUPERVISOR must be 0 or 1")
    };

    public static int ChildLimit(int ceiling = MaximumChildren)
    {
        if (ceiling is < 1 or > MaximumChildren) throw new ArgumentOutOfRangeException(nameof(ceiling));
        string? value = Environment.GetEnvironmentVariable("ATTO_WORKERS_MAX_CHILDREN");
        if (value is null) return ceiling;
        if (!int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out int limit) || limit < 1 || limit > ceiling ||
            limit.ToString(CultureInfo.InvariantCulture) != value)
            throw new FormatException($"E_SPAWN_POLICY: ATTO_WORKERS_MAX_CHILDREN must be in 1..{ceiling}");
        return limit;
    }
}
