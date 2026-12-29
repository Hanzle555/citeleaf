import type { Report } from "./research"
function database():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open("citations-cat",1)
    req.onupgradeneeded=()=>req.result.createObjectStore("reports",{keyPath:"id"})
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}
export async function historyDB(action:"all"|"add"|"delete"|"clear",data?:Report|string):Promise<Report[]>{
  const db=await database()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("reports",action==="all"?"readonly":"readwrite")
    const store=tx.objectStore("reports")
    if(action==="add")store.put(data as Report)
    if(action==="delete")store.delete(data as string)
    if(action==="clear")store.clear()
    const req=store.getAll()
    tx.oncomplete=()=>{db.close();resolve(req.result.sort((a,b)=>b.time-a.time))}
    tx.onabort=()=>{db.close();reject(tx.error)}
  })
}
