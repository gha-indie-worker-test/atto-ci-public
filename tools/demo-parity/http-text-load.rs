// Closed-loop HTTP/1.1 load generator for the compiled Spin text actor slice.
// Build with: rustc --edition=2021 -O http-text-load.rs -o http-text-load
use std::collections::BTreeMap;
use std::env;
use std::fs::File;
use std::io::{self, BufRead, BufReader, BufWriter, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::sync::{Barrier, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

const BODY: &[u8] = b"ok\n";
const REQUEST: &[u8] = b"POST /any-path HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\nContent-Type: text/plain\r\nContent-Length: 3\r\n\r\nok\n";

fn invalid(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

fn response(stream: &mut BufReader<TcpStream>) -> io::Result<()> {
    stream.get_mut().write_all(REQUEST)?;
    let mut line = String::new();
    stream.read_line(&mut line)?;
    if !line.starts_with("HTTP/1.1 200 ") {
        return Err(invalid("expected HTTP/1.1 status 200"));
    }
    let mut headers = BTreeMap::new();
    let mut header_bytes = line.len();
    loop {
        line.clear();
        if stream.read_line(&mut line)? == 0 {
            return Err(invalid("response ended before complete headers"));
        }
        header_bytes += line.len();
        if header_bytes > 16 * 1024 {
            return Err(invalid("response header budget exceeded"));
        }
        if line == "\r\n" {
            break;
        }
        let (name, value) = line
            .strip_suffix("\r\n")
            .and_then(|line| line.split_once(':'))
            .ok_or_else(|| invalid("malformed response header"))?;
        if headers
            .insert(name.to_ascii_lowercase(), value.trim().to_owned())
            .is_some()
        {
            return Err(invalid("duplicate response header"));
        }
    }
    if headers.get("content-length").map(String::as_str) != Some("3")
        || headers.get("content-type").map(String::as_str) != Some("text/plain; charset=utf-8")
        || headers.get("connection").map(String::as_str) != Some("keep-alive")
        || headers.contains_key("transfer-encoding")
    {
        return Err(invalid("unexpected response framing or content type"));
    }
    let mut body = [0; BODY.len()];
    stream.read_exact(&mut body)?;
    if body != BODY {
        return Err(invalid("response body differs from submitted guest input"));
    }
    Ok(())
}

struct ClientResult {
    warmup: u64,
    completed: u64,
    latencies_ns: Vec<u64>,
}

fn run_client(
    address: SocketAddr,
    connected: &Barrier,
    start: &Barrier,
    epoch: &OnceLock<Instant>,
    warmup: Duration,
    measured: Duration,
) -> io::Result<ClientResult> {
    let connection = TcpStream::connect_timeout(&address, Duration::from_secs(10));
    connected.wait();
    start.wait();
    let connection = connection?;
    connection.set_read_timeout(Some(Duration::from_secs(10)))?;
    connection.set_write_timeout(Some(Duration::from_secs(10)))?;
    connection.set_nodelay(true)?;
    let mut stream = BufReader::new(connection);
    let measurement_start = *epoch.get().expect("benchmark start time") + warmup;
    let deadline = measurement_start + measured;
    let mut result = ClientResult {
        warmup: 0,
        completed: 0,
        latencies_ns: Vec::new(),
    };
    loop {
        let started = Instant::now();
        if started >= deadline {
            break;
        }
        response(&mut stream)?;
        let finished = Instant::now();
        if started < measurement_start {
            result.warmup += 1;
        } else {
            result
                .latencies_ns
                .push((finished - started).as_nanos() as u64);
            if finished <= deadline {
                result.completed += 1;
            }
        }
    }
    Ok(result)
}

fn percentile_ms(samples: &[u64], numerator: usize, denominator: usize) -> f64 {
    let rank = (samples.len() * numerator).div_ceil(denominator);
    samples[rank - 1] as f64 / 1_000_000.0
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = env::args().collect();
    if args.len() != 6 {
        return Err(
            "usage: http-text-load PORT CLIENTS WARMUP_SECONDS MEASURED_SECONDS SAMPLES_CSV".into(),
        );
    }
    let port: u16 = args[1].parse()?;
    let clients: usize = args[2].parse()?;
    let warmup_secs: u64 = args[3].parse()?;
    let measured_secs: u64 = args[4].parse()?;
    if port == 0 || !(1..=1024).contains(&clients) || measured_secs == 0 {
        return Err("invalid load limits".into());
    }
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let warmup = Duration::from_secs(warmup_secs);
    let measured = Duration::from_secs(measured_secs);
    let connected = Barrier::new(clients + 1);
    let start = Barrier::new(clients + 1);
    let epoch = OnceLock::new();

    let results = thread::scope(|scope| {
        let mut workers = Vec::with_capacity(clients);
        for _ in 0..clients {
            workers.push(
                scope.spawn(|| run_client(address, &connected, &start, &epoch, warmup, measured)),
            );
        }
        connected.wait();
        epoch
            .set(Instant::now())
            .expect("initialize shared benchmark epoch");
        start.wait();
        workers
            .into_iter()
            .map(|worker| worker.join().expect("client thread panicked"))
            .collect::<io::Result<Vec<_>>>()
    })?;
    let warmup_requests: u64 = results.iter().map(|result| result.warmup).sum();
    let completed: u64 = results.iter().map(|result| result.completed).sum();
    let mut latencies: Vec<u64> = results
        .into_iter()
        .flat_map(|result| result.latencies_ns)
        .collect();
    if latencies.is_empty() || completed == 0 {
        return Err("no measured responses".into());
    }
    latencies.sort_unstable();
    let mut samples = BufWriter::new(File::create(Path::new(&args[5]))?);
    writeln!(samples, "latency_ns")?;
    for latency in &latencies {
        writeln!(samples, "{latency}")?;
    }
    samples.flush()?;
    let requests_per_second = completed as f64 / measured_secs as f64;
    println!(
        "{{\"clients\":{},\"warmup_seconds\":{},\"measurement_seconds\":{},\"warmup_requests\":{},\"requests_started_in_window\":{},\"completed_in_window\":{},\"requests_per_second\":{:.3},\"p50_ms\":{:.6},\"p95_ms\":{:.6},\"p99_ms\":{:.6},\"p999_ms\":{:.6},\"failures\":0,\"retries\":0}}",
        clients, warmup_secs, measured_secs, warmup_requests, latencies.len(), completed,
        requests_per_second, percentile_ms(&latencies, 50, 100),
        percentile_ms(&latencies, 95, 100), percentile_ms(&latencies, 99, 100),
        percentile_ms(&latencies, 999, 1000)
    );
    Ok(())
}
