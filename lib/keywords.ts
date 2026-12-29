import type { Paper } from './sources'

// Keep common technical phrases intact even when an ICU dictionary splits them.
// This small glossary also permits a second query in English without an AI key.
const glossary: Record<string, string> = {
  人工智能: 'artificial intelligence', 生成式人工智能: 'generative AI',
  大语言模型: 'large language models', 大型语言模型: 'large language models',
  机器学习: 'machine learning', 深度学习: 'deep learning', 神经网络: 'neural networks',
  卷积神经网络: 'convolutional neural networks', 强化学习: 'reinforcement learning',
  自然语言处理: 'natural language processing', 机器翻译: 'machine translation',
  自注意力机制: 'self attention', 多头注意力机制: 'multi head attention',
  注意力机制: 'attention mechanism', 检索增强生成: 'retrieval augmented generation',
  知识图谱: 'knowledge graphs', 幻觉: 'hallucination', 事实核查: 'fact checking',
  数据可视化: 'data visualization', 可视化: 'visualization', 时间序列: 'time series',
  推荐系统: 'recommender systems', 计算机视觉: 'computer vision', 图像识别: 'image recognition',
  图像分割: 'image segmentation', 医学图像分割: 'medical image segmentation',
  蛋白质结构: 'protein structure', 蛋白质: 'protein', 分子动力学: 'molecular dynamics',
  水模型: 'water models', 生物信息学: 'bioinformatics', 基因表达: 'gene expression',
  结直肠癌: 'colorectal cancer', 乳腺癌: 'breast cancer', 肺癌: 'lung cancer',
  生存分析: 'survival analysis', 生存率: 'survival rate', 临床试验: 'clinical trials',
  医学影像: 'medical imaging', 糖尿病: 'diabetes', 高血压: 'hypertension', 心血管疾病: 'cardiovascular disease',
  睡眠不足: 'sleep deprivation', 睡眠质量: 'sleep quality', 抑郁症: 'depression', 焦虑: 'anxiety',
  青少年: 'adolescents', 心理健康: 'mental health', 认知功能: 'cognitive function',
  学习成绩: 'academic performance', 社交媒体: 'social media', 高等教育: 'higher education',
  气候变化: 'climate change', 全球变暖: 'global warming', 碳排放: 'carbon emissions',
  可再生能源: 'renewable energy', 新能源汽车: 'electric vehicles', 空气污染: 'air pollution',
  数字经济: 'digital economy', 数字化转型: 'digital transformation', 供应链: 'supply chain',
  经济增长: 'economic growth', 创新绩效: 'innovation performance', 可持续发展: 'sustainable development', 人口老龄化: 'population aging',
}
const han = /\p{Script=Han}/u
const locked = new RegExp('(' + Object.keys(glossary).sort((a,b) => b.length - a.length).join('|') + ')', 'gu')
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', {granularity: 'word'}) : null
const stops = new Set((
  'the a an this that it is are was were be been being has have had do did does can could may will would to for of on at ' +
  'in by from as or between among through than into with using based used use uses a both but and we our they their its ' +
  'there also across how when more recent here propose proposed provide demonstrate investigate study studies research ' +
  'work paper presents present new method methods results show shows suggest suggests significantly effect effects impact ' +
  'reduce improve increase different important relies entirely abstract keywords references introduction ' +
  '选择 考察 近年来 近年来的 近年 借助 技术 领域 研究对象 过程 论文中 适合 有效 开展 探索 如何 帮我 推荐 找到 ' +
  '本文 本文中 我们 本 该 一种 一项 这些 在 中 中的 在于 对 对于 会对 的 并 并且 让 了 可以 可 通过 以及 与 和 或 及 以 ' +
  '利用 基于 一些 具有 采用 提出 研究 表明 结果 探讨 已经 有 相关 关于 最新 发现 数据库 显示 不同 之间 存在 作为 这种 问题 一直 ' +
  '方面 多种 更多 越来越 国内 国外 目前 已 被 由 是 为 将 其 从 分别 用 对应 重要 发现 阐述 特别 方法 系统性 特征 ' +
  '影响 显著 造成 提高 降低 分析 促进 应用 进行 主要 可能 可用 近年来 趋势 随着 发展 摘要 引言 关键词 标题 论文 文献 参考文献'
).split(' '))

function clean(s: string) {
  return s.normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim()
}

function parts(text: string): string[] {
  const out: string[] = []
  for (const piece of text.split(locked)) {
    if (Object.hasOwn(glossary, piece)) {
      out.push(piece)
      continue
    }
    for (const m of piece.matchAll(/\p{Script=Han}+|[\p{L}\d]+(?:[-‐‑][\p{L}\d]+)*|[^\s]/gu)) {
      if (han.test(m[0]) && segmenter) {
        for (const w of segmenter.segment(m[0])) out.push(w.segment)
      } else out.push(m[0])
    }
  }
  return out
}

const acronym = (s: string) => /^(?:[A-Z]{2,}[a-z\d]*|[a-z]+[A-Z][a-zA-Z\d]*|[A-Z][a-z]+[A-Z][a-zA-Z]*)$/.test(s)
function phrases(text: string) {
  const result: string[] = []
  let group = ''
  function flush() {
    if (group.length > 1 && group.length <= 65) result.push(group)
    group = ''
  }
  for (const p of parts(text)) {
    if (!/\p{L}/u.test(p) || stops.has(p.toLowerCase())) flush()
    else if (Object.hasOwn(glossary, p) || acronym(p)) {
      flush()
      result.push(p)
    } else {
      const zh = han.test(p)
      if (group && (zh !== han.test(group) || (zh ? group.length + p.length > 6 : group.split(' ').length >= 3))) flush()
      group += (group && !zh ? ' ' : '') + p
    }
  }
  flush()
  return result
}

/** Generate short search strings, never a whole manuscript. */
export function keywords(text: string): string[] {
  const body = text.slice(0, 40000).normalize('NFKC').replace(/\r\n?/g, '\n')
    .replace(/([a-z])-\n([a-z])/g, '$1$2')
    .replace(/https?:\/\/\S+|[\w.+-]{1,64}@[\w.-]{1,253}\.\w+/gi, ' ')
    .split(/^\s*(?:#+\s*)?(?:\d+[.、]?\s*)?(?:参\s*考\s*文\s*献|references|bibliography)\s*[:：]?\s*(?:\n|$|(?=\[\d+\]))/im)[0]
    .replace(/(?:请|帮我|请帮我)?(?:推荐|提供|查找|搜索|检索|找一下|找)(?:一些|相关|合适的|对应的|的)?(?:参考)?文献[。！!]?/g, '')
    .trim()
  if (!body) return []
  const tags = body.match(/(?:【?关\s*键\s*[词字]】?|\bkey\s*words?\b|\bindex terms\b)\s*[:—\-]?\s*([^\n。]{1,200})/i)?.[1]
  const intro = body.match(/(?:【?摘\s*要】?|\babstract\b)\s*[:—\-]?\s*([\s\S]{1,1800})/i)?.[1]
  const first = clean(body.split('\n', 1)[0].replace(/^(?:#+\s*|(?:标题|题目|title)\s*:\s*)/i, ''))
  const title = first.length <= 95 && !/[。；!?！？]|^(?:摘要|关键词|abstract\b|keywords\b)/i.test(first) ? first : ''
  // Abbreviations defined in the manuscript are stronger cues than institutional initials.
  const defined = new Set(Array.from(body.slice(0,3000).matchAll(/\b([A-Z][A-Z\d]{1,11})(?=\s*(?:\([A-Za-z]|数据库|数据集|算法|模型|队列))/g), m=>m[1]))

  const terms = new Map<string, {label:string, weight:number}>()
  function add(labels:string[], priority:number) {
    labels.slice(0, 150).forEach((term, i) => {
      const label = clean(term)
      if (label.length < 2 || label.length > 65 || !/\p{L}/u.test(label)) return
      const weight = priority + 4 / (1 + i / 2) + (Object.hasOwn(glossary, label) ? 2 : defined.has(label) ? 3 : acronym(label) ? 1.4 : 0)
      const key = label.toLowerCase()
      const prev = terms.get(key)
      terms.set(key, {label: prev?.label ?? label, weight: prev ? Math.max(prev.weight, weight) + 0.45 : weight})
    })
  }
  if (tags) add(tags.split(/[,;、|·]/), 12)
  if (title) add(phrases(title), 7)
  if (intro) add(phrases(intro), 4)
  add(phrases(body.slice(0, 3000)), 2)
  const ranked = [...terms.values()].sort((a,b) => b.weight - a.weight).map(x=>x.label)
  const primary = ranked.filter((t,i) => !ranked.slice(0,i).some(top => top.toLowerCase().includes(t.toLowerCase())))
  const queries: string[] = []
  const seen = new Set<string>()
  function push(labels:string[]) {
    const chosen: string[] = []
    for (const item of labels) {
      if (chosen.length >= 3) break
      if (chosen.some(x=>x.toLowerCase()===item.toLowerCase())) continue
      const joined = [...chosen, item].join(' ')
      if (joined.length <= 88 && joined.split(' ').length <= 8) chosen.push(item)
    }
    const q = chosen.join(' ')
    const key = q.toLowerCase().split(/\s+/).sort().join(' ')
    if (q && !seen.has(key)) {
      seen.add(key)
      queries.push(q)
    }
  }
  if (!tags && title && !han.test(title) && title.split(' ').length <= 8 && primary.length) push([title])
  push(primary)
  const bilingual = primary.flatMap(t => Object.hasOwn(glossary, t) ? [glossary[t]] : han.test(t) ? [] : [t])
  if (primary.some(t => han.test(t)) && (bilingual.length > 1 || primary.length === 1 || bilingual[0]?.includes(' '))) push(bilingual)
  if (bilingual.length >= 3) push([bilingual[0], bilingual[1]])
  if (primary.length >= 3) push([primary[0], primary[1]])
  return queries.slice(0,3)
}

function plain(text: string) {
  return clean(text.replace(/<[^>]*>/g, ' ')).toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim()
}
const stem = (s:string) => s.length > 4 ? s.replace(/ies$/, 'y').replace(/([^siu])s$/, '$1') : s
function tokens(query:string) {
  const unique = new Map<string,string>()
  for (const term of parts(clean(query).replace(/[^\p{L}\d]+/gu, ' '))) {
    const lower = term.toLowerCase()
    if (term.length > 1 && /\p{L}/u.test(term) && !stops.has(lower)) unique.set(stem(lower), term)
  }
  return [...unique].map(([key,label])=>({key,label}))
}
function searchable(text:string) {
  const phrase = plain(text)
  const words = new Set(phrase.split(' ').map(stem))
  return {phrase, has: ({key}:{key:string}) => han.test(key) ? phrase.includes(key) : words.has(key)}
}

type Hit = {paper:Paper, score:number, reasons:string[]}
const generic = new Set(['data', 'analysis', 'model', 'system', 'large', 'method', 'algorithm',
  'approach', 'technology', 'information', '数据', '模型', '系统', '算法', '信息'])

/** Rank textual overlap only. A result is a reading suggestion, never a verification verdict. */
export function recommend(queries: string[], papers: Paper[]): Hit[] {
  const searches = queries.map(q=>({phrase:plain(q), words:tokens(q)})).filter(s=>s.words.length)
  const hits: Hit[] = []
  for (const paper of papers) {
    if (!paper.title?.trim()) continue
    const title = searchable(paper.title)
    const abstract = searchable(paper.abstract ?? '')
    let best: Hit | undefined
    for (const s of searches) {
      const inTitle = s.words.filter(title.has)
      const inAbstract = s.words.filter(w=>!title.has(w) && abstract.has(w))
      const count = inTitle.length + inAbstract.length
      const coverage = count / s.words.length
      if (coverage < 0.36 || count < Math.min(2,s.words.length)) continue
      if (coverage <= 0.5 && [...inTitle,...inAbstract].filter(t=>!generic.has(t.key)).length < 2) continue
      if (!inTitle.length && (count < 2 || coverage < 0.6)) continue
      const exact = title.phrase.includes(s.phrase) ? 12 : abstract.phrase.includes(s.phrase) ? 5 : 0
      const score = Math.round(44 * inTitle.length / s.words.length + 36 * coverage + exact + Math.min(8,count*2))
      if (best && score <= best.score) continue
      const reasons: string[] = []
      if (inTitle.length) reasons.push('题名匹配「' + inTitle.map(t=>t.label).join('、') + '」')
      if (inAbstract.length) reasons.push('摘要匹配「' + inAbstract.map(t=>t.label).join('、') + '」')
      best = {paper, score, reasons}
    }
    if (best) hits.push(best)
  }
  // Prefer the strongest matching record, then the most complete one on ties.
  const richness = (p:Paper) => Number(!!p.doi) * 2 + Number(!!p.abstract) + Number(!!p.authors?.length)
  hits.sort((a,b)=>b.score - a.score || richness(b.paper)-richness(a.paper))
  const seen = new Set<string>()
  return hits.filter(({paper:p})=>{
    const ids = [
      'title:' + plain(p.title).replace(/\s/g, ''),
      p.doi && 'doi:' + p.doi.trim().toLowerCase().replace(/^(?:https?:\/\/(?:dx\.)?doi.org\/|doi:\s*)/,''),
      p.pmid && 'pmid:' + p.pmid,
      p.arxiv && 'arxiv:' + p.arxiv.toLowerCase().replace(/v\d+$/,''),
    ].filter((id):id is string => !!id)
    const duplicate = ids.some(id=>seen.has(id))
    ids.forEach(id=>seen.add(id))
    return !duplicate
  })
}
