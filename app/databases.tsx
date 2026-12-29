"use client"
import {useEffect,useRef,useState,useSyncExternalStore} from "react"
import {Activity,ArrowUpRight,KeyRound,Settings2,Trash2} from "lucide-react"
import {catalog,defaults,sourceIds,sourceKeys,type Config,type Source} from "../lib/config"
import {invalidate,newSearch,probes,snapshot,subscribe,type State} from "../lib/network"
import {clearCache,maxEntries} from "../lib/cache"

const tabs=[["数据源与状态",Activity],["API 密钥",KeyRound],["检索与缓存",Settings2]] as const
const links={
  pubmed:["PubMed（NCBI）","https://account.ncbi.nlm.nih.gov/settings/"],
  semantic:["Semantic Scholar","https://www.semanticscholar.org/product/api"],
  openalex:["OpenAlex","https://openalex.org/settings/api"],
  publications:["OpenAIRE 访问令牌",""],
  scholar:["Google Scholar（SerpApi）",""]
}
function Badge({state:s}:{state?:State}){
  if(!s)return <small>未测试</small>
  return <div className="dbState">
    <b className={s.kind}>{s.label}</b>
    <small>{s.detail}</small>
    {s.kind!=="busy"&&<small>{new Date(s.at).toLocaleTimeString("zh-CN",{hour12:false})} · {((s.ms||0)/1000).toFixed(1)} 秒</small>}
  </div>
}
export function Databases({draft,change}:{draft:Config,change:(c:Config)=>void}){
  const [tab,open]=useState(0)
  const [running,start]=useState(false)
  const [note,tell]=useState("")
  const [cacheNote,report]=useState("")
  const controller=useRef<AbortController|null>(null)
  const state=useSyncExternalStore(subscribe,snapshot,snapshot)
  useEffect(()=>()=>controller.current?.abort(),[])
  const enabled=draft.enabled
  const batch=enabled.filter(id=>id!=="scholar")
  function toggle(id:Source){
    tell("")
    change({...draft,enabled:enabled.includes(id)?enabled.filter(s=>s!==id):[...enabled,id]})
  }
  async function test(ids:Source[]){
    if(controller.current||!ids.length)return
    const ctrl=new AbortController()
    controller.current=ctrl
    start(true)
    let n=0,hit=0,empty=0
    const search=newSearch(draft,ctrl.signal,{},true)
    const progress=()=>tell("已测试 "+n+" / "+ids.length+" 个来源")
    progress()
    await Promise.all(ids.map(async id=>{
      try{
        const papers=await search(id,probes[id])
        if(papers.length)hit++;else empty++
      }catch{/* Each service reports its own error. */}
      if(!ctrl.signal.aborted){n++;progress()}
    }))
    tell((ctrl.signal.aborted?"已停止":"测试完成")+" · "+hit+" 个返回记录，"+empty+" 个已连接但无记录，"+(n-hit-empty)+" 个受限或失败")
    start(false)
    controller.current=null
  }
  function keyRow(id:keyof typeof links){
    const [title,url]=links[id]
    const key=sourceKeys[id]!
    const value=draft.keys[key]||""
    const isOff=!enabled.includes(id)&&!(id==="publications"&&enabled.includes("datasets"))
    return <div className="keyItem" key={id}>
      <div className="keyTitle"><b>{title}</b>{url&&<a href={url} target="_blank" rel="noreferrer">免费申请<ArrowUpRight/></a>}</div>
      {id==="pubmed"&&<details><summary>如何获取 NCBI 密钥？</summary>
        <ol><li>登录 My NCBI，进入 Account Settings。</li><li>在页面底部的 API Key Management 点击 Create API Key。已有密钥可直接复制。</li><li>粘贴到下方，点击“测试连接”，再点击“应用设置”。</li></ol></details>}
      {id==="semantic"&&<details><summary>如何申请 Semantic Scholar 密钥？</summary>
        <ol><li>在官网点击 Request an API Key，按实际情况填写邮箱、身份和用途。</li><li>说明用于个人论文查证和关键词检索，使用 paper/search 和 paper/&#123;paper_id&#125; 接口，每秒不超过 1 次。</li><li>申请通过后从邮件复制密钥，粘贴到下方，测试后点击“应用设置”。</li></ol></details>}
      {id==="scholar"&&<small>第三方服务，单独测试或自动查询均可能产生费用。报告提供免费手动复查链接。</small>}
      {id==="publications"&&<small>论文与数据集共用此令牌。测试使用论文接口。</small>}
      <div className="keyAction">
        <input aria-label={title+" API 密钥"} type="password" autoComplete="off" autoCapitalize="none" disabled={running} placeholder={id==="scholar"?"自动检索需填写 SerpApi 密钥":"选填，粘贴密钥即可"} value={value}
          onChange={e=>{
            invalidate(id)
            if(id==="publications")invalidate("datasets")
            tell("")
            change({...draft,keys:{...draft.keys,[key]:e.target.value.trim()}})
          }}/>
        <button className="linebtn" aria-label={"测试连接 "+title} disabled={running||!value} onClick={()=>test([id])}>{id==="scholar"?"消耗额度测试":"测试连接"}</button>
      </div>
      {value&&state[id]?.keyed&&<Badge state={state[id]}/>}
      {isOff&&value&&<button className="dbLink" onClick={()=>toggle(id)}>该来源未勾选，点击启用</button>}
    </div>
  }
  return <>
    <div className="dbTabs">{tabs.map(([title,Icon],i)=><button key={i} aria-pressed={tab===i} onClick={()=>open(i)}><Icon/>{title}</button>)}</div>
    {tab===0&&<div className="dbActions">
      <b>已选 {enabled.length} / {sourceIds.length}</b>
      <button className="dbLink" disabled={running} onClick={()=>{change({...draft,enabled:defaults().enabled});tell("")}}>恢复推荐</button>
      <button className="linebtn" disabled={running||!batch.length} onClick={()=>test(batch)}><Activity/>测试已选</button>
    </div>}
    {note&&tab!==2&&<div className="dbProgress" role="status">{note}{running&&<button className="dbLink" onClick={()=>controller.current?.abort()}>停止测试</button>}</div>}
    <div className="dialogBody dbBody" key={tab}>
      {tab===0?<><p>按主题和编号自动选库。这里显示最近一次联网结果。测试使用公开样本，跳过本地缓存和付费的 SerpApi。</p>
        {sourceIds.map(id=><div className="dbLine" key={id}>
          <label><input type="checkbox" checked={enabled.includes(id)} disabled={running} onChange={()=>toggle(id)}/>
          <span><b>{catalog[id][0]}</b><small>{catalog[id][1]}</small></span></label>
          <Badge state={state[id]}/>
          {id==="scholar"?<button className="linebtn" onClick={()=>open(1)}>密钥</button>:
            <button className="linebtn" aria-label={"测试 "+catalog[id][0]} disabled={running} onClick={()=>test([id])}>测试</button>}
        </div>)}</>:tab===1?<><p className="note">密钥只在当前页面使用，刷新或关闭后需重新填写。请妥善保管，不要发给他人。测试使用公开样本。</p>
          {keyRow("pubmed")}{keyRow("semantic")}
          <details className="extraKeys"><summary>其他服务的密钥与令牌</summary>{keyRow("openalex")}{keyRow("publications")}{keyRow("scholar")}</details>
      </>:<>
        <label className="setting"><span><b>扩大检索</b><small>默认优先查综合库和相关学科库。开启后会查询所有支持该输入的已选来源，耗时和请求量会增加。</small></span><input type="checkbox" checked={draft.all} onChange={()=>change({...draft,all:!draft.all})}/></label>
        <label className="setting"><span><b>本地检索缓存</b><small>仅复用有记录的检索结果。按 DOI 等编号查证可复用 7 天，按关键词查找可复用 24 小时。需要最新记录时可关闭。</small></span><input type="checkbox" checked={draft.cache} onChange={()=>change({...draft,cache:!draft.cache})}/></label>
        <p>此浏览器最多保留 {maxEntries} 份缓存，仅包含公开书目、检索标记和时间。清除缓存会立即生效，会话与报告仍保留。</p>
        <button className="linebtn" onClick={async()=>{try{await clearCache();report("已清空本地检索缓存")}catch{report("浏览器存储不可用，请检查隐私设置")}}}><Trash2/>清空检索缓存</button>
        <p role="status" className="muted">{cacheNote}</p>
      </>}
    </div>
  </>
}
