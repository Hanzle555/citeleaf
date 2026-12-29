import test from 'node:test'
import assert from 'node:assert/strict'
import type { Paper } from './sources'
import { keywords, recommend } from './keywords.ts'

const record = (title:string, fields:Partial<Paper> = {}):Paper => ({
  title, source:'fixture', url:'https://example.org', authors:[], ...fields,
})

test('explicit keyword list takes priority over prose, excludes references, offers an English alternative', () => {
  const manuscript = [
    '创新技术与汽车产业的演变', '摘要：近年来经济增长受到多重因素的影响。',
    '关键词：新能源汽车；碳排放；生命周期评价',
    '参考文献', '[1] Neural networks', '关键词：无关文献',
  ].join('\r\n')
  const qs = keywords(manuscript)
  assert.match(qs[0], /新能源汽车.*碳排放/)
  assert.ok(qs.some(q=>q.includes('electric vehicles') && q.includes('carbon emissions')))
  assert.ok(!qs.join(' ').match(/无关|networks/i))
  assert.ok(qs.length <= 3)
})

test('mixed language paragraphs retain a named database and a topical translation', () => {
  const qs = keywords('国外在结直肠癌数据可视化方面起步较早。国家癌症研究所（NCI）利用SEER（Surveillance, Epidemiology, and End Results）数据库分析了患者的生存率。')
  assert.ok(qs.some(q=>q.includes('SEER') && q.includes('结直肠癌')))
  assert.ok(qs.some(q=>q.includes('SEER') && q.includes('colorectal cancer')))
})

test('English abstracts and keywords survive line wrapping and omit addresses and the bibliography', () => {
  const qs = keywords('Research\nabc@example.org\nAbstract: We investigate air pollution and temperature.\nKeywords: environmental expo-\nsure, air pollution, temperature\n## References\n[1] Neuroscience\n')
  assert.ok(qs.some(q=>q.includes('environmental exposure') && q.includes('air pollution')))
  assert.doesNotMatch(qs.join(' '),/example|Neuroscience/)
  assert.ok(qs.every(q=>q.length<=88))
})

test('handles missing content, short titles, and Chinese outside the glossary', () => {
  assert.deepEqual(keywords('   '), [])
  assert.deepEqual(keywords('参考文献\n[1] Unrelated reference.'), [])
  assert.equal(keywords('Attention Is All You Need')[0], 'Attention Is All You Need')
  assert.match(keywords('明清江南园林的空间布局研究').join(''), /园林|江南/)
})

test('ranks title evidence above abstract-only overlap and filters unrelated or generic matches', () => {
  const inTitle = record('Colorectal cancer data visualization with SEER')
  const partial = record('Colorectal cancer incidence in SEER')
  const inAbstract = record('A cohort investigation', {abstract:'We used SEER for colorectal cancer data visualization.'})
  const rejected = record('Data on survival rates in pancreatic cancer')
  const hits = recommend(['colorectal cancer data visualization SEER'], [inAbstract, rejected, partial, inTitle, record('Unrelated')])
  assert.deepEqual(hits.map(h=>h.paper), [inTitle,partial,inAbstract])
  assert.ok(hits.every(h=>h.score >= 0 && h.score <= 100))
  assert.match(hits[0].reasons.join(''), /题名.*SEER/)
  assert.match(hits[2].reasons.join(''), /摘要/)
})

test('matches inside continuous Chinese titles and avoids fabricated matches', () => {
  const paper = record('基于深度学习的医学图像分割技术研究')
  assert.equal(recommend(['深度学习 医学图像分割'], [paper])[0].paper, paper)
  assert.deepEqual(recommend(['深度学习 医学图像分割'], [record('深度学习与天气预报')]),[])
  assert.deepEqual(recommend([], [paper]),[])
  assert.deepEqual(recommend(['医学图像分割'], []),[])
})

test('normalizes identifiers, plural inflections, hyphens and title variants across providers', () => {
  const strongest = record('Graph-based neural networks', {doi:'10.1234/XYZ'})
  const matches = recommend(['graph based neural networks'], [
    record('Graph based neural network architectures', {doi:'https://doi.org/10.1234/xyz'}),
    record('GRAPH BASED NEURAL NETWORKS.'),
    strongest,
  ])
  assert.deepEqual(matches.map(h=>h.paper), [strongest])
  assert.equal(recommend(['neural networks'], [record('Neural network architectures')]).length,1)
})
