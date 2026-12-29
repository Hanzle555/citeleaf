// 每日服务端配额。只保存按天加盐的 IP 摘要（SHA-256 前 16 字节），不保存原始 IP，
// 也不保存任何检索词、标题或密钥。

export const limits = {lookup: 2000, model: 200} as const
export type QuotaBucket = keyof typeof limits

function clientIp(req: Request) {
  return req.headers.get("cf-connecting-ip")?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || ""
}

export function today(now = new Date()) {
  return now.toISOString().slice(0, 10)
}

async function digest(value: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return Array.from(new Uint8Array(hash).slice(0, 16), b => b.toString(16).padStart(2, "0")).join("")
}

export async function consume(db: Cloudflare.Env["DB"], bucket: QuotaBucket, req: Request) {
  const limit = limits[bucket]
  const ip = clientIp(req)
  // 缺少数据库或取不到出口 IP 时放行，避免限流本身把站点挡住。
  if (!db || !ip) return {ok: true, remaining: limit}
  const day = today()
  try {
    const id = await digest(day + ":" + ip + ":citeleaf-quota")
    const row = await db.prepare(
      "INSERT INTO client_quota(bucket,ip,day,used) VALUES (?,?,?,1) " +
      "ON CONFLICT(bucket,ip,day) DO UPDATE SET used=used+1 WHERE used < ? RETURNING used"
    ).bind(bucket, id, day, limit).first<{used: number}>()
    if (!row) return {ok: false, remaining: 0}
    // 偶尔清理 7 天前的计数行，避免表无限增长。
    if (Math.random() < 0.02) {
      try {
        const cutoff = new Date(Date.parse(day + "T00:00:00Z") - 7 * 864e5).toISOString().slice(0, 10)
        await db.prepare("DELETE FROM client_quota WHERE day < ?").bind(cutoff).run()
      } catch {
        // 清理失败不影响本次请求。
      }
    }
    return {ok: true, remaining: Math.max(0, limit - row.used)}
  } catch {
    // 表缺失或数据库异常时放行，主流程优先。
    return {ok: true, remaining: limit}
  }
}
