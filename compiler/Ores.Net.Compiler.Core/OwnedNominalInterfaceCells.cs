using System.Globalization;

namespace Ores.Net.Compiler;

// Where an actor keeps a value whose type is an interface: a number that says
// which class the value is, then the value as that class is kept.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private readonly SortedSet<string> interfaceCells = new(StringComparer.Ordinal);

        // The functions that store a value of this type, or null if it is not an interface.
        private string? InterfaceCells(NominalType type)
        {
            if (type.Argument is not null || !classes.TryGetValue(type.Name, out Class? owner) || !owner.Interface) return null;
            interfaceCells.Add(owner.Name);
            return "Cells_" + TypeIdentifier(owner.Name);
        }

        private Class[] Implementers(Class contract) => [.. classes.Values
            .Where(owner => !owner.Interface && ContractsOf(owner).Contains(contract))];

        // The classes that a generic class becomes are found while bodies are
        // compiled, which is too late to decide how a value is kept. So this
        // reads the header of every generic class, used or not.
        private bool HasGenericImplementer(Class contract)
        {
            var names = new HashSet<string>(StringComparer.Ordinal) { instanceOf.GetValueOrDefault(contract.Name, contract.Name) };
            bool Names(Template template)
            {
                List<Token> header = template.Scope.Tokens;
                for (int at = template.Body; header[at].Text is not ("as" or "{" or ""); at++)
                {
                    string word = header[at].Text;
                    if (aliases.ContainsKey((template.Scope, word)) || names.Contains(template.Scope.Canonical(word)) ||
                        header[at + 1].Text == "." && template.Scope.Imports.TryGetValue(word, out ResolvedSourceImport? imported) &&
                        names.Contains(sourceByIdentity[imported.TargetIdentity].Canonical(header[at + 2].Text))) return true;
                }
                return false;
            }
            for (int known = 0; known != names.Count;)
            {
                known = names.Count;
                foreach (Class owner in classes.Values)
                    if (owner.Interface && owner.Interfaces.Any(parent => names.Contains(instanceOf.GetValueOrDefault(parent.Name, parent.Name))))
                        names.Add(instanceOf.GetValueOrDefault(owner.Name, owner.Name));
                foreach (var (name, template) in templates)
                    if (template.Kind == TemplateKind.Interface && Names(template)) names.Add(name);
            }
            return templates.Values.Any(template => template.Kind == TemplateKind.Class && Names(template));
        }

        private void EmitInterfaceCells()
        {
            foreach (string name in interfaceCells)
            {
                Class contract = classes[name];
                Class[] known = Implementers(contract);
                if (!known.All(Storable)) throw Error("TYPE", $"internal: a class that implements {SourceName(name)} cannot be stored");
                string type = TypeIdentifier(name);
                Line(0, $"internal static class Cells_{type}");
                Line(0, "{");
                Line(1, $"internal static void Write(StringBuilder cells, {type} value)");
                Line(1, "{");
                Line(2, "switch (value)");
                Line(2, "{");
                for (int at = 0; at < known.Length; at++)
                    Line(3, $"case {TypeIdentifier(known[at].Name)} known: GuestCells.Write(cells, {at.ToString(CultureInfo.InvariantCulture)}L); known.Write(cells); return;");
                Line(3, "default: throw new InvalidOperationException(\"unknown class of an interface value\");");
                Line(2, "}");
                Line(1, "}");
                Line(1, $"internal static {type} Read(ref ReadOnlySpan<char> cells) => GuestCells.ReadInt(ref cells) switch");
                Line(1, "{");
                for (int at = 0; at < known.Length; at++)
                    Line(2, $"{at.ToString(CultureInfo.InvariantCulture)}L => {TypeIdentifier(known[at].Name)}.Read(ref cells),");
                Line(2, "_ => throw new InvalidOperationException(\"unknown class of an interface value\")");
                Line(1, "};");
                Line(0, "}");
            }
        }
    }
}
