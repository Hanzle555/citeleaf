import {env} from "cloudflare:workers"
import {providers} from "../../../lib/config"
import {ask, roles} from "../../../lib/model"
import {readBody, send} from "../../../lib/http"
import {consume} from "../../../lib/quota"

export async function POST(req:Request){
  const body = await readBody(req,160000)
  if(!body || !Object.hasOwn(providers,body.id) || !Object.hasOwn(roles,body.role) ||
     typeof body.key!=="string" || !/^[!-~]{5,1024}$/.test(body.key) ||
     typeof body.data!=="string" || !body.data.length || body.data.length>45000 ||
     typeof body.model!=="string" || !/^[\w.-]{1,90}$/.test(body.model))return send({error:"请检查模型 ID、密钥和内容长度"},400)
  const quota=await consume(env.DB,"model",req)
  if(!quota.ok)return send({error:"今日模型调用次数已达上限，请明天再试"},429)
  try{
    const answer=await ask(body.id,body.key,body.model,body.role,body.data,AbortSignal.timeout(42000))
    return send({answer})
  }catch(e){
    const msg=e instanceof Error && /^(模型|密钥|超出)/.test(e.message)?e.message:"模型服务超时或暂时无法连接"
    return send({error:msg},502)
  }
}
