export const catalog = {
  crossref: ["Crossref", "DOI 与出版元数据"],
  openalex: ["OpenAlex", "跨学科论文与期刊"],
  datacite: ["DataCite", "数据集、预印本与 DOI"],
  doaj: ["DOAJ", "开放获取期刊"],
  arxiv: ["arXiv", "预印本"],
  semantic: ["Semantic Scholar", "跨学科论文与摘要"],
  pubmed: ["PubMed", "生物医学文献"],
  europepmc: ["Europe PMC", "医学、生命科学与 PMID"],
  biorxiv: ["bioRxiv", "生物学预印本 · 仅按 DOI"],
  medrxiv: ["medRxiv", "医学预印本 · 仅按 DOI"],
  publications: ["OpenAIRE Publications", "开放获取出版物"],
  datasets: ["OpenAIRE Datasets", "科研数据集"],
  pdbe: ["PDBe", "蛋白质结构与关联论文"],
  eric: ["ERIC", "教育研究"],
  library: ["Open Library", "图书与初版年份"],
  inspire: ["INSPIRE-HEP", "高能物理学"],
  osti: ["OSTI.GOV", "能源、材料与技术报告"],
  nasa: ["NASA NTRS", "航空航天技术报告"],
  jstage: ["J-STAGE", "日本学术期刊"],
  dblp: ["DBLP", "计算机科学 · 可能要求人机验证"],
  scholar: ["Google Scholar", "通过 SerpApi 自动检索"]
} as const
export type Source = keyof typeof catalog
export const sourceIds = Object.keys(catalog) as Source[]
export const sourceKeys = {scholar:"SERPAPI_KEY",semantic:"SEMANTIC_SCHOLAR_API_KEY",pubmed:"NCBI_API_KEY",openalex:"OPENALEX_API_KEY",publications:"OPENAIRE_API_KEY",datasets:"OPENAIRE_API_KEY"} as Partial<Record<Source,string>>
export const intervals:Record<Source,number>={arxiv:3200,crossref:1050,pubmed:1250,semantic:1200,publications:800,datasets:800,pdbe:600,scholar:1200,openalex:800,datacite:1100,doaj:1200,europepmc:750,biorxiv:1200,medrxiv:1200,eric:1050,library:1250,inspire:1050,osti:1100,nasa:1100,jstage:2100,dblp:2100}
export const pool=(id:Source)=>id==="datasets"?"publications":id==="medrxiv"?"biorxiv":id
export const providers = {
  gpt: ["GPT", "gpt-5.4-mini"],
  grok: ["Grok", "grok-4.7"],
  gemini: ["Gemini", "gemini-3.6-flash"],
  claude: ["Claude", "claude-sonnet-4-6"]
} as const
export type Provider = keyof typeof providers
export const providerIds = Object.keys(providers) as Provider[]
export type Mode = "verify" | "find"
export type Model = {id:Provider,model:string,key:string,enabled:boolean}
export type Config = {enabled:Source[],keys:Record<string,string>,models:Model[],mix:boolean,expand:boolean,cache:boolean,all:boolean}
export function defaults():Config {
  return {enabled:sourceIds.filter(s=>s!=="scholar"&&s!=="dblp"),keys:{},models:providerIds.map(id=>({id,model:providers[id][1],key:"",enabled:false})),mix:true,expand:true,cache:true,all:false}
}
export const modeLabel = (mode:Mode)=>mode==="find"?"反向找文献":"文献查证"
export const sampleRefs = `[1] LeCun, Y., Bengio, Y., & Hinton, G. (2015). Deep learning. Nature, 521(7553), 436–444. https://doi.org/10.1038/nature14539
[2] Vaswani, A., et al. (2017). Attention Is All You Need. arXiv:1706.03762
[3] Pedregosa, F., et al. (2011). Scikit-learn: Machine Learning in Python. Journal of Machine Learning Research, 12, 2825–2830. DOI: 10.1038/nature14539`
export const sampleFind = "近年来，大语言模型在生成文本时可能产生事实性幻觉。检索增强生成（Retrieval-Augmented Generation）通过引入外部知识库中的相关文档，有助于提高回答的准确性与可追溯性。"
export const sampleDoi = "10.1038/nature14539"

