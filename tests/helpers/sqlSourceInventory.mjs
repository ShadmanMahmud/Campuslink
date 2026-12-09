import {readFile,readdir} from 'node:fs/promises'
import path from 'node:path'
export async function sourceInventory(){
 const functions=new Map(),allSql=[]
 for(const file of (await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')).sort()){
  const sql=await readFile(path.join('supabase/migrations',file),'utf8');allSql.push(sql)
  const pattern=/create\s+(?:or\s+replace\s+)?function\s+((?:public|campuslink_private)\.\w+)\s*\(([\s\S]*?)\)\s*returns\s+([\s\S]*?)\bas\s+(\$[a-z_]*\$)([\s\S]*?)\4\s*;/gi
  for(const match of sql.matchAll(pattern)){
   const parameters=[...match[2].matchAll(/\b(p_\w+)\s+(\w+)([^,]*)/g)].map(p=>({name:p[1],type:p[2],required:!/\bdefault\b/i.test(p[3])}))
   functions.set(match[1],{name:match[1],file:`supabase/migrations/${file}`,line:sql.slice(0,match.index).split('\n').length,signature:match[2].replace(/\s+/g,' ').trim(),returns:match[3].split(/\blanguage\b/i)[0].replace(/\s+/g,' ').trim(),parameters,body:match[5]})
  }
 }
 const wrappers=[]
 for(const file of ['eventProposalsApi.ts','eventArrangementsApi.ts','eventParticipationApi.ts','eventLifecycleApi.ts','moderationApi.ts','eventDashboardApi.ts','eventCancellationRequestsApi.ts','eventExecutionApi.ts']){
  const source=await readFile(`src/clubs/events/${file}`,'utf8')
  for(const declaration of source.matchAll(/export (?:const|function) (\w+)[\s\S]*?(?=export (?:const|type|function)|$)/g)){
   const rpc=declaration[0].match(/eventRpc\('([^']+)'/)
   if(rpc)wrappers.push({wrapper:declaration[1],rpc:rpc[1],file:`src/clubs/events/${file}`,line:source.slice(0,declaration.index).split('\n').length})
  }
 }
 const appCalls=new Map()
 async function walk(dir){for(const entry of await readdir(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory())await walk(file);else if(/\.(ts|tsx)$/.test(file)){const source=await readFile(file,'utf8');for(const match of source.matchAll(/(?:\brpc|\beventRpc)(?:<[^\n;]*?>)?\s*\(\s*['"](\w+)['"]/g)){const name=match[1];const refs=appCalls.get(name)??[];refs.push(`${file.replaceAll('\\','/')}:${source.slice(0,match.index).split('\n').length}`);appCalls.set(name,refs)}}}}
 await walk('src')
 return{functions,wrappers,appCalls,sql:allSql.join('\n')}
}

export function parenthesizedSql(source,start){
 let depth=0,quoted=false
 for(let i=start;i<source.length;i++){const c=source[i];if(c==="'"){if(quoted&&source[i+1]==="'"){i++;continue}quoted=!quoted;continue}if(quoted)continue;if(c==='(')depth++;if(c===')'&&--depth===0)return source.slice(start+1,i)}
 throw Error('Unterminated local SQL declaration')
}
