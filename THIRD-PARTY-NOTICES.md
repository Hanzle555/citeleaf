# 第三方代码与许可

本项目以 MIT 协议开源（见 [LICENSE](LICENSE)）。以下第三方代码随仓库分发或作为依赖使用，版权归原作者所有，使用时请一并遵守其许可。

## 随仓库分发的代码

| 来源 | 许可 | 版权 | 位置 |
| --- | --- | --- | --- |
| [refaudit](https://github.com/uw-share-lab/refaudit) 0.4.9 | MIT | SHARE Lab, University of Waterloo | `lib/matching.ts`（由 `bibtex.py`、`normalize.py`、`checker.py` 移植并扩展）；完整声明见 [public/MATCHING-LICENSE.md](public/MATCHING-LICENSE.md) |
| [shadcn/ui](https://ui.shadcn.com/) Tailwind 样式 | MIT | Copyright (c) 2023 shadcn | `vendor/shadcn-tailwind-4.13.0.css`；许可见 `vendor/shadcn-tailwind-4.13.0.LICENSE.md` |
| [OpenAI Sites Vite 插件](https://github.com/openai/sites) 0.2.0 | MIT | Copyright (c) 2026 OpenAI | `scripts/vite/sites-vite-plugin.ts`；许可见 `scripts/vite/sites-vite-plugin.LICENSE` |

## 作为依赖使用

| 依赖 | 许可 |
| --- | --- |
| Next.js、React、Radix UI、Tailwind CSS、lucide-react、drizzle-orm 等 | MIT / Apache-2.0，详见 `node_modules` 中各包自带许可 |
| [PDF.js](https://mozilla.github.io/pdf.js/)（pdfjs-dist） | Apache-2.0，Copyright Mozilla Foundation |
| Wrangler、Cloudflare Workers 类型 | MIT / Apache-2.0 |

## 数据源与接口

本项目调用 Crossref、OpenAlex、PubMed（NCBI E-utilities）、Europe PMC、arXiv、Semantic Scholar、DOAJ、DataCite、OpenAIRE、PDBe、ERIC、Open Library、INSPIRE-HEP、OSTI.GOV、NASA NTRS、J-STAGE、DBLP、SerpApi 等公开接口。代码不包含这些服务的数据，使用时请遵守各自的使用条款与请求频率要求。

模型接口（OpenAI、xAI、Google、Anthropic）由使用者自行提供密钥，费用与条款由各服务商决定。
