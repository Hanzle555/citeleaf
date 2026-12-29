import {test} from "node:test"
import assert from "node:assert/strict"
import {catalog,defaults,pool,sourceIds,type Source} from "./config.ts"
import {cacheId,maxAge,queryId} from "./cache.ts"
import {newSearch,probes,LookupError,retryDelay,snapshot,type Stat} from "./network.ts"
import {lookup,SourceError} from "./sources.ts"
import {select,research} from "./research.ts"
import {parseReferences,verify} from "./matching.ts"

const signal=()=>AbortSignal.timeout(9000)
test("defaults, quotas and identifier routing",()=>{
  const ids=defaults().enabled
  assert.equal(sourceIds.length,21)
  assert.deepEqual(sourceIds.filter(id=>!ids.includes(id)),["dblp","scholar"])
  assert.equal(pool("datasets"),pool("publications"))
  assert.equal(pool("medrxiv"),pool("biorxiv"))
  assert.deepEqual(select(ids,probes.pdbe,""),["pdbe"])
  assert.ok(select(ids,probes.arxiv,"").includes("datacite"))
  assert.ok(select(ids,probes.pubmed,"").includes("europepmc"))
  assert.ok(select(ids,probes.biorxiv,"").includes("biorxiv"))
  assert.ok(select(ids,{q:"aero"},"航空技术").includes("nasa"))
  assert.ok(!select(ids,{q:"text"},"text").includes("nasa"))
  assert.ok(select(ids,{q:"text"},"text",true).includes("nasa"))
  assert.ok(!select(ids,{q:"text"},"text",true).includes("medrxiv"))
})
test("record cache distinguishes services and queries without persisting text",async()=>{
  const q=probes.crossref,other={...q,q:"another title"}
  assert.equal(queryId("crossref",q),queryId("crossref",other))
  assert.notEqual(queryId("library",q),queryId("library",other))
  assert.notEqual(await cacheId("openalex",q),await cacheId("crossref",q))
  assert.match(await cacheId("crossref",q),/^[a-f0-9]{64}$/)
  assert.equal(maxAge(q),604800000)
  assert.equal(maxAge({q:"abc"}),86400000)
})
test("thirteen additional services normalize bibliographic responses",async t=>{
  const title="Test title",doi="10.1234/abc",url="https://example.org/a"
  const cases:[Source,unknown][]=[
    ["openalex",{title,id:url,doi}],
    ["datacite",{data:{id:doi,attributes:{titles:[{title}]}}}],
    ["doaj",{results:[{id:"123",bibjson:{title}}]}],
    ["europepmc",{resultList:{result:[{id:"123",source:"MED",title}]}}],
    ["biorxiv",{collection:[{title,doi:probes.biorxiv.doi}]}],
    ["medrxiv",{collection:[{title,doi:probes.medrxiv.doi}]}],
    ["eric",{response:{docs:[{id:"ED123",title}]}}],
    ["library",{docs:[{key:"/works/OL123W",title}]}],
    ["inspire",{hits:{hits:[{id:"123",metadata:{titles:[{title}]}}]}}],
    ["osti",[{osti_id:123,title}]],
    ["nasa",{results:[{id:123,title}]}],
    ["jstage","<feed><entry><title>Test title</title><doi>10.1234/abc</doi></entry></feed>"],
    ["dblp",{result:{hits:{hit:[{info:{title,url}}]}}}]
  ]
  let reply:unknown
  t.mock.method(globalThis,"fetch",async()=>typeof reply==="string"?new Response(reply):Response.json(reply))
  for(const [id,value] of cases){
    reply=value
    const [p]=await lookup(id,probes[id],{},signal())
    assert.equal(p?.title,title,id)
    assert.equal(p.source,catalog[id][0])
    assert.match(p.url,/^https:/)
  }
})
test("HTML challenges and Retry-After are not reported as empty results",async t=>{
  const responses=[new Response("challenge",{status:202}),new Response("",{status:429,headers:{"Retry-After":"18"}})]
  t.mock.method(globalThis,"fetch",async()=>responses.shift())
  await assert.rejects(lookup("dblp",probes.dblp,{},signal()),/网页验证/)
  await assert.rejects(lookup("pubmed",probes.pubmed,{},signal()),e=>e instanceof SourceError&&e.retryMs===18000&&e.status===429)
  assert.equal(retryDelay(new LookupError("",429,18000),0),0)
  assert.equal(retryDelay(new LookupError("",429),1),0)
  assert.equal(retryDelay(new LookupError("",503),2),0)
})
test("a temporary 503 retries once before success, duplicates share the request",async t=>{
  let n=0
  t.mock.method(globalThis,"fetch",async()=>++n===1?Response.json({status:503,error:"temporarily unavailable"},{status:502}):Response.json({papers:[]}))
  const stats:Record<string,Stat>={}
  const search=newSearch(defaults(),signal(),stats)
  const p=search("crossref",probes.crossref)
  assert.equal(search("crossref",probes.crossref),p)
  await p
  assert.equal(n,2)
  assert.equal(stats.crossref.retries,1)
  assert.equal(stats.crossref.ok,1)
  assert.equal(snapshot().crossref?.label,"已连接")
})
test("credentials stay scoped to the requested source, failed source pauses independently",async t=>{
  let count=0
  const c=defaults()
  c.keys={NCBI_API_KEY:"ncbi-test-value",SEMANTIC_SCHOLAR_API_KEY:"semantic-test-value"}
  t.mock.method(globalThis,"fetch",async(_:string,init:RequestInit)=>{
    ++count
    const payload=JSON.parse(String(init.body))
    if(payload.id==="pubmed"){
      assert.equal(payload.key,c.keys.NCBI_API_KEY)
      return Response.json({error:"blocked",status:401},{status:502})
    }
    assert.equal(payload.key,undefined)
    return Response.json({papers:[]})
  })
  const stats:Record<string,Stat>={}
  const search=newSearch(c,signal(),stats)
  await assert.rejects(search("pubmed",probes.pubmed),/blocked/)
  await assert.rejects(search("pubmed",{q:"another"}))
  await search("europepmc",probes.europepmc)
  assert.equal(count,2)
  assert.equal(stats.pubmed.skipped,1)
  assert.equal(stats.europepmc.ok,1)
  assert.ok(!JSON.stringify([stats,snapshot()]).includes("test-value"))
})
test("manual test makes a single attempt and cancellation avoids network calls",async t=>{
  let count=0
  t.mock.method(globalThis,"fetch",async()=>{count++;return Response.json({error:"busy",status:429},{status:429})})
  await assert.rejects(newSearch(defaults(),signal(),{},true)("semantic",probes.semantic))
  assert.equal(snapshot().semantic?.label,"限流")
  await assert.rejects(newSearch(defaults(),AbortSignal.abort(),{})("semantic",probes.semantic))
  assert.equal(count,1)
})
test("failed lookups never imply a fictitious citation",async t=>{
  t.mock.method(globalThis,"fetch",async()=>Response.json({error:"blocked",status:403},{status:502}))
  const r=await research("verify","10.1038/nature14539","",defaults(),signal(),()=>{})
  assert.equal(r.results[0].status,"failed")
})
test("disagreement names the exact sources and dates for human review",()=>{
  const p={title:"Attention Is All You Need",authors:["Ashish Vaswani"],year:2017,source:"arXiv",arxiv:"1706.03762",url:"https://arxiv.org/abs/1706.03762"}
  const check=verify(parseReferences("arXiv:1706.03762")[0],[{...p,source:"OpenAIRE Publications",year:2025},p])
  assert.equal(check.status,"uncertain")
  assert.match(check.reasons.join(" "),/OpenAIRE Publications 标注 2025 年，arXiv 标注 2017 年/)
})
