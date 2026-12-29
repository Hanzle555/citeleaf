import {env} from "cloudflare:workers"
import {lookup,SourceError} from "../../../lib/sources"
import {sourceKeys,sourceIds,intervals,pool,type Source} from "../../../lib/config"
import {readBody,send} from "../../../lib/http"
import {consume} from "../../../lib/quota"

// A single atomic reservation per upstream pool across tabs and Worker instances.
// Reject long waits rather than filling a queue with abandoned requests.
async function schedule(id:Source,step:number){
  if(!env.DB)return
  const now=Date.now()
  const slot=await env.DB.prepare(
    "INSERT INTO source_slots(provider,next_ms) VALUES (?,?) "+
    "ON CONFLICT(provider) DO UPDATE SET next_ms=MAX(next_ms,?)+? "+
    "WHERE next_ms <= ? RETURNING next_ms"
  ).bind(pool(id),now+step,now,step,now+4800).first<{next_ms:number}>()
  if(!slot) throw new SourceError("检索队列繁忙，请稍后重试",429,5000)
  const delay=slot.next_ms-step-Date.now()
  if(delay>0)await new Promise(resolve=>setTimeout(resolve,delay))
}
export async function POST(req:Request){
  const body=await readBody(req,6000)
  if(!body || !sourceIds.includes(body.id) || !body.query || typeof body.query.q!=="string") return send({error:"请指定数据库与检索词"},400)
  const {q,doi,pmid,pdb,arxiv}=body.query
  if(!q.trim() || q.length>350 || [doi,pmid,pdb,arxiv].some(s=>s!==undefined&&(typeof s!=="string"||s.length>250)) ||
    (doi && !/^10\.\d{4,9}\/[^\s]+$/i.test(doi)) || (pmid&&!/^\d{1,9}$/.test(pmid)) ||
    (arxiv&&!/^[a-z0-9./-]+$/i.test(arxiv)) || (pdb&&!/^[0-9][a-z0-9]{3}$/i.test(pdb)))return send({error:"检索词或标识符格式异常"},400)
  const quota=await consume(env.DB,"lookup",req)
  if(!quota.ok)return send({error:"今日检索次数已达上限，请明天再试",status:429,retryMs:3600000},429)
  const id:Source=body.id
  const keyName=sourceKeys[id]
  const keys:Record<string,string>={}
  if(keyName && body.key){
    if(typeof body.key!=="string"||!/^[!-~]{5,2048}$/.test(body.key))return send({error:"密钥格式有误，请检查复制内容",status:400},400)
    keys[keyName]=body.key
  }
  try{
    const step=id==="crossref"&&doi?280:id==="pubmed"&&keys.NCBI_API_KEY?600:intervals[id]
    await schedule(id,step)
    req.signal.throwIfAborted()
    const papers=await lookup(id,{q,doi,pmid,pdb,arxiv},keys,AbortSignal.timeout(12000))
    return send({papers:papers.slice(0,12).map(p=>({...p,authors:p.authors.slice(0,20),abstract:p.abstract?.slice(0,1600)}))})
  }catch(e){
    const failure=e instanceof SourceError?e:new SourceError("服务暂时无法连接，请稍后重试",503)
    return send({error:failure.message,status:failure.status,retryMs:failure.retryMs},failure.status===429?429:502)
  }
}
