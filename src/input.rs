use std::io::{self, Read};

pub fn bytes(reader: impl Read, limit: usize) -> io::Result<Vec<u8>> {
    let mut buffer = Vec::new();
    reader.take(limit as u64 + 1).read_to_end(&mut buffer)?;
    if buffer.len() > limit {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!("input exceeds {limit} bytes"),
        ));
    }
    Ok(buffer)
}

pub fn open_file(path: impl AsRef<std::path::Path>) -> io::Result<std::fs::File> {
    let path = path.as_ref();
    if !std::fs::metadata(path)?.is_file() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "expected a regular file",
        ));
    }
    std::fs::File::open(path)
}
