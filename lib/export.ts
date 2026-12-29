import { labels, scholarLink, summary, type Report } from './research.ts'
import { catalog, modeLabel, type Source } from './config.ts'

// Manuscript text, provider responses and model output are data, never Markdown.
function line(value: unknown): string {
  return String(value ?? '').replace(/[\uD800-\uDFFF]/gu, '\uFFFD')
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ').trim()
}
function text(value: unknown): string {
  return line(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[\\`*_~!#|$^[\]@]/g, c => '&#' + c.charCodeAt(0) + ';')
    .replace(/\b(https?|ftp):/gi, '$1&#58;').replace(/\bwww\./gi, 'www&#46;')
}
function link(label: string, raw: string): string {
  try {
    const u = new URL(raw)
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return ''
    const href = u.href.replace(/[()'\[\]\\|`]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())
      .replace(/&/g, '&amp;')
    return '[' + text(label) + '](' + href + ')'
  } catch { return '' }
}
function doiLink(value: string) {
  const doi = line(value).replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '')
  return /^10\.\d{4,9}\/\S+$/i.test(doi)
    ? link(doi, 'https://doi.org/' + doi.split('/').map(encodeURIComponent).join('/'))
    : text(value)
}

/** Export the evidence already collected. Exclude the full manuscript and credentials. */
export function markdown(r: Report): string {
  const find = r.mode === 'find'
  const rows = r.results
  const out = [
    '# 引文猫 · ' + modeLabel(r.mode) + '报告', '',
    '**任务**　' + text(r.title),
    '', '**开始时间**　' + new Date(r.time).toLocaleString('zh-CN', {hour12:false}), '',
  ]
  if (r.file && r.file !== r.title) out.push('**导入文件**　' + text(r.file), '')
  if (r.stopped) out.push('> **任务未完整结束**　' + text(r.stopped), '')
  out.push('## 概要', '', summary(r), '')
  if (!find && rows.length) {
    const review = rows.filter(x => x.status !== 'match').length
    out.push('**需复核占比**　' + +(100 * review / rows.length).toFixed(1) + '%（' + review + ' / ' + rows.length + '）', '',
      '占比按已处理条目计算，包含信息冲突、需要复核、未检索到和检索失败。未检索到不能证明文献虚构。', '')
  }
  out.push(find
    ? '相关度按检索词与题名、摘要的文字匹配情况计算。请逐篇核对原文是否支持待引用的论点。'
    : '查证范围为书目信息。信息一致只能说明所核字段匹配，引用的论点仍需查阅原文。', '')
  if (r.queries.length) {
    out.push('### 检索词', '')
    for (const q of r.queries) out.push('- ' + text(q) + ' · ' + link('Google Scholar', scholarLink(line(q))))
    out.push('')
  }
  if (rows.length) {
    out.push(find ? '## 推荐文献' : '## 查证结果', '',
      find ? '| 序号 | 文献题名 | 相关度 | 首选来源 |' : '| 序号 | 输入引文 | 结论 | 对照来源 |',
      '| ---: | --- | --- | --- |')
    rows.forEach((e,i) => {
      const title = line(find ? e.paper?.title || e.raw : e.raw)
      const display = title.length > 100 ? title.slice(0,100) + '…' : title
      out.push('| ' + (i+1) + ' | ' + text(display) + ' | ' +
        (find ? text(e.score) + '/100' : labels[e.status]) + ' | ' + (text(e.paper?.source) || '—') + ' |')
    })
    out.push('', '## 逐条依据', '')
    rows.forEach((e,i) => {
      const p = e.paper
      out.push('### ' + (i+1) + '. ' + (find ? text(p?.title || e.raw) : labels[e.status]), '')
      if (!find) {
        out.push('- **输入引文**　' + text(e.raw))
        if (e.query && e.query !== e.raw) out.push('- **检索内容**　' + text(e.query))
      } else out.push('- **相关度**　' + text(e.score) + '/100')
      for (const reason of e.reasons) out.push('- **' + (find ? '匹配要点' : '判断依据') + '**　' + text(reason))
      if (p) {
        if (!find) out.push('- **数据库题名**　' + text(p.title))
        if (p.authors.length) out.push('- **作者**　' + text(p.authors.join('、')))
        const meta = [p.venue, p.year, p.volume && '卷 ' + p.volume, p.pages && '页 ' + p.pages].filter(Boolean)
        if (meta.length) out.push('- **出版信息**　' + text(meta.join(' · ')))
        const url = link(p.source, p.url)
        out.push('- **记录来源**　' + (url || text(p.source)))
        if (p.doi) out.push('- **DOI**　' + doiLink(p.doi))
        if (p.pmid) out.push('- **PMID**　' + text(p.pmid))
        if (p.arxiv) out.push('- **arXiv**　' + text(p.arxiv))
      }
      if (e.also.length) out.push('- **其他收录来源**　' + text(e.also.join('、')))
      if (e.errors.length) out.push('- **未能完成检索的来源**　' + text(e.errors.join('、')))
      const q = line(e.query || e.raw || p?.title)
      if (q) out.push('- **人工复查**　' + link('在 Google Scholar 检索', scholarLink(q)))
      if (p?.abstract) out.push('', '> **数据库摘要**　' + text(p.abstract))
      out.push('')
    })
  }
  out.push('## 数据库覆盖情况', '')
  const sources = Object.entries(r.sources)
  if (sources.length) {
    out.push('返回条数按请求累计，包含重复记录及未入选的候选项。', '',
      '| 数据库 | 联网成功 | 失败 | 重试 | 暂停 | 缓存命中 | 最早缓存时间 | 返回条数 | 最近一次错误 |', '| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | --- |')
    for (const [id, stat] of sources) {
      const name = Object.hasOwn(catalog, id) ? catalog[id as Source][0] : id
      out.push('| ' + [name,stat.ok,stat.failed,stat.retries||0,stat.skipped||0,stat.cached||0,stat.oldest?new Date(stat.oldest).toLocaleString('zh-CN'):'—',stat.found,stat.message||'—'].map(text).join(' | ') + ' |')
    }
  } else out.push('本次没有数据库请求记录。')
  if (r.reviews.length) {
    out.push('', '## 模型分析', '', '以下为模型意见，核验时请优先查看数据库记录和论文原文。')
    for (const review of r.reviews) {
      out.push('', '### ' + text(review.model) + (review.error ? '（调用失败）' : ''), '')
      for (const part of review.text.split(/\r?\n/).filter(s => s.trim())) out.push('> ' + text(part), '')
    }
  }
  return out.join('\n').trimEnd() + '\n'
}
