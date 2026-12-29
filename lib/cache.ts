import type {Paper,Query} from "./sources"
import type {Source} from "./config"

const day=86400000
const store="results"
export const maxEntries=400
export function maxAge(q:Query){return q.doi||q.arxiv||q.pmid||q.pdb ? 7*day : day}
export function queryId(id:Source,q:Query){
  return JSON.stringify([id,q.doi?.toLowerCase(),q.pmid,q.pdb,q.arxiv,
    q.doi && ["crossref","datacite","openalex","doaj","semantic","pubmed","europepmc","publications","datasets","pdbe","osti","inspire","scholar","medrxiv","biorxiv"].includes(id)?"":q.q.trim().replace(/\s+/g," ")])
}
export async function cacheId(id:Source,q:Query){
  const data=new TextEncoder().encode(queryId(id,q))
  const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",data))
  return Array.from(hash,b=>b.toString(16).padStart(2,"0")).join("")
}
type Saved={id:string,time:number,until:number,papers:Paper[]}
async function access<T>(write:boolean,run:(s:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open("citeleaf-public-index-v1",1)
    req.onupgradeneeded=()=>{
      const s=req.result.createObjectStore(store,{keyPath:"id"})
      s.createIndex("time","time")
    }
    req.onerror=()=>reject(req.error)
    req.onblocked=()=>reject(new Error("缓存正在使用中"))
    req.onsuccess=()=>{
      const db=req.result
      const tx=db.transaction(store,write?"readwrite":"readonly")
      const result=run(tx.objectStore(store))
      tx.oncomplete=()=>{db.close();resolve(result.result)}
      tx.onabort=()=>{db.close();reject(tx.error)}
    }
  })
}
export function clearCache(){return access(true,s=>s.clear())}
export async function cached(id:string):Promise<Saved|undefined>{
  const item:Saved=await access(false,s=>s.get(id))
  if(item && item.until>Date.now() && item.time<=Date.now() && item.papers?.length)return item
}
export async function saveCache(id:string,q:Query,papers:Paper[]){
  if(!papers.length)return
  const time=Date.now()
  await access(true,s=>{
    const result=s.put({id,time,until:time+maxAge(q),papers})
    const count=s.count()
    count.onsuccess=()=>{
      let excess=count.result-maxEntries
      if(excess<=0)return
      const cursor=s.index("time").openKeyCursor()
      cursor.onsuccess=()=>{
        if(!cursor.result||excess--<=0)return
        s.delete(cursor.result.primaryKey)
        cursor.result.continue()
      }
    }
    return result
  })
}

