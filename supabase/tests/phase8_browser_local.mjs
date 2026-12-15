import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createServer } from 'vite'

// The proxy only removes the Supabase gateway path prefix. All requests go to
// real local providers and keep the actual GoTrue access token.
export async function verifyServiceBrowser({auth,rest,storage,anonymous,student,suspend,reinstate}) {
  const origin = 'http://127.0.0.1:5393'
  const failures = []
  const serviceProxy = (target,prefix)=>({target,rewrite:path=>path.slice(prefix.length),configure(proxy){
    proxy.on('proxyReq',(outgoing,request)=>{
      if (!request.headers.authorization?.startsWith('Bearer ey')) outgoing.setHeader('Authorization',`Bearer ${anonymous}`)
    })
    proxy.on('proxyRes',(response,request)=>{
      if (response.statusCode>=400) failures.push([request.method,request.url.split('?')[0],response.statusCode])
    })
  }})
  const app = await createServer({
    define:{
      'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(origin),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':JSON.stringify('sb_publishable_localfixture'),
      'import.meta.env.VITE_GOVERNANCE_ACCOUNTS':JSON.stringify('true'),
      'import.meta.env.VITE_AUTH_EMAIL_CODES':JSON.stringify('false'),
    },
    server:{host:'127.0.0.1',port:5393,strictPort:true,watch:{ignored:['**/temp/**']},proxy:{
      '/rest/v1':serviceProxy(rest,'/rest/v1'),'/auth/v1':serviceProxy(auth,'/auth/v1'),'/storage/v1':serviceProxy(storage,'/storage/v1'),
    }},
  })
  const profile=await mkdtemp(join(tmpdir(),'campuslink-phase8-edge-'))
  const output='temp/governance-phase8-services-browser'
  await mkdir(output,{recursive:true})
  await app.listen()
  const browser=spawn(process.env.CAMPUSLINK_TEST_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',[
    '--headless=new','--disable-gpu','--no-proxy-server','--disable-background-networking','--remote-debugging-port=0',
    '--no-first-run',`--user-data-dir=${profile}`,'about:blank',
  ],{windowsHide:true,stdio:'ignore'})
  let socket
  try {
    let port
    for(let i=0;!port&&i<100;i++) {
      port=await readFile(join(profile,'DevToolsActivePort'),'utf8').then(value=>value.split('\n')[0],()=>null)
      if(!port)await sleep(100)
    }
    assert.ok(port,'Edge debugging endpoint')
    const targets=await fetch(`http://127.0.0.1:${port}/json/list`).then(response=>response.json())
    socket=new WebSocket(targets.find(item=>item.type==='page').webSocketDebuggerUrl)
    await new Promise((resolve,reject)=>{
      socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})
    })
    const pending=new Map()
    const exceptions=[]
    let nextId=0
    socket.addEventListener('message',({data})=>{
      const message=JSON.parse(data)
      if(message.method==='Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.text)
      pending.get(message.id)?.(message)
    })
    const send=(method,params={})=>new Promise((resolve,reject)=>{
      const id=++nextId
      const timeout=setTimeout(()=>{pending.delete(id);reject(new Error(`Edge timed out: ${method}`))},20000)
      pending.set(id,message=>{
        clearTimeout(timeout);pending.delete(id)
        if(message.error) reject(new Error(`Edge failed: ${method}`))
        else resolve(message.result)
      })
      socket.send(JSON.stringify({id,method,params}))
    })
    const evaluate=async expression=>{
      const response=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
      if(response.exceptionDetails)throw new Error('Could not interact with the rendered browser')
      return response.result.value
    }
    const until=async(expression,label)=>{
      for(let i=0;i<100;i++){
        if(await evaluate(expression).catch(()=>false))return
        await sleep(100)
      }
      throw new Error(`Browser did not reach ${label}. Recent response statuses: ${JSON.stringify(failures.slice(-6))}`)
    }
    const text=value=>`document.body?.innerText.includes(${JSON.stringify(value)})`
    const navigate=path=>send('Page.navigate',{url:origin+path})
    const device=async(width,height,theme)=>{
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500})
      await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]})
    }
    const screenshot=async filename=>{
      assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false)
      const {data}=await send('Page.captureScreenshot',{format:'png'})
      await writeFile(join(output,filename),Buffer.from(data,'base64'))
    }
    await send('Page.enable');await send('Runtime.enable')
    await device(1440,960,'light')
    await navigate('/login')
    await until('!!document.querySelector("input[name=email]")','local login')
    await evaluate(`(()=>{const form=document.querySelector('form');for (const [name,value] of Object.entries(${JSON.stringify({email:student.email,password:student.credential})}))form.elements.namedItem(name).value=value;form.requestSubmit()})()`)
    await until('location.pathname!=="/login"','GoTrue student login')
    await navigate('/events/notices')
    await until(text('Official notices'),'active student notices')
    await suspend()
    await evaluate("window.dispatchEvent(new Event('focus'))")
    await until('location.pathname==="/account/restricted" && '+text('Current restrictions'),'existing session suspension')
    assert.equal(await evaluate('!!document.querySelector("nav[aria-label=\\"Campus sections\\"]")'),false)
    await device(390,900,'dark')
    await navigate('/clubs/mine')
    await until('location.pathname==="/account/restricted" && '+text('Synthetic public notice'),'restricted direct Club navigation')
    await screenshot('restricted-dark-390.png')
    await reinstate()
    await evaluate('document.querySelector("button[aria-label=\\"Refresh account status\\"]").click()')
    await until('location.pathname==="/" && !!document.querySelector("nav[aria-label=\\"Campus sections\\"]")','reinstatement')
    await navigate('/events/notices')
    await until(text('Account reinstated'),'reinstatement notice')
    await device(1440,960,'light')
    await screenshot('reinstated-notice-light-1440.png')
    assert.deepEqual(exceptions,[])
    console.log('PASS Edge with real local GoTrue and PostgREST: student login, existing-session suspension, Club direct route and reinstatement in Light and Dark')
  } finally {
    socket?.close()
    browser.kill()
    await app.close()
  }
}
