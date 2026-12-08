// 話した文から 日付・時刻・件名 を取り出す（無料・端末内で完結）
function normalize(s) {
  s = s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  s = s.replace(/：/g, ':').replace(/／/g, '/');
  // 漢数字（月日時分の直前のみ）
  s = s.replace(/([〇一二三四五六七八九十]+)(?=[月日時分])/g, m => {
    const D = { '〇': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
    if (m.includes('十')) {
      const [a, b] = m.split('十');
      return String((a ? D[a] : 1) * 10 + (b ? D[b] : 0));
    }
    return m.split('').map(c => D[c]).join('');
  });
  return s.trim();
}

function parseSpeech(raw, now) {
  now = now || new Date();
  const s = normalize(raw);
  let title = s;
  const cut = re => { title = title.replace(re, ' '); };
  const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const WD = '日月火水木金土';
  let date = null, m;

  if ((m = s.match(/明後日|あさって/))) { date = addDays(day0, 2); cut(/明後日|あさって/); }
  else if ((m = s.match(/明日|あした|あす/))) { date = addDays(day0, 1); cut(/明日|あした|あす/); }
  else if ((m = s.match(/今日|きょう|本日|今夜|今晩/))) { date = day0; if (/今夜|今晩/.test(m[0])) cut(/今夜|今晩/); else cut(/今日|きょう|本日/); }
  else if ((m = s.match(/(再来週|来週|今週)の?([月火水木金土日])曜日?/))) {
    const monday = addDays(day0, -((day0.getDay() + 6) % 7));
    const off = m[1] === '再来週' ? 14 : m[1] === '来週' ? 7 : 0;
    date = addDays(monday, off + (WD.indexOf(m[2]) + 6) % 7);
    cut(/(再来週|来週|今週)の?([月火水木金土日])曜日?/);
  }
  else if ((m = s.match(/(\d{1,2})月(\d{1,2})日?/))) {
    date = new Date(now.getFullYear(), +m[1] - 1, +m[2]);
    if (date < day0) date = new Date(now.getFullYear() + 1, +m[1] - 1, +m[2]);
    cut(/(\d{1,2})月(\d{1,2})日?/);
  }
  else if ((m = s.match(/(\d{1,2})\/(\d{1,2})/))) {
    date = new Date(now.getFullYear(), +m[1] - 1, +m[2]);
    if (date < day0) date = new Date(now.getFullYear() + 1, +m[1] - 1, +m[2]);
    cut(/(\d{1,2})\/(\d{1,2})/);
  }
  else if ((m = s.match(/来月の?(\d{1,2})日/))) {
    date = new Date(now.getFullYear(), now.getMonth() + 1, +m[1]);
    cut(/来月の?(\d{1,2})日/);
  }
  else if ((m = s.match(/(\d{1,2})日(?!間)/))) {
    date = new Date(now.getFullYear(), now.getMonth(), +m[1]);
    if (date < day0) date = new Date(now.getFullYear(), now.getMonth() + 1, +m[1]);
    cut(/(\d{1,2})日(?!間)/);
  }
  else if ((m = s.match(/([月火水木金土日])曜日?/))) {
    const diff = ((WD.indexOf(m[1]) - day0.getDay() + 7) % 7) || 7;
    date = addDays(day0, diff);
    cut(/([月火水木金土日])曜日?/);
  }

  // 時間の長さ
  let durMin = null;
  if ((m = title.match(/(\d{1,2})時間(半)?/))) { durMin = +m[1] * 60 + (m[2] ? 30 : 0); cut(/(\d{1,2})時間(半)?/); }
  else if ((m = title.match(/(\d{1,3})分間/))) { durMin = +m[1]; cut(/(\d{1,3})分間/); }

  // 時刻（最大2つ：開始・終了）
  const TIME = /(?:(午前|午後|朝|昼|夜|夕方|夕|晩)の?)?(\d{1,2})(?:時(?!間)|:)(半|\d{1,2}分?)?/g;
  const times = [];
  if (/正午/.test(title)) { times.push({ h: 12, mi: 0, hint: null, fixed: true }); cut(/正午/); }
  let tm;
  const found = [];
  while ((tm = TIME.exec(title)) && found.length < 2) {
    let mi = 0;
    if (tm[3]) mi = tm[3] === '半' ? 30 : parseInt(tm[3], 10);
    found.push({ h: +tm[2], mi, hint: tm[1] || null, text: tm[0] });
  }
  for (const f of found) { times.push(f); }
  for (const f of found) title = title.replace(f.text, ' ');

  const toH24 = (t, startH) => {
    if (t.fixed) return t.h;
    let h = t.h;
    const pm = /午後|昼|夜|夕方|夕|晩/.test(t.hint || '');
    const am = /午前|朝/.test(t.hint || '');
    if (pm && h < 12) h += 12;
    else if (am && h === 12) h = 0;
    else if (!pm && !am) {
      if (startH == null) { if (h >= 1 && h <= 6) h += 12; }   // 時間帯なし：1〜6時は午後とみなす
      else if (h < 12 && h + 12 <= 24 && h <= startH) h += 12; // 終了は開始より後に
    }
    return h;
  };

  let start = null, end = null;
  if (times.length) {
    const sh = toH24(times[0], null);
    start = { h: sh, mi: times[0].mi };
    if (times[1]) { end = { h: toH24(times[1], sh), mi: times[1].mi }; }
  }

  // 件名の整理
  title = title
    .replace(/(予定)?を?(入れて|いれて|追加して|登録して|お願いします|お願い|ください|入れといて)/g, ' ')
    .replace(/予定/g, ' ')
    .replace(/[〜~\-ー]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 4; i++) {
    title = title.replace(/^(から|まで|に|で|の|は|を|、|,|。|\s)+/, '').replace(/(から|まで|に|で|の|は|を|、|,|。|\s)+$/, '').trim();
  }
  if (!title) title = '予定';

  // 開始・終了の Date を組み立てる
  const base = date || day0;
  let startDt = null, endDt = null, allDay = false;
  if (start) {
    startDt = new Date(base.getFullYear(), base.getMonth(), base.getDate(), start.h, start.mi);
    if (end) endDt = new Date(base.getFullYear(), base.getMonth(), base.getDate(), end.h, end.mi);
    else endDt = new Date(startDt.getTime() + (durMin || 60) * 60000);
  } else {
    allDay = true;
    startDt = base; endDt = addDays(base, 1);
  }
  return { title, startDt, endDt, allDay, dateKnown: !!date, timeKnown: !!start };
}

function pad(n) { return String(n).padStart(2, '0'); }
function fmtG(d, allDay) {
  const ymd = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
  return allDay ? ymd : ymd + 'T' + pad(d.getHours()) + pad(d.getMinutes()) + '00';
}
function googleUrl(r) {
  const q = 'action=TEMPLATE&text=' + encodeURIComponent(r.title) +
    '&dates=' + fmtG(r.startDt, r.allDay) + '/' + fmtG(r.endDt, r.allDay) + '&ctz=Asia%2FTokyo';
  return 'https://calendar.google.com/calendar/render?' + q;
}
function describe(r) {
  const w = '日月火水木金土'[r.startDt.getDay()];
  const d = `${r.startDt.getFullYear()}/${r.startDt.getMonth() + 1}/${r.startDt.getDate()}(${w})`;
  if (r.allDay) return `${d} 終日`;
  const t = x => `${x.getHours()}:${pad(x.getMinutes())}`;
  return `${d} ${t(r.startDt)}〜${t(r.endDt)}`;
}

// スクショ等のOCR結果から予定を探す
function cleanOcr(text) {
  const CJK = '぀-ヿ㐀-鿿＀-￯';
  let s = text.replace(/\r/g, '');
  s = s.replace(new RegExp('([' + CJK + '])[ \\t]+', 'g'), '$1')
       .replace(new RegExp('[ \\t]+([' + CJK + '])', 'g'), '$1');
  s = s.replace(/(\d{1,2})[;；](\d{2})/g, '$1:$2');
  return s;
}
function parseFromOcr(text, now) {
  const s = cleanOcr(text);
  const lines = s.split('\n').map(l => l.trim()).filter(Boolean);
  const dateRe = /\d{1,2}月\d{1,2}日|\d{1,2}\/\d{1,2}(?!\d)|(今日|明日|明後日|来週|[月火水木金土日]曜)/;
  const stamp = l => /^(\d{1,2}\/\d{1,2}\s*)?\d{1,2}:\d{2}$/.test(l) || /^\d{1,2}\/\d{1,2}(\s*\(?[月火水木金土日]\)?)?$/.test(l); // チャットの送信時刻
  const ok = lines.map(l => !stamp(l));
  let i = lines.findIndex((l, k) => ok[k] && /(日時|日程|開始|予約|開催)/.test(l) && dateRe.test(l));
  if (i < 0) i = lines.findIndex((l, k) => ok[k] && /\d{1,2}月\d{1,2}日|今日|明日|明後日|来週|[月火水木金土日]曜/.test(l));
  if (i < 0) i = lines.findIndex((l, k) => ok[k] && dateRe.test(l));
  const win = i < 0 ? lines.join(' ') : lines.slice(i, i + 3).join(' ');
  const r = parseSpeech(win, now);
  const kw = /(予約|面接|面談|打ち合わせ|打合せ|会議|診察|ご案内|イベント|ライブ|開催|ミーティング)/;
  const cand = lines.find(l => kw.test(l) && l.length <= 40) || lines.find(l => l.length >= 3 && l.length <= 40 && !dateRe.test(l));
  if (cand) r.title = cand;
  r.ocrText = s;
  return r;
}

if (typeof module !== 'undefined') module.exports = { parseSpeech, parseFromOcr, googleUrl, describe };
