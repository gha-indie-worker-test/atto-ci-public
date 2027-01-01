//! `export pub name;` and `export pub[pkg] class Name;` at the top level of a
//! file (atto-spec declarative-exports). The line may stand before or after
//! the declaration and gives it the visibility that a keyword would.
use super::*;

pub(super) struct Export {
    visibility: Visibility,
    kind: Option<&'static str>,
    name: String,
}

const KINDS: [&str; 9] = [
    "class",
    "struct",
    "interface",
    "actor",
    "enum",
    "type",
    "fnc",
    "module",
    "const",
];

impl Parser {
    /// The rest of a line after `export`.
    pub(super) fn export(&mut self) -> Result<Export, String> {
        let visibility = self.visibility()?;
        if visibility == Visibility::Private {
            return Err(error(
                "E_EXPORT: write `export pub name;` or `export pub[pkg] name;`",
            ));
        }
        let kind = KINDS.into_iter().find(|kind| self.eat(kind));
        let name = self.path()?.join(".");
        if matches!(self.peek(), "from" | "as") {
            return Err(error(
                "E_EXPORT: an export under another name or from another file is not supported yet",
            ));
        }
        self.need(";")?;
        Ok(Export {
            visibility,
            kind,
            name,
        })
    }
}

impl RawUnit {
    /// Gives the exported declarations of the file their visibility.
    pub(super) fn apply(&mut self, exports: &[Export]) -> Result<(), String> {
        let mut applied: HashMap<(&str, &str), Visibility> = HashMap::new();
        for export in exports {
            let name = export.name.as_str();
            let mut kinds = Vec::new();
            kinds.extend(self.type_keyword(name).map(|(kind, _)| kind));
            if self.functions.iter().any(|function| function.name == name) {
                kinds.push("fnc");
            }
            if self
                .file_modules
                .iter()
                .any(|module| module.is_module(name))
            {
                kinds.push("module");
            }
            let kind = match (export.kind, kinds.as_slice()) {
                (_, []) => {
                    return Err(error(format!("E_EXPORT: the file declares no {name}")));
                }
                (None, [kind]) => *kind,
                (None, _) => {
                    return Err(error(format!(
                        "E_EXPORT: the file declares several things named {name}; write `export pub {} {name};`",
                        kinds[0]
                    )));
                }
                (Some(kind), found) if found.contains(&kind) => kind,
                (Some(kind), found) => {
                    return Err(error(format!(
                        "E_EXPORT: {name} is not a {kind}; write `export pub {} {name};`",
                        found[0]
                    )));
                }
            };
            if self.reach.internal.contains(name)
                || self.internal_modules().any(|module| module == name)
            {
                return Err(error(format!(
                    "E_VISIBILITY: {name} is `internal`, so it cannot be exported"
                )));
            }
            let conflict = || {
                error(format!(
                    "E_EXPORT: {name} is given two different visibilities"
                ))
            };
            if *applied.entry((kind, name)).or_insert(export.visibility) != export.visibility {
                return Err(conflict());
            }
            for public in self.visibilities(kind, name) {
                if *public != Visibility::Private && *public != export.visibility {
                    return Err(conflict());
                }
                *public = export.visibility;
            }
            for module in &mut self.file_modules {
                if kind == "module"
                    && let Some((own, public)) = &mut module.module
                    && own == name
                {
                    if *public && export.visibility != Visibility::Public {
                        return Err(conflict());
                    }
                    *public = export.visibility == Visibility::Public;
                }
            }
        }
        Ok(())
    }
    fn internal_modules(&self) -> impl Iterator<Item = &str> {
        let modules = self.file_modules.iter().filter(|unit| unit.internal_module);
        modules.filter_map(|unit| unit.module.as_ref().map(|(name, _)| name.as_str()))
    }
    /// Where the visibility of `name` is kept. A function has one for each
    /// number of parameters.
    fn visibilities(&mut self, kind: &str, name: &str) -> Vec<&mut Visibility> {
        if kind == "fnc" {
            let functions = self.functions.iter_mut();
            return functions
                .filter(|function| function.name == name)
                .map(|function| &mut function.public)
                .collect();
        }
        if kind == "module" {
            return Vec::new();
        }
        let classes = self.classes.iter_mut().filter(|item| item.name == name);
        let classes = classes.map(|item| &mut item.public);
        let interfaces = self.interfaces.iter_mut().filter(|item| item.name == name);
        let interfaces = interfaces.map(|item| &mut item.public);
        let actors = self.actors.iter_mut().filter(|item| item.name == name);
        let actors = actors.map(|item| &mut item.public);
        let enums = self.enums.iter_mut().filter(|item| item.name == name);
        let enums = enums.map(|item| &mut item.public);
        let errors = self.errors.iter_mut().filter(|item| item.name() == name);
        let errors = errors.map(errors::RawError::public_mut);
        let aliases = self.aliases.iter_mut().filter(|item| item.0 == name);
        let aliases = aliases.map(|item| &mut item.2);
        classes
            .chain(interfaces)
            .chain(actors)
            .chain(enums)
            .chain(errors)
            .chain(aliases)
            .collect()
    }
}
