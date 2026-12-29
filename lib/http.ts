export function send(body:unknown,status=200){
  return Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}})
}
export async function readBody(req:Request,limit:number){
  if(req.headers.get("sec-fetch-site")==="cross-site" || !req.headers.get("content-type")?.startsWith("application/json") ||
    Number(req.headers.get("content-length"))>limit || !req.body) return null
  try{
    const reader=req.body.getReader(), decoder=new TextDecoder()
    let raw="", bytes=0
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      bytes+=value.length
      if(bytes>limit){void reader.cancel();return null}
      raw+=decoder.decode(value,{stream:true})
    }
    return JSON.parse(raw+decoder.decode())
  }catch{return null}
}
