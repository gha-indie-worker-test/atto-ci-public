#pragma once
// Constructors with a statement body.
//
// The parser splits such a body in three, in source order:
//   1. leading `if <params> { throw! ... }` checks  -> function `$check_C(params)`
//   2. `self.field = <pure expression of params>`    -> the field initializers
//   3. everything after that                         -> method `C.$fill(mut self, params)`
// So an object is only built after its checks passed, every field holds a value
// before `$fill` runs, and no code can see a partly built object.
//
// This pass adds the calls around each `new C(args)`. Arguments are evaluated
// once, before the checks. An object bound at the start of a function is built
// in place. Everywhere else `new C(args)` becomes a call to a generated
// function `$new_C`, so it runs exactly where the expression stood.
#include <algorithm>
#include <memory>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>

#include "oreslang/frontend/Parser.hpp"

namespace oreslang::constructor_bodies {

class Lowering {
public:
    explicit Lowering(Program& program) : program_(program) {
        for (const auto& cls : program.classes) classes_.emplace(cls.name, &cls);
    }

    void run() {
        const bool any = std::any_of(program_.classes.begin(), program_.classes.end(),
            [](const ClassDecl& cls) { return has_body(cls); });
        if (!any) return;
        for (auto& fn : program_.functions) function(fn);
        for (auto& actor : program_.actors) {
            for (auto& field : actor.fields) local(field);
            function(actor.on_message);
            if (actor.on_start) function(*actor.on_start);
        }
        for (auto& fn : factories_) program_.functions.push_back(std::move(fn));
    }

private:
    Program& program_;
    std::unordered_map<std::string, const ClassDecl*> classes_;
    std::size_t next_ = 0;
    std::vector<Function> factories_;
    std::unordered_set<std::string> made_;

    static bool has_body(const ClassDecl& cls) {
        return !cls.constructor_check.empty() || cls.constructor_fill;
    }
    const ClassDecl* with_body(const std::string& name) const {
        const auto found = classes_.find(name);
        return found != classes_.end() && has_body(*found->second) ? found->second : nullptr;
    }
    bool owns_arrays(const ClassDecl& cls) const {
        return std::any_of(cls.fields.begin(), cls.fields.end(), [&](const ClassField& field) {
            const auto nested = classes_.find(field.class_name);
            return field.int_array || (nested != classes_.end() && owns_arrays(*nested->second));
        });
    }
    static std::unique_ptr<Expression> node(Expression::Kind kind, std::size_t offset) {
        auto out = std::make_unique<Expression>();
        out->kind = kind;
        out->offset = offset;
        return out;
    }
    static std::unique_ptr<Expression> name(const std::string& text, std::size_t offset) {
        auto out = node(Expression::Kind::Variable, offset);
        out->name = text;
        return out;
    }
    std::string fresh(const char* prefix) { return prefix + std::to_string(next_++); }

    // Reading a literal twice is free. Anything else gets a local, so that it
    // is evaluated once and cannot change between the calls.
    std::vector<LocalBinding> evaluate_once(const ClassDecl& cls,
            std::vector<std::unique_ptr<Expression>>& arguments) {
        std::vector<LocalBinding> out;
        for (std::size_t i = 0; i < arguments.size(); ++i) {
            auto& argument = arguments[i];
            if (argument->kind == Expression::Kind::Integer || argument->kind == Expression::Kind::Boolean ||
                    argument->kind == Expression::Kind::String) continue;
            LocalBinding once;
            once.offset = argument->offset;
            once.name = fresh("$argument");
            once.scalar_type = cls.constructor_parameter_types[i];
            once.initializer = std::move(argument);
            argument = name(once.name, once.offset);
            out.push_back(std::move(once));
        }
        return out;
    }
    static std::vector<std::unique_ptr<Expression>> repeat(const std::vector<std::unique_ptr<Expression>>& arguments) {
        std::vector<std::unique_ptr<Expression>> out;
        for (const auto& argument : arguments) {
            auto copy = node(argument->kind, argument->offset);
            copy->integer = argument->integer;
            copy->boolean = argument->boolean;
            copy->name = argument->name;
            out.push_back(std::move(copy));
        }
        return out;
    }
    std::unique_ptr<Expression> check(const ClassDecl& cls,
            const std::vector<std::unique_ptr<Expression>>& arguments, std::size_t offset) {
        auto call = node(Expression::Kind::Call, offset);
        call->name = cls.constructor_check;
        call->arguments = repeat(arguments);
        return call;
    }
    LocalBinding effect(std::unique_ptr<Expression> call) {
        LocalBinding out;
        out.offset = call->offset;
        out.name = fresh("$effect_constructor");
        out.initializer = std::move(call);
        return out;
    }
    void require_arity(const ClassDecl& cls, std::size_t count) const {
        if (count != cls.constructor_parameters.size())
            throw std::runtime_error("native class constructor argument arity mismatch for '" + cls.name + "'");
    }

    // [arguments] [check] C c = new C(...) [c.$fill(...)]
    void construct(LocalBinding binding, const ClassDecl& cls, std::vector<LocalBinding>& out) {
        require_arity(cls, binding.constructor_arguments.size());
        for (auto& once : evaluate_once(cls, binding.constructor_arguments)) out.push_back(std::move(once));
        if (!cls.constructor_check.empty())
            out.push_back(effect(check(cls, binding.constructor_arguments, binding.offset)));
        std::unique_ptr<Expression> fill;
        if (cls.constructor_fill) {
            fill = node(Expression::Kind::ArrayCall, binding.offset);
            fill->name = "$fill";
            fill->left = name(binding.name, binding.offset);
            fill->arguments = repeat(binding.constructor_arguments);
        }
        binding.constructor_filled = cls.constructor_fill;
        out.push_back(std::move(binding));
        if (fill) out.push_back(effect(std::move(fill)));
    }

    // fnc $new_C(params): C { [check] C made = new C(params); [fill] return made; }
    std::string factory(const ClassDecl& cls, std::size_t offset) {
        const std::string called = "$new_" + cls.name;
        if (!made_.insert(cls.name).second) return called;
        Function fn;
        fn.name = called;
        fn.offset = offset;
        fn.return_class = cls.name;
        std::vector<std::unique_ptr<Expression>> arguments;
        for (std::size_t i = 0; i < cls.constructor_parameters.size(); ++i) {
            Parameter parameter;
            parameter.name = cls.constructor_parameters[i];
            parameter.scalar_type = cls.constructor_parameter_types[i];
            arguments.push_back(name(parameter.name, offset));
            fn.parameters.push_back(std::move(parameter));
        }
        if (!cls.constructor_fill && !owns_arrays(cls)) {
            if (!cls.constructor_check.empty()) fn.locals.push_back(effect(check(cls, arguments, offset)));
            fn.result = node(Expression::Kind::RecordConstruct, offset);
            fn.result->name = cls.name;
            fn.result->arguments = std::move(arguments);
        } else {
            LocalBinding made;
            made.offset = offset;
            made.name = "$made";
            made.class_name = cls.name;
            made.new_class = true;
            made.owner_mutable = true;
            made.constructor_arguments = std::move(arguments);
            fn.result = name(made.name, offset);
            construct(std::move(made), cls, fn.locals);
        }
        factories_.push_back(std::move(fn));
        return called;
    }

    void function(Function& fn) {
        std::vector<LocalBinding> locals;
        for (auto& binding : fn.locals) {
            const auto* cls = binding.new_class ? with_body(binding.class_name) : nullptr;
            if (cls) construct(std::move(binding), *cls, locals);
            else locals.push_back(std::move(binding));
        }
        fn.locals = std::move(locals);
        for (auto& item : fn.locals) local(item);
        for (auto& item : fn.statements) statement(item);
        for (auto& item : fn.caught_throw_defers) statement(item);
        for (auto& guard : fn.early_returns) {
            expression(guard.condition.get()); expression(guard.lhs.get());
            expression(guard.rhs.get()); expression(guard.result.get());
        }
        expression(fn.caught_throw_value.get());
        expression(fn.result.get());
    }

    void expression(Expression* expr) {
        if (!expr) return;
        if (expr->kind == Expression::Kind::RecordConstruct)
            if (const auto* cls = with_body(expr->name)) {
                require_arity(*cls, expr->arguments.size());
                expr->kind = Expression::Kind::Call;
                expr->name = factory(*cls, expr->offset);
            }
        for (auto* child : {expr->left.get(), expr->right.get(), expr->condition.get(),
                expr->condition_lhs.get(), expr->condition_rhs.get(), expr->when_true.get(), expr->when_false.get()})
            expression(child);
        for (auto* group : {&expr->arguments, &expr->recur_initializers, &expr->recur_predicates,
                &expr->recur_results, &expr->recur_updates})
            for (auto& item : *group) expression(item.get());
    }
    void local(LocalBinding& binding) {
        expression(binding.initializer.get());
        for (auto& argument : binding.constructor_arguments) expression(argument.get());
    }
    void statement(Statement& item) {
        if (item.branch_local) local(*item.branch_local);
        for (auto* child : {item.expression.get(), item.condition.get(), item.condition_lhs.get(),
                item.condition_rhs.get(), item.loop_step.get(), item.array_commit_length.get()})
            expression(child);
        for (auto& value : item.array_commit_values) expression(value.get());
        for (auto& child : item.then_statements) statement(child);
        for (auto& child : item.else_statements) statement(child);
    }
};

inline void lower(Program& program) { Lowering(program).run(); }

}  // namespace oreslang::constructor_bodies
