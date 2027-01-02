namespace Ores.Net.Compiler;

/// <summary>
/// Import-free spellings that name a type this compiler already knows under
/// another word. Lexers resolve them once, so no parser sees two spellings.
/// </summary>
public static class PrimitiveSpelling
{
    /// <summary>A name directly after '.' is a member, never a type.</summary>
    public static string Resolve(string word, bool afterDot) => afterDot ? word : word switch
    {
        "i64" or "int64" => "int",
        "int32" => "i32",
        _ => word
    };

    /// <summary>Sized number types, which no declaration may reuse as a name.</summary>
    public static bool IsSized(string word) => word is
        "i8" or "i16" or "i32" or "i64" or "int8" or "int16" or "int32" or "int64" or
        "u8" or "u16" or "u32" or "u64" or "uint8" or "uint16" or "uint32" or "uint64";
}
