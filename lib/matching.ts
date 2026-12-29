/*! Parts adapted from refaudit 0.4.9, Copyright (c) 2026 SHARE Lab,
 * University of Waterloo. MIT, see MATCHING-LICENSE.md. */
import type { Paper } from './sources'

export type Ref = {
  raw: string
  title: string
  authors: string[]
  year?: number
  doi?: string
  pmid?: string
  arxiv?: string
  pdb?: string
  venue?: string
  volume?: string
  pages?: string
}

export type Verdict = {
  status: 'match' | 'conflict' | 'uncertain' | 'missing'
  paper?: Paper
  score: number
  reasons: string[]
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()
const trim = (s: string) => clean(s).replace(/^[\s.:,;·"“”《》「」。，、]+|[\s.,;:"“”《》「」。，、]+$/g, '')
const yearPattern = /(?<!\d)(?:18|19|20)\d{2}(?!\d)/
const doiPattern = /(?:(?:doi\s*:?\s*)?(?:(?:https?:\/\/)?(?:www\.)?(?:dx\.)?doi\.org\/)?)?(10\.\d{4,9}\/[-._;()/:a-z0-9<>\[\]+]+)/i
const arxivPattern = /(?:arxiv\.org\/(?:abs|pdf)\/|10\.48550\/arxiv\.|arxiv(?:\s+preprint)?[\s:.]+|^)(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?(?:\.pdf)?(?!\d)/i
const pmidPattern = /(?:pubmed\.ncbi\.nlm\.nih\.gov\/|ncbi\.nlm\.nih\.gov\/pubmed\/|PMID[\s:]+)(\d{1,9})\b/i
const pdbPattern = /(?:\bpdb(?:\s*(?:id|code|编号))?[\s:]+|\/(?:entry\/pdb|structure)\/)([1-9][a-z\d]{3})\b/i

function doiOf(s: string): string | undefined {
  let doi = s.match(doiPattern)?.[1].toLowerCase().replace(/[.,;:]+$/, '')
  if (!doi) return undefined
  // Preserve parentheses that belong to the DOI, e.g. older Elsevier records.
  for (const [open, close] of [['(', ')'], ['[', ']'], ['<', '>']]) {
    if (doi.endsWith(close) && doi.split(close).length > doi.split(open).length) doi = doi.slice(0, -1)
  }
  return doi
}

function identifiers(s: string) {
  return {
    doi: doiOf(s),
    pmid: s.match(pmidPattern)?.[1],
    arxiv: s.match(arxivPattern)?.[1].toLowerCase(),
    pdb: s.match(pdbPattern)?.[1].toLowerCase(),
  }
}

// TypeScript port of refaudit/bibtex.py. A regex cannot delimit nested
// BibTeX titles. Skip escaped delimiters while counting the braces.
function closing(s: string, start: number): number {
  const quote = s[start] === '"'
  let depth = 0
  for (let i = start + 1; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue }
    if (!depth && s[i] === (quote ? '"' : '}')) return i
    if (s[i] === '{') depth++
    else if (s[i] === '}' && depth) depth--
  }
  return s.length
}

function bibtex(text: string): Ref[] {
  const entries = [...text.matchAll(/@(\w+)\s*[{(]\s*[^,\s{}]+\s*,/g)]
  const refs: Ref[] = []
  for (const [i, m] of entries.entries()) {
    if (/^(?:comment|preamble|string)$/i.test(m[1])) continue
    const body = text.slice(m.index! + m[0].length, entries[i + 1]?.index).trim()
    const fields: Record<string, string> = Object.create(null)
    const field = /(\w+)\s*=\s*/g
    let pair
    while ((pair = field.exec(body))) {
      let start = field.lastIndex, end = start
      if ('{"'.includes(body[start])) {
        end = closing(body, start++)
      } else {
        while (end < body.length && !',})\n'.includes(body[end])) end++
      }
      fields[pair[1].toLowerCase()] = clean(body.slice(start, end).replace(/[{}]/g, '').replace(/\\([&_%])/g, '$1'))
      field.lastIndex = end + 1
    }
    const raw = clean(m[0] + body)
    const ids = identifiers([fields.eprint, fields.doi, fields.url, fields.journal, fields.note].join(' '))
    refs.push({
      raw, title: fields.title || '', authors: fields.author?.split(/\s+and\s+/i) ?? [],
      year: Number((fields.year || fields.date)?.match(yearPattern)?.[0]) || undefined,
      venue: fields.journal || fields.booktitle, volume: fields.volume, pages: fields.pages?.replace(/--/g, '-'),
      ...ids, pmid: fields.pmid || ids.pmid,
    })
  }
  return refs
}

const kind = /\[(?:[JMDCRPGNTSZAB]|EB|DB|CP|DS|CM)(?:\/\w+)?\]/i
const nameHint = /(?:\bet al\b|^[\p{L}'-]+ (?:[A-Z]{1,2}|[A-Z] [A-Z])$|\b[A-Z]\. |[,;&、]|^[\p{Script=Han}·]{2,6}(?:等)?$)/u
const quotedTitle = /[《“"]([^"”》]{3,})[”》"]/
function splitNames(s: string) {
  return trim(s.replace(/(?:\bet\s+al\.?|等)$/i, ''))
    .split(/\s+(?:and|&)\s+|[;、&]|,\s*(?=\p{L}{2,}(?:[\s,.-]|$)|[A-Z]\. \p{Lu}\p{Ll})/u)
    .map(trim).filter(n => n && !/^(?:et al|等|others)$/i.test(n))
}

function plainRef(raw: string): Ref {
  const input = raw.normalize('NFKC').replace(/[–—−]/g, '-')
  const ids = identifiers(input)
  const body = trim(input.replace(doiPattern, '').replace(arxivPattern, '')
    .replace(pmidPattern, '').replace(pdbPattern, '').replace(/(?:https?:\/\/|www\.)\S*/gi, '')
    .replace(/\(\s*\)|\[\s*\]|(?:doi|arxiv preprint)\s*:?\s*$/gi, '')
    .replace(/[([]\s*[.,;。]*$/, ''))
  const ref: Ref = { raw, ...ids, authors: [], title: '' }
  if (!body) return ref

  const apa = body.match(/^(.{1,400}?)\s*\(((?:18|19|20)\d\d)[a-z]?\)(?:\s*[.,:]\s*| +)(.+)$/)
  const trailing = body.match(/^(.+?)(?: \(| - )([^()]{1,150}?)[, (]+((?:18|19|20)\d\d)\)$/)
  const short = body.match(/^([\p{L}'-]+ & [\p{L}'-]+),\s*(.+?,\s*(?:18|19|20)\d\d[,;].+)$/u)
  const quote = body.match(quotedTitle)
  const marker = body.match(kind)
  // Page ranges, article numbers and issue numbers can look like years.
  const publication = (marker ? body.slice(marker.index) : body)
    .replace(/\b\d+\s*-\s*\d+\b/g, '').replace(/:\s*[a-z]?\d{4,}/gi, '')
  const date = apa?.[2] || publication.match(/(?:^|[^\d])\(((?:18|19|20)\d\d)\)$/)?.[1]
    || publication.match(yearPattern)?.[0]
  ref.year = Number(date) || undefined

  let work = body
  let venue = ''
  if (trailing && (nameHint.test(trailing[2]) || /^[A-Z][\p{L}'-]{1,30}$/u.test(trailing[2]))) {
    ref.authors = splitNames(trailing[2])
    work = trailing[1]
  } else if (short && ids.doi) {
    ref.authors = splitNames(short[1])
    venue = short[2]
    work = ''
  } else if (apa && !kind.test(apa[1]) && !/\d{2,}[-:]\d|:/.test(apa[1])) {
    ref.authors = splitNames(apa[1])
    work = apa[3]
  } else if (quote && quote.index! < 400) {
    ref.authors = splitNames(trim(body.slice(0, quote.index)).replace(/[( ](?:18|19|20)\d\d\)?\.?$/, ''))
    work = quote[1]
    venue = body.slice(quote.index! + quote[0].length).replace(kind, '')
  } else {
    // Vancouver, GB/T 7714, or initials before surnames. Do not split
    // after a single initial that starts or continues an author's name.
    const beforeKind = body.split(kind, 1)[0]
    const segment = beforeKind.match(/^(.{1,400}?)[.。]\s*(?=.{3,})/u)
    const authorPart = beforeKind.match(/^(.{1,400}?\bet al)\.[, ]+/i)
      || beforeKind.match(/^((?:[A-Z]\. ){1,3}\p{L}[\p{L}'-]+(?:,\s*(?:[A-Z]\. ){1,3}\p{L}[\p{L}'-]+)*)\.\s+/u)
      || beforeKind.match(/^(.{1,400}?(?:,\s*[A-Z]\.)+(?:,?\s*&\s*[^,]+,\s*[A-Z]\.)?)\s+(?=[A-Z])/)
      || (segment && nameHint.test(segment[1]) && segment[1].length > 1 ? segment : null)
    if (authorPart) {
      ref.authors = splitNames(authorPart[1])
      work = body.slice(authorPart[0].length)
    }
  }

  if (date && ref.authors.length) work = work.replace(new RegExp('^\\(?'+date+'\\)?[. ,]+'), '')
  if (!venue) {
    const separator = work.match(kind) || work.match(/[。]\s*|\.\s+(?=[A-Z\p{Script=Han}])/u)
      || work.match(/,\s*(?=[A-Z][\p{L} .-]{1,80},\s*(?:18|19|20)\d\d)/u)
    if (separator) {
      venue = work.slice(separator.index! + separator[0].length)
      work = work.slice(0, separator.index)
    }
  }
  if (date && !venue) work = work.replace(new RegExp('[,. ]*\\(?'+date+'\\)?[., ]*$'), '')
  ref.title = trim(work.replace(/^(?:题名|标题|title)\s*:\s*/i, ''))
  venue = trim(venue)
  if (venue) {
    const tail = venue.replace(/^(?:in\s*:\s*|\/\/)/i, '')
    const year = apa?.[2] || tail.replace(/\b\d+\s*-\s*\d+\b/g, '').match(/(?:^|[\s,;(])((?:18|19|20)\d\d)(?=[\s,;:.)年]|$)/)?.[1] || date
    ref.year = Number(year) || undefined
    const journal = trim(tail.split(/[,(;]|\s+(?=\d)/, 1)[0])
    if (journal && !/^(?:arxiv|vol\.?|pp\.?)$/i.test(journal) && !/^\d/.test(journal)) ref.venue = journal
    const details = year ? tail.replace(new RegExp('(^|[ ,;])\\(?'+year+'\\)?(?=\\s*[,;]|$)'), '$1') : tail
    const parts = details.match(/(?:^|[,\s;])(\d{1,4})(?:\(\d+\))?\s*[:,]\s*([A-Za-z]?\d+(?:-\d+)?)/)
    ref.volume = parts?.[1] === year ? undefined : parts?.[1]
    ref.pages = parts?.[2] || details.match(/\b\d+-\d+\b/)?.[0]
  }
  return ref
}

function continuation(previous: string, line: string) {
  if (previous.length > 6000) return false
  const prior = previous.normalize('NFKC')
  const next = line.normalize('NFKC')
  const hadId = Object.values(identifiers(prior)).some(Boolean)
  const hasId = Object.values(identifiers(next)).some(Boolean)
  // Keep a bare ID attached to the preceding citation, but do not merge
  // distinct one-ID-per-line batches.
  if (!hadId && hasId && /^[(\[]?(?:doi|https?:\/\/|10\.\d{4,9}\/|arxiv|PMID|PDB)/i.test(next)) return true
  if (hadId) return false
  if (/^(?:vol\.|pp\.|[0-9]+[(:])/i.test(next) && yearPattern.test(prior)) return true
  if (/^[a-z]/.test(next) && !/[.。;]$/.test(prior) && !hasId) return true
  // APA author line ending with just the publication year.
  const names = prior.match(/^(.+?)\s*\((?:18|19|20)\d\d[a-z]?\)\.?$/)
  if (names && nameHint.test(names[1])) return true
  // A journal line after an APA title, or a wrapped GB/T title/journal.
  if ((yearPattern.test(prior) || kind.test(prior)) && !kind.test(next)
      && /^[\p{L}& .-]{2,100}[,;.\s]+\d{1,4}(?:\(|[,:;])/u.test(next)) return true
  if (/\[[A-Z/]+\]\.?$/i.test(prior) && !kind.test(next)) return true
  return !kind.test(prior) && !yearPattern.test(prior) && kind.test(next)
    && /^[\p{Script=Han} ,、·等]{2,40}[.。]/u.test(prior)
    && !/^[\p{Script=Han} ,、·等]{2,40}[.。]/u.test(next)
}

export function parseReferences(text: string): Ref[] {
  let s = text.replace(/\r\n?/g, '\n').replace(/[\u200B\uFEFF\u00AD]/g, '').trim()
  if (!s) return []
  if (/@\w+\s*[{(]\s*[^,\s{}]+\s*,/.test(s)) return bibtex(s)

  // Prefer the final standalone heading over a table-of-contents entry.
  const heading = /^[ \t#*]*(?:\d{1,2}[.、 \t]+)?(?:参[ \t]*考[ \t]*文[ \t]*献|引用文献|references|bibliography|works cited)[ \t:*：]*(?=$|[\[［【])/gim
  const headings = [...s.matchAll(heading)]
  const last = headings[headings.length - 1]
  if (last) s = s.slice(last.index! + last[0].length).split(/^\s*(?:致谢|附录|appendix|acknowledg[e]?ments?).*$/im, 1)[0]
  s = s.replace(/^[ \t]*(?:[-*•]\s+|#{1,4}\s*)/gm, '').trim().replace(/^(?:参考文献|references)[:：]\s*/i, '')
    .replace(/(10\.\d{4,9}\/)[ \t]*\n[ \t]*(?=[\w.])/g, '$1')
  const numbers = [...s.matchAll(/(?:^|(?<=[\s。.;；]))(?:[\[［【]\s*\d{1,3}\s*[\]］】]|^[ \t]*(?:[(（]\d{1,3}[)）]|\d{1,3}(?:[、)）]|[.．](?!\d))))[ \t]*/gm)]
  let rows: string[] = []
  if (numbers.length && (numbers[0].index === 0 || numbers.length > 1 || last)) {
    rows = numbers.map((m, i) => s.slice(m.index! + m[0].length, numbers[i + 1]?.index))
  } else {
    for (const line of s.split(/\n+/).map(clean).filter(Boolean)) {
      const previous = rows[rows.length - 1]
      if (previous && continuation(previous, line)) rows[rows.length - 1] += '\n' + line
      else rows.push(line)
    }
  }
  return rows.flatMap(row => {
    const items = row.replace(/\b(doi|arxiv|pmid|pdb)\s*[:：]\s*/gi, '$1:')
      .split(/(?:[,;，；、]\s*|\s+)(?=(?:doi:|10\.\d{4,9}\/|PMID:|arXiv:|PDB:|https?:\/\/doi\.org\/))/i)
    // "Title. PMID: … DOI: …" is one record. Split only bare lists.
    return items.length > 1 && items.every(item => {
      const parsed = plainRef(clean(item))
      return !parsed.title && !parsed.authors.length && (parsed.doi || parsed.arxiv || parsed.pmid || parsed.pdb)
    }) ? items : [row]
  }).map(r => clean(r.replace(/(10\.\d{4,9}\/)\s+/g, '$1')
    .replace(/(\p{Script=Han})[ \t]*\n[ \t]*(?=\p{Script=Han})/gu, '$1'))).filter(Boolean)
    .map(plainRef).filter(r => !!(r.title || r.doi || r.pmid || r.arxiv || r.pdb || r.authors.length))
}

// Port of refaudit/normalize.py. Keep all scripts and tokenize Han characters
// individually, since Chinese titles often have no spaces.
const stopWords = new Set('a an the of for and or in on at to with without via using toward towards'.split(' '))
function fold(s: string) {
  return clean(s.replace(/\$[^$]*\$/g, ' ').replace(/\\[a-z]+\s*/gi, ' ').replace(/[{}]/g, '')
    .normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' '))
}
function tokens(s: string) {
  return s.replace(/(\p{Script=Han})/gu, ' $1 ').split(/\s+/).filter(t => t && !stopWords.has(t))
}

// Sørensen–Dice on character pairs keeps the browser pass linear per candidate.
function overlap(a: string, b: string) {
  if (!a || !b) return 0
  if (a === b) return 1
  if (a.length < 2 || b.length < 2) return 0
  const pairs = new Map<string, number>()
  for (let i = 1; i < a.length; i++) {
    const key = a.slice(i - 1, i + 1)
    pairs.set(key, (pairs.get(key) || 0) + 1)
  }
  let count = 0
  for (let i = 1; i < b.length; i++) {
    const key = b.slice(i - 1, i + 1)
    const n = pairs.get(key) || 0
    if (n) { count++; pairs.set(key, n - 1) }
  }
  return 2 * count / (a.length + b.length - 2)
}

function droppedSubtitle(a: string, b: string) {
  const [short, long] = a.length <= b.length ? [a,b] : [b,a]
  const main = long.split(/[:：–—]|\s+-\s+/, 1)[0]
  const words = tokens(fold(short))
  return main !== long && words.length >= 3 && words.join('').length >= 10
    && fold(short) === fold(main) && !/\d/.test(long.slice(main.length))
}

function similarity(a: string, b: string) {
  const fa = fold(a), fb = fold(b)
  if (!fa || !fb) return 0
  if (fa === fb) return 1
  const ratio = overlap(fa, fb)
  // A shared opening phrase on its own is too weak to infer a missing subtitle.
  if (droppedSubtitle(a,b)) return Math.max(0.95, ratio)
  return ratio
}

function surname(author: string) {
  const first = author.trim().split(/\s+and\s+|,/i)[0]
  if (/\p{Script=Han}/u.test(first)) return fold(first).replace(/ /g, '')
  if (first.includes(' ') && /^[A-Z]{3,} /.test(first)) return fold(first.split(' ')[0])
  const words = fold(first.replace(/(?:\s+[A-Z]{1,3}\.?)+$/, '')).split(' ')
  return words[words.length - 1]
}

function authorCheck(a: string, b: string) {
  const first = surname(a), second = surname(b)
  if (!first || !second || /\p{Script=Han}/u.test(first) !== /\p{Script=Han}/u.test(second)) return undefined
  if (first !== second) return overlap(first, second) >= 0.85 ? undefined : false
  // Avoid silently accepting an invented author who shares a real surname.
  const x = given(a), y = given(b)
  if (x && y && (x[0] !== y[0] || (x.length > 1 && y.length > 1 && x !== y))) return undefined
  return true
}

function given(s: string) {
  if (/\p{Script=Han}/u.test(s)) return ''
  const tail = s.includes(',') ? s.split(',')[1] : s.match(/\s+([A-Z]{1,3})\.?$/)?.[1]
  const name = tail || (/^[A-Z]{3,} /.test(s) ? s.split(' ')[1] : s.includes(' ') ? s : '')
  return fold(/^[A-Z]{1,3}$/.test(name) ? name[0] : name).split(' ')[0]
}

function journalCheck(a: string, b: string) {
  const ta = tokens(fold(a)), tb = tokens(fold(b))
  if (ta.join('') === tb.join('')) return true
  if (ta.length === 1 && tb.map(t => t[0]).join('') === ta[0]) return true
  if (tb.length === 1 && ta.map(t => t[0]).join('') === tb[0]) return true
  return ta.length === tb.length && ta.every((t, i) => t.startsWith(tb[i]) || tb[i].startsWith(t))
}

const labels = { doi: 'DOI', arxiv: 'arXiv', pmid: 'PMID', pdb: 'PDB' }
type Id = keyof typeof labels

// Identifier precedence, strong/weak title distinction and publication year
// tolerance are adapted from refaudit/checker.py. Never infer non-existence.
export function verify(ref: Ref, papers: Paper[]): Verdict {
  const ids = (Object.keys(labels) as Id[]).filter(k => ref[k])
  const candidates = papers.map(paper => {
    const found = identifiers([paper.arxiv && 'arXiv:' + paper.arxiv, paper.doi, paper.url].filter(Boolean).join(' '))
    if (paper.pmid) found.pmid = paper.pmid
    const same = ids.filter(k => found[k] && found[k] === ref[k]?.toLowerCase())
    const title = similarity(ref.title, paper.title)
    const author = ref.authors.length && paper.authors.length ? authorCheck(ref.authors[0], paper.authors[0]) : undefined
    const delta = ref.year && paper.year ? Math.abs(ref.year - paper.year) : undefined
    const original = (same.includes('arxiv') && paper.source === 'arXiv') ||
      (same.includes('pmid') && paper.source === 'PubMed')
    const priority = (same.includes('doi') ? 10 : 0) + same.length * 3 + title + (original ? 0.02 : 0)
      + (author ? 0.08 : 0) + (delta === 0 ? 0.05 : 0) + (paper.doi ? 0.01 : 0)
    return { paper, found, same, title, author, delta, priority }
  }).sort((a, b) => b.priority - a.priority)

  const best = candidates[0]
  if (!best || (!best.same.length && best.title < 0.45)) {
    return { status: 'missing', score: 0, reasons: ['未检索到对应记录。请核对标识符、题名拼写和数据库收录范围。'] }
  }
  const { paper, found, same, title, author, delta } = best
  const reasons: string[] = []
  let possible = 0, earned = 0
  let conflict = false, uncertain = false
  function evidence(weight: number, fit: number, reason: string) {
    possible += weight
    earned += weight * fit
    reasons.push(reason)
  }
  const strong = same.length > 0 || title >= 0.92
  if ((!ref.doi && /(?:\bdoi\s*[:：=]|doi\.org\/|10\.\d+\/)/i.test(ref.raw))
      || (!ref.pmid && /\bpmid\s*[:：=]/i.test(ref.raw))
      || (!ref.arxiv && /\barxiv\s*[:：=]/i.test(ref.raw))) {
    uncertain = true
    reasons.push('原文中有未能识别的标识符，请确认格式和换行。')
  }
  for (const key of ids) {
    const pattern = { doi: doiPattern, arxiv: arxivPattern, pmid: pmidPattern, pdb: pdbPattern }[key]
    const values = [...ref.raw.normalize('NFKC').matchAll(new RegExp(pattern.source, 'gi'))]
      .map(m => key === 'doi' ? doiOf(m[1]) : m[1].toLowerCase())
    if (new Set(values).size > 1) {
      uncertain = true
      reasons.push('同一条引文出现多个 ' + labels[key] + '，请拆分后重新核对。')
    }
    if (same.includes(key)) evidence(45, 1, labels[key] + ' 可查')
    else if (found[key]) {
      evidence(45, 0, labels[key] + ' 不同，候选记录为 ' + found[key] + '，请确认是否为不同版本。')
      if (strong) conflict = true
      else uncertain = true
    } else if (!(key === 'arxiv' && same.includes('doi') && ref.doi?.startsWith('10.48550/'))) {
      evidence(45, 0, '候选记录缺少 ' + labels[key] + '，暂时无法核对。')
      uncertain = true
    }
  }
  if (ref.title) {
    if (!paper.title) {
      evidence(45, 0, '记录没有可比对的题名。')
      uncertain = true
    } else if (title < 0.75 && same.length) {
      evidence(45, title, same.map(k => labels[k]).join('、') + ' 指向另一题名《' + paper.title + '》。')
      conflict = true
      const other = candidates.find(c => !c.same.length && c.title >= 0.95 && c.paper.doi)
      if (other) reasons.push('另有同名或近似文献，候选 DOI 为 ' + other.paper.doi + '，请查阅原文。')
    } else {
      const exact = fold(ref.title) === fold(paper.title)
      evidence(45, title, exact ? '题名一致' : '题名相似度 ' + Math.round(100 * title) + '%')
      if (!exact && !(same.length && droppedSubtitle(ref.title, paper.title))) uncertain = true
    }
  } else if (same.length) {
    reasons.push('原引文未给出题名，仅核对已提供的字段。')
  }
  if (ref.authors.length) {
    if (author === undefined) {
      evidence(12, 0, paper.authors.length
        ? '第一作者姓名或缩写未能确认，原引文为 ' + ref.authors[0] + '，记录为 ' + paper.authors[0] + '。'
        : '检索记录缺少第一作者信息。')
      uncertain = true
    } else if (!author) {
      evidence(12, 0, '第一作者不同，原引文为 ' + ref.authors[0] + '，检索记录为 ' + paper.authors[0] + '。')
      if (strong) conflict = true
    } else {
      evidence(12, 1, '第一作者姓氏相符')
      const different = ref.authors.findIndex((a, i) => i > 0 && (!paper.authors[i] || !authorCheck(a, paper.authors[i])))
      if (different > 0) {
        evidence(6, 0, '第 ' + (different + 1) + ' 位作者未能确认，请核对署名及顺序。')
        uncertain = true
      }
    }
  }
  if (ref.year) {
    if (delta === undefined) {
      evidence(8, 0, '记录缺少年份。')
      uncertain = true
    } else if (delta && paper.source==='Open Library') {
      evidence(8, 0, 'Open Library 记录的是初版年份 ' + paper.year + '，请核对所引用的版次和年份。')
      uncertain = true
    } else if (!delta) evidence(8, 1, '年份一致')
    else if (delta === 1) {
      evidence(8, 0.5, '年份相差一年，可能涉及在线发表和正式刊出的时间差，请核对版本。')
      uncertain = true
    } else {
      evidence(8, 0, '年份不符，原引文为 ' + ref.year + '，检索记录为 ' + paper.year + '。')
      if (strong) conflict = true
    }
  }
  for (const key of ['venue', 'volume', 'pages'] as const) {
    const a = ref[key], b = paper[key]
    if (!a || !b) continue
    const label = { venue: '出版物', volume: '卷号', pages: '页码' }[key]
    const ok = key === 'venue' ? journalCheck(a, b) : fold(a) === fold(b)
    evidence(5, ok ? 1 : 0, ok ? label + '相符' : label + '有差异，检索记录为 ' + b + '。')
    if (!ok) uncertain = true
  }
  if (!ids.length && !ref.authors.length && !ref.year) {
    reasons.push('仅按题名匹配，请结合作者、年份或 DOI 核实。')
    uncertain = true
  }
  const differences=new Set<string>()
  for(const c of candidates){
    if(!same.length || c===best || !c.same.length) continue
    const alt=c.paper
    if(similarity(alt.title,paper.title)<0.75)differences.add(alt.source+' 的题名为《'+alt.title+'》')
    if(alt.authors[0] && paper.authors[0] && authorCheck(alt.authors[0],paper.authors[0])===false)
      differences.add(alt.source+' 的第一作者为 '+alt.authors[0])
    if(alt.year && paper.year && Math.abs(alt.year-paper.year)>1)
      differences.add(alt.source+' 标注 '+alt.year+' 年，'+paper.source+' 标注 '+paper.year+' 年')
  }
  if(differences.size){
    uncertain=true
    reasons.push('同一标识符的书目信息存在差异。'+[...differences].slice(0,4).join('。')+'。请核对原文和版本。')
  }
  return {
    status: conflict ? 'conflict' : uncertain ? 'uncertain' : 'match',
    paper, score: Math.round(100 * earned / (possible || 1)), reasons,
  }
}
