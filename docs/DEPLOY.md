# 部署到 Cloudflare Workers

本项目是一个 Vinext（React Server Components）+ Cloudflare Workers 应用，需要 Workers 运行服务端接口，D1 保存请求排队时间与访问计数。纯静态托管（GitHub Pages、对象存储等）无法运行 `/api/lookup` 与 `/api/model`。

## 前置

- Node.js 22.13 或更高（推荐 24）
- pnpm 11
- Cloudflare 账号（免费套餐即可）

## 1. 安装与构建

```sh
pnpm install --frozen-lockfile
pnpm build
```

构建产物在 `dist/client`（静态资源）与 `dist/server`（Worker 入口）。

Windows 上如果 `pnpm build` 以 `0xC0000409` 退出，可直接调用框架 CLI：

```powershell
node node_modules/vinext/dist/cli.js build
```

## 2. 创建 D1 数据库

```sh
npx wrangler login
npx wrangler d1 create citeleaf-db
```

记下返回的 `database_id`，填入 `wrangler.deploy.json` 的 `d1_databases[0].database_id`。

## 3. 执行迁移

```sh
npx wrangler d1 execute citeleaf-db --remote --file drizzle/0000_flat_rumiko_fujikawa.sql
npx wrangler d1 execute citeleaf-db --remote --file drizzle/0001_client_quota.sql
```

`source_slots` 记录每个数据库下一次允许请求的时间，`client_quota` 记录按天哈希的访问计数。

## 4. 部署

改 `wrangler.deploy.json` 里的 `name`（它会成为 `<name>.workers.dev` 的前半段），然后：

```sh
npx wrangler deploy --config wrangler.deploy.json
```

首次部署会提示注册 workers.dev 子域，注册后地址形如 `https://<worker>.<subdomain>.workers.dev`。

新子域名的证书签发需要一两分钟，期间访问可能报 TLS 握手失败，属正常现象。

## 5. 绑定自有域名（可选）

域名需先托管在同一个 Cloudflare 账号，然后在 `wrangler.deploy.json` 增加：

```json
"routes": [{ "pattern": "你的域名/*", "zone_name": "你的域名" }]
```

重新部署即可，也可以直接在 Dashboard 的 Worker 设置里添加 Custom Domain。

## 6. 访问限额

在 `lib/quota.ts` 中调整：

- `lookup`：每个 IP 每天数据库检索次数
- `model`：每个 IP 每天模型调用次数

计数只保存按天加盐的 IP 摘要，7 天后自动清理；数据库不可用时自动放行，避免限流本身把站点挡住。

## 7. 隐私说明

公开部署前请阅读并改写 `public/privacy.html`（访问 `/privacy.html`），说明数据去向、保存内容与免责声明。

## 常用运维

```sh
npx wrangler tail --config wrangler.deploy.json          # 实时日志
npx wrangler rollback --config wrangler.deploy.json      # 回滚上一版
npx wrangler d1 execute citeleaf-db --remote \
  --command "SELECT bucket, day, used FROM client_quota ORDER BY used DESC LIMIT 20"
```
