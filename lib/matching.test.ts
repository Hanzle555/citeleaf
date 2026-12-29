import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseReferences, verify } from './matching.ts'
import type { Paper } from './sources'

const paper: Paper = {
  title: 'Deep learning', authors: ['Yann LeCun', 'Yoshua Bengio', 'Geoffrey Hinton'],
  venue: 'Nature', year: 2015, volume: '521', pages: '436-444',
  doi: '10.1038/nature14539', source: 'Crossref', url: 'https://doi.org/10.1038/nature14539',
}
const citation = 'LeCun, Y., Bengio, Y., & Hinton, G. (2015). Deep learning. Nature, 521(7553), 436–444. https://doi.org/10.1038/nature14539.'
const [ref] = parseReferences(citation)

test('PDF heading, wrapped numbered GB/T 7714 and APA entries, appendix boundary', () => {
  const refs = parseReferences([
    '目录', '参考文献', '引言', '正文中有引用 [1] 和 [2]。', '参 考 文 献',
    '［1］ 张三, 李四, 王五, 等. 中文参考文献的自动识别与查证[J].',
    '图书情报工作, 2020, 64(4): 51–58.', '[2] ' + citation, '附录 A', '[3] Appendix content',
  ].join('\n'))
  assert.equal(refs.length, 2)
  assert.equal(refs[0].title, '中文参考文献的自动识别与查证')
  assert.deepEqual(refs[0].authors, ['张三', '李四', '王五'])
  assert.equal(refs[0].year, 2020)
  assert.equal(refs[0].volume, '64')
  assert.equal(refs[0].pages, '51-58')
  assert.equal(refs[1].title, 'Deep learning')
  assert.equal(refs[1].doi, paper.doi)
  assert.equal(refs[1].authors[0], 'LeCun, Y')
  assert.equal(refs[1].year, 2015)
})

test('BibTeX with protected title, nested braces and id in journal', () => {
  const refs = parseReferences('@article{key, title={The {LLM} Era}, author="Müller, A. and Smith, B.", year=2024, journal={arXiv preprint arXiv:2401.12345v3}}' +
    '\n@book(other, title = "Book Title", doi={10.1000/Example(03)}, year = {2020})')
  assert.equal(refs[0].title, 'The LLM Era')
  assert.equal(refs[0].authors[1], 'Smith, B.')
  assert.equal(refs[0].arxiv, '2401.12345')
  assert.equal(refs[0].year, 2024)
  assert.equal(refs[1].doi, '10.1000/example(03)')
  assert.equal(refs[1].title, 'Book Title')
})

test('DOI-only list, arXiv URL, PMID and PDB', () => {
  const refs = parseReferences('10.1038/nature14539; 10.1016/S0191-8869(01)00107-1\nhttps://arxiv.org/pdf/1706.03762v2.pdf\nPMID：26017442\nPDB: 1A2B')
  assert.equal(refs.length, 5)
  assert.equal(refs[0].doi, paper.doi)
  assert.equal(refs[1].doi, '10.1016/s0191-8869(01)00107-1')
  assert.equal(refs[2].arxiv, '1706.03762')
  assert.equal(refs[3].pmid, '26017442')
  assert.equal(refs[4].pdb, '1a2b')
  assert.ok(refs.every(r => !r.title))
  assert.equal(verify(refs[0], [paper]).status, 'match')
  assert.equal(verify(refs[4], [{ ...paper, url: 'https://www.ebi.ac.uk/pdbe/entry/pdb/1a2b' }]).status, 'match')
})

test('shorthand does not confuse an abbreviated journal for a title', () => {
  const [item] = parseReferences('Mortensen & Kepp, J. Phys. Chem. A, 2015, 119, 4041–4052 DOI: https://doi.org/10.1021/acs.jpca.5b01626')
  assert.equal(item.title, '')
  assert.deepEqual(item.authors, ['Mortensen', 'Kepp'])
  assert.equal(item.venue, 'J. Phys. Chem. A')
  assert.equal(item.volume, '119')
  assert.equal(item.pages, '4041-4052')
})

test('Vancouver, APA, Chinese quotation, initials before surnames', () => {
  assert.equal(verify(ref, [paper]).status, 'match')
  const text = [
    '1. LeCun Y, Bengio Y, Hinton G. Deep learning. Nature. 2015;521(7553):436–444.',
    '2. Y. LeCun, Y. Bengio, G. Hinton. Deep learning. Nature, vol. 521, pp. 436-444, 2015.',
    '3. 刘洋《AIGC赋能新闻生产流程重构的机制研究》，2024',
  ].join('\n')
  const [a,b,c] = parseReferences(text)
  assert.equal(verify(a, [paper]).score, 100)
  assert.equal(verify(b, [paper]).status, 'match')
  assert.equal(c.title, 'AIGC赋能新闻生产流程重构的机制研究')
  assert.deepEqual(c.authors, ['刘洋'])
})

test('wrong DOI outweighs a perfect title hit regardless of result order', () => {
  const wrong = { ...paper, title: 'An unrelated publication', doi: '10.1000/other' }
  const result = verify({ ...ref, doi: wrong.doi }, [paper, wrong])
  assert.equal(result.status, 'conflict')
  assert.equal(result.paper, wrong)
  assert.ok(result.reasons.join(' ').includes(paper.doi!))
  assert.equal(verify(ref, [{ ...paper, doi: '10.1000/other' }]).status, 'conflict')
})

test('author and year conflicts, adjacent years and absent fields', () => {
  assert.equal(verify(ref, [{...paper, authors: ['Jane Doe']}]).status, 'conflict')
  assert.equal(verify(ref, [{...paper, authors: ['Yann LeCun', 'Jane Doe']}]).status, 'uncertain')
  assert.equal(verify(ref, [{...paper, year: 2022}]).status, 'conflict')
  assert.equal(verify(ref, [{...paper, year: 2016}]).status, 'uncertain')
  assert.equal(verify(ref, [{...paper, authors: []}]).status, 'uncertain')
  assert.equal(verify(ref, [{...paper, pages: '456-464'}]).status, 'uncertain')
})

test('one article with a simultaneous PMID and DOI stays intact', () => {
  const refs = parseReferences('Deep learning. PMID: 26017442 DOI: 10.1038/nature14539')
  assert.equal(refs.length, 1)
  assert.equal(refs[0].pmid, '26017442')
  assert.equal(refs[0].doi, paper.doi)
  assert.equal(verify(refs[0], [{...paper, pmid: '26017442'}]).status, 'match')
  assert.equal(verify(refs[0], [{...paper, pmid: '123456'}]).status, 'conflict')
})

test('empty results or unrelated search hits do not imply fabricated references', () => {
  assert.deepEqual(parseReferences(''), [])
  assert.equal(verify(ref, []).status, 'missing')
  assert.equal(verify(ref, [{ ...paper, title: 'Other paper', url: '', doi: undefined }]).status, 'missing')
  assert.equal(verify(ref, [{ ...paper, doi: undefined, url: '' }]).status, 'uncertain')
})

test('normalization, dropped subtitle, weak title and identifier-only records', () => {
  const [item] = parseReferences('Vaswani et al. (2017). Attention Is All You Need. arXiv:1706.03762.')
  const record = { title: 'Attention is all you need: a subtitle', authors: ['Ashish Vaswani'], year: 2017, arxiv: '1706.03762v2', source: 'arXiv', url: '' }
  assert.equal(verify(item, [record]).status, 'match')
  assert.equal(verify({ ...item, arxiv: undefined, title: 'Attention Is All We Have' }, [{ ...record, title: 'Attention Is All You Need' }]).status, 'uncertain')
  assert.equal(verify(parseReferences('PMID: 26017442')[0], [{ ...paper, pmid: '26017442' }]).status, 'match')
})

test('a matching DOI cannot conceal an invented author or wrong initial', () => {
  const wrong = parseReferences(citation.replace('LeCun, Y.', 'Invented, Y.'))[0]
  const initial = parseReferences(citation.replace('LeCun, Y.', 'LeCun, J.'))[0]
  const extra = parseReferences('LeCun Y, Bengio Y, Hinton G, Doe J. Deep learning. Nature, 2015. doi:10.1038/nature14539')[0]
  assert.equal(verify(wrong, [paper]).status, 'conflict')
  assert.equal(verify(initial, [paper]).status, 'uncertain')
  assert.equal(verify(extra, [paper]).status, 'uncertain')
})

test('matching title alone, numeric title changes and conflicting sources require review', () => {
  assert.equal(verify(parseReferences('Deep learning')[0], [paper]).status, 'uncertain')
  const title = 'A longitudinal study of deep learning at scale in 2021'
  assert.equal(verify({ ...ref, title }, [{ ...paper, title: title.replace('2021', '2022') }]).status, 'uncertain')
  assert.equal(verify(ref, [paper, { ...paper, authors: ['Jane Smith'] }]).status, 'uncertain')
})

test('wrapped APA reference preserves author, title, journal and identifier as one claim', () => {
  const entries = parseReferences('Fake, J. (2015).\nDeep learning.\nNature, 521(7553), 436–444.\nhttps://doi.org/10.1038/\nnature14539')
  assert.equal(entries.length, 1)
  assert.equal(entries[0].title, paper.title)
  assert.equal(entries[0].doi, paper.doi)
  assert.equal(verify(entries[0], [paper]).status, 'conflict')
})

test('unnumbered GB/T entries wrap before or after the type marker', () => {
  const entries = parseReferences('张三, 李四. 生成式人工智能的文献\n检索与应用[J]. 图书情报工作, 2024, 10(2):1-5.\n王五. 参考文献核查[J].\n中国图书馆学报, 2023, 49(2):47-56.')
  assert.equal(entries.length, 2)
  assert.equal(entries[0].title, '生成式人工智能的文献检索与应用')
  assert.equal(entries[1].year, 2023)
  assert.equal(entries[1].venue, '中国图书馆学报')
})

test('distinguish four-digit article numbers and page ranges from publication years', () => {
  const [a, b] = parseReferences('Deep learning. Nature, 521, 1980–1984 (2015). doi:10.1038/nature14539.\nLeCun Y. Deep learning[J]. Nature, 2015, 521(7553):1980. DOI:10.1038/nature14539.')
  assert.equal(a.year, 2015)
  assert.equal(a.pages, '1980-1984')
  assert.equal(b.year, 2015)
  assert.equal(b.pages, '1980')
  assert.equal(verify(b, [paper]).status, 'uncertain')
})

test('separate unambiguous DOI lists and flag malformed or duplicate identifiers', () => {
  assert.equal(parseReferences('DOI: 10.1038/nature14539; DOI: 10.1038/nature00000').length, 2)
  const [malformed] = parseReferences('Deep learning. Nature, 2015. DOI: 10.123/abc')
  assert.equal(verify(malformed, [paper]).status, 'uncertain')
  const [duplicate] = parseReferences(citation + ' PMID:26017442. PMID:1111111.')
  assert.equal(verify(duplicate, [{...paper, pmid: '26017442'}]).status, 'uncertain')
})
