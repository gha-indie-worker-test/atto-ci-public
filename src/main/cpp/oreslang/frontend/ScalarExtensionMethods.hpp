#pragma once
// Extension methods on int and bool (atto-spec S-64, draft):
//
//     extension mtd (int self) is_even(): bool { ... }
//     import extension is_odd from "./ints.atto";
//     n.is_even()
//
// The parser turns each declaration into one ordinary static function under a
// name source cannot spell. This pass runs per file once aliases are resolved,
// or once every file is loaded if the file has imports. It types each
// member-call receiver and rewrites a match into a plain Call. The
// existing ownership and scalar passes then check that Call like any other, so
// a typing mistake here can only cause a rejection.
#include "oreslang/frontend/ArraySignatures.hpp"
#include "oreslang/frontend/Parser.hpp"

#include <algorithm>
#include <map>
#include <set>
#include <stdexcept>
#include <string>
#include <string_view>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

namespace oreslang::scalar_extensions {

inline constexpr std::string_view function_prefix = "$extension$";

inline std::string function_name(const std::string& method) {
    return std::string(function_prefix) + method;
}

inline bool reserved_method_name(std::string_view name) {
    return name == "call" || name == "apply" || name == "init" || name == "receive";
}

inline bool generic_or_runtime_type(std::string_view name) {
    static constexpr std::string_view names[] = {
        "void", "Option", "Result", "ActorRef", "ActorMail", "Future", "Task", "fnc"};
    return std::find(std::begin(names), std::end(names), name) != std::end(names);
}

[[noreturn]] inline void fail(const std::string& message, std::size_t offset) {
    throw std::runtime_error(message + " at byte " + std::to_string(offset));
}

// What a file sees of other files, keyed by the importing file's spelling.
struct Imports {
    struct Extension {
        std::string call_name;
        const Function* function = nullptr;
    };
    std::map<std::string, std::vector<Extension>> extensions;
    std::map<std::string, std::vector<const Function*>> functions; // and "Class.method"
    std::map<std::string, const ClassDecl*> classes;
    std::vector<NativeSumType> sums;
};

inline const Function* declaration(const Program& program, const std::string& method) {
    const auto name = function_name(method);
    for (const auto& fn : program.functions)
        if (fn.name == name && !fn.parameters.empty()) return &fn;
    throw std::runtime_error("internal missing extension function");
}

inline const char* type_name(ScalarType type) {
    return type == ScalarType::I64 ? "int" : type == ScalarType::Bool ? "bool" : "string";
}

class CallLowering {
public:
    CallLowering(Program& program, const std::vector<NativeSumType>& sums, Imports imports = {})
        : program_(program), sums_(sums), imports_(std::move(imports)),
          pending_(program.scalar_extensions.pending) {}

    void run() {
        const auto& declared = program_.scalar_extensions.declared;
        if (declared.empty() && imports_.extensions.empty() && pending_.empty()) return;
        for (const auto& fn : program_.functions) {
            // One name, one extension or free function per file.
            const auto clash = declared.find(fn.name);
            if (clash != declared.end() && fn.method_owner.empty())
                fail("E_DUPLICATE: '" + fn.name +
                     "' is declared as both a function and an extension method",
                     std::max(clash->second.offset, fn.offset));
            signatures_.emplace(std::make_pair(fn.name, fn.parameters.size()), Signature{&fn, false});
            function_names_.insert(fn.name);
        }
        for (const auto& cls : program_.classes) classes_.emplace(cls.name, Nominal{&cls, false});
        for (const auto& [name, overloads] : imports_.functions) {
            function_names_.insert(name);
            for (const auto* fn : overloads)
                signatures_.emplace(std::make_pair(name, fn->parameters.size()), Signature{fn, true});
        }
        for (const auto& [name, cls] : imports_.classes) classes_.emplace(name, Nominal{cls, true});
        // Two active extensions may share a name only for different receivers.
        extensions_ = imports_.extensions;
        for (const auto& [name, active] : extensions_)
            for (const auto& [call_name, fn] : active)
                signatures_.emplace(std::make_pair(call_name, fn->parameters.size()), Signature{fn, true});
        for (const auto& [name, entry] : declared) {
            const auto* own = declaration(program_, name);
            auto& active = extensions_[name];
            for (const auto& other : active)
                if (receiver_type(other) == own->parameters.front().scalar_type)
                    fail("E_DUPLICATE: extension method '" + name + "' on " +
                         type_name(receiver_type(other)) + " is both declared and imported",
                         entry.offset);
            active.push_back({own->name, own});
        }

        for (auto& cls : program_.classes) {
            Scope scope;
            for (std::size_t i = 0; i < cls.constructor_parameters.size(); ++i)
                scope[cls.constructor_parameters[i]] =
                    i < cls.constructor_parameter_types.size()
                        ? scalar(cls.constructor_parameter_types[i]) : Type{};
            for (auto& field : cls.fields) expression(field.initializer_expression, scope);
        }
        for (auto& fn : program_.functions) function(fn, {});
        for (auto& actor : program_.actors) {
            Scope scope;
            for (auto& field : actor.fields) {
                expression(field.initializer, scope);
                scope[field.name] = binding_type(field, scope);
            }
            if (actor.on_start) function(*actor.on_start, scope);
            function(actor.on_message, std::move(scope));
        }
        if (!pending_.empty())
            fail("E_UNSUPPORTED: extension calls are not supported in this position",
                 *pending_.begin());
    }

private:
    struct Type {
        enum class Kind { Unknown, Scalar, Class, Array, Sum };
        Kind kind = Kind::Unknown;
        ScalarType scalar = ScalarType::I64; // Scalar, or a scalar Array element
        std::string name;                    // Class, Sum, or a record Array element
    };
    using Scope = std::unordered_map<std::string, Type>;
    // `foreign` declarations name their class types from another file.
    struct Signature { const Function* function; bool foreign; };
    struct Nominal { const ClassDecl* declaration; bool foreign; };

    static ScalarType receiver_type(const Imports::Extension& extension) {
        return extension.function->parameters.front().scalar_type;
    }

    static Type visible(Type type, bool foreign) {
        const bool names_class = type.kind == Type::Kind::Class ||
            (type.kind == Type::Kind::Array && !type.name.empty());
        return foreign && names_class ? Type{} : type;
    }

    static Type scalar(ScalarType type) { return {Type::Kind::Scalar, type, {}}; }
    static Type nominal(Type::Kind kind, const std::string& name) {
        return {kind, ScalarType::I64, name};
    }
    static Type element_type(const Type& array) {
        return array.name.empty() ? scalar(array.scalar) : nominal(Type::Kind::Class, array.name);
    }

    // Shared by locals, class fields and actor fields.
    template <typename Slot>
    static Type slot_type(const Slot& slot) {
        if (slot.int_array)
            return {Type::Kind::Array, slot.array_element_type, slot.array_record_class};
        if (!slot.class_name.empty()) return nominal(Type::Kind::Class, slot.class_name);
        if (!slot.sum_type.empty()) return nominal(Type::Kind::Sum, slot.sum_type);
        return scalar(slot.scalar_type);
    }

    Type binding_type(const LocalBinding& binding, const Scope& scope) const {
        if (binding.native_box_i64) return {};
        const Type declared = slot_type(binding);
        if (declared.kind == Type::Kind::Scalar && binding.inferred_scalar)
            return binding.initializer ? type_of(*binding.initializer, scope) : Type{};
        return declared;
    }

    static Type result_type(const Signature& signature) {
        return visible(result_type(*signature.function), signature.foreign);
    }

    static Type result_type(const Function& fn) {
        if (fn.returns_void || fn.async_source_i64 || !fn.generic_parameters.empty()) return {};
        if (!fn.return_class.empty()) return nominal(Type::Kind::Class, fn.return_class);
        if (!fn.return_sum.empty()) return nominal(Type::Kind::Sum, fn.return_sum);
        return scalar(fn.return_type);
    }

    static Type parameter_type(const Parameter& parameter) {
        if (!parameter.generic_type.empty()) return {};
        if (!parameter.class_name.empty())
            return nominal(Type::Kind::Class, parameter.class_name);
        if (!parameter.sum_type.empty()) return nominal(Type::Kind::Sum, parameter.sum_type);
        return scalar(parameter.scalar_type);
    }

    // Unknown means "leave this call alone", never "assume int".
    Type type_of(const Expression& e, const Scope& scope) const {
        using K = Expression::Kind;
        switch (e.kind) {
            case K::Integer: case K::Negate: case K::Abs: case K::Subtract:
            case K::Multiply: case K::Divide: case K::Remainder: case K::Modulo:
            case K::BitAnd: case K::BitXor: case K::ShiftLeft: case K::ShiftRight:
            case K::ShiftUnsignedRight: case K::ClosedRecur:
                return scalar(ScalarType::I64);
            case K::Boolean: case K::LogicalNot: case K::Equal: case K::NotEqual:
            case K::Less: case K::LessEqual: case K::Greater: case K::GreaterEqual:
            case K::LogicalAnd: case K::LogicalOr: case K::LogicalXor:
                return scalar(ScalarType::Bool);
            case K::String: return scalar(ScalarType::String);
            case K::Cast: return scalar(e.cast_target);
            case K::Variable: {
                if (e.native_box_read) return scalar(ScalarType::I64);
                const auto found = scope.find(e.name);
                return found == scope.end() ? Type{} : found->second;
            }
            case K::Add: case K::Copy: case K::DeepCopy: case K::Take:
            case K::Share: case K::Borrow: case K::BorrowMut:
                return e.left ? type_of(*e.left, scope) : Type{};
            case K::Conditional:
                return e.when_true ? type_of(*e.when_true, scope) : Type{};
            case K::RecordConstruct: return nominal(Type::Kind::Class, e.name);
            case K::Call: {
                if (e.name == array_signatures::kCodepoints || e.name.rfind(array_signatures::kLiteral, 0) == 0)
                    return {Type::Kind::Array, ScalarType::I64, {}};
                const auto found = signatures_.find({e.name, e.arguments.size()});
                return found == signatures_.end() ? Type{} : result_type(found->second);
            }
            case K::Field: {
                if (!e.left) return {};
                const Type owner = type_of(*e.left, scope);
                if (owner.kind == Type::Kind::Array && e.name == "size")
                    return scalar(ScalarType::I64);
                const auto cls = owner.kind == Type::Kind::Class
                    ? classes_.find(owner.name) : classes_.end();
                if (cls == classes_.end()) return {};
                for (const auto& field : cls->second.declaration->fields)
                    if (field.name == e.name)
                        return visible(slot_type(field), cls->second.foreign);
                return {};
            }
            case K::ArrayCall: {
                if (!e.left) return {};
                const Type owner = type_of(*e.left, scope);
                if (owner.kind == Type::Kind::Array)
                    return e.name == "get" ? element_type(owner) : Type{};
                if (owner.kind == Type::Kind::Class) {
                    const auto found = signatures_.find(
                        {owner.name + "." + e.name, e.arguments.size() + 1});
                    return found == signatures_.end() ? Type{} : result_type(found->second);
                }
                if (owner.kind != Type::Kind::Sum) return {};
                if (e.name == "is_some" || e.name == "is_none" ||
                        e.name == "is_ok" || e.name == "is_err")
                    return scalar(ScalarType::Bool);
                if (e.name == "unwrap" || e.name == "unwrap_or" || e.name == "expect")
                    for (const auto* sums : {&sums_, &imports_.sums})
                        for (const auto& sum : *sums)
                            if (sum.name == owner.name)
                                return sum.value_class.empty()
                                    ? scalar(sum.value_type)
                                    : nominal(Type::Kind::Class, sum.value_class);
                return {};
            }
            default: return {};
        }
    }

    void expression(std::unique_ptr<Expression>& slot, const Scope& scope) {
        if (!slot) return;
        Expression& e = *slot;
        for (auto* child : {&e.left, &e.right, &e.condition, &e.condition_lhs,
                            &e.condition_rhs, &e.when_true, &e.when_false})
            expression(*child, scope);
        for (auto& argument : e.arguments) expression(argument, scope);

        if (e.kind == Expression::Kind::Call) {
            if (extensions_.count(e.name) && !function_names_.count(e.name))
                fail("E_UNBOUND: '" + e.name + "' is an extension method; call it as receiver." +
                     e.name + "(...)", e.offset);
            return;
        }
        const bool called = e.kind == Expression::Kind::ArrayCall;
        if ((!called && e.kind != Expression::Kind::Field) || !e.left) return;
        const bool extension_only = pending_.count(e.member_offset) != 0;
        const bool declared = extensions_.count(e.name) != 0;

        // Members win on every type that has them. int and bool have none here.
        const Type receiver = type_of(*e.left, scope);
        if (receiver.kind != Type::Kind::Scalar ||
                (receiver.scalar == ScalarType::String && !declared) ||
                e.name == "contains_literal" || e.name == "split_literal") {
            if (extension_only && (receiver.kind == Type::Kind::Class || receiver.kind == Type::Kind::Array)) {
                pending_.erase(e.member_offset); // an ordinary member; see InferredOwners.hpp
                return;
            }
            if (extension_only)
                fail("E_TYPE: '" + e.name + "' needs a receiver whose type is known to be int or bool here",
                     e.member_offset);
            return;
        }
        if (!declared)
            fail("E_TYPE: unknown member '" + e.name + "' on " + type_name(receiver.scalar),
                 e.member_offset);
        const auto& active = extensions_.at(e.name);
        const auto match = std::find_if(active.begin(), active.end(),
            [&](const auto& extension) { return receiver_type(extension) == receiver.scalar; });
        if (match == active.end())
            fail("E_TYPE: extension method '" + e.name + "' is declared for " +
                 (active.size() > 1 ? "int and bool" : type_name(receiver_type(active.front()))) +
                 ", not " + type_name(receiver.scalar), e.member_offset);
        const Function& target = *match->function;
        if (!called)
            fail("E_UNSUPPORTED: '" + e.name + "' is an extension method; call it with ()",
                 e.member_offset);
        if (target.parameters.size() != e.arguments.size() + 1)
            fail("E_ARITY: extension method '" + e.name + "' takes " +
                 std::to_string(target.parameters.size() - 1) + " argument(s), got " +
                 std::to_string(e.arguments.size()), e.member_offset);

        pending_.erase(e.member_offset);
        auto call = std::make_unique<Expression>();
        call->kind = Expression::Kind::Call;
        call->offset = e.offset;
        call->name = match->call_name;
        call->arguments.push_back(std::move(e.left));
        call->argument_names = std::move(e.argument_names);
        call->argument_names.resize(e.arguments.size());
        call->argument_names.insert(call->argument_names.begin(), std::string{});
        for (auto& argument : e.arguments) call->arguments.push_back(std::move(argument));
        slot = std::move(call);
    }

    void binding(LocalBinding& local, Scope& scope) {
        expression(local.initializer, scope);
        for (auto& argument : local.constructor_arguments) expression(argument, scope);
        scope[local.name] = binding_type(local, scope);
    }

    void statements(std::vector<Statement>& items, Scope& scope) {
        for (auto& item : items) {
            Scope inner = scope;
            if (item.kind == Statement::Kind::ForEach && item.branch_local) {
                expression(item.expression, scope);
                const Type source = item.expression ? type_of(*item.expression, scope) : Type{};
                inner[item.branch_local->name] =
                    source.kind == Type::Kind::Array ? element_type(source) : Type{};
            } else if (item.kind == Statement::Kind::ForIndex && item.branch_local) {
                expression(item.branch_local->initializer, scope);
                inner[item.branch_local->name] = scalar(ScalarType::I64);
            } else if (item.branch_local) {
                binding(*item.branch_local, scope);
                inner = scope;
            }
            if (item.kind != Statement::Kind::ForEach) expression(item.expression, inner);
            for (auto* child : {&item.condition, &item.condition_lhs, &item.condition_rhs,
                                &item.loop_step, &item.array_commit_length})
                expression(*child, inner);
            for (auto& value : item.array_commit_values) expression(value, inner);
            Scope otherwise = inner;
            statements(item.then_statements, inner);
            statements(item.else_statements, otherwise);
        }
    }

    void function(Function& fn, Scope scope) {
        for (const auto& parameter : fn.parameters)
            scope[parameter.name] = parameter_type(parameter);
        for (auto& local : fn.locals) binding(local, scope);
        statements(fn.statements, scope);
        statements(fn.caught_throw_defers, scope);
        expression(fn.caught_throw_value, scope);
        if (!fn.catch_binding.empty()) scope[fn.catch_binding] = scalar(ScalarType::I64);
        for (auto& guard : fn.early_returns)
            for (auto* child : {&guard.condition, &guard.lhs, &guard.rhs, &guard.result})
                expression(*child, scope);
        for (auto& write : fn.actor_field_writes) {
            expression(write.expression, scope);
            if (write.binds_local) scope[write.field] = scalar(ScalarType::I64);
        }
        expression(fn.result, scope);
        for (auto& send : fn.actor_sends) expression(send.payload, scope);
    }

    Program& program_;
    const std::vector<NativeSumType>& sums_;
    Imports imports_;
    std::set<std::size_t> pending_;
    std::map<std::string, std::vector<Imports::Extension>> extensions_; // active, by name
    std::map<std::pair<std::string, std::size_t>, Signature> signatures_;
    std::unordered_set<std::string> function_names_;
    std::unordered_map<std::string, Nominal> classes_;
};

} // namespace oreslang::scalar_extensions
