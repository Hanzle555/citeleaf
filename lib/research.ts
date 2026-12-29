import {catalog,providers,type Config,type Mode,type Source,type Model} from "./config.ts"
import {parseReferences,verify,type Ref,type Verdict} from "./matching.ts"
import {keywords,recommend} from "./keywords.ts"
import {newSearch,type Stat} from "./network.ts"
import type {Query,Paper} from "./sources"

export type Entry = Omit<Verdict,"status">&{status:Verdict["status"]|"failed"|"suggestion",raw:string,also:string[],query:string,errors:string[]}
export type Review = {model:string,text:string,error?:boolean}
export type Report = {
  id:string,mode:Mode,title:string,time:number,input:string,file?:string,
  queries:string[],results:Entry[],reviews:Review[],stopped?:string,
  sources: Record<string,Stat>
}
export type Progress={done:number,total:number,label:string,detail:string}
export const labels={match:"信息一致",conflict:"信息冲突",uncertain:"需要复核",missing:"未检索到",failed:"检索失败",suggestion:"相关文献"}
export function summary(r:Report){
  const n=r.results.length
  const counts=(["match","conflict","uncertain","missing","failed"] as const).map(s=>[labels[s],r.results.filter(x=>x.status===s).length] as const)
  if(!n && r.stopped)return "未完成本次任务。"
  if(!n)return Object.values(r.sources).some(s=>s.ok||s.cached)?"没有找到足够相关的候选文献。请更换关键词或扩大检索范围。":"本次未获得有效的数据库响应，请检查连接或稍后再试。"
  if(r.mode==="find")return "根据题名和摘要匹配，筛选出 "+n+" 条相关记录。请阅读原文后再决定是否引用。"
  return "共查证 "+n+" 条参考文献，"+counts.filter(([,c])=>c).map(([l,c])=>c+" 条"+l).join("，")+"。"
}
export const scholarLink=(q:string)=>"https://scholar.google.com/scholar?q="+encodeURIComponent(q)
export function urlOf(p:Paper){
  if(p.doi)return "https://doi.org/"+encodeURI(p.doi).replace(/#/g,"%23").replace(/\?/g,"%3F")
  try{const u=new URL(p.url);if(["https:","http:"].includes(u.protocol)&&!u.username&&!u.password)return u.href}catch{}
  return scholarLink(p.title)
}
export function citation(p:Paper){
  const authors=p.authors.slice(0,4).join(", ")+(p.authors.length>4?" et al.":"")
  return [authors,p.year&&"("+p.year+")",p.title,[p.venue,p.volume,p.pages].filter(Boolean).join(", "),urlOf(p)].filter(Boolean).join(". ")
}

async function post(path:string,body:unknown,signal:AbortSignal,timeout=16500){
  let res:any
  try{
    res=await fetch("/api/"+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.any([signal,AbortSignal.timeout(timeout)])}).then(r=>r.json())
  }catch{throw new Error("请求超时或服务暂时无法连接")}
  if(res.error)throw new Error(res.error)
  return res
}
const err=(e:unknown)=>e instanceof Error?e.message:"服务暂不可用"
const modelName=(m:Model)=>providers[m.id][0]+" · "+m.model
const callModel=async(m:Model,role:string,data:unknown,signal:AbortSignal):Promise<string>=>
  (await post("model",{id:m.id,key:m.key,model:m.model,role,data:JSON.stringify(data)},signal,46000)).answer
const specialty:Partial<Record<Source,RegExp>>={
  pdbe:/protein|molecular|ligand|crystal|structure|蛋白|分子|结构|晶体/i,
  library:/\[M\]|专著|出版社|图书|book|press|handbook|textbook|edition|isbn/i,
  eric:/learn|teach|school|education|classroom|student|instruction|literacy|教育|学习|学生|教学|课程|教师|高校/i,
  inspire:/physic|dark matter|cosmolog|nucle|quantum|particle|astro|引力|暗物质|物理|量子|天文|粒子/i,
  osti:/energy|quantum|materials?|battery|solar|climate|节能|能源|电池|环境|气候|材料|量子/i,
  nasa:/satellite|remote sensing|aero|space|orbit|planet|astro|climate|卫星|太空|航空|航天|遥感|行星|气候/i,
  jstage:/Japan|[ぁ-ヿ]|日本/i,
  datasets:/dataset|database|data set|数据集|数据库|zenodo|figshare/i
}
export function select(ids:Source[],q:Query,raw:string,all=false){
  const compatible=ids.filter(id=>{
    if(id==="medrxiv"||id==="biorxiv")return /^10\.(1101|64898)\//i.test(q.doi||"")
    if(q.pdb&&!q.doi&&!q.pmid&&!q.arxiv)return id==="pdbe"||id==="scholar"
    if(q.pmid&&!q.doi&&!q.arxiv)return ["pubmed","europepmc","semantic","openalex","pdbe","scholar","publications"].includes(id)
    if(q.arxiv&&!q.doi)return ["arxiv","datacite","semantic","inspire","publications","scholar"].includes(id)
    if(q.doi&&!q.arxiv&&q.q===q.doi)return !["library","dblp","eric","nasa","jstage","arxiv"].includes(id)
    return true
  })
  if(all||compatible.length<=3)return compatible
  const primary=compatible.filter(id=>{
    if(q.arxiv&&id==="inspire")return true
    if(q.doi && ["arxiv","library","dblp","eric","jstage","nasa"].includes(id))return id==="arxiv"&&q.arxiv
    if(q.doi&&id==="datasets"&&/^10\.(5281|6084|5061)\//.test(q.doi))return true
    return !specialty[id]||specialty[id]!.test(raw)
  })
  return primary.length?primary:compatible
}
function buildQuery(r:Ref):Query{
  const {doi,pmid,arxiv,pdb}=r
  return {q:(r.title||doi||arxiv||pmid||pdb||r.raw).slice(0,310),doi,pmid,arxiv,pdb}
}
function otherSources(p:Paper|undefined,records:Paper[]){
  if(!p)return []
  return Array.from(new Set(records.filter(o=>o.source!==p.source&&((p.doi&&o.doi?.toLowerCase()===p.doi.toLowerCase())||
    (p.pmid&&o.pmid===p.pmid)||(p.arxiv&&o.arxiv===p.arxiv)||(!p.doi&&!o.doi&&o.title.toLowerCase()===p.title.toLowerCase()&&o.year===p.year))).map(o=>o.source)))
}

export async function research(mode:Mode,text:string,file:string,config:Config,signal:AbortSignal,update:(p:Progress)=>void){
  const started=Date.now()
  const refs=mode==="verify"?parseReferences(text):[]
  if(mode==="verify"&&!refs.length)throw new Error("无法识别引文，请粘贴参考文献列表或 DOI。")
  if(refs.length>100)throw new Error("识别到 "+refs.length+" 条记录，请按每批最多 100 条分组查证。")
  if(mode==="verify"&&refs.some(r=>r.raw.length>2300))throw new Error("部分条目过长，请只保留参考文献部分，每条单独一行或加上编号。")
  const models=config.models.filter(m=>m.enabled&&m.key&&m.model)
  const ids=config.enabled.filter(s=>s!=="scholar"||config.keys.SERPAPI_KEY)
  if(mode==="find"&&ids.every(s=>s==="biorxiv"||s==="medrxiv"))throw new Error("请至少勾选一个支持关键词检索的来源。")
  if(!ids.length)throw new Error("请先在学术数据库中选择至少一个可用来源。")
  const queries=mode==="find"?keywords(text):[]
  const title=file || (refs.length>1?refs.length+" 条文献查证 · ":"")+(refs[0]?.title||refs[0]?.raw||queries[0]||text).slice(0,55)
  const report:Report={id:crypto.randomUUID(),mode,title,time:started,input:text,file,queries,results:[],reviews:[],sources:{}}
  if(mode==="find"&&models.length&&config.expand){
    update({label:"提取中英文检索词",detail:modelName(models[0]),done:0,total:1})
    try{
      const str=await callModel(models[0],"expand",{excerpt:text.slice(0,1800)},signal)
      const extra=JSON.parse(str.slice(str.indexOf("["),str.lastIndexOf("]")+1))
      if(!Array.isArray(extra))throw new Error()
      for(const q of extra.slice(0,2))if(typeof q==="string"&&/^[a-zA-Z0-9 \-(),]{3,95}$/.test(q)&&!queries.includes(q.trim()))queries.push(q.trim())
    }catch{if(!signal.aborted)report.reviews.push({model:modelName(models[0]),text:"扩展检索词失败，已沿用本地关键词。",error:true})}
  }
  if(mode==="find"&&!queries.length&&!signal.aborted)throw new Error("无法提取关键词，请提供具体的研究主题或论文段落。")
  const tasks=mode==="verify"?refs.map(buildQuery):queries.map(q=>({q} as Query))
  const all:Paper[]=[]
  let done=0, index=0
  const search=newSearch(config,signal,report.sources)
  const run=async()=>{
    while(index<tasks.length&&!signal.aborted){
      const i=index++,q=tasks[i]
      const chosen=select(ids,q,refs[i]?.raw||q.q,config.all)
      if(!chosen.length){
        if(mode==="verify")report.results[i]={status:"failed",score:0,reasons:["所选来源不支持此标识符，请在学术数据库中重新选择。"],raw:refs[i].raw,query:q.q,also:[],errors:[]}
        done++
        continue
      }
      const show=()=>update({done,total:tasks.length,label:mode==="find"?"正在检索相关文献":"正在逐条核对书目信息",detail:q.q})
      show()
      const results=await Promise.allSettled(chosen.map(s=>search(s,q)))
      const papers=results.flatMap(r=>r.status==="fulfilled"?r.value:[])
      const errors=results.flatMap((r,n)=>r.status==="rejected"?[catalog[chosen[n]][0]]:[])
      if(signal.aborted&&errors.length===chosen.length)break
      if(mode==="verify"){
        const ref=refs[i]
        let v=verify(ref,papers)
        // Independently look up the title if the identifier points elsewhere.
        let answered=results.some(r=>r.status==="fulfilled")
        if(!signal.aborted&&ref.doi&&ref.title&&(v.status==="missing"||v.status==="conflict")){
          const more=ids.filter(id=>["crossref","openalex","doaj"].includes(id))
          const byTitle=await Promise.allSettled(more.map(id=>search(id,{q:ref.title.slice(0,310)})))
          byTitle.forEach((r,j)=>{
            if(r.status==="fulfilled"){answered=true;papers.push(...r.value)}
            else if(!errors.includes(catalog[more[j]][0]))errors.push(catalog[more[j]][0])
          })
          v=verify(ref,papers)
        }
        const item:Entry={...v,raw:ref.raw,errors,query:q.q,also:otherSources(v.paper,papers)}
        if(!papers.length && !answered){item.status="failed";item.reasons=["数据库没有返回有效结果，请稍后重试。"]}
        report.results[i]=item
      }else all.push(...papers)
      done++
      show()
    }
  }
  await Promise.all(Array.from({length:Math.min(tasks.length,6)},run))
  report.results=mode==="verify"?report.results.filter(Boolean):recommend(queries,all).slice(0,20).map(h=>({...h,status:"suggestion",raw:h.paper.title,errors:[],query:h.paper.title,also:otherSources(h.paper,all)}))
  if(models.length&&report.results.length&&!signal.aborted){
    const data={queries,summary:summary(report),records:report.results.map(({raw,status,reasons,paper},i)=>({n:i+1,input:raw.slice(0,95),status:labels[status],evidence:reasons.join("，").slice(0,95),title:paper?.title.slice(0,75),abstract:mode==="find"?paper?.abstract?.slice(0,400):undefined}))}
    const review=async(m:Model,role:string,d:unknown):Promise<Review>=>{
      try{return {model:modelName(m),text:await callModel(m,role,d,signal)}}
      catch(e){return {model:modelName(m),text:err(e),error:true}}
    }
    update({done,total:tasks.length,label:"正在分析检索证据",detail:models.map(m=>providers[m.id][0]).join(" · ")})
    const opinions=await Promise.all(models.map(m=>review(m,mode==="verify"?"review":"find",data)))
    report.reviews.push(...opinions)
    const ok=opinions.filter(v=>!v.error)
    if(config.mix&&ok.length>1&&!signal.aborted){
      update({done,total:tasks.length,label:"正在汇总模型意见",detail:"整理共识与分歧"})
      const lead=models[opinions.findIndex(o=>!o.error)]
      const merged=await review(lead,"merge",{...data,opinions:ok.map(o=>({...o,text:o.text.slice(0,1000)}))})
      report.reviews.unshift({...merged,model:"综合意见 · "+providers[lead.id][0]})
    }
  }
  if(signal.aborted)report.stopped=signal.reason==="timeout"?"已达到 10 分钟上限，仅显示已取得的证据。":"已停止，仅显示已取得的证据。"
  return report
}

