import "server-only";
import { createCipheriv, createDecipheriv, randomBytes, createHash, hkdfSync } from "node:crypto";
import type { VdrFile, VdrFileEnc } from "@/db/schema";
import { SVE_CHUNK, SVE_HEADER, SVE_TAG, sveAad, sveChunks, sveHeader, sveNonce, sveParseHeader } from "./sve";

/**
 * 信封加密（Envelope Encryption）
 *  - 每个文件一把随机的 256 位数据密钥（DEK），文件内容以 SVE1 格式分块 AES-256-GCM 加密后才写入存储
 *  - DEK 由主密钥（KEK，环境变量 VDR_MASTER_KEY）以 AES-256-GCM 封装后存入数据库；
 *    封装时绑定「项目 ID + 文件 ID」，封装后的密钥无法挪用到其他文件
 *  - 存储服务商只看得到密文；数据库只看得到封装后的密钥；两者与主密钥同时具备才能还原文件
 *  - 主密钥轮换：VDR_MASTER_KEY 换新值、旧值放入 VDR_MASTER_KEY_PREVIOUS（可逗号分隔多个），
 *    旧文件仍可解密，并可在安全中心一键重新封装为新主密钥
 */
type Kek = { kid: string; key: Buffer };

function parseKey(raw: string): Buffer {
  const b = Buffer.from(raw.trim(), "base64");
  if (b.length !== 32) throw new Error("VDR_MASTER_KEY 必须是 32 字节的 base64 字符串（openssl rand -base64 32）");
  return b;
}
const kidOf = (key: Buffer) => "k" + createHash("sha256").update(key).digest("hex").slice(0, 10);

function derivedKey(): Buffer {
  const base = process.env.ENCRYPTION_KEY || process.env.AUTH_SECRET;
  if (!base) throw new Error("缺少 VDR_MASTER_KEY / ENCRYPTION_KEY");
  return Buffer.from(hkdfSync("sha256", Buffer.from(base), Buffer.from("solyn-vdr-kek"), Buffer.from("SOLYN FA MASTER VDR master key v1"), 32));
}

let ring: { current: Kek; all: Map<string, Kek>; source: "env" | "derived" } | null = null;
export function keyring() {
  if (ring) return ring;
  const all = new Map<string, Kek>();
  let current: Kek;
  let source: "env" | "derived";
  if (process.env.VDR_MASTER_KEY) {
    const key = parseKey(process.env.VDR_MASTER_KEY);
    current = { kid: kidOf(key), key };
    source = "env";
  } else {
    const key = derivedKey();
    current = { kid: kidOf(key), key };
    source = "derived";
  }
  all.set(current.kid, current);
  for (const raw of (process.env.VDR_MASTER_KEY_PREVIOUS ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    const key = parseKey(raw);
    all.set(kidOf(key), { kid: kidOf(key), key });
  }
  // 由 ENCRYPTION_KEY 派生的密钥始终可用于解密（便于从「派生主密钥」迁移到独立主密钥）
  try { const d = derivedKey(); all.set(kidOf(d), { kid: kidOf(d), key: d }); } catch {}
  ring = { current, all, source };
  return ring;
}

const wrapAad = (projectId: string, fileId: string) => Buffer.from(`solyn-vdr-dek|${projectId}|${fileId}`);

export function wrapDek(dek: Buffer, projectId: string, fileId: string): { kid: string; wrapped: string } {
  const k = keyring().current;
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k.key, iv);
  c.setAAD(wrapAad(projectId, fileId));
  const ct = Buffer.concat([c.update(dek), c.final()]);
  return { kid: k.kid, wrapped: [iv, c.getAuthTag(), ct].map((b) => b.toString("base64")).join(".") };
}

export function unwrapDek(enc: Pick<VdrFileEnc, "kid" | "wrapped">, projectId: string, fileId: string): Buffer {
  const k = keyring().all.get(enc.kid);
  if (!k) throw new Error(`找不到主密钥 ${enc.kid}：请确认 VDR_MASTER_KEY / VDR_MASTER_KEY_PREVIOUS 配置`);
  const [iv, tag, ct] = enc.wrapped.split(".").map((s) => Buffer.from(s, "base64"));
  const d = createDecipheriv("aes-256-gcm", k.key, iv);
  d.setAAD(wrapAad(projectId, fileId));
  d.setAuthTag(tag);
  const dek = Buffer.concat([d.update(ct), d.final()]);
  if (dek.length !== 32) throw new Error("数据密钥长度不正确");
  return dek;
}

/** 为新文件生成数据密钥（返回明文 DEK 供本次加密使用，以及要存库的封装结果） */
export function newFileKey(projectId: string, fileId: string) {
  const dek = randomBytes(32);
  const { kid, wrapped } = wrapDek(dek, projectId, fileId);
  return { dek, enc: { v: 1, alg: "AES-256-GCM", fmt: "SVE1", chunk: SVE_CHUNK, kid, wrapped } as VdrFileEnc };
}

export function sveEncrypt(plain: Buffer, dek: Buffer, fileId: string, chunk = SVE_CHUNK): Buffer {
  const prefix = randomBytes(8);
  const out: Buffer[] = [Buffer.from(sveHeader(chunk, prefix))];
  const n = sveChunks(plain.length, chunk);
  for (let i = 0; i < n; i++) {
    const c = createCipheriv("aes-256-gcm", dek, Buffer.from(sveNonce(prefix, i)));
    c.setAAD(Buffer.from(sveAad(fileId, i, i === n - 1)));
    out.push(c.update(plain.subarray(i * chunk, (i + 1) * chunk)), c.final(), c.getAuthTag());
  }
  return Buffer.concat(out);
}

export function sveDecrypt(data: Buffer, dek: Buffer, fileId: string): Buffer {
  const { chunk, prefix } = sveParseHeader(data.subarray(0, SVE_HEADER));
  const body = data.subarray(SVE_HEADER);
  const full = chunk + SVE_TAG;
  const n = Math.max(1, Math.ceil(body.length / full));
  const out: Buffer[] = [];
  for (let i = 0; i < n; i++) {
    const seg = body.subarray(i * full, (i + 1) * full);
    if (seg.length < SVE_TAG) throw new Error("加密文件已损坏（长度不正确）");
    const d = createDecipheriv("aes-256-gcm", dek, Buffer.from(sveNonce(prefix, i)));
    d.setAAD(Buffer.from(sveAad(fileId, i, i === n - 1)));
    d.setAuthTag(seg.subarray(seg.length - SVE_TAG));
    out.push(d.update(seg.subarray(0, seg.length - SVE_TAG)), d.final());
  }
  return Buffer.concat(out);
}

/** 读取存储中的原始字节后按需解密（旧的未加密文件原样返回） */
export function decryptFileBytes(f: Pick<VdrFile, "id" | "projectId" | "enc">, raw: Buffer): Buffer {
  if (!f.enc) return raw;
  try {
    return sveDecrypt(raw, unwrapDek(f.enc, f.projectId, f.id), f.id);
  } catch (e) {
    throw new Error(`文件解密失败（可能被篡改或主密钥不匹配）：${e instanceof Error ? e.message : e}`);
  }
}
