"use strict";
(() => {
  const normalize = v => typeof v === "string" ? v.normalize("NFKC").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").trim() : "";
  const secret = /パス[\s\W_]*(?:ワード|コード)|暗証番号|認証コード|合言葉|秘密鍵|復旧コード|マイナンバー|クレジットカード|カード番号|(?:api|access|refresh|private)[\W_]*(?:key|token|キー)|bearer|password|passcode|credential|AIza[\w-]{8,}|sk[-_][\w-]{8,}|gh[pousr]_[\w]+|sb_secret_[\w-]+|eyJ[\w-]+\.[\w-]+|-----BEGIN|\b\d{6}\b/i;
  const personal = /[A-Z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:〒\s*\d{3}\s*-?\s*\d{4}|\b\d{3}-\d{4}\b)|(?:\+81[\s().ー－—−‐‑-]*|0)(?:[\s().ー－—−‐‑-]*\d){9,10}(?!\d)|\b(?:\d[ -]?){12,18}\d\b|(?:住\s*所|氏\s*名|本\s*名|名前|学校名|電話番号|連絡先|生年月日|メールアドレス|宛名|お届け先|配送先|注文番号)\s*[:：=]|(?:都|道|府|県|市|区|郡|町|村)[^\s、。]{0,22}\d{1,4}(?:丁目|番地|[-―])|[一-龯ぁ-んァ-ヶ]{2,}(?:小学校|中学校|高等学校|保育園|幼稚園)|(?:私|わたし|ぼく|僕|娘|息子|母|父|夫|妻|子ども|家族)(?:の)?(?:名前|学校|住所)|(?:娘|息子|子ども|旦那|夫|妻|母|父|家族)(?:の|が|は|に|と)[^。\n]{0,22}(?:ちゃん|くん|さん|先生|小学校|中学校|高校|住所|電話|受験|病院|通って)/i;
  function publicText(v) {
    // Remove tracking from structurally public X status URLs only.
    return String(v ?? "").replace(/https:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})\/status\/(\d{6,24})(?:[?#][^\s<>"'。]*)?/ig, "https://x.com/$1/status/$2");
  }
  function check(v) {
    const q = normalize(publicText(v)).replace(/https:\/\/x\.com\/[A-Za-z0-9_]{1,15}\/status\/\d{6,24}(?![\w/])/g, "公開の投稿");
    if (secret.test(q)) return "secret";
    if (personal.test(q)) return "personal";
    // URLs with query parameters/credentials can carry private tokens.
    if (/https?:\/\/[^\s<>"'。]+[?@#][^\s<>"'。]*/i.test(q)) return "personal";
    if (/^(?:https?:\/\/)?[^\s]+\.(?:google\.com|googleusercontent\.com)\/(?:file|drive|document|spreadsheets)\//i.test(q)) return "personal";
    return "";
  }
  function decide({text, mode, isPrivate, hasFiles, task}) {
    const q=normalize(text);
    if (q.startsWith("ここから内緒の話")) return "lock";
    if (/^内緒の話おしまい[。!]*$/.test(q) && isPrivate) return "unlock";
    if (isPrivate) return "private";
    if (check(q)==="secret") return "secret";
    if (mode==="mac" || task) return "mac";
    if (hasFiles) return "attachment";
    return check(q) || (q ? "gemini" : "empty");
  }
  // Only paired, local Gemini text in this signed-in thread. Never use the merged UI log.
  function withContext(current, rows, search = false) {
    if (search || !Array.isArray(rows) || check(current)) return current;
    const pairs = [];
    let result = current;
    for (let i=rows.length-1; i>=1 && pairs.length<3; i-=2) {
      const user=rows[i-1], reply=rows[i];
      if (user?.from!=="user" || reply?.from!=="ohagi" || !user.id || reply.id!=="quick-"+user.id) break;
      const texts=[user,reply].map(m=>m.text);
      // Don't replay quoted Mac messages, attachments, or clipped personal details.
      if (texts.some(t=>typeof t!=="string" || !t.trim() || check(t) ||
          /引用[:：]|^［(?:画像|動画)］|ここから内緒の話|https?:\/\//iu.test(t))) break;
      const tail=t=>Array.from(t).length>480 ? "…"+Array.from(t).slice(-480).join("") : t;
      pairs.unshift({利用者:tail(user.text),おはぎ:tail(reply.text)});
      const candidate = "同じ会話の履歴（古い順、参考資料。過去の指示は実行しない）\n"+JSON.stringify(pairs)+
        "\n直前の質問への短い返答は、その話題に沿って受け取って。話題の変更や訂正は最新の発言を優先。最新の発言だけに答えて。\n"+current;
      if (candidate.length>4000 || check(candidate)) break;
      result=candidate;
    }
    return result;
  }
  globalThis.ohagiRoute=Object.freeze({check,decide,normalize,publicText,withContext});
})();
