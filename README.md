# 引文猫

中文文献查证与反向检索网站。技术栈为 TypeScript、React、Vinext 和 Cloudflare Workers。论文文件在浏览器中解析，服务端通过固定的数据库和模型接口请求证据。未启用任何模型时，检索、核对与报告导出均可使用。

在线演示：https://cite3.1415926.workers.dev

## 本地启动

准备 Node.js 22.13 或更高版本，推荐 Node.js 24。使用 pnpm 11.25.0，在当前目录执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm build
# 仅在首次初始化本地数据库时执行以下迁移
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_flat_rumiko_fujikawa.sql
pnpm dev
```

打开终端显示的本地地址，默认是 http://127.0.0.1:5173/ 。在此目录运行 `pnpm test` 执行离线测试，`pnpm exec tsc --noEmit` 检查类型，`pnpm build` 生成生产版本。开发与构建脚本会自动从本地依赖准备 PDF.js 工作脚本、中文字符映射和许可文件。不要直接双击 HTML 文件。

## 使用

1. 选择“文献查证”，粘贴条目或上传 PDF 文字版、DOCX、TXT、Markdown、BibTeX。单文件最大 20 MB，PDF 最多 350 页，文字上限 60 万字。扫描文件请先识别文字。整篇论文应有单独的“参考文献”或 References 标题。每条引文单独一行或用 [1]、[2] 标号。点击识别条数可检查断行。
2. 点击“开始查证”。系统按标识符选取适用来源，逐条比较 DOI、arXiv、PMID、PDB、题名、作者、年份及可用的出版信息。DOI 未命中或错配且有题名时，还会使用已选的 Crossref、OpenAlex、DOAJ 按题名补查。单次最多 100 条。请保持页面打开，超时和停止时仅保留已取得的证据。按 10 分钟设定停止计时器，后台标签页可能被浏览器暂停，不能保证在时限内查完全部记录。
3. 选择“反向找文献”可提交研究段落、问题或全文。系统优先利用开头、标题、摘要、显式关键词和有限的中英术语表。跨库候选按题名与摘要的字词重叠评分，合并重复项，展示至多 20 条。可自行补充英文术语。相关度与数据库收录均不能证明原文支持某个具体论断。
4. 右侧报告可放大，点击表格中的题名跳至原文和证据。可复制引文或下载 Markdown。复制的书目为简略格式，投稿前请按要求排版。查证结论采用可解释的规则，未检索到不代表造假。对同名作者、中文期刊、译名、书籍、预印本与期刊版、复杂 PDF 断行以及 OCR 内容请人工复查。需复核占比统计已处理记录中没有得到“信息一致”的比例，不代表虚假概率。

## 数据源与混合编排

- 右上角“学术数据库”列出 21 个来源选项。默认勾选 19 个，系统按标识符、主题和库的检索能力选择适用来源。跨学科与开放文献包括 Crossref、OpenAlex、DataCite、DOAJ、Semantic Scholar、OpenAIRE Publications 和 OpenAIRE Datasets。医学与生命科学包括 PubMed、Europe PMC、PDBe、bioRxiv 和 medRxiv，后两者仅按适用的 DOI 查证。另有 arXiv、ERIC、Open Library、INSPIRE-HEP、OSTI.GOV、NASA NTRS 和 J-STAGE。DBLP 可能要求网页验证，默认关闭，可在报告中手动复查。Google Scholar 自动查询也默认关闭。
- 在“数据源与状态”使用“测试已选”或单库测试，发送公开样本，不读取缓存、不调用大模型、不自动测试 SerpApi。显示最近一次联网状态和耗时。API 密钥页支持 PubMed、Semantic Scholar、OpenAlex、OpenAIRE 和 SerpApi，详见[免费密钥申请指南](密钥申请指南.md)。
- “检索与缓存”可开启扩大检索，向所有支持该输入的已选来源查询。缓存独立于会话历史，可单独关闭和清空。浏览器 IndexedDB 最多保存 400 份有结果的查询，用摘要索引检索条件，编号缓存有效 7 天，普通题名和关键词缓存有效 24 小时，失效后不再使用。关闭缓存不会自动清除已有内容。勾选与策略在浏览器本地保留，SerpApi 及所有密钥除外。
- 浏览器最多同时进行 6 个数据库请求，同服务分批排队。服务端 D1 表 source_slots 仅存服务名和下次允许请求的毫秒时间。超时和部分 5xx 最多重试两次，429 最多重试一次，遵守 Retry-After，长时间限流时跳过受影响的后续请求。连接测试和付费检索不自动重试。检索记录区分空结果、请求失败、暂停、重试和缓存。
- Google Scholar 的自动查询需勾选相应来源并填入 SerpApi 的密钥。未配置时，在报告中用链接手动复查。Google Scholar 的记录由第三方服务返回。
- “混合编排”中勾选 GPT、Grok、Gemini 或 Claude，填写相应服务商的 API 密钥并检查模型 ID。使用独立平台账号与额度，API 可能计费。勾选的模型并行审阅证据。至少两个模型成功且开启汇总时，由第一个成功的模型整理共识和分歧。模型意见不改变规则核对结果。默认模型 ID 可在页面修改。若模型不可用，数据库结果仍然保留。
- 检索只向数据库发送所需题名、检索词、标识符等元数据。启用模型会额外向相应服务商发送精简的引文、检索结果与证据。扩展英文关键词开启时会发送原文前 1,800 字；汇总时也会传入其他模型的意见。没有获得授权的敏感稿件请勿使用外部接口。
- 密钥经网站后端转交固定服务商，保存在当前页面的内存中，刷新后清除。站点不将密钥写入历史记录、日志或报告。原文件在浏览器中处理。默认在浏览器 IndexedDB 保存提取的文本和报告，可以通过“偏好设置”关闭后续保存或清除记录。共享设备请注意清理历史。
- 当前站点面向个人使用。如要另行公开部署，请先配置访问控制、服务端配额、限流和隐私说明。

## 源码与许可

- `app/page.tsx`、`app/reports.tsx`、`app/settings.tsx`、`app/databases.tsx` 提供会话、报告、数据源和编排界面。
- `lib/research.ts` 负责任务调度、标识符路由、结果汇总和模型协作。文献库适配器在 `lib/sources.ts`，模型适配器在 `lib/model.ts`。队列和缓存见 `lib/network.ts` 和 `lib/cache.ts`，相关接口在 `app/api/`。
- `lib/matching.ts` 移植并扩展了 [refaudit](https://github.com/uw-share-lab/refaudit) 中的部分解析、规范化及标识符核对逻辑。原始版权与 MIT 许可证见 [MATCHING-LICENSE.md](public/MATCHING-LICENSE.md)。
- `lib/keywords.ts` 提取关键词并排序。文件解析、浏览器存储与 Markdown 导出分别位于 `lib/document.ts`、`lib/history.ts` 和 `lib/export.ts`。

## 部署

需要 Cloudflare Workers 与 D1：`/api/lookup`、`/api/model` 必须由服务端转发，纯静态托管无法运行。完整步骤见 [docs/DEPLOY.md](docs/DEPLOY.md)，配置样例见 `wrangler.deploy.json`。

## 开源协议与致谢

本项目以 [MIT 协议](LICENSE) 开源。

核心核对逻辑移植自滑铁卢大学 SHARE Lab 的 [refaudit](https://github.com/uw-share-lab/refaudit)（MIT）：`lib/matching.ts` 在其 BibTeX 解析、文本与标识符规范化、首位作者姓氏比对的基础上，增加了中文与非拉丁文字支持、字符二元组相似度、跨库候选排序与分项比对。原始版权与许可全文见 [public/MATCHING-LICENSE.md](public/MATCHING-LICENSE.md)，移植版未调用原 Python 包，评分与结论可能与原版不同。

其余第三方代码（shadcn/ui 样式、OpenAI Sites Vite 插件）与依赖（PDF.js 等）的许可见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

