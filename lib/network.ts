import {intervals,pool,sourceKeys,type Config,type Source} from "./config.ts"
import type {Paper,Query} from "./sources"
import {cacheId,cached,saveCache,queryId} from "./cache.ts"

export type Stat={ok:number,failed:number,message:string,found:number,retries?:number,cached?:number,oldest?:number,skipped?:number}
export type State={at:number,label:string,ms?:number,detail:string,kind:"ok"|"busy"|"warn"|"bad",keyed:boolean}
let states:Partial<Record<Source,State>>={}
const observers=new Set<()=>void>()
export const snapshot=()=>states
export function subscribe(fn:()=>void){observers.add(fn);return ()=>{observers.delete(fn)}}
function show(id:Source,s?:State){states={...states,[id]:s};observers.forEach(f=>f())}
export function invalidate(id:Source){show(id)}
const wait=(ms:number,signal:AbortSignal)=>new Promise<void>(done=>{
  if(signal.aborted||ms<=0)return done()
  const end=()=>{clearTimeout(timer);signal.removeEventListener("abort",end);done()}
  const timer=setTimeout(end,ms)
  signal.addEventListener("abort",end,{once:true})
})
export class LookupError extends Error{
  status:number;retryMs:number
  constructor(msg:string,status:number,retryMs=0){super(msg);this.status=status;this.retryMs=retryMs}
}
export function retryDelay(e:LookupError,n:number){
  if(![408,429,500,502,503,504].includes(e.status)||n>=(e.status===429?1:2)||e.retryMs>12000)return 0
  return Math.max(e.retryMs,e.status===429?2400:900*2**n)+Math.floor(Math.random()*350)
}
async function request(id:Source,query:Query,key:string|undefined,signal:AbortSignal):Promise<Paper[]>{
  try{
    const res=await fetch("/api/lookup",{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({id,query,key}),signal:AbortSignal.any([signal,AbortSignal.timeout(19000)])})
    if(!res.ok&&!res.headers.get("content-type")?.includes("json"))throw new LookupError("网站接口暂时不可用",res.status)
    const data=await res.json() as {error?:string,status?:number,retryMs?:number,papers?:Paper[]}
    if(data.error||!res.ok)throw new LookupError(data.error||"数据库请求失败",data.status||res.status,data.retryMs)
    if(!Array.isArray(data.papers))throw new LookupError("返回格式有误",502)
    return data.papers
  }catch(e){
    if(e instanceof LookupError)throw e
    throw new LookupError("请求超时或网络中断",504)
  }
}

// Limit browser connections independently from the site's per-provider schedule.
let active=0
const queue:Array<()=>void>=[]
async function limited<T>(signal:AbortSignal,work:()=>Promise<T>):Promise<T>{
  if(active>=6)await new Promise<void>(resolve=>queue.push(resolve))
  else active++
  try{signal.throwIfAborted();return await work()}
  finally{const kick=queue.shift();if(kick)kick();else active--}
}
export function newSearch(config:Config,signal:AbortSignal,stats:Record<string,Stat>,probe=false){
  const memory=new Map<string,Promise<Paper[]>>()
  const lanes=new Map<Source,Promise<void>>()
  const next:Partial<Record<Source,number>>={}
  const blocked:Partial<Record<Source,number>>={}
  async function task(id:Source,q:Query){
    const key=config.keys[sourceKeys[id]||""]
    const stat=stats[id]??={ok:0,failed:0,message:"",found:0}
    const keyed=!!key
    const name=pool(id)
    const old=states[id]
    const update=(s:Omit<State,"at"|"keyed">)=>show(id,{...s,keyed,at:Date.now()})
    signal.throwIfAborted()
    const useCache=!probe&&config.cache&&typeof indexedDB!=="undefined"&&id!=="scholar"
    const digest=useCache?await cacheId(id,q).catch(()=>""):""
    if(digest){
      const item=await cached(digest).catch(()=>undefined)
      if(item){
        stat.cached=(stat.cached||0)+1
        stat.oldest=Math.min(stat.oldest||item.time,item.time)
        stat.found+=item.papers.length
        return item.papers
      }
    }
    if((blocked[name]||0)>Date.now()){
      stat.skipped=(stat.skipped||0)+1
      stat.message=stat.message||"同一服务暂时受限，已跳过"
      throw new LookupError(stat.message,429)
    }
    const clock=Date.now()
    for(let attempt=0;;attempt++){
      try{
        if(probe)update({label:"测试中",kind:"busy",detail:"使用公开样本，不读取缓存"})
        await wait((next[name]??0)-Date.now(),signal)
        signal.throwIfAborted()
        const papers=await limited(signal,()=>{
          update({label:probe?"测试中":"查询中",kind:"busy",detail:"正在连接数据库"})
          next[name]=Date.now()+(id==="crossref"&&q.doi?280:id==="pubmed"&&key?600:intervals[id])
          return request(id,q,key,signal)
        })
        signal.throwIfAborted()
        const ms=Date.now()-clock
        stat.ok++;stat.found+=papers.length
        update({label:papers.length?"可用":"已连接",kind:"ok",detail:"返回 "+papers.length+" 条记录"+(keyed?" · 已带密钥":""),ms})
        if(papers.length&&digest)await saveCache(digest,q,papers).catch(()=>{})
        return papers
      }catch(error){
        if(signal.aborted){show(id,old);signal.throwIfAborted()}
        const e=error instanceof LookupError?error:new LookupError("连接中断",502)
        const delay=probe||id==="scholar"?0:retryDelay(e,attempt)
        if(delay){
          stat.retries=(stat.retries||0)+1
          update({label:"等待重试",kind:"busy",detail:e.message})
          await wait(delay,signal)
          continue
        }
        const limited=e.status===429,auth=[401,403].includes(e.status)
        stat.failed++
        stat.message=e.message
        if(auth||limited||e.status>=500)blocked[name]=Date.now()+Math.max(e.retryMs,auth?600000:limited?45000:20000)
        update({label:limited?"限流":auth?"受限":"失败",kind:limited?"warn":"bad",detail:e.message,ms:Date.now()-clock})
        throw e
      }
    }
  }
  return function search(id:Source,q:Query){
    const code=queryId(id,q)
    const previous=memory.get(code)
    if(previous)return previous
    const name=pool(id)
    const job=(lanes.get(name)||Promise.resolve()).then(()=>task(id,q))
    memory.set(code,job)
    lanes.set(name,job.then(()=>{},()=>{}))
    void job.catch(()=>memory.delete(code))
    return job
  }
}
export const probes:Record<Source,Query>={
  crossref:{q:"Deep learning",doi:"10.1038/nature14539"},
  openalex:{q:"Deep learning",doi:"10.1038/nature14539"},
  semantic:{q:"Attention Is All You Need",arxiv:"1706.03762"},
  arxiv:{q:"Attention Is All You Need",arxiv:"1706.03762"},
  datacite:{q:"Attention Is All You Need",doi:"10.48550/arxiv.1706.03762"},
  doaj:{q:"climate change"},publications:{q:"Deep learning",doi:"10.1038/nature14539"},
  datasets:{q:"climate change"},pubmed:{q:"Deep learning",pmid:"26017442"},
  europepmc:{q:"Deep learning",pmid:"26017442"},pdbe:{q:"1cbs",pdb:"1cbs"},
  biorxiv:{q:"10.1101/2020.02.07.937862",doi:"10.1101/2020.02.07.937862"},
  medrxiv:{q:"10.1101/2020.09.29.20202846",doi:"10.1101/2020.09.29.20202846"},
  library:{q:"machine learning"},dblp:{q:"deep learning"},inspire:{q:"dark matter"},
  jstage:{q:"machine learning"},osti:{q:"quantum"},nasa:{q:"aerodynamics"},eric:{q:"education"},
  scholar:{q:"Attention Is All You Need"}
}

