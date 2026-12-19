// Only messages explicitly sent in the conversation tab use the room API.
const ohagi = (() => {
  const origin = 'https://gfuzmxkhhouhdrpjwajn.supabase.co'
  const apiKey = 'sb_publishable_dj19Fkdm5oHjbWaTPW73_A_DDL3blnd'
  const client = supabase.createClient(origin, apiKey, {
    auth:{flowType:'pkce',storageKey:'ohagi-notebook-auth', detectSessionInUrl:false}
  })
  let active = true, owner = '', connected = false, working = false
  let boardThreads = [], latestBoard = null, progressNote = ''
  let mac = false, cloudRows = [], cloudPending = null
  let macDraft = '', cloudDraft = ''
  const modeKey = () => 'ohagi.notebook.mac.'+owner
  const cloudKey = () => 'ohagi.cloud.notes.v1.'+owner
  function savedCloud() {
    const value = JSON.parse(localStorage.getItem(cloudKey()) || '[]')
    if (!Array.isArray(value)) throw Error('会話履歴を読み込めません。')
    return value
  }
  function visibleRows() {
    if (mac) return rows
    return cloudPending ? [...cloudRows, cloudPending] : cloudRows
  }
  function chooseMac(next) {
    if (mac===next) return
    one("#message").hidden = true
    voice.cancel()
    if (mac) macDraft = question
    else if (!macDraft && question) {
      macDraft = question
      cloudDraft = ''
    } else cloudDraft = question
    if (next) clearAttachment()
    mac = next
    question = chatQuestion = mac ? macDraft : cloudDraft
    try {sessionStorage.setItem(modeKey(),mac?'1':'0')} catch {}
    draw()
    if (mac && pending) sync()
  }
  function closeRoutes() {
    const menu = one('.routePicker[open]')
    if (menu) menu.open = false
  }
  document.addEventListener('pointerdown',event=>{
    if (!event.target.closest('.routePicker')) closeRoutes()
  })
  document.addEventListener('keydown',event=>{
    if (event.key==='Escape' && one('.routePicker[open]')) {
      closeRoutes()
      one('.routePicker summary').focus()
    }
  })
  async function packCloudMedia(item) {
    const file=item.file;
    let blob;
    if (item.type.startsWith("image/")) {
      const bm=await createImageBitmap(file);
      try {
        const scale=Math.min(1,1900/Math.max(bm.width,bm.height));
        const canvas=document.createElement("canvas");
        canvas.width=Math.max(1,Math.round(bm.width*scale)); canvas.height=Math.max(1,Math.round(bm.height*scale));
        const c=canvas.getContext("2d");
        c.fillStyle="#fff"; c.fillRect(0,0,canvas.width,canvas.height); c.drawImage(bm,0,0,canvas.width,canvas.height);
        blob=await new Promise(r=>canvas.toBlob(r,"image/jpeg",0.88));
      } finally { bm.close(); }
      if(!blob || blob.size>2*1024*1024) throw Error("画像をもう少し小さくしてね。");
    } else if (item.type==="video/mp4" && file.size<=4*1024*1024 && file.size>0) {
      blob=file;
    } else throw Error("☁️で送れるのは画像1枚か、4MBまでのMP4動画1本だよ。");
    const encoded=await new Promise((ok,no)=>{
      const reader=new FileReader(); reader.onerror=no;
      reader.onload=()=>ok(String(reader.result).split(",")[1]); reader.readAsDataURL(blob);
    });
    return {mime:item.type.startsWith("image/")?"image/jpeg":"video/mp4",data:encoded};
  }
  let attachment = null, selecting = false
  function clearAttachment() {
    if (attachment) URL.revokeObjectURL(attachment.url)
    attachment = null
  }
  function pickFile() {
    if (mac) return flash('画像と動画は☁️ Geminiで使えます。内緒の内容は添付しないでね。',true)
    if (selecting) return
    voice.cancel()
    const current = generation
    const picker = document.createElement('input')
    picker.type = 'file'
    picker.accept = 'image/*,video/mp4,.mp4'
    picker.onchange = async()=>{
      const file = picker.files[0]
      if (!file || mac || current!==generation || cloudPending) return
      selecting = true
      try {
        const media = await packCloudMedia({file,type:file.type})
        if (current!==generation || mac || cloudPending) return
        clearAttachment()
        attachment = {media,name:file.name,url:URL.createObjectURL(file)}
        repaint()
      } catch (error) {
        flash(error instanceof DOMException?'この画像は読み込めませんでした。':error.message,true)
      } finally {selecting=false}
    }
    picker.click()
  }
  function preview() {
    if (!attachment || mac) return ''
    const video = attachment.media.mime==='video/mp4'
    const source = esc(attachment.url)
    return '<div class="attachPreview">'+(video?'<video controls playsinline preload="metadata" src="'+source+'"></video>':'<img alt="添付する画像" src="'+source+'">')+
      '<div><span>'+esc(attachment.name)+'</span><small>☁️ Geminiに送信</small></div>'+
      button(icon('x',18),()=>{clearAttachment();repaint()},'ic','添付を外す')+'</div>'
  }
  function routes() {
    const label = '送信先を切り替える（現在は'+(mac?'Mac':'Gemini')+'）'
    const select = next=>{
      closeRoutes()
      chooseMac(next)
      one('#chatForm input')?.focus()
    }
    return preview()+button('＋',pickFile,'attachPlus','画像・動画を添付')+'<details class="routePicker"><summary aria-label="'+label+'" title="'+label+'">'+
      (mac?'🏠':'☁️')+'</summary><div class="routes">'+
      button('☁️ Gemini',()=>select(false),mac?'':'selected')+
      button('🏠 Mac',()=>select(true),mac?'selected':'')+
      button('接続設定',()=>{closeRoutes();settings()},'routeSettings')+'</div></details>'
  }
  function quickWireSafe(prompt) {
    if (!ohagiRoute.check(prompt)) return prompt
    const lines = String(prompt ?? '').split('\n').map(line => {
      if (!ohagiRoute.check(line)) return line
      const s = line
        .replace(/(?:\b(?:\d+\+)?[A-Za-z0-9_.-]+@(?:users\.)?noreply\.github\.com\b|\bnoreply@github\.com\b)/gi, 'github-noreply')
        .replace(/https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/(?:blob|tree)\/[^\s<>"'。?#]+#L\d+(?:-L\d+)?(?![\w])/gi, 'github-link')
        .replace(/内容ハッシュ\s*[:：]\s*[0-9a-f]{16,64}/gi, '内容ハッシュ: [省略]')
        .replace(/\bsha256:[0-9a-f]{8,64}\b/gi, 'sha256:[省略]')
        .replace(/名前\s*[:：=](?=[ \t]*(?:$|未確認|不明|なし|—|-|\||｜|仮\b|TBD\b|ファイル|プロジェクト|企画|スペース|タブ))/g, '名称:')
        .replace(/\b\d{6}\b/g, '[数値]')
      return ohagiRoute.check(s) ? '[形式上の省略]' : s
    })
    const out = lines.join('\n')
    return ohagiRoute.check(out) ? '' : out
  }
  async function sendInvestigated(body) {
    const current = generation
    const turn = {id:crypto.randomUUID(),at:now(),from:'user',text:ohagiRoute.publicText(body)}
    cloudPending = turn
    progressNote = '手帳を確認しているよ…'
    question = chatQuestion = cloudDraft = ''
    repaint()
    try {
      const boardAge = latestBoard?.synced_at ? Date.now() - Date.parse(latestBoard.synced_at) : Infinity
      if (navigator.onLine && (!Number.isFinite(boardAge) || boardAge > 5 * 60 * 1000)) {
        try { await sync() } catch {}
        if (current!==generation) return
      }
      let book = {ideas:[],events:[],drafts:[],warnings:[]}
      try { book = await call('load') } catch {}
      const investigator = globalThis.ohagiInvestigator.createInvestigator()
      const res = await investigator.run({
        query: turn.text,
        history: cloudRows,
        owner,
        book,
        board: latestBoard,
        online: navigator.onLine,
        autoWrite: false,
        callBridge: call,
        storage: localStorage,
        onProgress: msg => {
          if (current !== generation) return
          progressNote = msg
          if (!mac) repaint()
        },
        invokeCloud: async prompt => {
          const wirePrompt = quickWireSafe(prompt)
          if (!wirePrompt) throw Error()
          const {data,error} = await client.functions.invoke('ohagi-quick',{
            body:{text:wirePrompt}, signal:AbortSignal.timeout(60000)
          })
          if (error || typeof data?.reply!=='string' || !data.reply.trim()) throw Error()
          return data.reply
        }
      })
      if (current!==generation) return
      if (res.divertToMac) {
        if (macDraft) {
          cloudDraft = body
          if (!mac) {
            chatQuestion = body
            if (active) question = body
          }
          return flash('Geminiには送っていません。🏠 Macの書きかけを確認してね。',true)
        }
        question = chatQuestion = body
        chooseMac(true)
        return flash('送信を止めて🏠 Macに移しました。内容を確認してね。',true)
      }
      if (res.passthroughCloud) {
        cloudPending = null
        progressNote = ''
        return sendCloud(body)
      }
      const pair = [turn,{id:'inv-'+turn.id,at:now(),from:'ohagi',text:res.reply}]
      cloudRows = [...cloudRows,...pair].slice(-40)
      try {
        const updated = [...savedCloud(),...pair]
        localStorage.setItem(cloudKey(),JSON.stringify(updated))
        cloudRows = updated.slice(-40)
      } catch {flash('この端末に会話を保存できませんでした。',true)}
      if (res.writeReceipt?.status==='saved_verified' && typeof loadBook==='function') {
        try { await loadBook() } catch {}
      }
    } catch {
      if (current!==generation) return
      cloudDraft = body
      if (!mac) {
        chatQuestion = body
        if (active) question = body
      }
      flash('調査の結果を確認できませんでした。入力文を残しました。',true)
    } finally {
      if (current===generation) {
        progressNote = ''
        cloudPending = null
        if (!mac) repaint()
      }
    }
  }
  async function sendCloud(body) {
    const current = generation
    const turn = {id:crypto.randomUUID(),at:now(),from:'user',text:ohagiRoute.publicText(body)}
    const media = attachment?.media
    const prompt = ohagiRoute.withContext(turn.text || 'この添付の内容を教えて。',cloudRows)
    if (media) turn.text = (media.mime==='video/mp4'?'［動画］':'［画像］')+turn.text
    cloudPending = turn
    question = chatQuestion = cloudDraft = ''
    repaint()
    try {
      const {data,error} = await client.functions.invoke('ohagi-quick',{
        body:{text:prompt,...(media?{media}:{})}, signal:AbortSignal.timeout(60000)
      })
      if (current!==generation) return
      if (error || typeof data?.reply!=='string' || !data.reply.trim()) throw Error()
      if (media) clearAttachment()
      const pair = [turn,{id:'quick-'+turn.id,at:now(),from:'ohagi',text:data.reply}]
      cloudRows = [...cloudRows,...pair].slice(-40)
      try {
        const updated = [...savedCloud(),...pair]
        localStorage.setItem(cloudKey(),JSON.stringify(updated))
        cloudRows = updated.slice(-40)
      } catch {flash('この端末に会話を保存できませんでした。',true)}
    } catch {
      if (current!==generation) return
      cloudDraft = body
      if (!mac) {
        chatQuestion = body
        if (active) question = body
      }
      flash('Geminiの返事を確認できません。入力文を残しました。',true)
    } finally {
      if (current===generation) {
        cloudPending = null
        if (!mac) repaint()
      }
    }
  }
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
    clearAttachment()
    sideMenu.clear()
    boardThreads = []
    latestBoard = null
    progressNote = ''
    mac = false
    cloudRows = []
    cloudPending = null
    macDraft = cloudDraft = ''
    clearTimeout(timer)
    owner = ''
    connected = working = false
    rows = []
    pending = null
    chatQuestion = ''
    if (active) question = ''
    status = 'いつものGoogleアカウントでログインしてね。'
  }
  function controls() {
    if (!active) return ''
    const label = !connected || !navigator.onLine ? status :
      mac ? (pending ? status : '') : (cloudPending ? (progressNote || '返事を待っています…') : '')
    if (!label) return ''
    return '<div class="oh-state"><span role="status">'+esc(label)+'</span>'+
      (owner && mac && pending ? button('接続',settings,'link') : '')+'</div>'
  }
  function settings() {
    voice.cancel()
    show('おはぎとの接続',note('☁️ Gemini','今回の文とGeminiの直近3往復までをGoogleに送ります。履歴はこのブラウザに保存します。')+
      note('🔎 調査と手帳記録','進捗や過去の話題の質問は読み取り専用で端末内の手帳とMac同期状態を確認します。メモ保存や進捗チェックは「メモしといて」「チェックつけといて」などの明示依頼時のみ、読み戻し照合の上で追記します（自動投稿・削除・本番進行中.mdの変更はしません）。')+
      note('🏠 Mac','Supabase経由でMacに届き、ルームと履歴を共有します。話し方教室の対象です。個人情報は文字で入力してください。')+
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
      '<p></p></div>')
    const body = visibleRows().map(r=>r.from==='user' ? '<div class="mine">'+esc(r.text)+'</div>' :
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
    return [{main:true,title:mac?'おはぎ（Mac）':'おはぎ（Gemini）',messages:visibleRows()},...local,...boardThreads]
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
      latestBoard = data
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
      const changed = !connected || (mac && (message!==status || JSON.stringify(rows)!==JSON.stringify(next)))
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
    if (mac && working) return flash('接続を確認しています。少し待ってから送ってください。')
    const body = text.trim()
    if (selecting) return flash('添付を準備しています。')
    if ((!body && (mac || !attachment)) || !connected || (mac ? pending : cloudPending) || !navigator.onLine) return
    const risk = ohagiRoute.check(body)
    if (risk==='secret') return flash('パスワードや認証コードなどは送れません。',true)
    if (!mac && (risk || /内緒|ないしょ|個人情報|秘密の話|住所は|電話番号は|生年月日は/.test(ohagiRoute.normalize(body)))) {
      if (macDraft) return flash('Geminiには送っていません。🏠 Macの書きかけを確認してね。',true)
      chooseMac(true)
      return flash('送信を止めて🏠 Macに移しました。内容を確認してね。',true)
    }
    if (body.startsWith('【もっちゃんへの依頼】')) return flash('依頼は専用の受け渡し画面からお願いします。',true)
    const current = generation
    one('#message').hidden = true
    voice.cancel()
    if (!mac) {
      if (!attachment && globalThis.ohagiInvestigator && ohagiRoute.classifyIntent && ohagiRoute.classifyIntent(body, cloudRows).kind !== 'casual') {
        return sendInvestigated(body)
      }
      return sendCloud(body)
    }
    macDraft = ''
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
      if (owner) {
        pending = JSON.parse(localStorage.getItem(key()) || 'null')
        mac = !!pending || sessionStorage.getItem(modeKey())==='1'
        try {cloudRows = savedCloud().slice(-40)} catch {cloudRows=[]}
      }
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
  return {routes,threads,switchTab,tabs,controls,start,send,view,get active(){return active},get mac(){return mac},get thread(){return visibleRows().length>0},
    get ready(){return connected && navigator.onLine && !(mac ? pending : cloudPending)}}
})()
