const voice = (() => {
  const Recognizer = window.SpeechRecognition || window.webkitSpeechRecognition
  const synth = window.speechSynthesis
  let recording = null, speaking = null, stopTimer, confirmed = false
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
    one('#voiceStatus').hidden = !listening
  }
  function finish(message, error=false) {
    if (!recording) return
    clearTimeout(stopTimer)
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
      if (!stopTimer) {
        one('#voiceStatus').textContent='文字にしています…'
        stopTimer = setTimeout(()=>{abort();flash('入力した文字を確認してね。')},4000)
        recording.stop()
      }
      return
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
    const recognition = new Recognizer()
    recording = recognition
    stopTimer = null
    recognition.lang = 'ja-JP'
    recognition.interimResults = true
    recognition.continuous = false
    let clipped = false
    recognition.onresult = event=>{
      if (recording!==recognition || !input.isConnected) return
      const text = Array.from(event.results,r=>r[0].transcript).join('').trim()
      if (!text) return
      const combined = before+text
      clipped = combined.length>input.maxLength
      input.value = combined.slice(0,input.maxLength).replace(/[\uD800-\uDBFF]$/,'')
      input.dispatchEvent(new Event('input',{bubbles:true}))
      input.scrollLeft = input.scrollWidth
    }
    recognition.onerror = event=>{
      if (recording===recognition) finish(errors[event.error] || '音声入力を終了しました。入力欄を確認してね。',true)
    }
    recognition.onend = ()=>{
      if (recording!==recognition) return
      if (clipped) finish('500文字まで入力しました。続きは分けて話してね。',true)
      else finish(input.value===before ? errors['no-speech'] : '文字を確認して、矢印で送ってね。')
    }
    setMic(true)
    one('#voiceStatus').textContent='聞いているよ。■ で停止'
    try {recognition.start()} catch {finish('マイクを開始できませんでした。',true)}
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
