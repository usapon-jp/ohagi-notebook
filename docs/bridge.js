const call = (() => {
  const database = new Promise((resolve, reject) => {
    const request = indexedDB.open('usapon-ohagi-notebook', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('book')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  async function book(change) {
    const connection = await database
    return new Promise((resolve, reject) => {
      const tx = connection.transaction('book', change ? 'readwrite' : 'readonly')
      const store = tx.objectStore('book')
      const read = store.get('records')
      let result
      read.onsuccess = () => {
        const records = read.result || {ideas: [], events: [], drafts: [], warnings: []}
        try {
          result = change ? change(records) : records
          if (change) store.put(records, 'records')
        } catch (error) {
          tx.abort()
          reject(error)
        }
      }
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(tx.error || Error('保存できませんでした。'))
    })
  }
  const eventKey = e => [e.kind, e.id, e.rev].join(':')
  async function digest(text) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
    return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('')
  }
  function download(name, text) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([text], {type:'application/octet-stream'}))
    link.download = name.replace(/[\\/:*?"<>|]/g, '_')
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60000)
  }
  let preview
  async function selectFile() {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.md,.txt,.json'
    const file = await new Promise(resolve => {
      input.onchange = () => resolve(input.files[0])
      input.oncancel = () => resolve(null)
      input.click()
    })
    if (!file) return
    const decode = bytes => new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
    const text = decode(await file.arrayBuffer())
    const invalid = Error('取り込み形式や記録の内容を確認してください。')
    let ideas = [], events = [], drafts = []
    if (/\.(txt|md)$/i.test(file.name)) {
      if (file.size > 4000000) throw invalid
      ideas.push({name:file.name,text,modified:file.lastModified,origin:'fileImport',external:false,digest:await digest(text)})
    } else {
      const source = JSON.parse(text.replace(/^\uFEFF/,''))
      if (source.version !== 1) throw invalid
      if (source.format === 'ohagi-backup') {
        ;({ideas,events,drafts} = source)
      } else if (source.format === 'ohagi-import') {
        events = source.projects
        ideas = source.notes.map(n => ({
          name:n.name, modified:n.modified, digest:n.digest, origin:'macImport',
          external:true, importedAt:Date.now(),
          text:decode(Uint8Array.from(atob(n.base64), c => c.charCodeAt(0)))
        }))
        if (events.some(e => e.kind !== 'project' || (e.reading?.digest && !ideas.some(i => i.digest === e.reading.digest)))) throw invalid
      } else throw invalid
    }
    if (![ideas,events,drafts].every(Array.isArray)) throw invalid
    for (const item of ideas) {
      if (typeof item.text !== 'string' || typeof item.name !== 'string' || await digest(item.text) !== item.digest) throw invalid
    }
    const valid = e => typeof e.id === 'string' && /^[\w.-]+$/.test(e.id) && Number.isInteger(e.rev) && e.rev > 0
    for (const e of events) {
      if (!valid(e) || !['project','pins','media','report'].includes(e.kind)) throw invalid
      if (e.kind === 'pins' && !Array.isArray(e.slots)) throw invalid
    }
    for (const d of drafts) {
      if (!valid(d) || !d.values || typeof d.key !== 'string' || !['idea','brief','project','media','report'].includes(d.kind)) throw invalid
    }
    preview = {ideas, events, drafts, token:id()}
    return {token:preview.token, titles:[...ideas.map(i=>i.name),...events.map(e=>e.name || e.title || e.kind)], drafts:drafts.length, body:ideas[0]?.text.slice(0,300)}
  }
  return async (action, fields={}) => {
    const {data,key,text} = fields
    switch(action) {
      case 'load': return book()
      case 'draft': return book(b => {
        b.drafts = b.drafts.filter(d=>d.key !== key)
        b.drafts.push(data)
        return true
      })
      case 'discard': return book(b => {
        b.drafts = b.drafts.filter(d=>d.key !== key)
        return true
      })
      case 'idea': {
        const title = data.title.trim() || 'アイデア'
        const body = '# '+title+'\n\n'+data.body+'\n'
        const item = {name:title.slice(0,24)+' — '+data.id+'.md',text:body,modified:Date.now(),digest:await digest(body),origin:'phone',external:false}
        await book(b => {
          const old = b.ideas.find(i=>i.name === item.name)
          if (old && old.digest !== item.digest) throw Error('同じ名前の記録があります。')
          if (!old) b.ideas.push(item)
        })
        return (await book()).ideas.find(i=>i.name === item.name)
      }
      case 'commit':
        await book(b => {
          if (b.events.some(e=>eventKey(e) === eventKey(data))) throw Error('別の更新があります。手帳を開き直してください。')
          b.events.push(data)
        })
        return (await book()).events.find(e=>eventKey(e) === eventKey(data))
      case 'delivery': {
        const b = await book()
        const saved = b.events.some(e=>eventKey(e) === eventKey(data)) || b.ideas.some(i=>i.name.endsWith(' — '+data.id+'.md'))
        return saved ? '受領済み' : '受領未確認'
      }
      case 'importIdea': return selectFile()
      case 'finishImport': {
        const source = preview
        if (!source || source.token !== fields.token) throw Error('ファイルを選び直してください。')
        return book(b => {
          let added = 0, skipped = 0
          function merge(group, identify) {
            const known = new Set(b[group].map(identify))
            for (const item of source[group]) {
              if (known.has(identify(item))) { skipped++; continue }
              known.add(identify(item))
              b[group].push(item)
              added++
            }
          }
          merge('ideas', i=>i.digest)
          merge('events', eventKey)
          merge('drafts', d=>d.key)
          return added+'件追加しました。既存と重なる'+skipped+'件はスキップしました。'
        })
      }
      case 'backup':
        download('おはぎの手帳-'+Date.now()+'.ohagi.json', JSON.stringify({...await book(),format:'ohagi-backup',version:1}))
        return true
      case 'export': download(fields.name || data.kind+'-'+data.id+'.md', text); return true
      case 'copy': await navigator.clipboard.writeText(text); return true
      case 'share':
        if (!navigator.share) throw Error('このブラウザでは「この1件をコピー」を使ってください。')
        return navigator.share({text}).catch(error=>{if(error.name !== 'AbortError') throw error})
      case 'openLink':
        if (new URL(fields.url).protocol === 'https:') window.open(fields.url,'_blank','noopener,noreferrer')
        return
      default: throw Error('未対応の操作です。')
    }
  }
})()

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'}).then(registration => {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && navigator.onLine) registration.update().catch(()=>{})
    })
  }).catch(()=>flash('オフライン用の準備に失敗しました。接続して開き直してください。', true))
}
