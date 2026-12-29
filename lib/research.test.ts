import {test} from "node:test"
import assert from "node:assert/strict"
import {ask} from "./model.ts"
import {research} from "./research.ts"
import {markdown} from "./export.ts"
import {defaults, providerIds,providers,sampleDoi} from "./config.ts"

test("model connectors follow their own schemas and never put keys in prompts or URLs",async t=>{
  const key="mock-unit-value"
  t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{
    assert.ok(!url.includes(key)&&!String(init.body).includes(key))
    assert.equal(init.redirect,"manual")
    const h=new Headers(init.headers)
    if(url.includes("googleapis.com")){
      assert.equal(h.get("x-goog-api-key"),key)
      return Response.json({candidates:[{content:{parts:[{text:"不展示",thought:true},{text:"摘要"}]}}]})
    }
    if(url.includes("anthropic.com")){
      assert.equal(h.get("x-api-key"),key)
      return Response.json({content:[{type:"text",text:"摘要"}]})
    }
    assert.equal(h.get("Authorization"),"Bearer "+key)
    return Response.json({output:[{type:"message",content:[{type:"output_text",text:"摘要"}]}]})
  })
  for(const id of providerIds){
    const v=await ask(id,key,providers[id][1],"review","[]",AbortSignal.timeout(4000))
    assert.equal(v,"摘要")
  }
})

test("mixed reviews and synthesis do not overwrite evidence or leak keys into history",async t=>{
  const config=defaults()
  config.enabled=["crossref"]
  config.models.forEach(m=>{m.key="mock-unit-secret-"+m.id;m.enabled=true})
  const roles:string[]=[]
  t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{
    const req=JSON.parse(String(init.body))
    if(url==="/api/lookup"){
      assert.equal(req.key,undefined)
      return Response.json({papers:[{title:"Deep learning",authors:["Yann LeCun"],source:"Crossref",doi:sampleDoi,url:"https://doi.org/"+sampleDoi}]})
    }
    assert.equal(url,"/api/model")
    roles.push(req.role)
    assert.ok(!req.data.includes("mock-unit-secret-"))
    if(req.id==="claude")return Response.json({error:"请求失败"},{status:502})
    return Response.json({answer:"<b>不可信内容</b> [link](javascript:x) 冲突"})
  })
  const report=await research("verify",sampleDoi,"",config,AbortSignal.timeout(5000),()=>{})
  assert.deepEqual(roles,["review","review","review","review","merge"])
  assert.equal(report.results[0].status,"match")
  assert.equal(report.reviews.length,5)
  assert.ok(report.reviews.some(r=>r.error))
  assert.ok(!JSON.stringify(report).includes("mock-unit-secret-"))
  const md=markdown(report)
  assert.ok(md.includes("信息一致")&&md.includes("Deep learning"))
  assert.ok(!md.includes("<b>")&&!md.includes("](javascript:"))
})

test("differentiate lookup outage and an empty index",async t=>{
  const config=defaults();config.enabled=["crossref"]
  let outage=true
  t.mock.method(globalThis,"fetch",async()=>outage?Response.json({error:"限流"},{status:502}):Response.json({papers:[]}))
  const run=()=>research("verify",sampleDoi,"",config,AbortSignal.timeout(6000),()=>{})
  assert.equal((await run()).results[0].status,"failed")
  outage=false
  assert.equal((await run()).results[0].status,"missing")
})
test("the original manuscript stays out of lookup requests and exported reports",async t=>{
  const config=defaults();config.enabled=["pdbe"]
  const text="Machine learning\nAbstract: We investigate machine learning systems.\nReferences\n[1] PRIVATE_APPENDIX"
  const payloads:string[]=[]
  t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{
    payloads.push(String(init.body))
    return Response.json({papers:[]})
  })
  const r=await research("find",text,"",config,AbortSignal.timeout(6000),()=>{})
  assert.ok(payloads.length>0&&!payloads.join("").includes("PRIVATE_APPENDIX"))
  assert.ok(!markdown(r).includes("PRIVATE_APPENDIX"))
})
test("a time limit reports incomplete work",async()=>{
  const r=await research("verify",sampleDoi,"",defaults(),AbortSignal.abort("timeout"),()=>{})
  assert.match(r.stopped||"",/10 分钟/)
  assert.equal(r.results.length,0)
})

