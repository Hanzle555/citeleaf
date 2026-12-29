import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core"

// Global spacing for outgoing requests. No query, user, key or record stored.
export const slots=sqliteTable("source_slots",{
  provider:text("provider").primaryKey(),
  next:integer("next_ms").notNull()
})

// 每日访问计数：按天哈希的 IP 摘要，不含原始 IP、检索词或密钥。
export const quota=sqliteTable("client_quota",{
  bucket:text("bucket").notNull(),
  ip:text("ip").notNull(),
  day:text("day").notNull(),
  used:integer("used").notNull().default(0)
},table=>[primaryKey({columns:[table.bucket,table.ip,table.day]})])
