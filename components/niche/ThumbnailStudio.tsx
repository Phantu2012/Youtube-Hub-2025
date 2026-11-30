import React, { useEffect, useRef, useState } from 'react';
import { Wand2, Loader, Download, Upload, Copy, Image as ImageIcon } from 'lucide-react';
import { AIProvider, ApiKeys } from '../../types';
import { generateImageRaw } from '../../services/channelKitService';
import { DEFAULT_STYLE, TextPosition, ThumbTextStyle, composeThumbnail } from '../../services/thumbnailMaker';
import { ThumbStyle, thumbFullPrompt } from '../../services/thumbStyle';

interface Props {
    line1: string;
    line2: string;
    imagePrompt: string;
    apiKeys: ApiKeys;
    provider: AIProvider;
    showToast: (m: string, t: 'success' | 'error' | 'info') => void;
    onChange?: (dataUrl: string) => void;
    fileName?: string;
    thumbStyle?: ThumbStyle;   // competitor style learned from its breakout thumbnails
}

export const ThumbnailStudio: React.FC<Props> = ({ line1, line2, imagePrompt, apiKeys, provider, showToast, onChange, fileName = 'thumbnail', thumbStyle }) => {
    const [prompt, setPrompt] = useState(imagePrompt);
    const [bg, setBg] = useState<string>('');
    const [style, setStyle] = useState<ThumbTextStyle>({ ...DEFAULT_STYLE, ...(thumbStyle?.textStyle || {}), line1, line2 });
    const [out, setOut] = useState('');
    const [busy, setBusy] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);

    useEffect(() => { setPrompt(imagePrompt); }, [imagePrompt]);
    useEffect(() => { setStyle(s => ({ ...s, line1, line2 })); }, [line1, line2]);
    useEffect(() => { if (thumbStyle) setStyle(s => ({ ...s, ...thumbStyle.textStyle })); }, [thumbStyle?.analysedAt]);

    useEffect(() => {
        if (!bg) return;
        let cancelled = false;
        const t = setTimeout(async () => {
            try { const url = await composeThumbnail(bg, style); if (!cancelled) { setOut(url); onChange?.(url); } }
            catch (e) { console.error(e); }
        }, 250);
        return () => { cancelled = true; clearTimeout(t); };
    }, [bg, style]);

    const generate = async () => {
        setBusy(true);
        try {
            const side = style.position === 'right' ? 'right' : style.position === 'bottom' ? 'bottom' : style.position === 'center' ? 'center' : 'left';
            const p = thumbStyle
                ? `${prompt}\nAbsolutely NO text, letters, logos or watermarks. Keep the ${side} area clean for the headline.${thumbStyle.negativePrompt ? `\nAvoid: ${thumbStyle.negativePrompt}` : ''}`
                : `${prompt}\nYouTube thumbnail background, 16:9, high contrast, dramatic lighting, sharp focus. Absolutely NO text, letters, logos or watermarks. Leave clean empty space on the ${style.position === 'right' ? 'right' : style.position === 'bottom' ? 'bottom' : style.position === 'center' ? 'center' : 'left'} side for a headline.`;
            setBg(await generateImageRaw(p, '16:9', apiKeys, provider));
        } catch (e: any) { showToast(e?.message || String(e), 'error'); }
        finally { setBusy(false); }
    };

    const upload = (f?: File) => {
        if (!f) return;
        const r = new FileReader();
        r.onload = () => setBg(String(r.result));
        r.readAsDataURL(f);
    };

    const set = (p: Partial<ThumbTextStyle>) => setStyle(s => ({ ...s, ...p }));
    const inputCls = 'w-full p-2 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm';

    return (
        <div className="space-y-3">
            <label className="block text-sm space-y-1">
                <span className="text-xs text-gray-500">Prompt ảnh nền (tiếng Anh, không có chữ){thumbStyle ? ` · theo phong cách học từ ${thumbStyle.sources.length} thumbnail bùng nổ của đối thủ` : ''}</span>
                <textarea value={prompt} onChange={e => setPrompt(e.target.value)} rows={thumbStyle ? 7 : 3} className={inputCls} />
            </label>
            <div className="flex flex-wrap gap-2">
                <button onClick={generate} disabled={busy || !prompt.trim()} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-60">
                    {busy ? <Loader size={15} className="animate-spin" /> : <Wand2 size={15} />} {bg ? 'Tạo ảnh nền khác' : 'Tạo ảnh nền'}
                </button>
                <button onClick={() => fileRef.current?.click()} className="flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm"><Upload size={15} /> Dùng ảnh của tôi</button>
                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => upload(e.target.files?.[0])} />
                <button onClick={async () => { try { await navigator.clipboard.writeText(thumbFullPrompt(prompt, thumbStyle, style.line1, style.line2)); showToast('Đã sao chép prompt đầy đủ (kèm chữ) để dán vào tool tạo ảnh khác.', 'success'); } catch { showToast('Không sao chép được.', 'error'); } }} title="Prompt hoàn chỉnh gồm cả chữ trên thumbnail, dán thẳng vào Nano Banana / ChatGPT / Midjourney" className="flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm"><Copy size={15} /> Copy prompt đầy đủ (có chữ)</button>
                {out && <a href={out} download={`${fileName}-1280x720.jpg`} className="flex items-center gap-2 px-3 py-2 rounded-lg border border-primary text-primary text-sm font-semibold"><Download size={15} /> Tải thumbnail</a>}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                <label className="space-y-1"><span className="text-xs text-gray-500">Dòng chữ 1</span><input value={style.line1} onChange={e => set({ line1: e.target.value })} className={inputCls} /></label>
                <label className="space-y-1"><span className="text-xs text-gray-500">Dòng chữ 2</span><input value={style.line2} onChange={e => set({ line2: e.target.value })} className={inputCls} /></label>
                <label className="space-y-1"><span className="text-xs text-gray-500">Vị trí chữ</span>
                    <select value={style.position} onChange={e => set({ position: e.target.value as TextPosition })} className={inputCls}>
                        <option value="left">Bên trái</option><option value="right">Bên phải</option><option value="center">Giữa</option><option value="bottom">Phía dưới</option>
                    </select></label>
                <label className="space-y-1"><span className="text-xs text-gray-500">Cỡ chữ ({style.sizePct}%)</span>
                    <input type="range" min={8} max={24} value={style.sizePct} onChange={e => set({ sizePct: +e.target.value })} className="w-full" /></label>
                <div className="flex items-center gap-3 col-span-full">
                    <label className="flex items-center gap-1 text-xs">Màu dòng 1 <input type="color" value={style.color1} onChange={e => set({ color1: e.target.value })} /></label>
                    <label className="flex items-center gap-1 text-xs">Màu dòng 2 <input type="color" value={style.color2} onChange={e => set({ color2: e.target.value })} /></label>
                    <label className="flex items-center gap-1 text-xs">Viền <input type="color" value={style.stroke} onChange={e => set({ stroke: e.target.value })} /></label>
                    <select value={style.font} onChange={e => set({ font: e.target.value })} className="p-1 rounded bg-gray-100 dark:bg-gray-800 text-xs">
                        <option value="Be Vietnam Pro">Be Vietnam Pro</option><option value="Anton">Anton</option><option value="Arial Black">Arial Black</option>
                    </select>
                    <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={style.shade} onChange={e => set({ shade: e.target.checked })} /> Nền tối sau chữ</label>
                </div>
            </div>

            {out ? <img src={out} alt="thumbnail" className="w-full max-w-2xl rounded-lg border" />
                : <div className="w-full max-w-2xl aspect-video rounded-lg border-2 border-dashed border-gray-300 dark:border-gray-600 flex flex-col items-center justify-center text-sm text-gray-500"><ImageIcon size={28} /> Tạo ảnh nền hoặc tải ảnh lên để xem thumbnail 1280×720</div>}
            <p className="text-xs text-gray-500">Chữ do app vẽ nên luôn đúng dấu tiếng Việt. File JPG 1280×720, dưới 2 MB đúng chuẩn YouTube.</p>
        </div>
    );
};
