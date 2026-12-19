const voice = (() => {
  const Recognizer = window.SpeechRecognition || window.webkitSpeechRecognition
  const synth = window.speechSynthesis
  let recording = null, speaking = null, stopTimer, confirmed = false
  let resumeTimer, silenceTimer, limitTimer
  const mic = '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4"/></svg>'
  const speaker = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 5q7 7 0 14"/></svg>'
  const errors = {
    'not-allowed':'マイクが許可されていません。ブラウザのサイト設定から許可できます。',
    'service-not-allowed':'このブラウザでは音声入力が許可されていません。',
    'audio-capture':'マイクを利用できません。ほかのアプリが使用中か確認してください。',
    'no-speech':'声が聞き取れませんでした。もう一度話してみてね。',
    network:'音声認識に接続できません。通信を確認するか、キーボードのマイクを使ってね。'
  }
  function setMic(listening) {
    const control = one('#chatForm .voiceMic')
    if (!control) return
    const label = listening ? '音声入力を停止' : '音声入力'
    control.setAttribute('aria-label',label)
    control.title = label
    control.setAttribute('aria-pressed',String(listening))
    control.innerHTML = listening ? '<span class="voiceStop"></span>' : mic
    one('#chatForm .send').disabled = listening
    one('#chatForm input').readOnly = listening
    const status = one('#voiceStatus')
    status.hidden = !listening
    delete status.dataset.speech
  }
  function finish(message, error=false) {
    if (!recording) return
    clearTimeout(stopTimer)
    clearTimeout(resumeTimer)
    clearTimeout(silenceTimer)
    clearTimeout(limitTimer)
    recording = null
    setMic(false)
    if (message) flash(message,error)
  }
  function abort() {
    const current = recording
    finish()
    current?.abort()
  }
  function stopReading() {
    if (!speaking) return
    const {control} = speaking
    speaking = null
    control.innerHTML = speaker
    control.setAttribute('aria-label','返事を読み上げる')
    synth.cancel()
  }
  function read(text,control) {
    const same = speaking?.control === control
    stopReading()
    if (same) return
    abort()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'ja-JP'
    const local = synth.getVoices().find(v=>v.localService && /^ja/i.test(v.lang))
    if (ohagi.mac && !local) return flash('端末内の日本語音声が見つかりません。',true)
    if (local) utterance.voice = local
    speaking = {control,utterance}
    control.innerHTML = '<span class="voiceStop"></span>'
    control.setAttribute('aria-label','読み上げを停止')
    utterance.onend = utterance.onerror = event=>{
      if (speaking?.utterance !== utterance) return
      stopReading()
      if (event.error) flash('読み上げができませんでした。日本語の音声設定を確認してください。',true)
    }
    synth.speak(utterance)
  }
  function start() {
    if (recording) {
      recording.requestStop()
      return
    }
    if (ohagi.mac && (!Recognizer || !('processLocally' in Recognizer.prototype))) {
      return flash('この端末の音声認識は外部に音声を送る場合があります。🏠では文字で入力してね。',true)
    }
    if (!Recognizer) {
      flash('このブラウザでは、入力欄を押してキーボードのマイクを使ってね。',true)
      return
    }
    if (!confirmed) {
      show('音声で入力',note('話したあとで直せます','ブラウザの音声認識を使います。音声が認識サービスに送られることがあります。文字を確認して、矢印を押すとおはぎに届きます。')+
        button('マイクを使う',()=>{confirmed=true;panel.close();start()},'solid full sp'))
      return
    }
    const input = one('#chatForm input')
    if (!input || !ohagi.ready || !ohagi.active) return
    if (input.value.length>=input.maxLength) return flash('500文字までです。文章を分けてね。',true)
    stopReading()
    one('#message').hidden = true
    const before = input.value
    let clipped = false, attempts = 0, stopping = false
    function review() {
      if (clipped) finish('500文字まで入力しました。続きは分けて話してね。',true)
      else finish(input.value===before ? errors['no-speech'] : '文字を確認して、矢印で送ってね。')
    }
    function markSpeech(active) {
      if (stopping) return
      const status = one('#voiceStatus')
      if (!status || status.hidden) return
      if (active) status.dataset.speech = 'active'
      else delete status.dataset.speech
      const label = active ? '声を聞いてるよ。■ で停止' : '続けて話せるよ。■ で停止'
      if (status.textContent !== label) status.textContent = label
    }
    function requestStop() {
      if (stopping || !recording) return
      markSpeech(false)
      stopping = true
      if (resumeTimer) return review()
      one('#voiceStatus').textContent='文字にしています…'
      const current = recording
      stopTimer = setTimeout(()=>{review();current.abort()},2500)
      try {current.stop()} catch {review()}
    }
    function extend() {
      clearTimeout(silenceTimer)
      silenceTimer = setTimeout(requestStop,15000)
    }
    function listen() {
      resumeTimer = null
      const prefix = input.value
      const recognition = new Recognizer()
      recording = recognition
      recognition.requestStop = requestStop
      recognition.lang = 'ja-JP'
      if (ohagi.mac) recognition.processLocally = true
      recognition.interimResults = true
      recognition.continuous = true
      recognition.onspeechstart = ()=>{
        if (recording!==recognition || stopping) return
        markSpeech(true)
        extend()
      }
      recognition.onspeechend = recognition.onaudioend = ()=>{
        if (recording===recognition) markSpeech(false)
      }
      recognition.onresult = event=>{
        if (recording!==recognition || !input.isConnected) return
        const text = Array.from(event.results,r=>r[0].transcript).join('').trim()
        if (!text) return
        attempts = 0
        extend()
        const combined = prefix+text
        clipped = combined.length>input.maxLength
        input.value = combined.slice(0,input.maxLength).replace(/[\uD800-\uDBFF]$/,'')
        input.dispatchEvent(new Event('input',{bubbles:true}))
        input.scrollLeft = input.scrollWidth
        if (combined.length>=input.maxLength) requestStop()
      }
      recognition.onerror = event=>{
        if (recording!==recognition || event.error==='no-speech') return
        if (stopping) review()
        else finish(errors[event.error] || '音声入力を終了しました。入力欄を確認してね。',true)
      }
      recognition.onend = ()=>{
        if (recording!==recognition) return
        if (stopping || ++attempts>3 || document.hidden || !input.isConnected) return review()
        markSpeech(false)
        resumeTimer = setTimeout(listen,300)
      }
      try {recognition.start()} catch {finish('マイクを開始できませんでした。',true)}
    }
    setMic(true)
    one('#voiceStatus').textContent='続けて話せるよ。■ で停止'
    extend()
    limitTimer = setTimeout(requestStop,90000)
    listen()
  }
  function cancel() {abort();stopReading()}
  document.addEventListener('visibilitychange',()=>{if(document.hidden) cancel()})
  window.addEventListener('pagehide',cancel)
  return {
    cancel,
    get listening(){return !!recording},
    microphone:()=>button(mic,start,'voiceMic','音声入力'),
    playback:text=>synth && window.SpeechSynthesisUtterance ?
      button(speaker,(_,control)=>read(text,control),'voicePlay','返事を読み上げる') : ''
  }
})()
