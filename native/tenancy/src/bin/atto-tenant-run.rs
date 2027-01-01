//! Compiles an `.atto` file and runs one of its actors in a tenant VM inside this process.
//! The .NET and Java compilers have the same command, with the same arguments and the same output.
use atto_tenancy::{CallError, End, GuestTrust, TenantVmHost};
use std::io::ErrorKind;
use std::os::unix::fs::DirBuilderExt;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const USAGE: &str =
    "usage: atto-tenant-run [options] FILE.atto MESSAGE... [-- OPTIONS FOR atto-lower-guest]

Compiles FILE.atto, starts one of its actors in a tenant VM and sends it the messages in order. Prints one line for
each answer and then how the tenant ended. Only for code that you have reviewed: untrusted tenants are not allowed yet.

  MESSAGE             an integer, or empty, or bytes:N for N zero bytes
  --kind N            which actor, in source order from 0 (0); the program's main comes after its actors
  --deadline-ms N     CPU time for one message (1000)
  --lower-guest FILE  the build tool from atto-source.llvm, tools/tenant-vm/lower-guest (atto-lower-guest)

Exit status: 0 every message was answered, 1 one was not, 2 wrong arguments, 3 the program was refused";

struct Options {
    file: String,
    messages: Vec<Vec<u8>>,
    kind: u32,
    deadline: Duration,
    lower_guest: String,
    lower_options: Vec<String>,
}

fn message(text: &str) -> Result<Vec<u8>, String> {
    let bad = || format!("not a message: {text}");
    match text.strip_prefix("bytes:") {
        Some(length) => Ok(vec![0; length.parse::<u16>().map_err(|_| bad())?.into()]),
        None if text == "empty" => Ok(Vec::new()),
        None => Ok(text.parse::<i64>().map_err(|_| bad())?.to_le_bytes().into()),
    }
}

impl Options {
    fn read(mut arguments: impl Iterator<Item = String>) -> Result<Self, String> {
        let mut file = None;
        let mut options = Self {
            file: String::new(),
            messages: Vec::new(),
            kind: 0,
            deadline: Duration::from_secs(1),
            lower_guest: "atto-lower-guest".into(),
            lower_options: Vec::new(),
        };
        while let Some(argument) = arguments.next() {
            if argument == "--" {
                options.lower_options = arguments.collect();
                break;
            }
            if !argument.starts_with("--") {
                match file {
                    None => file = Some(argument),
                    Some(_) => options.messages.push(message(&argument)?),
                }
                continue;
            }
            let value = arguments
                .next()
                .ok_or_else(|| format!("{argument} needs a value"))?;
            let number = || {
                value
                    .parse::<u32>()
                    .map_err(|_| format!("bad number for {argument}: {value}"))
            };
            match argument.as_str() {
                "--kind" => options.kind = number()?,
                "--deadline-ms" => options.deadline = Duration::from_millis(number()?.into()),
                "--lower-guest" => options.lower_guest = value,
                _ => return Err(format!("bad option: {argument}")),
            }
        }
        options.file = file.ok_or("no file")?;
        Ok(options)
    }
}

/// A new folder that only this user can enter, because the library in it is loaded into this process.
struct Folder(PathBuf);
impl Folder {
    fn new() -> std::io::Result<Self> {
        let mut attempt = 0;
        loop {
            let now = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_or(0, |time| time.as_nanos());
            let name = format!("atto-tenant-run-{}-{now:x}", std::process::id());
            let path = std::env::temp_dir().join(name);
            match std::fs::DirBuilder::new().mode(0o700).create(&path) {
                Ok(()) => return Ok(Self(path)),
                Err(error) if error.kind() == ErrorKind::AlreadyExists && attempt < 100 => {
                    attempt += 1;
                }
                Err(error) => return Err(error),
            }
        }
    }
}
impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Builds the guest and returns its library and SHA-256.
fn build(options: &Options, out: &Path) -> Result<(String, String), String> {
    let tool = &options.lower_guest;
    let status = Command::new(tool)
        .arg(&options.file)
        .arg("--out")
        .arg(out)
        .args(&options.lower_options)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .status()
        .map_err(|error| format!("cannot run {tool}: {error}"))?;
    if !status.success() {
        return Err(format!("{} was not built", options.file));
    }
    let manifest = std::fs::read_to_string(out.join("manifest.json"))
        .map_err(|error| format!("no manifest: {error}"))?;
    // The tool writes both values itself, and neither can hold a quote or an escape.
    let field = |name: &str| {
        let after = manifest.split_once(&format!("\"{name}\": \""))?.1;
        Some(after.split_once('"')?.0.to_string())
    };
    let (Some(library), Some(sha256)) = (field("library"), field("sha256")) else {
        return Err("the manifest names no library".into());
    };
    let library = out.join(library);
    let library = library
        .to_str()
        .ok_or("the temporary folder is not UTF-8")?;
    Ok((library.into(), sha256))
}

fn describe(outcome: Result<Vec<u8>, CallError>) -> String {
    match outcome {
        Ok(reply) => match <[u8; 8]>::try_from(reply.as_slice()) {
            Ok(bytes) => i64::from_le_bytes(bytes).to_string(),
            Err(_) => format!("{} bytes", reply.len()),
        },
        Err(error) => error.status.to_string(),
    }
}

/// Returns whether every message was answered.
fn run(options: &Options) -> Result<bool, String> {
    let folder = Folder::new().map_err(|error| format!("no temporary folder: {error}"))?;
    let (library, sha256) = build(options, &folder.0)?;
    let text = |error: atto_tenancy::Error| error.to_string();
    let host = TenantVmHost::new(1, 1).map_err(text)?;
    let guest = host
        .load_guest(&library, &sha256, GuestTrust::Reviewed)
        .map_err(text)?;
    let vm = host.open("run", &guest, options.deadline).map_err(text)?;
    let actor = vm
        .spawn(options.kind)
        .map_err(|error| format!("no actor {}: {error}", options.kind))?;
    let mut answered = true;
    for message in &options.messages {
        let outcome = actor.start(message).wait();
        answered &= outcome.is_ok();
        println!("{}", describe(outcome));
    }
    vm.begin_shutdown();
    let end = vm.wait_closed();
    println!("end: {end}");
    Ok(answered && end == End::None)
}

fn main() -> ExitCode {
    let options = match Options::read(std::env::args().skip(1)) {
        Ok(options) => options,
        Err(why) => {
            eprintln!("{why}\n{USAGE}");
            return ExitCode::from(2);
        }
    };
    match run(&options) {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::from(1),
        Err(why) => {
            eprintln!("REFUSED: {why}");
            ExitCode::from(3)
        }
    }
}
