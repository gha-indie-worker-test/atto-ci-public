// Store editable files as UTF-8 in a ZIP without sending project data anywhere.
const encoder = new TextEncoder();
const crcTable = Uint32Array.from({length: 256}, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

export function projectZip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  let directorySize = 0;
  for (const [path, text] of files) {
    // ZIP stores UTF-8; never silently replace an isolated UTF-16 surrogate.
    if (/[\uD800-\uDFFF]/u.test(path) || /[\uD800-\uDFFF]/u.test(text)) {
      throw new Error(`Cannot ZIP ${path}: invalid Unicode; save or export JSON to preserve the draft.`);
    }
    const name = encoder.encode(path);
    const data = encoder.encode(text);
    const checksum = crc32(data);
    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0, 0x04034b50, true); // Local file signature.
    header.setUint16(4, 20, true);
    header.setUint16(6, 0x0800, true); // UTF-8 file name, stored (uncompressed).
    header.setUint16(12, 0x21, true); // 1980-01-01.
    header.setUint32(14, checksum, true);
    header.setUint32(18, data.length, true);
    header.setUint32(22, data.length, true);
    header.setUint16(26, name.length, true);
    local.push(header.buffer, name, data);

    const index = new DataView(new ArrayBuffer(46));
    index.setUint32(0, 0x02014b50, true); // Central directory file signature.
    index.setUint16(4, 20, true);
    new Uint8Array(index.buffer, 6, 26).set(new Uint8Array(header.buffer, 4, 26));
    index.setUint32(42, offset, true);
    central.push(index.buffer, name);
    offset += header.byteLength + name.length + data.length;
    directorySize += index.byteLength + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...local, ...central, end.buffer], {type:'application/zip'});
}
