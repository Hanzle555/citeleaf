import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { lookup, type Query } from './sources.ts'

const timed = () => AbortSignal.timeout(5000)
const query = (q = 'machine learning'): Query => ({ q })
function mockResponses(t: TestContext, ...responses: unknown[]) {
  const requests: { url: URL; headers: Headers }[] = []
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    requests.push({ url: new URL(input), headers: new Headers(init.headers) })
    const body = responses.shift()
    if (body instanceof Error) throw body
    if (body instanceof Response) return body
    if (typeof body === 'string') return new Response(body)
    return Response.json(body)
  })
  return requests
}

test('Crossref resolves the supplied DOI, preserving a conflicting title for verification', async t => {
  const requests = mockResponses(t, {
    message: {
      title: ['Deep <i>learning</i>'], author: [{ given: 'Yann', family: 'LeCun' }],
      'container-title': ['Nature'], issued: { 'date-parts': [[2015, 5, 28]] },
      DOI: '10.1038/Nature14539', volume: '521', page: '436-444',
    },
  }, new Response(null, { status: 404 }), { message: { items: [] } })
  const [paper] = await lookup('crossref', { q: 'A different title', doi: '10.1038/nature14539' }, {}, timed())
  assert.equal(requests[0].url.href, 'https://api.crossref.org/works/10.1038/nature14539')
  assert.equal(paper.title, 'Deep learning')
  assert.deepEqual(paper.authors, ['Yann LeCun'])
  assert.equal(paper.year, 2015)
  assert.equal(paper.doi, '10.1038/nature14539')
  assert.equal(paper.pages, '436-444')
  assert.deepEqual(await lookup('crossref', { q: '', doi: '10.1038/missing' }, {}, timed()), [])
  await lookup('crossref', query(), {}, timed())
  assert.equal(requests[2].url.searchParams.get('query.bibliographic'), 'machine learning')
})

test('arXiv handles a singleton Atom entry and rejects API errors', async t => {
  const calls = mockResponses(t, '<feed xmlns:arxiv="urn:atom"><entry><title>Attention Is All You Need</title>' +
    '<author><name>Ashish Vaswani</name></author><published>2017-06-12T17:57:34Z</published>' +
    '<id>http://arxiv.org/abs/1706.03762v7</id><arxiv:doi>10.1234/mock</arxiv:doi></entry></feed>',
  '<feed><entry><id>https://arxiv.org/api/errors#incorrect_id_format</id></entry></feed>')
  const [paper] = await lookup('arxiv', { q: '', arxiv: '1706.03762' }, {}, timed())
  assert.equal(calls[0].url.searchParams.get('id_list'), '1706.03762')
  assert.equal(paper.arxiv, '1706.03762')
  assert.equal(paper.url, 'https://arxiv.org/abs/1706.03762')
  assert.equal(paper.doi, '10.1234/mock')
  assert.equal(paper.authors[0], 'Ashish Vaswani')
  await assert.rejects(lookup('arxiv', query(), {}, timed()), /标识符/)
})

test('Semantic Scholar sends the credential in the header and normalizes external IDs', async t => {
  const calls = mockResponses(t, { data: [{
    title: 'Example', externalIds: { DOI: '10.1234/mock', PubMed: '123', ArXiv: '1706.03762' },
    journal: { name: 'Example Journal', volume: '12' }, authors: [{ name: 'Author' }],
  }] })
  const [paper] = await lookup('semantic', query(), { SEMANTIC_SCHOLAR_API_KEY: 'dummy' }, timed())
  assert.equal(calls[0].headers.get('x-api-key'), 'dummy')
  assert.equal(calls[0].url.href.includes('dummy'), false)
  assert.equal(paper.pmid, '123')
  assert.equal(paper.volume, '12')
})

test('OpenAIRE distinguishes publication and dataset searches and uses persistent identifiers', async t => {
  const sample = { results: [{
    mainTitle: 'Example', pids: [{ scheme: 'doi', value: '10.1234/mock' }], publicationDate: '2022-01-01',
    authors: [{ fullName: 'Author' }], descriptions: ['Data description'],
  }] }
  const calls = mockResponses(t, sample, sample)
  const [publication] = await lookup('publications', { q: '', doi: '10.1234/mock' }, {}, timed())
  const [data] = await lookup('datasets', query(), {}, timed())
  assert.equal(calls[0].url.searchParams.get('filter'), 'type:publication,pid:10.1234/mock')
  assert.equal(calls[1].url.searchParams.get('filter'), 'type:dataset')
  assert.equal(calls[1].url.searchParams.get('search'), 'machine learning')
  assert.equal(data.year, 2022)
  assert.equal(data.abstract, 'Data description')
  assert.notEqual(publication.source, data.source)
})

test('PubMed searches article IDs then resolves real PMIDs and abbreviated page numbers', async t => {
  const calls = mockResponses(t, { esearchresult: { idlist: ['26017442'] } }, {
    result: { uids: ['26017442'], '26017442': {
      uid: '26017442', title: 'Deep learning.', pages: '436-44', pubdate: '2015 May 28',
      articleids: [{ idtype: 'doi', value: '10.1038/nature14539' }],
    } },
  })
  const [paper] = await lookup('pubmed', { q: '', doi: '10.1038/nature14539' }, {}, timed())
  assert.equal(calls[0].url.searchParams.get('term'), '"10.1038/nature14539"[AID]')
  assert.equal(calls[1].url.searchParams.get('id'), '26017442')
  assert.equal(paper.pages, '436-444')
  assert.equal(paper.year, 2015)
  assert.equal(paper.pmid, '26017442')
})

test('PDBe keeps a structure link and uses its associated publication, without duplicate chains', async t => {
  const entry = {
    title: 'Structure', citation_title: 'Journal article', citation_authors: ['Author'],
    citation_doi: '10.1234/mock', citation_year: 2020, pdb_id: '1cbs',
  }
  mockResponses(t, { response: { docs: [entry, entry] } })
  const result = await lookup('pdbe', { q: '', pdb: '1CBS' }, {}, timed())
  assert.equal(result.length, 1)
  assert.equal(result[0].title, 'Journal article')
  assert.match(result[0].url, /\/entry\/pdb\/1cbs$/)
})

test('Google Scholar needs SerpApi and never surfaces unsafe links or private errors', async t => {
  const calls = mockResponses(t, { organic_results: [
    { title: 'Invalid', link: 'javascript:alert(0)' },
    { title: 'Example', link: 'https://doi.org/10.1234/mock', publication_info: { summary: 'Author - Journal, 2018' } },
  ] }, new Error('https://serpapi.com/?api_key=privatevalue'))
  await assert.rejects(lookup('scholar', query(), {}, timed()), /SERPAPI_KEY/)
  assert.equal(calls.length, 0)
  const keys = { SERPAPI_KEY: 'privatevalue' }
  const papers = await lookup('scholar', query(), keys, timed())
  assert.equal(papers.length, 1)
  assert.equal(papers[0].year, 2018)
  await assert.rejects(lookup('scholar', query(), keys, timed()), (e: Error) => !e.message.includes('privatevalue'))
})

test('rate limits, malformed data and cancellation are distinct from no results', async t => {
  mockResponses(t, new Response(null, { status: 429 }), { unexpected: true })
  await assert.rejects(lookup('crossref', query(), {}, timed()), /限流/)
  await assert.rejects(lookup('crossref', query(), {}, timed()), /格式异常/)
  await assert.rejects(lookup('pubmed', query(), {}, AbortSignal.abort()), /取消/)
})
