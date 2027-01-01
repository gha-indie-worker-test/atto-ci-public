//! `atto-nominal-wasm PROGRAM.atto -o OUTPUT.wasm`, or `--text` for a listing.
use std::path::Path;
use std::process::ExitCode;

fn run(arguments: &[String]) -> Result<(), String> {
    match arguments {
        [source, flag, output] if flag == "-o" => {
            let program = atto_nominal_source::parse_file(Path::new(source))?;
            let module = atto_nominal_wasm::compile(&program)?;
            std::fs::write(output, module).map_err(|error| format!("{output}: {error}"))
        }
        [source, flag] if flag == "--text" => {
            let program = atto_nominal_source::parse_file(Path::new(source))?;
            print!("{}", atto_nominal_wasm::listing(&program)?);
            Ok(())
        }
        _ => Err("usage: atto-nominal-wasm PROGRAM.atto -o OUTPUT.wasm | PROGRAM.atto --text".into()),
    }
}

fn main() -> ExitCode {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    match run(&arguments) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("atto-nominal-wasm: {error}");
            ExitCode::FAILURE
        }
    }
}
