// Host-only benchmark; run on a stable regular file, not a changing file.
#[cfg(unix)]
fn main() -> std::io::Result<()> {
    use std::{fs::File, os::unix::fs::FileExt, time::Instant, io};
    let path = std::env::args_os().nth(1).ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput,"file required"))?;
    let f = File::open(path)?;
    let n = usize::try_from(f.metadata()?.len()).map_err(|_| io::Error::new(io::ErrorKind::InvalidInput,"file too large"))?;
    if n == 0 || n > 256*1024*1024 { return Err(io::Error::new(io::ErrorKind::InvalidInput,"use 1 byte to 256 MiB")); }
    let mut sequential = vec![0u8;n];
    let mut parallel = vec![0u8;n];
    let t = Instant::now();
    f.read_exact_at(&mut sequential,0)?;
    let seq = t.elapsed();
    let mid = n/2;
    let t = Instant::now();
    let (left,right) = parallel.split_at_mut(mid);
    std::thread::scope(|s| -> io::Result<()> {
        let a = s.spawn(|| f.read_exact_at(left,0));
        let b = f.read_exact_at(right,mid as u64);
        a.join().map_err(|_| io::Error::other("worker panicked"))??;
        b
    })?;
    let par = t.elapsed();
    if sequential != parallel { return Err(io::Error::other("payload mismatch")); }
    println!("HOST_ONLY bytes={n} sequential_ns={} parallel_ns={}",seq.as_nanos(),par.as_nanos());
    Ok(())
}
#[cfg(not(unix))]
fn main() { eprintln!("UNSUPPORTED: Unix positional I/O required"); std::process::exit(2); }
