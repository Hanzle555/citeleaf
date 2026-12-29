import { XMLParser } from 'fast-xml-parser'
import { catalog,sourceIds } from './config.ts'

export type Paper = {
  title: string
  authors: string[]
  year?: number
  venue?: string
  doi?: string
  url: string
  abstract?: string
  source: string
  pmid?: string
  arxiv?: string
  volume?: string
  pages?: string
}

export type Query = { q: string; doi?: string; pmid?: string; arxiv?: string; pdb?: string }

export const sources: Record<string, string> = Object.fromEntries(sourceIds.map(id=>[id,catalog[id][0]]))

type Row = Record<string, unknown>
type Fields = Record<string, string>
type Entry = Omit<Paper, 'source'>
export class SourceError extends Error {
  status:number
  retryMs:number
  constructor(message:string,status=422,retryMs=0){
    super(message)
    this.status=status
    this.retryMs=retryMs
  }
}

function row(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value == null ? [] : [value]
}

function records(value: unknown): Row[] {
  if (!Array.isArray(value)) throw new SourceError('数据源返回格式异常')
  return value.map(row)
}

const plain = (value: unknown) => typeof value === 'number' || typeof value === 'string' ? String(value).trim() : ''
const clean = (value: unknown) => plain(value).replace(/<\/?[a-z][^>]*>/gi, ' ')
  .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
  .replace(/&#39;|&apos;/gi, "'").replace(/\s+/g, ' ').trim()
const yearOf = (value: unknown) => Number(plain(value).match(/\b(?:1[5-9]|20)\d{2}\b/)?.[0]) || undefined
const doiOf = (value: unknown) => {
  const doi = plain(value).replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '').toLowerCase()
  return /^10\.\d{4,9}\/\S{1,350}$/.test(doi) && !/\/\.{1,2}(?:\/|$)/.test(doi) ? doi : undefined
}
const escapePath = (value: string) => value.split('/').map(encodeURIComponent).join('/')
const doiLink = (doi?: string) => doi ? 'https://doi.org/' + escapePath(doi) : ''
const arxivId = (value: unknown) => plain(value).replace(/^.*\/abs\/|^arxiv:\s*/i, '').replace(/v\d+$/i, '') || undefined

function external(value: unknown) {
  try {
    const url = new URL(plain(value))
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : ''
  } catch { return '' }
}

function endpoint(base: string, params: Fields) {
  return base + '?' + new URLSearchParams(params)
}

async function request(url: string, signal: AbortSignal, headers: Fields = {}, record = false) {
  const response = await fetch(url, { signal, headers, redirect: 'manual' })
  if (record && response.status === 404) return null
  const after=response.headers.get('Retry-After')||'0'
  const delay=Math.max(0, (/^\d+$/.test(after)? Number(after)*1000 : Date.parse(after)-Date.now())||0)
  if (response.status === 429) throw new SourceError('请求限流，请稍后重试',429,delay)
  if (response.status === 400 && url.includes('api_key=')) throw new SourceError('请求未被接受，请检查密钥和检索词',400)
  if (response.status===202 || response.headers.get("content-type")?.includes('text/html')) throw new SourceError('需要网页验证或上游未提供接口数据，请手动复查',403)
  if ([401, 403].includes(response.status)) throw new SourceError('访问受限，请检查密钥或配额',response.status)
  if (!response.ok) throw new SourceError('数据源请求失败（HTTP ' + response.status + '）',response.status,delay)
  return response
}

async function json(url: string, signal: AbortSignal, headers: Fields = {}, record = false) {
  const response = await request(url, signal, headers, record)
  if (!response) return null
  let data: Row
  try { data=row(await response.json()) }
  catch { throw new SourceError('数据源未返回有效 JSON',502) }
  if (/invalid.*key|key.*invalid/i.test(plain(data.error))) throw new SourceError('密钥无效，请核对复制内容',401)
  if (/rate limit/i.test(plain(data.error))) throw new SourceError('请求限流，请稍后重试',429)
  return data
}

function crossrefEntry(work: Row): Entry {
  const doi = doiOf(work.DOI)
  const issued = work['published-print'] ?? work.published ?? work.issued ?? work['published-online']
  const dates = list(row(issued)['date-parts'])
  return {
    title: clean(list(work.title)[0]),
    authors: list(work.author).map(item => {
      const { name, given, family } = row(item)
      return clean(name) || [clean(given), clean(family)].filter(Boolean).join(' ')
    }),
    year: yearOf(list(dates[0])[0]), doi, url: doiLink(doi) || external(work.URL),
    venue: clean(list(work['container-title'])[0]) || clean(work.publisher),
    volume: plain(work.volume), pages: plain(work.page), abstract: clean(work.abstract),
  }
}

async function crossref(query: Query, keys: Fields, signal: AbortSignal) {
  const root = 'https://api.crossref.org/works'
  const params: Fields = {}
  if (keys.CROSSREF_MAILTO) params.mailto = keys.CROSSREF_MAILTO
  if (query.doi) {
    const url = root + '/' + escapePath(query.doi)
    const result = await json(params.mailto ? endpoint(url, params) : url, signal, {}, true)
    return result ? [crossrefEntry(row(result.message))] : []
  }
  if (!query.q) return []
  const result = await json(endpoint(root, {
    ...params, 'query.bibliographic': query.q, rows: '6',
    select: 'DOI,title,author,container-title,published,volume,page,abstract,URL,publisher',
  }), signal)
  return records(row(result?.message).items).map(crossrefEntry)
}

async function arxiv(query: Query, signal: AbortSignal) {
  const id = query.arxiv || query.doi?.match(/^10\.48550\/arxiv\.(.+)$/i)?.[1]
  const params: Fields = { max_results: '6' }
  if (id) params.id_list = id
  else {
    const terms = query.q.match(/[\p{L}\p{N}][\p{L}\p{N}.-]*/gu)?.slice(0, 14) ?? []
    if (!terms.length && !query.doi) return []
    params.search_query = terms.length
      ? terms.map(term => 'all:"' + term + '"').join(' AND ')
      : 'all:"' + query.doi + '"'
  }
  const response = await request(endpoint('https://export.arxiv.org/api/query', params), signal)
  const xml = await response!.text()
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new SourceError('arXiv 响应格式异常')
  const parsed = new XMLParser({ removeNSPrefix: true, parseTagValue: false }).parse(xml)
  if (!parsed?.feed) throw new SourceError('arXiv 未返回有效 Atom 数据')
  return list(parsed.feed.entry).map(item => {
    const work = row(item)
    if (/\/api\/errors/i.test(plain(work.id))) throw new SourceError('arXiv 无法解析检索式或标识符')
    const arxiv = arxivId(work.id)
    return {
      title: clean(work.title), authors: list(work.author).map(a => clean(row(a).name)),
      year: yearOf(work.published), venue: 'arXiv', doi: doiOf(work.doi), arxiv,
      url: arxiv ? 'https://arxiv.org/abs/' + escapePath(arxiv) : '', abstract: clean(work.summary),
    }
  })
}

async function semantic(query: Query, keys: Fields, signal: AbortSignal) {
  const id = query.doi ? 'DOI:' + query.doi : query.pmid ? 'PMID:' + query.pmid : query.arxiv ? 'ARXIV:' + query.arxiv : ''
  if (!id && !query.q) return []
  const params: Fields = { fields: 'title,authors,year,venue,url,externalIds,journal,abstract' }
  if (!id) Object.assign(params, { query: query.q, limit: '6' })
  const url = 'https://api.semanticscholar.org/graph/v1/paper/' + (id ? escapePath(id).replace('%3A', ':') : 'search')
  const headers: Fields = {}
  if (keys.SEMANTIC_SCHOLAR_API_KEY) headers['x-api-key'] = keys.SEMANTIC_SCHOLAR_API_KEY
  const data = await json(endpoint(url, params), signal, headers, !!id)
  if (!data || (!id && data.total === 0)) return []
  return (id ? [data] : records(data.data)).map(work => {
    const ids = row(work.externalIds), journal = row(work.journal)
    const doi = doiOf(ids.DOI)
    return {
      title: clean(work.title), authors: list(work.authors).map(a => clean(row(a).name)),
      year: yearOf(work.year), venue: clean(journal.name) || clean(work.venue),
      doi, arxiv: arxivId(ids.ArXiv), pmid: plain(ids.PubMed), abstract: clean(work.abstract),
      url: external(work.url) || doiLink(doi), volume: plain(journal.volume), pages: plain(journal.pages),
    }
  })
}

async function openaire(type: 'publication' | 'dataset', query: Query, keys: Fields, signal: AbortSignal) {
  const pid = query.doi || query.pmid || query.arxiv
  if (!pid && !query.q) return []
  const params: Fields = {
    filter: 'type:' + type, page_size: '6',
    select: 'id,pids,mainTitle,publicationDate,authors.fullName,container,descriptions,publisher',
  }
  // The live Graph v4 filter=help schema exposes pids.value, aliased as pid.
  if (pid) params.filter += ',pid:' + pid.replace(/[\\,|]/g, '\\$&')
  else params.search = query.q
  const headers: Fields = {}
  if (keys.OPENAIRE_API_KEY) headers.Authorization = 'Bearer ' + keys.OPENAIRE_API_KEY
  const url = endpoint('https://api.openaire.eu/graph/v4/research-products', params)
  const data = await json(url, signal, headers)
  return records(data?.results).map(work => {
    const pids = list(work.pids).map(row)
    const find = (scheme: string) => plain(pids.find(p => plain(p.scheme).toLowerCase() === scheme)?.value)
    const doi = doiOf(find('doi')), container = row(work.container)
    const id = plain(work.id)
    return {
      title: clean(work.mainTitle), authors: list(work.authors).map(a => clean(row(a).fullName)),
      year: yearOf(work.publicationDate), venue: clean(container.name) || clean(work.publisher),
      doi, pmid: find('pmid'), arxiv: arxivId(find('arxiv')), volume: plain(container.volume),
      url: doiLink(doi) || (id ? 'https://explore.openaire.eu/search/result?id=' + encodeURIComponent(id) : ''),
      abstract: clean(list(work.descriptions)[0]),
    }
  })
}

async function pubmed(query: Query, keys: Fields, signal: AbortSignal) {
  const params: Fields = { db: 'pubmed', retmode: 'json', tool: 'CiteLeaf' }
  if (keys.NCBI_API_KEY) params.api_key = keys.NCBI_API_KEY
  if (keys.NCBI_EMAIL) params.email = keys.NCBI_EMAIL
  const root = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/'
  let id = query.pmid
  if (!id) {
    const term = query.doi ? '"' + query.doi + '"[AID]' : query.q
    if (!term) return []
    const search = await json(endpoint(root + 'esearch.fcgi', { ...params, term, retmax: '6', sort: 'relevance' }), signal)
    const ids = row(search?.esearchresult).idlist
    if (!Array.isArray(ids)) throw new SourceError('PubMed 检索失败，请稍后重试')
    id = ids.map(plain).filter(s => /^\d+$/.test(s)).join(',')
    if (!id) return []
    await new Promise(resolve => setTimeout(resolve, keys.NCBI_API_KEY ? 120 : 360))
    signal.throwIfAborted()
  }
  const data = await json(endpoint(root + 'esummary.fcgi', { ...params, id }), signal)
  const result = row(data?.result)
  if (!Array.isArray(result.uids)) throw new SourceError('PubMed 摘要接口未返回有效记录')
  return result.uids.map(uid => row(result[plain(uid)])).filter(work => !work.error).map(work => {
    const doi = doiOf(list(work.articleids).map(row).find(a => a.idtype === 'doi')?.value)
    const pmid = plain(work.uid)
    // PubMed abbreviates repeated leading digits, e.g. 436-44 means 436-444.
    const pages = plain(work.pages).replace(/^(\d+)-(\d+)$/, (_, a: string, b: string) =>
      a + '-' + a.slice(0, Math.max(0, a.length - b.length)) + b)
    return {
      title: clean(work.title), authors: list(work.authors).map(a => clean(row(a).name)),
      year: yearOf(work.pubdate) ?? yearOf(work.epubdate), venue: clean(work.fulljournalname) || clean(work.source),
      doi, pmid, volume: plain(work.volume), pages, url: pmid ? 'https://pubmed.ncbi.nlm.nih.gov/' + pmid + '/' : '',
    }
  })
}

async function pdbe(query: Query, signal: AbortSignal) {
  const terms = query.q.match(/[\p{L}\p{N}]+/gu)?.slice(0, 16).map(x => '"' + x + '"').join(' ') || ''
  if (!query.pdb && !query.doi && !query.pmid && !terms) return []
  const q = query.pdb ? 'pdb_id:' + query.pdb.toLowerCase()
    : query.doi ? 'citation_doi:"' + query.doi.replace(/["\\]/g, '\\$&') + '"'
    : query.pmid ? 'pubmed_id:' + query.pmid
    : 't_citation_title:(' + terms + ') OR t_entry_title:(' + terms + ')'
  const url = endpoint('https://www.ebi.ac.uk/pdbe/search/pdb/select', {
    q, rows: '12', wt: 'json',
    fl: 'pdb_id,title,citation_title,citation_authors,citation_doi,pubmed_id,citation_year,journal,release_year',
  })
  const data = await json(url, signal)
  const seen = new Set<string>()
  return records(row(data?.response).docs).flatMap(work => {
    const id = plain(work.pdb_id)
    if (!id || seen.has(id)) return []
    seen.add(id)
    const url = 'https://www.ebi.ac.uk/pdbe/entry/pdb/' + encodeURIComponent(id)
    if (!clean(work.citation_title) || /^to be published$/i.test(clean(work.journal))) {
      // Unpublished structures have no associated publication or author list.
      return query.pdb ? [{ title: clean(work.title), authors: [] as string[], year: yearOf(work.release_year), venue: 'PDBe 结构条目', url }] : []
    }
    return [{
      title: clean(work.citation_title), authors: list(work.citation_authors).map(clean), url,
      year: yearOf(work.citation_year), venue: clean(work.journal),
      doi: doiOf(work.citation_doi), pmid: plain(work.pubmed_id),
    }]
  })
}

async function scholar(query: Query, keys: Fields, signal: AbortSignal) {
  if (!keys.SERPAPI_KEY) throw new SourceError('Google Scholar 自动检索需配置 SERPAPI_KEY')
  const q = query.doi || query.q || (query.arxiv && 'arXiv:' + query.arxiv) || (query.pmid && 'PMID:' + query.pmid)
  if (!q) return []
  const url = endpoint('https://serpapi.com/search.json', { engine: 'google_scholar', q, num: '6', api_key: keys.SERPAPI_KEY })
  const data = await json(url, signal)
  if (data?.error) {
    if (/hasn't returned any results|did not match any articles/i.test(plain(data.error))) return []
    throw new SourceError('SerpApi 检索失败，请检查密钥或配额')
  }
  if (row(data?.search_information).total_results === 0) return []
  return records(data?.organic_results).map(work => {
    const publication = row(work.publication_info)
    const link = external(work.link)
    return {
      title: clean(work.title), authors: list(publication.authors).map(a => clean(row(a).name)),
      year: yearOf(publication.summary), abstract: clean(work.snippet),
      url: link, doi: doiOf(link),
    }
  }).filter(work => work.url)
}

function pages(first:unknown,last:unknown){
  const a=plain(first), b=plain(last)
  return a&&b&&a!==b?a+"-"+b:a
}
function terms(value:string){
  return (value.match(/[\p{L}\p{N}]+/gu)||[]).slice(0,18).join(' ')
}
async function openalex(q:Query, keys:Fields, signal:AbortSignal):Promise<Entry[]>{
  const path=q.doi?'https://doi.org/'+escapePath(q.doi):q.pmid?'pmid:'+q.pmid:''
  const params:Fields={select:'id,ids,title,publication_year,doi,authorships,primary_location,biblio'}
  if(keys.OPENALEX_API_KEY)params.api_key=keys.OPENALEX_API_KEY
  if(!path)Object.assign(params,{search:q.q,per_page:'6'})
  const result=await json(endpoint('https://api.openalex.org/works'+(path?'/'+path:''),params),signal,{},!!path)
  if(!result)return []
  return (path?[result]:records(result.results)).map(p=>{
    const b=row(p.biblio),location=row(p.primary_location),ids=row(p.ids)
    return {title:clean(p.title),doi:doiOf(p.doi),year:yearOf(p.publication_year),authors:list(p.authorships).map(a=>clean(row(row(a).author).display_name)),
      venue:clean(row(location.source).display_name),volume:plain(b.volume),pages:pages(b.first_page,b.last_page),
      pmid:plain(ids.pmid).match(/(\d+)\/?$/)?.[1],url:external(p.id)||external(location.landing_page_url)}
  })
}
async function datacite(q:Query,signal:AbortSignal):Promise<Entry[]>{
  const doi=q.doi||(q.arxiv?'10.48550/arxiv.'+q.arxiv:'')
  const base='https://api.datacite.org/dois'
  const doc=await json(doi?base+'/'+escapePath(doi):endpoint(base,{query:terms(q.q),'page[size]':'6'}),signal,{},!!doi)
  if(!doc)return []
  return (doi?[row(doc.data)]:records(doc.data)).map(d=>{
    const a=row(d.attributes),doi=doiOf(a.doi||d.id)
    const authors=list(a.creators).map(v=>clean(row(v).name)||clean([plain(row(v).givenName),plain(row(v).familyName)].join(" ")))
    return {title:clean(row(list(a.titles)[0]).title),authors,year:yearOf(a.publicationYear),doi,
      url:doiLink(doi)||external(a.url),venue:clean(a.publisher),abstract:clean(row(list(a.descriptions)[0]).description),
      arxiv:arxivId(doi?.match(/^10\.48550\/arxiv\.(.+)$/i)?.[1])}
  })
}
async function europepmc(q:Query,signal:AbortSignal):Promise<Entry[]>{
  const query=q.pmid?'EXT_ID:'+q.pmid+' AND SRC:MED':q.doi?'DOI:"'+q.doi.replace(/"/g,'')+'"':terms(q.q)
  const data=await json(endpoint('https://www.ebi.ac.uk/europepmc/webservices/rest/search',{query,format:'json',pageSize:'6',resultType:'lite'}),signal)
  if(data?.hitCount===0)return []
  return records(row(data?.resultList).result).map(p=>({
    title:clean(p.title),authors:clean(p.authorString).split(/,\s*/).filter(Boolean),pmid:plain(p.pmid),
    year:yearOf(p.pubYear),venue:clean(p.journalTitle),volume:plain(p.journalVolume),pages:plain(p.pageInfo),doi:doiOf(p.doi),
    url:p.id&&p.source?'https://europepmc.org/article/'+encodeURIComponent(plain(p.source))+'/'+encodeURIComponent(plain(p.id)):doiLink(doiOf(p.doi))
  }))
}
async function doaj(q:Query,signal:AbortSignal):Promise<Entry[]>{
  const search=q.doi?'bibjson.identifier.id:"'+q.doi.replace(/["\\]/g,'')+'"':terms(q.q)
  const data=await json('https://doaj.org/api/search/articles/'+encodeURIComponent(search)+'?pageSize=6',signal)
  return records(data?.results).map(d=>{
    const p=row(d.bibjson),journal=row(p.journal),doi=doiOf(list(p.identifier).map(row).find(i=>i.type==='doi')?.id)
    return {title:clean(p.title),authors:list(p.author).map(a=>clean(row(a).name)),year:yearOf(p.year),
      volume:plain(journal.volume),venue:clean(journal.title),pages:pages(p.start_page,p.end_page),abstract:clean(p.abstract),
      doi,url:d.id?'https://doaj.org/article/'+encodeURIComponent(plain(d.id)):doiLink(doi)}
  })
}
async function dblp(q:Query,signal:AbortSignal):Promise<Entry[]>{
  const data=await json(endpoint('https://dblp.org/search/publ/api',{q:terms(q.q),h:'6',format:'json'}),signal)
  const hits=row(row(data?.result).hits)
  if(plain(hits['@total'])==='0')return []
  return records(hits.hit).map(r=>{
    const p=row(r.info)
    return {title:clean(p.title),authors:list(row(p.authors).author).map(a=>(clean(row(a).text)||clean(a)).replace(/ \d{4}$/,'')),
      year:yearOf(p.year),doi:doiOf(p.doi),url:external(p.url)||external(p.ee),venue:clean(p.venue),volume:plain(p.volume),pages:plain(p.pages)}
  })
}
async function eric(q:Query,signal:AbortSignal):Promise<Entry[]>{
  const data=await json(endpoint('https://api.ies.ed.gov/eric/',{
    search:terms(q.q),format:'json',rows:'6',fields:'id,title,author,source,publicationdateyear,doi,description,url'
  }),signal)
  return records(row(data?.response).docs).map(p=>({
    title:clean(p.title),authors:list(p.author).map(clean),venue:clean(p.source),year:yearOf(p.publicationdateyear),
    abstract:clean(p.description),doi:doiOf(p.doi)||list(p.url).map(doiOf).find(Boolean),
    url:p.id?'https://eric.ed.gov/?id='+encodeURIComponent(plain(p.id)):''
  }))
}
async function library(q:Query,signal:AbortSignal):Promise<Entry[]>{
  const data=await json(endpoint('https://openlibrary.org/search.json',{q:terms(q.q),fields:'key,title,author_name,first_publish_year,publisher',limit:'6'}),signal)
  return records(data?.docs).map(p=>({
    title:clean(p.title),authors:list(p.author_name).map(clean),year:yearOf(p.first_publish_year),venue:clean(list(p.publisher)[0]),
    url:/^\/works\/OL\d+W$/.test(plain(p.key))?'https://openlibrary.org'+plain(p.key):''
  }))
}
async function preprint(server:'biorxiv'|'medrxiv',q:Query,signal:AbortSignal):Promise<Entry[]>{
  if(!q.doi||!/^10\.(1101|64898)\//.test(q.doi))return []
  const data=await json('https://api.biorxiv.org/details/'+server+'/'+escapePath(q.doi)+'/na/json',signal)
  const status=plain(row(list(data?.messages)[0]).status)
  if(status&&!/^(ok|no posts found)$/i.test(status))throw new SourceError("预印本平台暂时无法处理该 DOI")
  const found=records(data?.collection).filter(p=>doiOf(p.doi)===q.doi&&(!p.server||plain(p.server).toLowerCase()===server))
  return found.slice(-1).map(p=>({title:clean(p.title),authors:clean(p.authors).split(/;\s*/),year:yearOf(p.date),
    doi:doiOf(p.doi),venue:sources[server],abstract:clean(p.abstract),url:doiLink(doiOf(p.doi))}))
}
async function inspire(q:Query,signal:AbortSignal):Promise<Entry[]>{
  const term=q.arxiv?'arxiv:'+q.arxiv:q.doi?'doi:"'+q.doi.replace(/["\\]/g,'')+'"':terms(q.q)
  const data=await json(endpoint('https://inspirehep.net/api/literature',{q:term,size:'6',fields:'titles,authors.full_name,dois,publication_info,earliest_date,arxiv_eprints,abstracts.value'}),signal)
  return records(row(data?.hits).hits).map(d=>{
    const p=row(d.metadata),info=row(list(p.publication_info)[0])
    return {title:clean(row(list(p.titles)[0]).title),authors:list(p.authors).map(a=>clean(row(a).full_name)),year:yearOf(info.year)||yearOf(p.earliest_date),
      doi:doiOf(row(list(p.dois)[0]).value),arxiv:arxivId(row(list(p.arxiv_eprints)[0]).value),venue:clean(info.journal_title),
      volume:plain(info.journal_volume),pages:pages(info.page_start,info.page_end)||plain(info.artid),abstract:clean(row(list(p.abstracts)[0]).value),
      url:d.id?'https://inspirehep.net/literature/'+encodeURIComponent(plain(d.id)):''}
  })
}
async function osti(q:Query,signal:AbortSignal):Promise<Entry[]>{
  const result=await request(endpoint('https://www.osti.gov/api/v1/records',{rows:'6',...(q.doi?{doi:q.doi}:{search:terms(q.q)})}),signal,{Accept:'application/json'})
  return records(await result!.json()).map(p=>({
    title:clean(p.title),authors:list(p.authors).map(a=>clean(a).split(' [')[0]),year:yearOf(p.publication_date),abstract:clean(p.description),
    venue:clean(p.journal_name||p.publisher),volume:plain(p.journal_volume),doi:doiOf(p.doi),
    url:p.osti_id?'https://www.osti.gov/biblio/'+encodeURIComponent(plain(p.osti_id)):doiLink(doiOf(p.doi))
  }))
}
async function nasa(q:Query,signal:AbortSignal):Promise<Entry[]>{
  const data=await json(endpoint('https://ntrs.nasa.gov/api/citations/search',{q:terms(q.q),'page.size':'6'}),signal)
  return records(data?.results).map(p=>{
    const pub=row(list(p.publications)[0])
    return {title:clean(p.title),authors:list(p.authorAffiliations).map(a=>clean(row(row(row(a).meta).author).name)||clean(row(row(a).author).name)),
      year:yearOf(pub.publicationDate),abstract:clean(p.abstract),venue:clean(pub.publicationName)||'NASA NTRS',
      doi:doiOf(p.doi||pub.doi),url:p.id?'https://ntrs.nasa.gov/citations/'+encodeURIComponent(plain(p.id)):''}
  })
}
async function jstage(q:Query,signal:AbortSignal):Promise<Entry[]>{
  const resp=await request(endpoint('https://api.jstage.jst.go.jp/searchapi/do',{service:'3',article:terms(q.q),count:'6'}),signal)
  const xml=await resp!.text()
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw new SourceError('J-STAGE 响应异常')
  const feed=new XMLParser({removeNSPrefix:true,parseTagValue:false}).parse(xml).feed
  if(!feed||/^ERR/.test(feed.result?.status))throw new SourceError('J-STAGE 暂时无法处理检索词')
  if(plain(feed.totalResults)==='0')return []
  const lang=(x:unknown)=>clean(row(x).en)||clean(row(x).ja)
  return list(feed.entry).map(row).map(p=>({
    title:lang(p.article_title)||clean(p.title),authors:list(p.author).flatMap(a=>list(row(row(a).en).name||row(row(a).ja).name).map(clean)),
    year:yearOf(p.pubyear),doi:doiOf(p.doi),volume:plain(p.volume),pages:pages(p.startingPage,p.endingPage),venue:lang(p.material_title),
    url:external(lang(p.article_link))||external(p.id)||doiLink(doiOf(p.doi))
  }))
}

export async function lookup(id: string, query: Query, keys: Fields, signal: AbortSignal): Promise<Paper[]> {
  try {
    signal.throwIfAborted()
    if ((query.doi && !doiOf(query.doi)) || (query.pmid && !/^\d{1,10}$/.test(query.pmid))
      || (query.pdb && !/^(?:[1-9][a-z0-9]{3}|pdb_[a-z0-9]{8})$/i.test(query.pdb))
      || (query.arxiv && !/^(?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(?:v\d+)?$/i.test(query.arxiv))) {
      throw new SourceError('标识符格式有误')
    }
    const input = { ...query, doi: doiOf(query.doi), q: query.q.trim().slice(0, 450) }
    let works: Entry[]
    switch (id) {
      case 'openalex': works=await openalex(input,keys,signal);break
      case 'biorxiv': case 'medrxiv': works=await preprint(id,input,signal);break
      case 'datacite': works=await datacite(input,signal);break
      case 'europepmc': works=await europepmc(input,signal);break
      case 'doaj': works=await doaj(input,signal);break
      case 'dblp': works=await dblp(input,signal);break
      case 'eric': works=await eric(input,signal);break
      case 'library': works=await library(input,signal);break
      case 'inspire': works=await inspire(input,signal);break
      case 'osti': works=await osti(input,signal);break
      case 'nasa': works=await nasa(input,signal);break
      case 'jstage': works=await jstage(input,signal);break
      case 'crossref': works = await crossref(input, keys, signal); break
      case 'arxiv': works = await arxiv(input, signal); break
      case 'semantic': works = await semantic(input, keys, signal); break
      case 'publications': works = await openaire('publication', input, keys, signal); break
      case 'datasets': works = await openaire('dataset', input, keys, signal); break
      case 'pubmed': works = await pubmed(input, keys, signal); break
      case 'pdbe': works = await pdbe(input, signal); break
      case 'scholar': works = await scholar(input, keys, signal); break
      default: throw new SourceError('未知数据源')
    }
    const usable = works.filter(work => work.title && external(work.url))
    if (works.length && !usable.length) throw new SourceError('返回记录缺少题名或来源链接')
    return usable.slice(0, 6).map(work => ({
      ...work, source: sources[id], title: work.title.slice(0, 900),
      authors: work.authors.filter(Boolean).slice(0, 40).map(a => a.slice(0, 160)),
      abstract: work.abstract?.slice(0, 1800) || undefined,
    }))
  } catch (error) {
    // Never expose URLs with API keys or raw upstream messages to the client.
    if (signal.aborted) throw new SourceError('请求已取消或超时',504)
    if (error instanceof SourceError) throw error
    throw new SourceError('暂时无法连接或解析数据源',502)
  }
}

