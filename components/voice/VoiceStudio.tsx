import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Mic, Play, Square, Loader, Download, CloudUpload, RefreshCw, Shuffle, Save, Copy, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { ApiKeys, Channel } from '../../types';
import { ELEVEN_MODELS, PREBUILT_VOICES, PROVIDER_LABEL, TtsLang, TtsProvider, VoiceProfile, defaultProfile, estimateCost, voiceDisplay, DEFAULT_STYLE } from '../../services/tts/voices';
import { ElevenVoice, geminiTtsModels, listElevenVoices, providerReady, synthesize } from '../../services/tts/providers';
import { Narration, NarrationFiles, buildFiles, failedChunks, narrationComplete, newNarration, runNarration, sampleText, synthChunk } from '../../services/tts/engine';
import { trimSilence, wavBlob } from '../../services/tts/audio';
import { clock } from '../../services/tts/subtitles';
import { ProjectVoice, STORAGE_RULES, saveChannelVoiceProfile, saveProjectVoice, uploadNarration } from '../../services/tts/storage';

type Toast = (m: string, t: 'success' | 'error' | 'info') => void;

interface Props {
    script: string;
    lang: TtsLang;
    title: string;
    channel: Channel | undefined;
    project?: { id: string; ownerId: string; voice?: ProjectVoice } | null;
    apiKeys: ApiKeys;
    canEditChannel: boolean;
    showToast: Toast;
    onClose: () => void;
    onVoiceSaved?: (v: ProjectVoice) => void;
}

// keeps finished narrations for this browser session, so closing the panel loses nothing
const cache = new Map<string, { n: Narration; files: NarrationFiles | null }>();

const slug = (s: string) => (s || 'giong-doc').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60) || 'giong-doc';
const save = (blob: Blob, name: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
const sel = 'w-full p-2 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm';
const btn = 'flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm hover:border-primary disabled:opacity-50';

export const VoiceStudio: React.FC<Props> = ({ script, lang, title, channel, project, apiKeys, canEditChannel, showToast, onClose, onVoiceSaved }) => {
    const key = `${project?.id || 'draft'}:${script.length}:${script.slice(0, 40)}`;
    const [profile, setProfile] = useState<VoiceProfile>(() => channel?.voiceProfile || defaultProfile(lang));
    const [geminiModels, setGeminiModels] = useState<string[]>([]);
    const [elevenVoices, setElevenVoices] = useState<ElevenVoice[] | null>(null);
    const [busy, setBusy] = useState('');
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const [notes, setNotes] = useState<string[]>([]);
    const [narration, setNarration] = useState<Narration | null>(() => cache.get(key)?.n || null);
    const [files, setFiles] = useState<NarrationFiles | null>(() => cache.get(key)?.files || null);
    const [audioUrl, setAudioUrl] = useState('');
    const [samples, setSamples] = useState<{ label: string; url: string }[]>([]);
    const [now, setNow] = useState(0);
    const [showRules, setShowRules] = useState(false);
    const stopRef = useRef({ stopped: false });
    const audioRef = useRef<HTMLAudioElement>(null);
    const cueRefs = useRef<Record<number, HTMLDivElement | null>>({});

    const chars = script.length;
    const minutes = chars / 15 / 60;
    const ready = providerReady(profile.provider, apiKeys);
    const set = (p: Partial<VoiceProfile>) => setProfile(x => ({ ...x, ...p }));

    useEffect(() => { if (profile.provider === 'gemini') geminiTtsModels(apiKeys).then(setGeminiModels); }, [profile.provider]);
    useEffect(() => {
        if (profile.provider !== 'elevenlabs' || elevenVoices || !providerReady('elevenlabs', apiKeys)) return;
        listElevenVoices(apiKeys).then(v => {
            setElevenVoices(v);
            if (!v.some(x => x.voice_id === profile.voice) && v[0]) set({ voice: v[0].voice_id, voiceLabel: v[0].name, model: profile.model?.startsWith('eleven') ? profile.model : 'eleven_v4' });
        }).catch(e => showToast(String(e?.message || e), 'error'));
    }, [profile.provider]);
    useEffect(() => {
        if (!files) { setAudioUrl(''); return; }
        const u = URL.createObjectURL(files.mp3); setAudioUrl(u);
        return () => URL.revokeObjectURL(u);
    }, [files]);
    useEffect(() => { cache.set(key, { n: narration as Narration, files }); }, [narration, files]);

    const switchProvider = (p: TtsProvider) => {
        if (p === 'elevenlabs') set({ provider: p, model: 'eleven_v4', voice: elevenVoices?.[0]?.voice_id || '', voiceLabel: elevenVoices?.[0]?.name });
        else set({ provider: p, model: undefined, voice: PREBUILT_VOICES.some(v => v.name === profile.voice) ? profile.voice : 'Charon', voiceLabel: undefined });
    };

    const pcmUrl = (pcm: Int16Array) => URL.createObjectURL(wavBlob(pcm));

    const sample = async () => {
        setBusy('Đang tạo đoạn nghe thử…');
        try {
            const r = await synthesize(sampleText(script, lang), profile, lang, apiKeys);
            setSamples([{ label: voiceDisplay(profile), url: pcmUrl(r.alignment ? r.pcm : trimSilence(r.pcm)) }]);
        } catch (e: any) { showToast(String(e?.message || e), 'error'); }
        finally { setBusy(''); }
    };

    const compare = async () => {
        const provs: TtsProvider[] = (['gemini', 'elevenlabs', 'google'] as TtsProvider[]).filter(p => providerReady(p, apiKeys));
        if (provs.length < 2) { showToast('Cần nhập key của ít nhất 2 nhà cung cấp trong Cài đặt để so sánh.', 'info'); return; }
        setBusy('Đang tạo đoạn nghe thử trên từng nhà cung cấp…');
        const text = sampleText(script, lang);
        const out: { label: string; url: string }[] = [];
        for (const p of provs) {
            try {
                let pr: VoiceProfile = p === profile.provider ? profile : { ...profile, provider: p, model: undefined, voice: PREBUILT_VOICES.some(v => v.name === profile.voice) ? profile.voice : 'Charon', voiceLabel: undefined };
                if (p === 'elevenlabs' && p !== profile.provider) {
                    const vs = elevenVoices || await listElevenVoices(apiKeys);
                    if (!elevenVoices) setElevenVoices(vs);
                    pr = { ...pr, voice: vs[0]?.voice_id || '', voiceLabel: vs[0]?.name, model: 'eleven_v4' };
                }
                const r = await synthesize(text, pr, lang, apiKeys);
                out.push({ label: voiceDisplay(pr), url: pcmUrl(r.alignment ? r.pcm : trimSilence(r.pcm)) });
                setSamples([...out]);
            } catch (e: any) { out.push({ label: `${PROVIDER_LABEL[p]} — lỗi: ${String(e?.message || e).slice(0, 80)}`, url: '' }); setSamples([...out]); }
        }
        setBusy('');
    };

    const finish = async (n: Narration) => {
        if (!narrationComplete(n)) { showToast(`Còn ${failedChunks(n).length} đoạn lỗi. Bấm "Tạo lại đoạn lỗi".`, 'error'); return; }
        setBusy('Đang ghép và nén MP3…');
        const f = await buildFiles(n, { title, lang, channel: channel?.name }, p => setBusy(`Đang nén MP3… ${Math.round(p * 100)}%`));
        setFiles(f);
        setBusy('');
        showToast(`Đã tạo giọng đọc ${clock(f.duration)} và phụ đề ${f.cues.length} dòng.`, 'success');
    };

    const runAll = async (n: Narration) => {
        stopRef.current = { stopped: false };
        setNarration(n); setFiles(null); setNotes([]);
        setBusy('Đang tạo giọng đọc…');
        setProgress({ done: n.audio.filter(a => a && !a.error).length, total: n.chunks.length });
        try {
            await runNarration(n, apiKeys, {
                signal: stopRef.current,
                onChunk: (done, total, note) => { setProgress({ done, total }); if (note) setNotes(x => [note, ...x].slice(0, 8)); },
            });
            setNarration({ ...n });
            if (stopRef.current.stopped) { setBusy(''); showToast('Đã dừng. Bấm "Tạo tiếp" để chạy phần còn lại.', 'info'); return; }
            await finish(n);
        } catch (e: any) { showToast(String(e?.message || e), 'error'); }
        finally { setBusy(''); }
    };

    const start = () => {
        if (narration && narration.profile.provider === profile.provider && narration.profile.voice === profile.voice && !narrationComplete(narration)) runAll(narration);
        else runAll(newNarration(script, profile, lang));
    };

    const redoChunk = async (i: number) => {
        if (!narration) return;
        setBusy(`Đang tạo lại đoạn ${i + 1}…`);
        try { narration.audio[i] = await synthChunk(narration, i, apiKeys); setNarration({ ...narration }); await finish(narration); }
        catch (e: any) { showToast(String(e?.message || e), 'error'); }
        finally { setBusy(''); }
    };

    const saveProfile = async () => {
        if (!channel) return;
        try { await saveChannelVoiceProfile(channel.ownerId, channel.id, { ...profile, updatedAt: new Date().toISOString() }); showToast(`Đã đặt giọng mặc định cho kênh "${channel.name}".`, 'success'); }
        catch (e: any) { showToast(`Không lưu được giọng của kênh: ${e?.message || e}`, 'error'); }
    };

    const base = slug(title);
    const upload = async () => {
        if (!files || !project || !channel) return;
        setBusy('Đang tải lên Firebase Storage…');
        try {
            const urls = await uploadNarration({ ownerId: project.ownerId, channelId: channel.id, projectId: project.id }, files, base);
            const v: ProjectVoice = { provider: narration!.profile.provider, voice: narration!.profile.voiceLabel || narration!.profile.voice, durationSec: +files.duration.toFixed(1), createdAt: new Date().toISOString(), ...urls };
            await saveProjectVoice(project.ownerId, project.id, v);
            onVoiceSaved?.(v);
            showToast('Đã lưu giọng đọc và phụ đề vào dự án.', 'success');
        } catch (e: any) { showToast(String(e?.message || e), 'error'); if (/quy tắc|Storage/i.test(String(e?.message))) setShowRules(true); }
        finally { setBusy(''); }
    };

    const cues = files?.cues || [];
    const activeCue = useMemo(() => cues.findIndex(c => now >= c.start && now < c.end), [now, cues]);
    useEffect(() => { if (activeCue >= 0) cueRefs.current[activeCue]?.scrollIntoView({ block: 'nearest' }); }, [activeCue]);
    const seek = (t: number) => { if (audioRef.current) { audioRef.current.currentTime = t; audioRef.current.play(); } };
    const chunkOfCue = (ci: number) => files?.sentences.find(s => s.index === cues[ci]?.sentence)?.chunk ?? -1;

    const voices = PREBUILT_VOICES;
    const failed = narration ? failedChunks(narration).filter(i => narration.audio[i]) : [];

    return (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" onClick={e => { e.stopPropagation(); onClose(); }}>
            <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-xl bg-light-card dark:bg-dark-card shadow-xl p-5 space-y-4" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2"><Mic size={20} className="text-primary" /><h3 className="text-lg font-bold">Tạo giọng đọc</h3></div>
                    <div className="flex items-center gap-3">
                        <span className="text-xs text-gray-500">{title.slice(0, 50)} · {chars.toLocaleString('vi-VN')} ký tự · ~{Math.round(minutes)} phút</span>
                        <button onClick={onClose} className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700"><X size={18} /></button>
                    </div>
                </div>

                {project?.voice?.audioUrl && !files && (
                    <div className="p-3 rounded-lg bg-green-500/10 border border-green-500/30 text-sm space-y-2">
                        <div className="flex items-center gap-2"><CheckCircle2 size={15} className="text-green-600" /> Dự án đã có giọng đọc: {project.voice.voice} · {clock(project.voice.durationSec)} · {new Date(project.voice.createdAt).toLocaleString('vi-VN')}</div>
                        <audio controls src={project.voice.audioUrl} className="w-full" />
                        <div className="flex gap-3 text-xs">{project.voice.srtUrl && <a href={project.voice.srtUrl} target="_blank" rel="noreferrer" className="underline text-primary">Phụ đề SRT</a>}{project.voice.timingUrl && <a href={project.voice.timingUrl} target="_blank" rel="noreferrer" className="underline text-primary">Mốc thời gian JSON</a>}</div>
                    </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                    <label className="text-xs text-gray-500 space-y-1">Nhà cung cấp
                        <select value={profile.provider} onChange={e => switchProvider(e.target.value as TtsProvider)} className={sel}>
                            {(['gemini', 'elevenlabs', 'google'] as TtsProvider[]).map(p => <option key={p} value={p}>{PROVIDER_LABEL[p]}{providerReady(p, apiKeys) ? '' : ' — chưa có key'}</option>)}
                        </select>
                    </label>
                    <label className="text-xs text-gray-500 space-y-1">Giọng
                        {profile.provider === 'elevenlabs' ? (
                            <select value={profile.voice} onChange={e => { const v = elevenVoices?.find(x => x.voice_id === e.target.value); set({ voice: e.target.value, voiceLabel: v?.name }); }} className={sel}>
                                {!elevenVoices && <option>Đang tải giọng…</option>}
                                {elevenVoices?.map(v => <option key={v.voice_id} value={v.voice_id}>{v.name}{v.labels?.gender ? ` (${v.labels.gender === 'male' ? 'nam' : v.labels.gender === 'female' ? 'nữ' : v.labels.gender})` : ''}{v.category === 'cloned' ? ' · giọng nhân bản' : ''}</option>)}
                            </select>
                        ) : (
                            <select value={profile.voice} onChange={e => set({ voice: e.target.value })} className={sel}>
                                {['nam', 'nữ'].map(g => <optgroup key={g} label={`Giọng ${g}`}>{voices.filter(v => v.gender === g).map(v => <option key={v.name} value={v.name}>{v.name} — {v.tone}</option>)}</optgroup>)}
                            </select>
                        )}
                    </label>
                    <label className="text-xs text-gray-500 space-y-1">Mô hình
                        {profile.provider === 'elevenlabs' ? (
                            <select value={profile.model || 'eleven_v4'} onChange={e => set({ model: e.target.value })} className={sel}>{ELEVEN_MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
                        ) : profile.provider === 'gemini' ? (
                            <select value={profile.model || ''} onChange={e => set({ model: e.target.value || undefined })} className={sel}>
                                <option value="">Tự chọn mới nhất</option>{geminiModels.map(m => <option key={m} value={m}>{m}</option>)}
                            </select>
                        ) : <select disabled className={sel}><option>Chirp 3 HD</option></select>}
                    </label>
                    <label className="text-xs text-gray-500 space-y-1">Tốc độ
                        <select value={profile.speed} onChange={e => set({ speed: +e.target.value })} className={sel}>{[0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15].map(s => <option key={s} value={s}>{s}x</option>)}</select>
                    </label>
                </div>
                {profile.provider === 'gemini' && (
                    <label className="block text-xs text-gray-500 space-y-1">Phong cách đọc (Gemini làm theo lời dặn này)
                        <input value={profile.style} onChange={e => set({ style: e.target.value })} placeholder={DEFAULT_STYLE[lang]} className={sel} />
                    </label>
                )}
                {!ready && <p className="text-sm text-yellow-700 dark:text-yellow-300 flex items-center gap-2"><AlertTriangle size={15} /> Chưa có API key cho {PROVIDER_LABEL[profile.provider]}. Vào Cài đặt để nhập.</p>}

                <div className="flex flex-wrap gap-2">
                    <button onClick={sample} disabled={!!busy || !ready} className={btn}><Play size={15} /> Nghe thử 30 giây</button>
                    <button onClick={compare} disabled={!!busy} className={btn}><Shuffle size={15} /> So sánh các nhà cung cấp</button>
                    {canEditChannel && channel && <button onClick={saveProfile} disabled={!!busy} className={btn} title="Mọi video của kênh dùng giọng này"><Save size={15} /> Đặt làm giọng của kênh</button>}
                    <button onClick={start} disabled={!!busy || !ready || !script.trim()} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-50">
                        <Mic size={15} /> {narration && !narrationComplete(narration) && narration.audio.some(a => a) ? 'Tạo tiếp' : 'Tạo cả bài'} · ước tính {estimateCost(profile, chars).toFixed(2)} USD
                    </button>
                </div>
                {channel?.voiceProfile && <p className="text-xs text-gray-500">Giọng của kênh: {voiceDisplay(channel.voiceProfile)}</p>}

                {samples.length > 0 && (
                    <div className="space-y-2">{samples.map((s, i) => (
                        <div key={i} className="flex items-center gap-3 text-sm"><span className="w-56 shrink-0 truncate" title={s.label}>{s.label}</span>{s.url ? <audio controls src={s.url} className="flex-1 h-9" /> : null}</div>
                    ))}</div>
                )}

                {(busy || progress) && (
                    <div className="space-y-1.5">
                        <div className="flex justify-between text-sm">
                            <span className="flex items-center gap-2">{busy && <Loader size={14} className="animate-spin" />}{busy || 'Xong'}{progress ? ` · ${progress.done}/${progress.total} đoạn` : ''}</span>
                            {busy === 'Đang tạo giọng đọc…' && <button onClick={() => { stopRef.current.stopped = true; }} className="flex items-center gap-1 text-xs text-red-600"><Square size={12} /> Dừng</button>}
                        </div>
                        {progress && <div className="h-1.5 rounded bg-gray-200 dark:bg-gray-700"><div className="h-1.5 rounded bg-primary transition-all" style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }} /></div>}
                        {notes.map((n, i) => <div key={i} className="text-xs text-gray-500">{n}</div>)}
                        {!busy && failed.length > 0 && <button onClick={() => runAll(narration!)} className={btn}><RefreshCw size={14} /> Tạo lại {failed.length} đoạn lỗi</button>}
                    </div>
                )}

                {files && audioUrl && (
                    <div className="space-y-3">
                        <audio ref={audioRef} controls src={audioUrl} onTimeUpdate={e => setNow((e.target as HTMLAudioElement).currentTime)} className="w-full" />
                        <div className="max-h-64 overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-800 text-sm">
                            {cues.map((c, i) => (
                                <div key={i} ref={el => { cueRefs.current[i] = el; }} onClick={() => seek(c.start)}
                                    className={`group flex gap-3 px-3 py-1.5 cursor-pointer ${i === activeCue ? 'bg-primary/10 text-primary' : 'hover:bg-gray-50 dark:hover:bg-gray-800'}`}>
                                    <span className="text-xs text-gray-500 w-14 shrink-0 pt-0.5">{clock(c.start)}</span>
                                    <span className="flex-1 whitespace-pre-line">{c.text}</span>
                                    <button onClick={e => { e.stopPropagation(); const ch = chunkOfCue(i); if (ch >= 0) redoChunk(ch); }} disabled={!!busy}
                                        className="opacity-0 group-hover:opacity-100 text-xs text-gray-500 hover:text-primary shrink-0" title="Đọc sai? Tạo lại riêng đoạn chứa câu này">Tạo lại đoạn</button>
                                </div>
                            ))}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <button onClick={() => save(files.mp3, `${base}.mp3`)} className={btn}><Download size={15} /> {base}.mp3 · {(files.mp3.size / 1048576).toFixed(1)} MB</button>
                            <button onClick={() => save(new Blob([files.srt], { type: 'application/x-subrip' }), `${base}.srt`)} className={btn}><Download size={15} /> Phụ đề .srt</button>
                            <button onClick={() => save(new Blob([files.timing], { type: 'application/json' }), `${base}.json`)} className={btn}><Download size={15} /> Mốc thời gian .json</button>
                            <button onClick={() => save(new Blob([script], { type: 'text/plain' }), `${base}.txt`)} className={btn}><Download size={15} /> Kịch bản .txt</button>
                            {project && channel && <button onClick={upload} disabled={!!busy} className={btn}><CloudUpload size={15} /> Lưu vào dự án</button>}
                        </div>
                        <p className="text-xs text-gray-500">Thời lượng {clock(files.duration)} · {files.cues.length} dòng phụ đề · bấm một dòng để nghe lại đoạn đó.</p>
                    </div>
                )}

                <div className="text-xs text-gray-500 flex flex-wrap items-center gap-3">
                    <span>Âm thanh được tạo và ghép ngay trên trình duyệt; đừng đóng tab khi đang tạo.</span>
                    <button onClick={() => setShowRules(!showRules)} className="underline">Quy tắc Storage</button>
                </div>
                {showRules && (
                    <div className="space-y-2">
                        <p className="text-xs">Để "Lưu vào dự án" chạy được: Firebase Console → Storage → Bắt đầu (lần đầu) → tab Rules → dán quy tắc dưới đây → Publish.</p>
                        <pre className="text-[11px] p-3 rounded bg-gray-100 dark:bg-gray-800 overflow-x-auto">{STORAGE_RULES}</pre>
                        <button onClick={() => navigator.clipboard.writeText(STORAGE_RULES).then(() => showToast('Đã sao chép quy tắc Storage.', 'success'))} className={btn}><Copy size={14} /> Sao chép quy tắc</button>
                    </div>
                )}
            </div>
        </div>
    );
};

