// Vercel serverless function: GET /api/transcript?v=<videoId>&lang=vi
// Returns the public caption track (manual first, then auto-generated) of a YouTube video as plain text.
// Runs server-side because YouTube does not allow these requests from the browser (CORS).

const CLIENTS = [
    { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 34, userAgent: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip' },
    { clientName: 'WEB', clientVersion: '2.20250101.00.00', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' },
];

const decode = (s) => s
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

async function captionTracks(videoId) {
    let lastError = '';
    for (const c of CLIENTS) {
        try {
            const { userAgent, ...client } = c;
            const r = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'User-Agent': userAgent, 'Accept-Language': 'en-US,en;q=0.9' },
                body: JSON.stringify({ context: { client: { ...client, hl: 'en', gl: 'US' } }, videoId }),
            });
            if (!r.ok) { lastError = `player ${c.clientName} ${r.status}`; continue; }
            const j = await r.json();
            const tracks = j?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
            if (tracks.length) return { tracks, title: j?.videoDetails?.title || '', lengthSeconds: Number(j?.videoDetails?.lengthSeconds || 0) };
            lastError = j?.playabilityStatus?.reason || j?.playabilityStatus?.status || `no captions (${c.clientName})`;
        } catch (e) { lastError = String(e?.message || e); }
    }
    throw new Error(lastError || 'no captions');
}

function parseTimedText(xml) {
    // srv3 (<p t="" d=""><s>..</s></p>) or classic (<text start="" dur="">..</text>)
    const out = [];
    const re = /<(p|text)\b([^>]*)>([\s\S]*?)<\/\1>/g;
    let m;
    while ((m = re.exec(xml))) {
        const attrs = m[2];
        const t = /\bt="(\d+)"/.exec(attrs) ? Number(/\bt="(\d+)"/.exec(attrs)[1]) / 1000 : Number((/\bstart="([\d.]+)"/.exec(attrs) || [0, 0])[1]);
        const text = decode(m[3].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
        if (text) out.push({ t, text });
    }
    return out;
}

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    if (req.method === 'OPTIONS') return res.status(204).end();
    const videoId = String(req.query?.v || '').trim();
    const lang = String(req.query?.lang || '').trim();
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return res.status(400).json({ error: 'invalid video id' });
    try {
        const { tracks, title, lengthSeconds } = await captionTracks(videoId);
        const score = (tr) => (tr.kind === 'asr' ? 0 : 10) + (lang && tr.languageCode?.startsWith(lang) ? 5 : 0);
        const track = [...tracks].sort((a, b) => score(b) - score(a))[0];
        const url = track.baseUrl.replace(/&fmt=[^&]*/, '');
        const r = await fetch(url, { headers: { 'User-Agent': CLIENTS[1].userAgent } });
        const xml = await r.text();
        const segments = parseTimedText(xml);
        if (!segments.length) return res.status(404).json({ error: 'empty caption track' });
        res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
        return res.status(200).json({
            videoId, title, lengthSeconds,
            language: track.languageCode, auto: track.kind === 'asr',
            text: segments.map(s => s.text).join('\n'),
            segments: segments.length,
        });
    } catch (e) {
        return res.status(502).json({ error: String(e?.message || e) });
    }
}
