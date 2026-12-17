// Vercel 서버리스 함수: YouTube 영상 정보 + 자막(transcript)
// GET /api/youtube?id=<11자리 영상ID>&lang=ko
// 브라우저는 CORS 때문에 YouTube 자막을 직접 받을 수 없어 이 함수가 대신 가져옵니다.
// YouTube 내부 구조가 바뀌면 동작하지 않을 수 있습니다(비공식 방식).

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function parseTimedText(xml) {
  const segs = [];
  // 형식 1: <text start="1.23" dur="2.5">...</text>
  for (const m of xml.matchAll(/<text start="([\d.]+)"(?: dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g)) {
    segs.push({ start: +m[1], dur: +(m[2] || 0), text: decodeEntities(m[3].replace(/<[^>]+>/g, '')) });
  }
  if (segs.length) return segs;
  // 형식 3(srv3): <p t="1230" d="2500">...<s>..</s></p>
  for (const m of xml.matchAll(/<p t="(\d+)"(?: d="(\d+)")?[^>]*>([\s\S]*?)<\/p>/g)) {
    const text = decodeEntities(m[3].replace(/<[^>]+>/g, '')).trim();
    if (text) segs.push({ start: +m[1] / 1000, dur: +(m[2] || 0) / 1000, text });
  }
  return segs;
}

function extractJson(html, marker) {
  const i = html.indexOf(marker);
  if (i < 0) return null;
  const start = html.indexOf('{', i);
  let depth = 0, inStr = false, esc = false;
  for (let j = start; j < html.length; j++) {
    const c = html[j];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) { try { return JSON.parse(html.slice(start, j + 1)); } catch (e) { return null; } }
  }
  return null;
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.query.ping) return res.status(200).json({ ok: true });

  const id = String(req.query.id || '');
  const lang = String(req.query.lang || 'ko');
  if (!/^[\w-]{11}$/.test(id)) return res.status(400).json({ error: '영상 ID가 올바르지 않습니다' });

  try {
    const watch = await fetch(`https://www.youtube.com/watch?v=${id}&hl=ko`, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.8', Cookie: 'CONSENT=YES+1' },
    }).then(r => r.text());

    const initial = extractJson(watch, 'ytInitialPlayerResponse') || {};
    let captions = initial.captions;

    // 웹 페이지의 자막 주소가 막힌 경우를 대비해 Android 클라이언트 player API도 시도
    const key = (watch.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1];
    if (key) {
      try {
        const r = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${key}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
          body: JSON.stringify({ context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', hl: 'ko' } }, videoId: id }),
        });
        if (r.ok) { const p = await r.json(); if (p.captions) captions = p.captions; }
      } catch (e) { /* 웹 페이지 정보로 계속 */ }
    }

    const vd = initial.videoDetails || {};
    const mf = (initial.microformat && initial.microformat.playerMicroformatRenderer) || {};
    const tracks = (captions && captions.playerCaptionsTracklistRenderer && captions.playerCaptionsTracklistRenderer.captionTracks) || [];
    const pick = tracks.find(t => t.languageCode === lang && t.kind !== 'asr')
      || tracks.find(t => t.languageCode === lang)
      || tracks.find(t => t.kind !== 'asr')
      || tracks[0];

    let segments = [];
    if (pick) {
      const url = pick.baseUrl.replace(/&fmt=[^&]*/, '');
      const xml = await fetch(url, { headers: { 'User-Agent': UA } }).then(r => r.text());
      segments = parseTimedText(xml);
    }

    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
    return res.status(200).json({
      id,
      title: vd.title || mf.title && mf.title.simpleText || '',
      author: vd.author || mf.ownerChannelName || '',
      lengthSeconds: vd.lengthSeconds || mf.lengthSeconds || '',
      viewCount: vd.viewCount || '',
      publishDate: mf.publishDate || mf.uploadDate || '',
      description: vd.shortDescription || '',
      language: pick ? pick.languageCode : '',
      languageName: pick && pick.name ? (pick.name.simpleText || (pick.name.runs || []).map(r => r.text).join('')) : '',
      isAuto: pick ? pick.kind === 'asr' : false,
      tracks: tracks.map(t => t.languageCode + (t.kind === 'asr' ? '(자동)' : '')),
      segments,
    });
  } catch (e) {
    return res.status(502).json({ error: 'YouTube에서 정보를 가져오지 못했습니다: ' + e.message });
  }
};
