"use client"
import {useRef,useEffect,useState,useMemo} from "react"
import {Plus,PanelLeft,FolderClosed,Search,FileText,Trash2,BookOpen,ChevronDown,
  Settings as Gear,Database,Link2,Files,MessageSquare,ShieldCheck,Paperclip,FileSearch,ScanSearch,
  Square, X, LoaderCircle,FolderOpen,Network,ChevronRight,Layers,CircleHelp} from "lucide-react"
import {sourceIds,defaults,modeLabel,sampleRefs,sampleFind,sampleDoi,type Mode} from "../lib/config"
import {extract,supported} from "../lib/document"
import {historyDB} from "../lib/history"
import {parseReferences} from "../lib/matching"
import {keywords} from "../lib/keywords"
import {research,type Report,type Progress} from "../lib/research"
import {Modal,Settings,type Panel} from "./settings"
import {Drawer,Answer} from "./reports"

const samples=[
  {title:"批量查证",subtitle:"核对多条参考文献",text:sampleRefs,icon:Files,mode:"verify"},
  {title:"DOI 查证",subtitle:"确认文献与 DOI 一致",text:sampleDoi,icon:Link2,mode:"verify"},
  {title:"段落找文献",subtitle:"为论文段落匹配引文",text:sampleFind,icon:BookOpen,mode:"find"}
] as const
const startProgress={label:"正在解析内容",done:0,total:1,detail:""}
export default function Home(){
  const [mode,setMode]=useState<Mode>("verify")
  const [content,setText]=useState("")
  const [file,setFile]=useState("")
  const [busy,setBusy]=useState(false)
  const [drag,setDrag]=useState(false)
  const [config,save]=useState(defaults)
  function saveSettings(c:ReturnType<typeof defaults>){
    save(c)
    try{
      const enabled=c.enabled.filter(id=>id!=="scholar")
      localStorage.setItem("sourcePrefs",JSON.stringify({enabled,all:c.all,cache:c.cache}))
    }catch{}
  }
  const [compact,collapse]=useState(false)
  const [mobile,setMobile]=useState(false)
  const [panel,show]=useState<Panel|null>(null)
  const [records,rememberRecords]=useState<Report[]>([])
  const [remember,setRemember]=useState(true)
  const [filter,filterBy]=useState("")
  const [searching,search]=useState(false)
  const [selected,choose]=useState<Report|null>(null)
  const [drawer,expand]=useState(false)
  const [wide,zoom]=useState(false)
  const [remove,removeRecord]=useState<Report|null>(null)
  const [progress,update]=useState<Progress|null>(null)
  const [error,fail]=useState("")
  const area=useRef<HTMLTextAreaElement>(null)
  const upload=useRef<HTMLInputElement>(null)
  const ctrl=useRef<AbortController|null>(null)
  const isVerify=mode==="verify"
  const active=config.models.filter(m=>m.enabled).length
  const lock=!!progress||busy
  const history=records.filter(r=>r.title.toLowerCase().includes(filter.toLowerCase()))
  const hide=()=>show(null)
  const details=useMemo(()=>{
    if(!content.trim()||(!file&&content.length>15000&&panel!=="review"))return []
    return isVerify?parseReferences(content).map(r=>r.raw):keywords(content)
  },[isVerify,content,file,panel])
  useEffect(()=>{
    try{
      const pref=JSON.parse(localStorage.getItem("sourcePrefs")||"null")
      if(pref&&Array.isArray(pref.enabled)){
        const enabled=sourceIds.filter(id=>id!=="scholar"&&pref.enabled.includes(id))
        save(c=>({...c,enabled:enabled.length?enabled:c.enabled,all:pref.all===true,cache:pref.cache!==false}))
      }
    }catch{}
    historyDB("all").then(rememberRecords).catch(()=>fail("本地存储不可用，完成后请及时导出报告。"))
    try{setRemember(localStorage.getItem("remember")!=="off")}catch{}
  },[])
  function reset(){
    if(lock)return
    setMobile(false);choose(null);expand(false);zoom(false);fail("");setFile("");setText("");filterBy("");search(false);hide()
    requestAnimationFrame(()=>area.current?.focus())
  }
  useEffect(()=>{
    const handler=(e:KeyboardEvent)=>{
      if(e.key==="Escape"&&!panel){if(mobile)setMobile(false);else expand(false)}
      if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==="o"&&!panel){e.preventDefault();reset()}
    }
    document.addEventListener("keydown",handler)
    return()=>document.removeEventListener("keydown",handler)
  })
  const changeMode=(value:Mode)=>{if(!lock){setMode(value);fail("");area.current?.focus()}}
  const pick=(r:Report)=>{
    if(lock)return
    choose(r);setMode(r.mode);setText("");setFile("");fail("");expand(true);zoom(false);setMobile(false);hide()
  }
  const addFile=async(f?:File)=>{
    if(lock||!f)return
    setBusy(true);fail("")
    try{
      const next=await extract(f)
      setText(next);setFile(f.name)
      if(/\.bib(tex)?$/i.test(f.name))setMode("verify")
    }catch(e){
      fail(e instanceof Error&&/[\u4e00-\u9fff]/.test(e.message)?e.message:"无法读取文件，请检查文件是否损坏或加密。")
    }finally{setBusy(false)}
  }
  async function run(){
    if(lock)return
    if(!content.trim()){fail("请先输入"+(isVerify?"参考文献或 DOI。":"论文段落或检索主题。"));area.current?.focus();return}
    const controller=new AbortController()
    ctrl.current=controller
    const timer=setTimeout(()=>controller.abort("timeout"),600000)
    const input=content.trim()
    update(startProgress);fail("");expand(false);zoom(false);choose(null)
    try{
      const report=await research(mode,input,file,config,controller.signal,update)
      if(report.stopped&&!report.results.length){fail(report.stopped.startsWith("已停止")?"已停止检索，输入内容已保留。":"达到时间上限，未获得结果。");return}
      choose(report);expand(true);setText("");setFile("")
      if(remember){
        try{rememberRecords(await historyDB("add",report))}catch{fail("本地保存失败，请导出报告。")}
      }
    }catch(e){fail(e instanceof Error?e.message:"检索失败，请重试。")}
    finally{clearTimeout(timer);update(null);ctrl.current=null}
  }
  const smaller=!!selected||!!progress
  const openPanel=(p:Panel)=>{show(p);setMobile(false)}
  const removeItems=async()=>{
    try{
      rememberRecords(await historyDB(panel==="clear"?"clear":"delete",remove?.id))
      if((panel==="clear"||selected?.id===remove?.id)&&selected)reset()
    }catch{fail("删除失败，请检查浏览器存储权限。")}
    hide();removeRecord(null)
  }
  const composer=<div className={"composer"+(drag?" dragging":"")+(smaller?" tight":"")} onDragOver={e=>{e.preventDefault();if(!lock)setDrag(true)}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDrag(false)}} onDrop={e=>{e.preventDefault();setDrag(false);void addFile(e.dataTransfer.files[0])}}>
    <div className="tabs">
      <button disabled={lock} aria-pressed={isVerify} className={isVerify?"active":""} onClick={()=>changeMode("verify")}><ShieldCheck/>文献查证</button>
      <button disabled={lock} aria-pressed={!isVerify} className={!isVerify?"active":""} onClick={()=>changeMode("find")}><ScanSearch/>反向找文献</button>
      {content&&!lock&&<button className="clearText" onClick={()=>{setFile("");setText("");fail("");area.current?.focus()}}>清空</button>}
    </div>
    {file&&<div className="fileBar"><FileText/><span>{file}</span><button className="icon" aria-label="移除文件" disabled={lock} onClick={()=>{setFile("");setText("")}}><X/></button></div>}
    <textarea ref={area} spellCheck={false} maxLength={600000} readOnly={lock} aria-label={isVerify?"参考文献或 DOI":"论文段落或关键词"} value={content} onChange={e=>{setText(e.target.value);if(!e.target.value)setFile("");fail("")}}
     placeholder={busy?"正在本地提取文字…":drag?"松开以导入文件":isVerify?"粘贴参考文献、论文标题或 DOI，或上传论文文件…":"粘贴需要引用的论文段落、摘要或关键词，查找相关文献…"}
     onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==="Enter"){e.preventDefault();void run()}}}/>
    {!!content.trim()&&!lock&&<div className="parseLine"><button onClick={()=>show("review")}>{!file&&content.length>15000?"查看解析结果":isVerify?"已识别 "+details.length+" 条参考文献":details.length+" 组检索词"}<ChevronRight/></button><span>{content.length.toLocaleString("en")} 字</span></div>}
    <div className="tools">
      <input hidden ref={upload} type="file" accept={supported} onChange={e=>{void addFile(e.target.files?.[0]);e.target.value=""}}/>
      <button className="fileBtn" onClick={()=>upload.current?.click()} disabled={lock} title="上传 PDF、DOCX、TXT、MD 或 BibTeX，最大 20 MB"><Paperclip/><span>上传文件</span></button>
      <span className="separator"/>
      <button className="mixBtn" onClick={()=>show("models")} disabled={lock}><Layers/>{active?active+" 个模型":"混合编排"}<ChevronDown/></button>
      {progress?<button className="primary" onClick={()=>ctrl.current?.abort("cancel")}><Square/>停止</button>:<button className="primary submit" onClick={run} disabled={busy} title="Ctrl + Enter">{busy?<LoaderCircle className="spin"/>:isVerify?<ShieldCheck/>:<Search/>}{isVerify?"开始查证":"开始检索"}</button>}
    </div>
  </div>
  return <main className={"layout"+(compact?" compact":"")+(mobile?" mobile":"")}>
    {mobile&&<button className="shade" aria-label="收起菜单" onClick={()=>setMobile(false)}/>}
    <aside className="sidebar">
      <div className="brand"><img src="/favicon.svg" alt=""/>引文猫<button className="icon" title="收起侧栏" aria-label="收起侧栏" onClick={()=>{collapse(true);setMobile(false)}}><PanelLeft/></button></div>
      <nav>
        <button className="new" disabled={lock} onClick={reset}><Plus/>新建会话<kbd>Ctrl ⇧ O</kbd></button>
        <button disabled={lock} onClick={()=>openPanel("library")}><FolderClosed/>报告库</button>
        <button onClick={()=>openPanel("models")}><Network/>混合编排</button>
      </nav>
      <div className="historyTop"><span>最近会话</span><button className="icon" title="搜索会话" onClick={()=>{search(!searching);filterBy("")}}><Search/></button></div>
      {searching&&<input className="filter" autoFocus value={filter} placeholder="搜索会话标题" onChange={e=>filterBy(e.target.value)}/>}
      <div className="history">
        {!history.length&&<p>{filter?"未找到相关会话":remember?"暂无会话记录":"已暂停保存会话"}</p>}
        {history.map(r=><div key={r.id} className={selected?.id===r.id?"current":""}>
          <button title={r.title} disabled={lock} onClick={()=>pick(r)}>{r.mode==="verify"?<MessageSquare/>:<FileSearch/>}<span>{r.title}</span></button>
          <button aria-label="删除会话" disabled={lock} className="icon del" onClick={()=>{removeRecord(r);openPanel("remove")}}><Trash2/></button>
        </div>)}
      </div>
      <div className="sidebarBottom">
        <button onClick={()=>openPanel("prefs")}><Gear/>偏好设置</button>
        <button onClick={()=>openPanel("guide")}><CircleHelp/>使用指南</button>
      </div>
    </aside>
    <section className={"mainview"+(smaller?" chatting":"")}>
      <header className="topbar">
        <button className="icon opener" title="展开侧栏" onClick={()=>{collapse(false);if(window.innerWidth<=800)setMobile(true)}}><PanelLeft/></button>
        <b className="mobileBrand"><img src="/favicon.svg" alt=""/>引文猫</b>
        {selected&&<span className="taskTitle">{selected.title}</span>}
        <button className="dbButton" onClick={()=>show("sources")}><Database/>学术数据库<ChevronDown/></button>
      </header>
      {!smaller?<div className="home">
        <div className="workspace">
          <div className="hero">
            <img src="/reader.svg" alt="" draggable={false}/>
            <h1>今天想查什么<span>文献</span>？</h1>
          </div>
          {composer}
          {error&&<div role="alert" className="error">{error}</div>}
          <div className="sampleHead">试试这些示例</div>
          <div className="examples">{samples.map(({title,subtitle,text,mode:m,icon:Icon},i)=><button disabled={lock} key={i} onClick={()=>{setText(text);changeMode(m);setFile("")}}>
            <span className={"sIcon s"+i}><Icon/></span><span><b>{title}</b><small>{subtitle}</small></span>
          </button>)}</div>
        </div>
      </div>:<>
        <div className="stream" key={selected?.id||"running"}>
          {progress&&<div className="answer">
            <div className="bubble">{file||content.slice(0,260)+(content.length>260?"…":"")}</div>
            <section className="progress" aria-live="polite"><h3><LoaderCircle className="spin"/>{progress.label}</h3>
              <p>{progress.detail}</p><progress value={progress.done} max={progress.total}/>
              <small>已处理 {progress.done} / {progress.total} · 请保持页面打开，最长 10 分钟</small>
            </section>
          </div>}
          {selected&&<Answer report={selected} open={()=>expand(true)} retry={()=>{const r=selected;reset();setText(r.input);setFile(r.file||"");setMode(r.mode)}}/>}
        </div>
        <div className="bottomInput">{error&&<div role="alert" className="error">{error}</div>}{composer}</div>
      </>}
      <footer className="disclaimer">查证结果仅供参考，请以原始文献与权威数据库记录为准 · <a href="/privacy.html">隐私与数据说明</a></footer>
    </section>
    {selected&&drawer&&<Drawer key={selected.id} report={selected} close={()=>{expand(false);zoom(false)}} wide={wide} zoom={()=>zoom(!wide)}/>}
    {panel==="library"?<Modal title="报告库" close={hide}><div className="dialogBody library">
      {!records.length?<div className="empty"><FolderOpen/><b>暂无报告</b><p>{remember?"完成查证或检索后，报告会保存在此浏览器。":"启用本地会话保存后，新报告将显示在这里。"}</p></div>:records.map(r=><button key={r.id} onClick={()=>pick(r)}><FileText/><span><b>{r.title}</b><small>{modeLabel(r.mode)} · {r.results.length} 条 · {new Date(r.time).toLocaleString("zh-CN")}</small></span><ChevronRight/></button>)}
    </div></Modal>:panel==="review"?<Modal title={isVerify?"已识别的参考文献":"本地提取的检索词"} close={hide}><div className="dialogBody reviewList">
      <p>共 {details.length} {isVerify?"条。若分条有误，请返回输入区修改编号或换行。":"组。可在输入区修改关键词并重新提取。"}</p>
      {details.map((d,i)=><div key={i}>{i+1}. {d}</div>)}
    </div><footer><button className="primary" onClick={hide}>返回编辑</button></footer></Modal>:panel==="remove"||panel==="clear"?<Modal title={panel==="clear"?"清空所有本地记录？":"删除此会话？"} close={hide}><div className="dialogBody"><p>会话和对应报告将从此浏览器永久删除。</p></div><footer><button className="linebtn" onClick={hide}>取消</button><button className="primary destructive" onClick={removeItems}>确认删除</button></footer></Modal>:panel&&<Settings panel={panel} config={config} save={saveSettings} close={hide} remember={remember} toggle={()=>{setRemember(!remember);try{localStorage.setItem("remember",remember?"off":"on")}catch{}}} clear={()=>show("clear")}/>}
  </main>
}

