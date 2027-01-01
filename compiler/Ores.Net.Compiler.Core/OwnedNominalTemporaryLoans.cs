namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private bool IsProvenBorrowTemporary(Value value)
        {
            // Owned is produced by checked constructors, owning results and
            // verified extraction of an independent owning payload. A projected
            // Borrow with no tracked place cannot use this proof. Similarly an
            // explicit consuming/share action is not an implicit read loan.
            return value.Mode == Access.Owned && value.Path.Length == 0 &&
                !value.ExplicitOwnershipTransfer && !value.Type.Shared &&
                HasManagedTemporaryStorage(value.Type, new HashSet<NominalType>());
        }

        private bool HasManagedTemporaryStorage(NominalType type, HashSet<NominalType> path)
        {
            if (type.Copy || type.Void || type.Function || type == BytesType || type == ErrorValue || type.Inverted) return true;
            // An enum can contain itself; its other fields decide.
            if (!path.Add(type)) return type.OwningEnum;
            try
            {
                if (type.OwningEnum) return EnumFields(type).All(field => HasManagedTemporaryStorage(field, path));
                // The task scope, not the receipt, ends what a Future waits for.
                if (type.Name == "Future") return HasManagedTemporaryStorage(type.Argument!, path);
                // Closed CLR storage: no socket, provider lease or opaque external destructor may escape temporary cleanup.
                // SourceBytes owns a bounded managed byte array; provider
                // operations synchronously check/copy its contents.
                // SharedIdentity is a managed, immutable wrapper. Its frozen
                // target cannot contain an owning external resource or mutable
                // field. A fresh enclosing owner can retain this handle while
                // borrowed without exposing the owner's storage through it.
                if (type.Shared)
                    return classes.TryGetValue(type.Argument!.Name, out Class? frozen) &&
                        !frozen.Interface && !frozen.ActorState && Frozen(frozen);
                if (type.Array || type.Option)
                    return HasManagedTemporaryStorage(type.Argument!, path);
                if (type.Result)
                    return HasManagedTemporaryStorage(type.Argument!, path) &&
                        HasManagedTemporaryStorage(type.Error!, path);
                return classes.TryGetValue(type.Name, out Class? declaration) &&
                    !declaration.Interface && !declaration.ActorState &&
                    declaration.Fields.All(field => HasManagedTemporaryStorage(field.Type, path));
            }
            finally { path.Remove(type); }
        }
    }
}
