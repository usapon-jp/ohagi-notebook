const sideMenu = (() => {
  const drawer = document.createElement('dialog')
  drawer.id = 'sideMenu'
  drawer.setAttribute('aria-label','おはぎのメニュー')
  document.body.append(drawer)
  let list = [], position = 0, query = '', timer
  function close(after) {
    clearTimeout(timer)
    drawer.classList.remove('visible')
    const finish = () => {
      drawer.close()
      drawer.replaceChildren()
      list = []
      query = ''
      cleanup()
      if (after) after()
    }
    if (after || matchMedia('(prefers-reduced-motion: reduce)').matches) finish()
    else timer = setTimeout(finish,200)
  }
  function heading(title, back=false) {
    return '<div class="sideHead">'+(back?button(icon('back',20),()=>menu(),'sideIcon','一覧に戻る'):'')+
      '<strong>'+esc(title)+'</strong>'+button(icon('x',20),()=>close(),'sideIcon','メニューを閉じる')+'</div>'
  }
  function item(mark,label,fn,arrow=true) {
    return button('<span class="sideMark">'+mark+'</span>'+esc(label)+(arrow?'<span class="sideArrow">›</span>':''),()=>close(fn),'sideItem')
  }
  function showThread(thread) {
    position = drawer.scrollTop
    drawer.innerHTML = heading(thread.title,true)+'<div class="sideTalk">'+thread.messages.map(m=>
      '<div class="'+(m.from==='user'?'mine':'bubble')+'">'+esc(m.text)+'</div>').join('')+
      (thread.messages.length?'':'<p>このサブチャットにはまだ会話がありません。</p>')+'</div>'
    drawer.scrollTop = 0
    drawer.querySelector('button').focus({preventScroll:true})
    cleanup()
  }
  function card(thread,match) {
    const text = match?.text || thread.messages.at(-1)?.text || ''
    return button('<span class="sideMark">'+(thread.main?art(face,38):thread.sub?'☁️':'💬')+'</span>'+
      '<span class="sideCopy"><span>'+esc(thread.title)+'</span><small>'+esc(text)+'</small></span><span class="sideArrow">›</span>',
      ()=>thread.main&&!query?openMain():showThread(thread),'sideCard')
  }
  function openMain() {
    close(()=>{
      if (!ohagi.active) ohagi.switchTab(true)
      if (page!=='chat') go('chat')
    })
  }
  function results() {
    const target = drawer.querySelector('.sideResults')
    const q = query.trim().toLowerCase()
    if (q) {
      target.innerHTML = list.map(thread=>{
        const hit = thread.messages.find(m=>m.text.toLowerCase().includes(q))
        return hit || thread.title.toLowerCase().includes(q) ? card(thread,hit) : ''
      }).join('') || '<p>一致するチャットはありません。</p>'
    } else {
      const spaces = [['ideas','アイデア帳'],['projects','企画'],['media','動画・SNS台帳'],['reports','作業記録'],['checks','進捗チェック']]
      const subs = list.filter(t=>t.sub)
      target.innerHTML = button('<span class="sideMark">💬</span>メインチャット',openMain,'sideItem')+
        item('🏠','手帳のホーム',()=>go('home'),false)+
        '<h2>スペース</h2>'+spaces.map(([k,label])=>item(art(drawings[info(k)[1]],29),label,()=>go(k))).join('')+
        item('📌','すべてのスペース・固定枠',()=>go('list'))+
        '<h2>サブチャット</h2>'+(subs.map(s=>card(s)).join('') ||
          '<p>'+(list.length?'このブラウザに保存されたサブチャットはありません。':'ログインすると、このブラウザのサブチャットを確認できます。')+'</p>')+
        (list.length?'<h2>チャット履歴</h2>'+list.filter(t=>!t.sub).map(t=>card(t)).join(''):'')
    }
    cleanup()
  }
  function menu() {
    drawer.innerHTML = heading('おはぎ')+'<label class="sideSearch">'+icon('search',19)+
      '<input type="search" aria-label="チャット履歴を検索" placeholder="チャット履歴を検索"></label><div class="sideResults"></div>'
    const input = drawer.querySelector('input')
    input.value = query
    input.oninput = ()=>{query=input.value;results()}
    results()
    drawer.scrollTop = position
  }
  function open() {
    if (drawer.open) return
    voice.cancel()
    list = ohagi.threads()
    position = 0
    menu()
    drawer.showModal()
    drawer.scrollTop = 0
    drawer.getBoundingClientRect()
    drawer.classList.add('visible')
  }
  drawer.addEventListener('cancel',e=>{e.preventDefault();close()})
  drawer.addEventListener('click',e=>{
    if (e.target===drawer && e.clientX>=drawer.getBoundingClientRect().right) close()
  })
  let start
  drawer.addEventListener('touchstart',e=>{start=e.touches[0]},{passive:true})
  drawer.addEventListener('touchend',e=>{
    const end=e.changedTouches[0]
    if (start && start.clientX-end.clientX>72 && Math.abs(end.clientY-start.clientY)<42) close()
  })
  return {open,clear(){if(drawer.open) close(()=>{})}}
})()
