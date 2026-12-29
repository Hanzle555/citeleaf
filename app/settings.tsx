"use client"
import {useEffect,useRef,useState,type ReactNode} from "react"
import {X,Check,ShieldCheck,BookOpenText,Database,KeyRound,Workflow,Trash2} from "lucide-react"
import {Databases} from "./databases"
import {providers,type Config} from "../lib/config"
export type Panel="sources"|"models"|"guide"|"prefs"|"library"|"remove"|"clear"|"review"
export function Modal({title,children,close,wide=false}:{title:string,children:ReactNode,close:()=>void,wide?:boolean}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const el=ref.current!;el.showModal();return()=>el.close()},[])
  return <dialog ref={ref} className={wide?"wide":""} aria-label={title} onCancel={close} onClick={e=>{if(e.target===ref.current)close()}}>
    <section><header><h2>{title}</h2><button className="icon" onClick={close} aria-label="关闭"><X/></button></header>{children}</section>
  </dialog>
}
export function Settings({panel,config,save,close,remember,toggle,clear}:{panel:Panel,config:Config,save:(c:Config)=>void,close:()=>void,remember:boolean,toggle:()=>void,clear:()=>void}){
  const [draft,set]=useState(config)
  const [error,fail]=useState("")
  const models=draft.models
  const patch=(i:number,values:Partial<Config["models"][number]>)=>set({...draft,models:models.map((m,n)=>n===i?{...m,...values}:m)})
  function confirm(){
    if(!draft.enabled.length)return fail("至少选择一个学术数据库。")
    if(draft.enabled.includes("scholar")&&!draft.keys.SERPAPI_KEY?.trim())return fail("请在“API 密钥”里的“其他服务”填写 SerpApi 密钥。也可以取消勾选，在报告中手动复查。")
    if(models.some(m=>m.enabled&&(!m.key||!m.model.trim())))return fail("为已启用的模型填写 API 密钥与模型 ID，或取消勾选。")
    save(draft)
    close()
  }
  if(panel==="guide")return <Modal title="使用指南" close={close}><div className="dialogBody guide">
    <h3><ShieldCheck/> 核对已有引文</h3><p>在“文献查证”中粘贴参考文献，每条单独一行或用 [1]、[2] 编号。也可输入 DOI、arXiv 编号、PMID 或 PDB 编号。上传整篇论文时，建议保留独立的“参考文献”或 References 标题。</p>
    <p>支持 PDF 文字版、DOCX、TXT、MD 和 BibTeX，单个文件不超过 20 MB。请先对扫描件做文字识别。批量上限为 100 条，开始前可查看识别结果。</p>
    <h3><BookOpenText/> 为论文段落找文献</h3><p>切换到“反向找文献”，输入研究问题、摘要或正文。系统提取检索词，按题名与摘要匹配度排序。中文检索结果较少时，可补充英文术语，或启用模型扩展关键词。</p>
    <h3><Database/> 如何理解报告</h3><p>系统按标识符选择适用的数据库。匹配度反映可比字段的一致程度，不代表论文真实的概率。“信息一致”仅说明已对比字段相符。未检索到的引文可能尚未被收录，尤其是中文期刊和书籍。引用前请阅读原文。</p>
    <p>检索时请保持页面打开。单次任务最多运行 10 分钟，超时保留已有结果。仅将题名、标识符或检索词发给数据库。模型分析另需主动开启。</p>
    <p className="muted">部分解析与核对逻辑移植自 <a href="/MATCHING-LICENSE.md" target="_blank" rel="noreferrer">refaudit · MIT 许可</a>。</p>
  </div></Modal>
  if(panel==="prefs")return <Modal title="偏好设置" close={close}><div className="dialogBody">
    <label className="setting"><span><b>在此浏览器保留会话</b><small>本地保存输入文字和报告，原始文件与密钥不会写入历史。关闭后仅影响新会话。</small></span><input type="checkbox" checked={remember} onChange={toggle}/></label>
    <button className="linebtn danger" onClick={clear}><Trash2/>清空本地会话与报告</button></div></Modal>
  const isModels=panel==="models"
  return <Modal title={isModels?"混合编排":"学术数据库"} close={close} wide={!isModels}>
    {isModels?<div className="dialogBody"><p>默认仅核对数据库。启用后，所选模型并行分析同一批证据，意见单独列出，不会更改查证结论。</p>
    {models.map((m,i)=><div className="settingBlock" key={m.id}>
      <label className="checkrow"><input type="checkbox" checked={m.enabled} onChange={()=>patch(i,{enabled:!m.enabled})}/><b>{providers[m.id][0]}</b><span>{m.model}</span></label>
      {m.enabled&&<div className="keyrow"><input aria-label={m.id+" 模型 ID"} value={m.model} onChange={e=>patch(i,{model:e.target.value.trim()})} placeholder="模型 ID"/><input type="password" autoComplete="off" aria-label={m.id+" API 密钥"} value={m.key} onChange={e=>patch(i,{key:e.target.value.trim()})} placeholder="API 密钥"/></div>}
    </div>)}
    <label className="setting"><span><b><Workflow/> 汇总多模型意见</b><small>至少两个模型返回时，由首个成功的模型再梳理共识与分歧。</small></span><input type="checkbox" checked={draft.mix} onChange={()=>set({...draft,mix:!draft.mix})}/></label>
    <label className="setting"><span><b>扩展英文检索词</b><small>反向检索时将前 1,800 字发给首个已启用模型。</small></span><input type="checkbox" checked={draft.expand} onChange={()=>set({...draft,expand:!draft.expand})}/></label>
    <p className="note">启用后将向相应服务商发送检索词、引文片段、查证结果及候选元数据，可能产生 API 费用。请勿提交敏感内容。</p>
    <p className="muted"><KeyRound/> 密钥仅在当前页面内存中使用，刷新后清除。</p>
    </div>:<Databases draft={draft} change={c=>{fail("");set(c)}}/>}
    {error&&<p role="alert" className="dbError danger">{error}</p>}
    <footer><button onClick={close} className="linebtn">取消</button><button className="primary" onClick={confirm}><Check/>应用设置</button></footer>
  </Modal>
}

