/**
 * SVE1：VDR 文件静态加密格式（浏览器与服务器共用的格式定义）
 *
 *   header(16B) = "SVE1"(4) | chunkSize u32 BE(4) | noncePrefix(8)
 *   chunk[i]    = AES-256-GCM( DEK, nonce = noncePrefix ‖ i(u32 BE), aad = "<fileId>|<i>|<last 0/1>" )
 *                 → 密文 ‖ 16 字节认证标签
 *
 * 分块加密：大文件无需一次载入内存即可加解密；每块都有认证标签，任何一个字节被篡改都会解密失败；
 * AAD 绑定文件 ID、块序号与「最后一块」标记，防止块被替换、重排或截断。
 */
export const SVE_MAGIC = "SVE1";
export const SVE_HEADER = 16;
export const SVE_TAG = 16;
export const SVE_CHUNK = 4 * 1024 * 1024;

export const sveChunks = (size: number, chunk = SVE_CHUNK) => (size === 0 ? 1 : Math.ceil(size / chunk));
export const sveEncryptedSize = (size: number, chunk = SVE_CHUNK) => SVE_HEADER + size + SVE_TAG * sveChunks(size, chunk);

export function sveNonce(prefix: Uint8Array, index: number) {
  const n = new Uint8Array(12);
  n.set(prefix.subarray(0, 8), 0);
  new DataView(n.buffer).setUint32(8, index, false);
  return n;
}
export const sveAad = (fileId: string, index: number, last: boolean) => new TextEncoder().encode(`${fileId}|${index}|${last ? 1 : 0}`);

export function sveHeader(chunk: number, prefix: Uint8Array) {
  const h = new Uint8Array(SVE_HEADER);
  h.set(new TextEncoder().encode(SVE_MAGIC), 0);
  new DataView(h.buffer).setUint32(4, chunk, false);
  h.set(prefix.subarray(0, 8), 8);
  return h;
}
export function sveParseHeader(h: Uint8Array) {
  if (h.length < SVE_HEADER || new TextDecoder().decode(h.subarray(0, 4)) !== SVE_MAGIC) throw new Error("不是有效的加密文件（SVE1）");
  const chunk = new DataView(h.buffer, h.byteOffset, h.byteLength).getUint32(4, false);
  if (!chunk || chunk > 64 * 1024 * 1024) throw new Error("加密文件头已损坏");
  return { chunk, prefix: h.slice(8, 16) };
}

const b64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
export const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export { b64 as toB64 };

/** 浏览器端：用一次性数据密钥分块加密文件，返回可直接上传的密文 Blob */
export async function sveEncryptInBrowser(file: Blob, dekB64: string, fileId: string, chunk = SVE_CHUNK, onProgress?: (p: number) => void): Promise<Blob> {
  const key = await crypto.subtle.importKey("raw", fromB64(dekB64) as Uint8Array<ArrayBuffer>, "AES-GCM", false, ["encrypt"]);
  const prefix = crypto.getRandomValues(new Uint8Array(8));
  const parts: BlobPart[] = [sveHeader(chunk, prefix) as Uint8Array<ArrayBuffer>];
  const n = sveChunks(file.size, chunk);
  for (let i = 0; i < n; i++) {
    const plain = new Uint8Array(await file.slice(i * chunk, Math.min(file.size, (i + 1) * chunk)).arrayBuffer());
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv: sveNonce(prefix, i) as Uint8Array<ArrayBuffer>, additionalData: sveAad(fileId, i, i === n - 1) as Uint8Array<ArrayBuffer>, tagLength: 128 }, key, plain);
    parts.push(ct);
    onProgress?.((i + 1) / n);
  }
  return new Blob(parts, { type: "application/octet-stream" });
}
