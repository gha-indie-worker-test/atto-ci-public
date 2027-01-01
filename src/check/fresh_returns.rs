//! Methods that always return a new object.
//!
//! Calling a method on a loan may not hand out the lender's object. A result
//! of type `T` is owned (a borrowed one is written `Borrow<T>`), so the call is
//! sound when every `return` of the body gives an object made in that body.
//! Anything this file cannot prove stays refused at the call.
use super::*;

pub(super) fn returns_new(method: &Method) -> bool {
    let mut returns = 0;
    let mut proven = true;
    visit(&method.body, &mut |stmt| {
        if let Stmt::Return(value, _) = stmt {
            returns += 1;
            proven &= value.as_ref().is_some_and(|value| match &value.kind {
                ExprKind::Var(name) => names_new_object(method, name),
                _ => makes_object(value),
            });
        }
    });
    proven && returns > 0
}

fn makes_object(value: &Expr) -> bool {
    matches!(value.kind, ExprKind::New(..) | ExprKind::Ownership(OwnershipOp::DeepCopy, ..))
}

/// Every binding called `name` in this method holds a new object, so no scope
/// has to be resolved.
fn names_new_object(method: &Method, name: &str) -> bool {
    let mut bound = false;
    let mut other = method.params.iter().any(|param| param.name == name);
    visit(&method.body, &mut |stmt| match stmt {
        Stmt::Bind { name: n, init, .. } if n == name => {
            bound = true;
            other |= !makes_object(init);
        }
        Stmt::Assign { name: n, .. } | Stmt::ForIn { name: n, .. } => other |= n == name,
        Stmt::UsingTelemetry { alias, .. } => other |= alias == name,
        Stmt::Try { catch: Some((n, _)), .. } => other |= n == name,
        Stmt::Defer { params, .. } => other |= params.iter().any(|(n, ..)| n == name),
        Stmt::Recover { params, err, cursor, .. } =>
            other |= err == name || cursor == name || params.iter().any(|(n, ..)| n == name),
        Stmt::Match { arms, .. } => other |= arms.iter().any(|arm| match &arm.pattern {
            Pattern::Bind(n) | Pattern::Adt(_, Some(n)) | Pattern::Approval { binding: n, .. } => n == name,
            _ => false,
        }),
        _ => {}
    });
    bound && !other
}

fn visit(body: &[Stmt], f: &mut dyn FnMut(&Stmt)) {
    task_desugar::visit_stmts(body, f);
}
