// Only messages explicitly sent in the conversation tab use the room API.
const ohagi = (() => {
  const origin = 'https://gfuzmxkhhouhdrpjwajn.supabase.co'
  const apiKey = 'sb_publishable_dj19Fkdm5oHjbWaTPW73_A_DDL3blnd'
  const client = supabase.createClient(origin, apiKey, {
    auth:{flowType:'pkce',storageKey:'ohagi-notebook-auth', detectSessionInUrl:false}
  })
  let active = true, owner = '', connected = false, working = false
  let boardThreads = []
  let rows = [], pending = null, timer, generation = 0
  let status = '接続を確認中…', localQuestion = '', chatQuestion = ''
  const key = () => 'ohagi.pending.'+owner
  function repaint() {
    if (page !== 'chat' || !active || panel.open || !db) return
    const field = one('#chatForm input')
    const editing = field && document.activeElement === field
    const position = editing && field.selectionStart
    draw()
    if (editing && one('#chatForm input')) {
      one('#chatForm input').focus()
      one('#chatForm input').setSelectionRange(position,position)
    }
  }
  function switchTab(next) {
    if (active === next) return
    voice.cancel()
    if (active) chatQuestion = question
    else localQuestion = question
    active = next
    question = active ? chatQuestion : localQuestion
    draw()
    if (active && owner) sync()
  }
  function tabs() {
    return '<div class="oh-tabs">'+
      button('おはぎと話す',()=>switchTab(true),active?'selected':'')+
      button('手帳を探す',()=>switchTab(false),active?'':'selected')+'</div>'
  }
  async function login() {
    if (!navigator.onLine) return flash('ネットに接続してからログインしてください。', true)
    const {error} = await client.auth.signInWithOAuth({
      provider:'google', options:{redirectTo:new URL('./',location.href).href,queryParams:{prompt:'select_account'}}
    })
    if (error) flash('ログインを開始できませんでした。',true)
  }
  async function disconnect() {
    await client.auth.signOut({scope:'local'})
    if (panel.open) panel.close()
    reset()
    repaint()
  }
  function reset() {
    generation++
    sideMenu.clear()
    boardThreads = []
    clearTimeout(timer)
    owner = ''
    connected = working = false
    rows = []
    pending = null
    chatQuestion = ''
    if (active) question = ''
    status = 'いつものGoogleアカウントで、Macのおはぎにつながります。'
  }
  function controls() {
    if (!active) return ''
    return '<div class="oh-state"><span role="status">'+esc(status)+'</span>'+
      (owner ? button('接続',settings,'link') : '')+'</div>'
  }
  function settings() {
    voice.cancel()
    show('おはぎとの接続',note('Macのおはぎ','送った文章はルームと共通の会話に届き、話し方教室の対象になります。手帳のメモは自動送信しません。')+
      button('返事を確認',()=>{closeSheet();sync()},'ask full sp')+
      (pending && Date.now()-pending.at>180000 ? button('返信待ちを終了',()=>{
        localStorage.removeItem(key())
        pending = null
        status = '待機を終了しました。送った文章は取り消されません。'
        closeSheet()
        repaint()
      },'ask full sp'):'')+
      button('手帳からログアウト',disconnect,'ask full sp'))
  }
  function view() {
    if (!connected) return talkRoom().replace('</div>',
      (working ? '' : owner ? button('もう一度接続',sync,'solid sp')+button('ログアウト',disconnect,'link sp')
        : button('Googleでログイン',login,'solid sp'))+
      '<p>送った文章はルームと共通の会話に届き、<br>話し方教室の対象になります。</p></div>')
    const body = rows.map(r=>r.from==='user' ? '<div class="mine">'+esc(r.text)+'</div>' :
      '<div class="row">'+art(face,40)+'<div class="bubble">'+esc(r.text)+voice.playback(r.text)+'</div></div>').join('')
    return body ? '<div id="chat" role="log">'+body+'</div>' : talkRoom()
  }
  function threads() {
    if (!connected || !owner) return []
    const read = key => {
      try {
        const items = JSON.parse(localStorage.getItem(key))
        return Array.isArray(items) ? items : []
      } catch { return [] }
    }
    const local = read('ohagi.cloud.subs.v1.'+owner).reverse()
      .filter(s=>typeof s?.id==='string' && s.id.startsWith('cloud-sub:') && typeof s.title==='string')
      .map(s=>({title:s.title,sub:true,messages:read('ohagi.cloud.notes.v1.'+owner+'.'+s.id)
        .filter(m=>typeof m?.text==='string')}))
    return [{main:true,title:'おはぎ（メイン）',messages:rows},...local,...boardThreads]
  }
  function taskThreads(data) {
    const groups = new Map()
    for (const m of data.chat || []) {
      if (!m.task_id || typeof m.text!=='string') continue
      if (!groups.has(m.task_id)) {
        const task = (data.tasks || []).find(t=>t.id===m.task_id)
        groups.set(m.task_id,{title:task?.title || m.text.slice(0,36),messages:[]})
      }
      groups.get(m.task_id).messages.push(m)
    }
    return [...groups.values()].sort((a,b)=>Date.parse(b.messages.at(-1).at)-Date.parse(a.messages.at(-1).at))
  }
  function schedule() {
    clearTimeout(timer)
    if (!pending || document.hidden || !navigator.onLine) return
    const elapsed = Date.now()-pending.at
    if (elapsed < 240000) timer = setTimeout(sync, elapsed<30000 ? 1300 : elapsed<90000 ? 2500 : 5000)
  }
  async function sync() {
    if (!owner || working || !navigator.onLine) return
    const current = generation
    working = true
    try {
      const {data,error} = await client.rpc('kinako_board').abortSignal(AbortSignal.timeout(18000))
      if (current !== generation) return
      if (error || !data) throw Error()
      boardThreads = taskThreads(data)
      const list = (data.chat || []).filter(r=>!r.task_id && ['user','ohagi'].includes(r.from) && typeof r.text==='string')
      const reply = pending && data.chat?.find(r=>r.from==='ohagi' && r.in_reply_to===pending.id)
      if (reply) {
        if (!list.includes(reply)) list.push(reply)
        localStorage.removeItem(key())
        pending = null
      }
      const next = list.slice(-40)
      if (reply && !next.includes(reply)) next.push(reply)
      if (pending?.text && !list.some(r=>r.id===pending.id)) next.push({from:'user',text:pending.text})
      const late = data.synced_at && Date.now()-Date.parse(data.synced_at)>600000
      const message = pending ? Date.now()-pending.at>180000 ? '返事が未確認です。「接続」から確認できます。' :
        list.some(r=>r.id===pending.id) ? 'Macに届きました。返事を待っています…' :
        pending.unknown ? '送信結果を確認中です。再送はしません。' :
        '送信済み・Macの返信を待っています… '+Math.floor((Date.now()-pending.at)/1000)+'秒'
        : late ? 'Macの同期が止まっているかもしれません。' : 'Macのおはぎ・ルームと共通の会話'
      const changed = !connected || message!==status || JSON.stringify(rows)!==JSON.stringify(next)
      rows = next
      connected = true
      status = message
      if (changed) repaint()
    } catch {
      if (current !== generation) return
      status = '接続を確認できません。通信とGoogleアカウントを確認してください。'
      connected = false
      sideMenu.clear()
      rows = []
    } finally {
      if (current===generation) {
        working = false
        if (!connected) repaint()
        schedule()
      }
    }
  }
  async function send(text) {
    if (!active) return speak(text)
    if (working) return flash('接続を確認しています。少し待ってから送ってください。')
    const body = text.trim()
    if (!body || !connected || pending || working || !navigator.onLine) return
    if (body.startsWith('【もっちゃんへの依頼】')) return flash('依頼は専用の受け渡し画面からお願いします。',true)
    const current = generation
    one('#message').hidden = true
    voice.cancel()
    const entry = {id:crypto.randomUUID(),at:Date.now(),unknown:true}
    localStorage.setItem(key(),JSON.stringify(entry))
    pending = {...entry,text:body}
    working = true
    question = chatQuestion = ''
    rows.push({from:'user',text:body})
    status = '送信中…'
    repaint()
    try {
      const {error} = await client.rpc('kinako_chat',{p_id:entry.id,p_body:body,p_task_id:null,p_files:[]})
        .abortSignal(AbortSignal.timeout(20000))
      if (current!==generation) return
      if (!error) {
        pending.unknown = false
        localStorage.setItem(key(),JSON.stringify({...entry,unknown:false}))
      }
    } finally {
      if (current===generation) {
        working = false
        await sync()
      }
    }
  }
  async function start() {
    reset()
    working = true
    const code = new URL(location.href).searchParams.get('code')
    try {
      if (code) {
        history.replaceState(null,'',location.pathname)
        const {error} = await client.auth.exchangeCodeForSession(code)
        if (error) throw error
      }
      const {data} = await client.auth.getSession()
      owner = data.session?.user.id || ''
      if (owner) pending = JSON.parse(localStorage.getItem(key()) || 'null')
    } catch {
      status = 'ログインを完了できませんでした。同じブラウザでやり直してください。'
    }
    working = false
    if (owner && navigator.onLine) await sync()
    else {
      if (!navigator.onLine) status = 'オフラインです。「手帳を探す」は使えます。'
      repaint()
    }
  }
  client.auth.onAuthStateChange((event,session)=>{
    if (event==='SIGNED_OUT' || (owner && session && owner!==session.user.id)) {
      reset()
      repaint()
    }
  })
  window.addEventListener('offline',()=>{status='オフラインです。「手帳を探す」は使えます。';repaint()})
  window.addEventListener('online',()=>{
    if (owner) {connected = false; sync()}
    else start()
  })
  document.addEventListener('visibilitychange',()=>{if (!document.hidden && active) sync()})
  return {threads,switchTab,tabs,controls,start,send,view,get active(){return active},get thread(){return rows.length>0},
    get ready(){return connected && navigator.onLine && !pending}}
})()
