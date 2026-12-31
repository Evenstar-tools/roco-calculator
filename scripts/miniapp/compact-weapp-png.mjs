import zlib from "node:zlib";

// 合并连续 IDAT，只更换 zlib 编码。滤波像素、色彩配置和文字等其他块均按原字节保留。
export function compactPng(original) {
  if (original.toString("hex", 0, 8) !== "89504e470d0a1a0a") return original;
  const chunks = [];
  let first;
  let end;
  for (let offset = 8; offset + 12 <= original.length;) {
    const size = original.readUInt32BE(offset);
    const next = offset + size + 12;
    if (next > original.length) return original;
    if (original.toString("ascii", offset + 4, offset + 8) === "IDAT") {
      if (end !== undefined && end !== offset) return original;
      first ??= offset;
      end = next;
      chunks.push(original.subarray(offset + 8, next - 4));
    }
    offset = next;
  }
  if (!chunks.length) return original;
  const pixels = zlib.inflateSync(Buffer.concat(chunks));
  const stream = zlib.deflateSync(pixels, { level: 9 });
  if (stream.length + 12 >= end - first) return original;
  const chunk = Buffer.alloc(stream.length + 12);
  chunk.writeUInt32BE(stream.length);
  chunk.write("IDAT", 4);
  stream.copy(chunk, 8);
  chunk.writeUInt32BE(zlib.crc32(chunk.subarray(4, -4)), chunk.length - 4);
  if (!zlib.inflateSync(chunk.subarray(8, -4)).equals(pixels)) throw new Error("PNG 还原校验失败");
  return Buffer.concat([original.subarray(0, first), chunk, original.subarray(end)]);
}
