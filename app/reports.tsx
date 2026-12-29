"use client"
import {useState} from "react"
import {Check,ChevronRight,Copy,Download,ExternalLink,FileText,Maximize2,Minimize2,RotateCcw,X} from "lucide-react"
import {catalog,modeLabel,type Source} from "../lib/config"
import {labels,citation,summary,urlOf,scholarLink,type Report,type Entry} from "../lib/research"
import {markdown} from "../lib/export"
const filename=(r:Report)=>r.mode==="verify"?"查证报告.md":"推荐文献.md"
function download(r:Report){
  const blob=new Blob([markdown(r)],{type:"text/markdown;charset=utf-8"})
  const a=document.createElement("a")
  a.href=URL.createObjectURL(blob)
  a.download="引文猫-"+new Date(r.time).toISOString().slice(0,10)+"-"+filename(r)
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
function Outcome({e}:{e:Entry}){
  return <span className={"status "+e.status}>{e.status==="suggestion"?e.score+" 分":labels[e.status]}</span>
}
function Sources({report:r}:{report:Report}){
  const stats=Object.entries(r.sources)
  const failed=stats.filter(([,s])=>s.failed||s.skipped).length
  const hit=stats.reduce((n,[,s])=>n+(s.cached||0),0)
  const retried=stats.reduce((n,[,s])=>n+(s.retries||0),0)
  return <details className="log"><summary>数据库检索记录 · {stats.length} 个来源{hit>0&&" · 缓存 "+hit+" 次"}{retried>0&&" · 重试 "+retried+" 次"}{failed>0&&<span className="caution"> · {failed} 个有请求失败</span>}</summary>
   {stats.map(([id,s])=><div key={id}><span>{catalog[id as Source][0]}</span>
      <small>联网成功 {s.ok} 次 · 共 {s.found} 条</small>
      {!!s.cached&&<small>缓存 {s.cached} 次 · 最早检索于 {new Date(s.oldest!).toLocaleString("zh-CN")}</small>}
      {!!s.retries&&<small>自动重试 {s.retries} 次</small>}
      {!!(s.failed||s.skipped)&&<small className="caution">{s.failed} 次失败{s.skipped?" · 暂停 "+s.skipped+" 次":""} · {s.message}</small>}</div>)}
  </details>
}
function Intro({report:r}:{report:Report}){
  const count=r.results.length, unsure=r.results.filter(x=>x.status!=="match").length
  return <>{r.stopped&&<p className="warning">{r.stopped}</p>}<p>{summary(r)}</p>
    {r.mode==="verify"&&count>0&&<><span className={"status "+(unsure?"uncertain":"match")}>需复核占比 {Math.round(100*unsure/count)}%</span>
    <p className="muted">按已处理的条目统计。未检索到不能证明文献虚构，书目信息一致也不代表原文支持你的论点。</p></>}
    {r.queries.length>0&&<div className="terms">{r.queries.map(q=><a href={scholarLink(q)} key={q} target="_blank" rel="noreferrer">{q}<ExternalLink/></a>)}</div>}
  </>
}
export function Answer({report:r,open,retry}:{report:Report,open:()=>void,retry:()=>void}){
  return <div className="answer">
    <div className="bubble">{r.file||r.input.slice(0,350)+(r.input.length>350?"…":"")}</div>
    <div className="answerlabel"><img src="/favicon.svg" alt=""/>{modeLabel(r.mode)}{r.stopped?"已中止":"结果"}</div>
    <Intro report={r}/><Sources report={r}/>
    {r.results.slice(0,4).map((e,i)=><button key={i} className="shortResult" onClick={open}><Outcome e={e}/><span>{e.status==="suggestion"?e.paper?.title:e.raw}</span></button>)}
    <button className="reportCard" onClick={open}><span className="mdicon">MD</span><span><b>{filename(r)}</b><small>{r.results.length} 条记录 · 查看完整报告</small></span><ChevronRight/></button>
    <div className="reportActions"><button className="linebtn" onClick={()=>download(r)}><Download/>导出 Markdown</button><button className="linebtn" onClick={retry}><RotateCcw/>重新编辑</button></div>
  </div>
}
function Evidence({e,n}:{e:Entry,n:number}){
  const p=e.paper
  const [copied,set]=useState("")
  return <section id={"item-"+n} className="evidence"><div className="eHead"><b>文献 {n}</b><Outcome e={e}/></div>
    {e.status!=="suggestion"&&<blockquote>{e.raw}</blockquote>}
    {p&&<><h4><a href={urlOf(p)} target="_blank" rel="noreferrer">{p.title}<ExternalLink/></a></h4>
      <p className="meta">{p.authors.join("，")}<br/>{[p.venue,p.year,p.volume,p.pages].filter(Boolean).join(" · ")}</p>
      <p className="meta"><a target="_blank" rel="noreferrer" href={/^https?:\/\//i.test(p.url)?p.url:urlOf(p)}>{p.source}<ExternalLink/></a>{e.also.length?" · "+e.also.join("、"):""}</p>
      {p.doi&&<a className="doi" href={urlOf(p)} target="_blank" rel="noreferrer">DOI {p.doi}</a>}
      {p.abstract&&<details><summary>数据库摘要</summary><p>{p.abstract}</p></details>}
    </>}
    <ul className="eNotes">{e.reasons.map((reason,i)=><li key={i}>{reason}</li>)}</ul>
    {!!e.errors.length&&<small className="caution">{e.errors.join("、")} 未能完成检索</small>}
    <div className="evlinks"><a href={scholarLink(e.query)} target="_blank" rel="noreferrer">Google Scholar 复查<ExternalLink/></a>
      <a target="_blank" rel="noreferrer" href={"https://dblp.org/search?q="+encodeURIComponent(e.query)}>DBLP 复查<ExternalLink/></a>
      {p&&<button onClick={async()=>{try{await navigator.clipboard.writeText(citation(p));set("已复制")}catch{set("请手动复制")}setTimeout(()=>set(""),2200)}}>{copied?<Check/>:<Copy/>}{copied||"复制引文"}</button>}</div>
  </section>
}
export function Drawer({report:r,close,wide,zoom}:{report:Report,close:()=>void,wide:boolean,zoom:()=>void}){
  const find=r.mode==="find"
  return <aside className={"drawer"+(wide?" full":"")} aria-label="报告详情">
    <header><FileText/><b>{filename(r)}</b><button onClick={()=>download(r)} className="linebtn"><Download/>导出 MD</button><button className="icon zoom" onClick={zoom} title={wide?"缩小报告":"放大报告"}>{wide?<Minimize2/>:<Maximize2/>}</button><button className="icon" onClick={close} aria-label="关闭报告"><X/></button></header>
    <div className="paperBounds"><article>
      <h2>引文猫 · {find?"推荐文献":"详细查证报告"}</h2>
      <p className="muted">{new Date(r.time).toLocaleString("zh-CN")}</p>
      <h3>{find?"检索概要":"参考文献与来源真实性"}</h3><Intro report={r}/>
      {!!r.results.length&&<><h3>{find?"推荐文献":"查证概要"}</h3>
        <table><thead><tr><th>序号</th><th>{find?"文献题名":"核对条目"}</th><th>{find?"相关度":"结论"}</th><th>主要来源</th></tr></thead>
        <tbody>{r.results.map((e,i)=><tr key={i}><td>{i+1}</td><td><button onClick={()=>document.getElementById("item-"+(i+1))?.scrollIntoView({behavior:"smooth",block:"start"})}>{e.query}</button></td><td><Outcome e={e}/></td><td>{e.paper?.source||"—"}</td></tr>)}</tbody></table></>}
      <Sources report={r}/>
      {!!r.reviews.length&&<><h3>模型分析</h3><small>意见仅供参考，请以原始文献为准。</small>{r.reviews.map((v,i)=><div key={i} className="opinion"><b>{v.model}</b><p className={v.error?"danger":""}>{v.text}</p></div>)}</>}
      {!!r.results.length&&<h3>逐条依据</h3>}
      {r.results.map((e,i)=><Evidence key={i} e={e} n={i+1}/>)}
    </article></div>
  </aside>
}
