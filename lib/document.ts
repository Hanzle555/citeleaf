import { unzipSync } from "fflate"
export const supported=".pdf,.docx,.txt,.md,.bib,.bibtex"
export async function extract(file:File){
  if(file.size>20*1024*1024)throw new Error("文件超过 20 MB，请截取相关页面或粘贴文字。")
  const ext=file.name.slice(file.name.lastIndexOf(".")).toLowerCase()
  if(!supported.split(",").includes(ext))throw new Error("请上传 PDF、DOCX、TXT、MD 或 BibTeX 文件。")
  const bytes=new Uint8Array(await file.arrayBuffer())
  let text=""
  if(ext===".pdf"){
    const pdf=await import("pdfjs-dist")
    pdf.GlobalWorkerOptions.workerSrc="/pdfjs/reader-worker.js"
    const task=pdf.getDocument({data:bytes,useSystemFonts:true,cMapUrl:"/pdfjs/cmaps/",cMapPacked:true})
    try{
      const doc=await task.promise
      if(doc.numPages>350)throw new Error("PDF 超过 350 页，请截取相关页面。")
      for(let i=1;i<=doc.numPages;i++){
        const page=await doc.getPage(i)
        let y:number|undefined, right=0
        for(const t of (await page.getTextContent()).items){
          if(!("str" in t))continue
          const yy=t.transform[5]
          if(y!==undefined&&Math.abs(y-yy)>Math.max(t.height*.6,3))text+="\n"
          else if(y!==undefined && t.transform[4]-right>1.4)text+=" "
          text+=t.str+(t.hasEOL?"\n":"")
          y=t.hasEOL?undefined:yy
          right=t.transform[4]+t.width
        }
        text+="\n";page.cleanup()
      }
    }finally{await task.destroy()}
  } else if(ext===".docx"){
    const xml=unzipSync(bytes,{filter:f=>f.name==="word/document.xml"&&f.originalSize<30_000_000})["word/document.xml"]
    if(!xml)throw new Error("无法读取文档正文，请确认 DOCX 文件有效且未加密。")
    const doc=new DOMParser().parseFromString(new TextDecoder().decode(xml),"application/xml")
    text=Array.from(doc.getElementsByTagNameNS("*","p"),p=>Array.from(p.getElementsByTagNameNS("*","t"),t=>t.textContent).join("")).join("\n")
  } else {
    text=new TextDecoder().decode(bytes)
    if(text.includes("\uFFFD"))text=new TextDecoder("gb18030").decode(bytes)
  }
  text=text.replaceAll("\u0000","").trim()
  if(!text)throw new Error("未提取到文字。扫描件请先进行 OCR 识别，或粘贴文字。")
  if(text.length>600000)throw new Error("文字超过 60 万字，请截取参考文献或相关段落。")
  return text
}

