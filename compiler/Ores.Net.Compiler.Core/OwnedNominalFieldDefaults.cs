namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private string ReadNominalFieldDefault(NominalType type)
        {
            Expect("new");
            if (ReadType() != type)
                throw Error("INIT", "nominal field initializer must construct its declared type");
            Expect("(");
            Expect(")");
            // The complete declaration inventory is validated before emitting
            // this construction. Each object initializes a fresh field owner.
            return $"new {TypeCode(type)}()";
        }

        private void ValidateNominalFieldDefaults()
        {
            var complete = new HashSet<Class>();
            var path = new HashSet<Class>();
            void ProveFreshDefaults(Class owner)
            {
                if (complete.Contains(owner)) return;
                if (path.Count >= MaxDepth || !path.Add(owner))
                    throw Error("INIT", "recursive nominal field default allocation");
                foreach (Field field in owner.Fields.Where(field => field.FreshNominalDefault))
                {
                    SwitchScope(sourceByIdentity[owner.Unit]);
                    if (field.Type.Argument is not null || !classes.TryGetValue(field.Type.Name, out Class? target) ||
                        target.Unit != owner.Unit || target.Interface || target.ActorState ||
                        target.Constructors.Count != 0 ||
                        target.Fields.Any(member => member.Default is null || member.Type.Channel))
                        throw Error("INIT", "nominal field default requires a proven local zero-argument fresh constructor");
                    ProveFreshDefaults(target);
                }
                path.Remove(owner);
                complete.Add(owner);
            }
            foreach (Class owner in classes.Values)
                if (owner.Fields.Any(field => field.FreshNominalDefault)) ProveFreshDefaults(owner);
        }
    }
}
