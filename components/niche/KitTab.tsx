import React, { useEffect, useState } from 'react';
import { Copy, Download, Loader, Trash2, Wand2, CheckCircle2, XCircle, HelpCircle, PlusCircle, Image as ImageIcon, AlertTriangle, RefreshCw, Rocket } from 'lucide-react';
import { AIModel, AIProvider, ApiKeys } from '../../types';
import { NicheData } from './useWatchlist';
import { BrandImageResult, avatarText, composeAvatarPrompt, composeBannerPrompt, kitName, makeBrandImage } from '../../services/brandImages';
import {
    AVATAR_SIZE, BANNER_SAFE, BANNER_SIZE, ChannelKit, DESCRIPTION_MAX, KitMarket, TAGS_MAX,
    checkHandles, fullDescription, kitToText, tagsLength, rewriteKitForName, normalizeHandle, isValidHandle,
} from '../../services/channelKitService';

type Toast = (message: string, type: 'success' | 'error' | 'info') => void;

const copy = (text: string, showToast: Toast, what = 'nội dung') => {
    navigator.clipboard?.writeText(text).then(() => showToast(`Đã sao chép ${what}.`, 'success'), () => showToast('Trình duyệt không cho sao chép.', 'error'));
};

const CopyBtn: React.FC<{ text: string; showToast: Toast; what?: string }> = ({ text, showToast, what }) => (
    <button onClick={() => copy(text, showToast, what)} title="Sao chép" className="p-1.5 rounded hover:bg-gray-200 dark:hover:bg-gray-700 shrink-0"><Copy size={15} /></button>
);

const Box: React.FC<{ title: string; right?: React.ReactNode; children: React.ReactNode }> = ({ title, right, children }) => (
    <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm space-y-2">
        <div className="flex items-center justify-between gap-2"><h4 className="font-bold">{title}</h4><div className="flex items-center gap-1 text-xs text-gray-500">{right}</div></div>
        {children}
    </div>
);

const Meter: React.FC<{ used: number; max: number }> = ({ used, max }) => (
    <span className={used > max ? 'text-red-500 font-semibold' : ''}>{used}/{max} ký tự</span>
);

/** Banner as each device shows it: TV = whole image, desktop = 2560x423 band, phone = 1546x423 centre. */
const BannerPreview: React.FC<{ src: string }> = ({ src }) => {
    const crop = (wPct: number, hPct: number, label: string, width: string) => (
        <div className="space-y-1">
            <div className="relative overflow-hidden rounded border border-gray-300 dark:border-gray-600" style={{ width, aspectRatio: `${2560 * wPct} / ${1440 * hPct}` }}>
                <img src={src} alt={label} className="absolute max-w-none" style={{ width: `${100 / wPct}%`, left: `${-((1 - wPct) / 2) * (100 / wPct)}%`, top: `${-((1 - hPct) / 2) * (100 / hPct)}%` }} />
            </div>
            <div className="text-[11px] text-gray-500">{label}</div>
        </div>
    );
    return (
        <div className="space-y-2">
            {crop(1, 1, 'TV: thấy toàn bộ ảnh', '100%')}
            {crop(1, 423 / 1440, 'Máy tính: dải giữa 2560×423', '100%')}
            {crop(1546 / 2560, 423 / 1440, 'Điện thoại: chỉ thấy vùng 1546×423 ở giữa', '62%')}
        </div>
    );
};

/** Avatar as YouTube shows it: round, at real sizes. */
const AvatarPreview: React.FC<{ src: string }> = ({ src }) => (
    <div className="flex items-end gap-4">
        {[128, 98, 48, 32].map(px => (
            <div key={px} className="text-center space-y-1">
                <img src={src} alt="avatar" className="rounded-full object-cover border border-gray-300 dark:border-gray-600" style={{ width: px, height: px }} />
                <div className="text-[11px] text-gray-500">{px}px</div>
            </div>
        ))}
        <span className="text-[11px] text-gray-500 pb-5">Cỡ thật trên YouTube: 98px (trang kênh), 48px và 32px (bình luận, điện thoại)</span>
    </div>
);

const PromptRow: React.FC<{ label: string; text: string; showToast: Toast }> = ({ label, text, showToast }) => text ? (
    <div className="flex gap-2 items-start">
        <div className="flex-1 min-w-0">
            <div className="text-xs text-gray-500">{label}</div>
            <div className="text-sm font-mono bg-gray-100 dark:bg-gray-800 rounded p-2 whitespace-pre-wrap break-words">{text}</div>
        </div>
        <CopyBtn text={text} showToast={showToast} what="prompt" />
    </div>
) : null;

const saveDataUrl = (dataUrl: string, name: string) => {
    const a = document.createElement('a');
    a.href = dataUrl; a.download = name; document.body.appendChild(a); a.click(); a.remove();
};

const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'kenh';

interface Props {
    data: NicheData;
    apiKeys: ApiKeys;
    selectedProvider: AIProvider;
    showToast: Toast;
    openId: string | null;
    setOpenId: (id: string | null) => void;
    onCreateInHub: (kit: ChannelKit, nameIndex: number, asAnotherChannel?: boolean) => Promise<string | null>;
    onUpdateInHub?: (kit: ChannelKit, nameIndex: number, targetChannelId?: string) => Promise<void>;
    hubChannels?: { id: string; name: string }[];
    selectedModel?: AIModel;
}

export const KitTab: React.FC<Props> = ({ data, apiKeys, selectedProvider, selectedModel, showToast, openId, setOpenId, onCreateInHub, onUpdateInHub, hubChannels = [] }) => {
    const kit = data.kits.find(k => k.id === openId) || data.kits[0] || null;
    const [nameIdx, setNameIdx] = useState(0);
    const [checking, setChecking] = useState(false);
    const [imgBusy, setImgBusy] = useState<'avatar' | 'banner' | null>(null);
    const [imgStep, setImgStep] = useState('');
    const [imgNote, setImgNote] = useState<Record<string, BrandImageResult | undefined>>({});
    const [images, setImages] = useState<Record<string, { avatar?: string; banner?: string }>>({});
    const [creating, setCreating] = useState(false);
    const [rewriting, setRewriting] = useState('');
    const [customName, setCustomName] = useState('');
    const [customHandle, setCustomHandle] = useState('');
    const [handleTouched, setHandleTouched] = useState(false);
    const ytKey = apiKeys.youtube || '';

    useEffect(() => { setNameIdx(kit?.chosenIndex ?? 0); setCustomName(''); setCustomHandle(''); setHandleTouched(false); }, [kit?.id]);

    if (!kit) {
        return <div className="text-center text-sm text-gray-500 py-10">Chưa có bộ khởi tạo nào. Bấm "Lập kênh mới" trên thẻ kênh ở tab Tìm ngách (hoặc trong Theo dõi đối thủ / Công thức).</div>;
    }
    const imgs = images[kit.id] || {};
    const picked = kit.names[kit.chosenIndex ?? nameIdx] || kit.names[0];

    const contentFor = kit.chosenIndex ?? 0;   // name the current content was written for

    /** Choose a name → rewrite every component of the kit for it. */
    const chooseName = async (idx: number, base: ChannelKit = kit) => {
        setNameIdx(idx);
        if (idx === (base.chosenIndex ?? 0) && base === kit) return;
        if (!(apiKeys as any)[selectedProvider]) { showToast(`Cần API key ${selectedProvider} để viết lại.`, 'error'); setNameIdx(contentFor); return; }
        setRewriting(base.names[idx]?.name || '');
        try {
            const next = await rewriteKitForName(base, idx, { apiKeys, provider: selectedProvider, model: selectedModel || ('default' as any) });
            await data.saveKit(next);
            setImages(m => { const n = { ...m }; delete n[kit.id]; return n; });
            showToast(`Đã viết lại toàn bộ bộ khởi tạo theo tên "${next.names[idx].name}".`, 'success');
        } catch (e: any) {
            showToast(e?.message || String(e), 'error');
            setNameIdx(base.chosenIndex ?? 0);
            if (base !== kit) await data.saveKit(base);   // keep the typed name even if rewriting failed
        } finally { setRewriting(''); }
    };

    const useCustomName = async () => {
        const name = customName.trim();
        if (!name) return;
        const handle = normalizeHandle(customHandle || name);
        let entry: any = { name, handle, why: 'Tên do anh tự đặt', handleStatus: isValidHandle(handle) ? undefined : 'invalid' };
        if (ytKey && isValidHandle(handle)) { try { [entry] = await checkHandles([entry], ytKey); } catch { /* ignore */ } }
        const existing = kit.names.findIndex(n => n.name.toLowerCase() === name.toLowerCase());
        const names = existing >= 0 ? kit.names.map((n, i) => i === existing ? entry : n) : [...kit.names, entry];
        const custom = names.map((_, i) => (kit.custom?.[i] ?? false) || i === (existing >= 0 ? existing : names.length - 1));
        const base: ChannelKit = { ...kit, names, custom };
        setCustomName(''); setCustomHandle(''); setHandleTouched(false);
        await chooseName(existing >= 0 ? existing : names.length - 1, base);
    };

    const norm = (x: string) => (x || '').trim().toLowerCase();
    const hubChannel = hubChannels.find(c => c.id === kit.createdChannelId);          // channel this kit is attached to
    const newName = kit.names[contentFor]?.name || '';
    const sameNameChannel = hubChannels.find(c => c.id !== kit.createdChannelId && norm(c.name) === norm(newName));   // another channel already named so

    /** Renames the attached channel to the chosen name (or applies the kit to the given existing channel). */
    const syncHub = async (targetId?: string) => {
        if (!onUpdateInHub) return;
        const target = targetId ? hubChannels.find(c => c.id === targetId) : hubChannel;
        const msg = targetId
            ? `Áp dụng bộ khởi tạo (DNA, hồ sơ, ảnh, mô tả, tags) cho kênh "${target?.name}" đã có trong Hub?\nBộ khởi tạo sẽ gắn với kênh này; kênh "${hubChannel?.name || ''}" giữ nguyên.`
            : `Đổi kênh "${target?.name || ''}" thành "${newName}"?\nTên, DNA và hồ sơ của kênh "${target?.name || ''}" sẽ bị thay bằng bản viết cho "${newName}".`;
        if (!window.confirm(msg)) return;
        try {
            await onUpdateInHub(kit, contentFor, targetId);
            await data.saveKit({ ...kit, hubNameIndex: contentFor, ...(targetId ? { createdChannelId: targetId } : {}) });
            showToast(targetId ? `Đã áp dụng bộ khởi tạo cho kênh "${target?.name}".` : `Đã đổi kênh thành "${newName}".`, 'success');
        } catch (e: any) { showToast(e?.message || String(e), 'error'); }
    };

    const recheck = async () => {
        if (!ytKey) { showToast('Cần YouTube API key để kiểm tra handle.', 'error'); return; }
        setChecking(true);
        try { const names = await checkHandles(kit.names, ytKey); await data.saveKit({ ...kit, names }); }
        catch (e: any) { showToast(e?.message || String(e), 'error'); }
        finally { setChecking(false); }
    };

    const makeImage = async (kind: 'avatar' | 'banner', appText = false) => {
        setImgBusy(kind); setImgStep('');
        try {
            const r = await makeBrandImage(kind, kit, apiKeys, selectedProvider, setImgStep, appText);
            setImages(m => ({ ...m, [kit.id]: { ...(m[kit.id] || {}), [kind]: r.url } }));
            setImgNote(m => ({ ...m, [`${kit.id}:${kind}`]: r }));
            showToast(r.note, r.mode === 'ai' ? 'success' : 'info');
        } catch (e: any) { showToast(e?.message || String(e), 'error'); }
        finally { setImgBusy(null); setImgStep(''); }
    };

    const ImageActions: React.FC<{ kind: 'avatar' | 'banner' }> = ({ kind }) => {
        const r = imgNote[`${kit.id}:${kind}`];
        const url = imgs[kind];
        const file = kind === 'avatar' ? `avatar-${slug(picked?.name || '')}-800x800.png` : `banner-${slug(picked?.name || '')}-2560x1440.jpg`;
        return (
            <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => makeImage(kind)} disabled={!!imgBusy} className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-primary text-primary text-sm font-semibold disabled:opacity-60">
                        {imgBusy === kind ? <Loader size={14} className="animate-spin" /> : <Wand2 size={14} />} Tạo ảnh có chữ
                    </button>
                    <button onClick={() => makeImage(kind, true)} disabled={!!imgBusy} title="AI chỉ vẽ nền, app tự in chữ: đúng chính tả 100%" className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 text-sm disabled:opacity-60">Chữ do app in</button>
                    {url && <button onClick={() => saveDataUrl(url, file)} className="flex items-center gap-1 text-sm text-primary"><Download size={14} /> Tải ảnh</button>}
                </div>
                {imgBusy === kind && imgStep && <p className="text-xs text-gray-500">{imgStep}</p>}
                {r && <p className={`text-xs ${r.mode === 'ai' ? 'text-green-600' : 'text-gray-600 dark:text-gray-300'}`}>{r.note}</p>}
            </div>
        );
    };

    const exportTxt = () => {
        const blob = new Blob([kitToText(kit)], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        saveDataUrl(url, `bo-khoi-tao-${slug(picked?.name || kit.sourceChannelTitle)}.txt`);
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    };

    const createInHub = async () => {
        if (!picked) return;
        if (!window.confirm(`Tạo kênh "${picked.name}" trong Hub, kèm DNA kênh soạn sẵn từ phần định vị?`)) return;
        setCreating(true);
        try {
            const id = await onCreateInHub(kit, kit.chosenIndex ?? nameIdx);
            if (id) { await data.saveKit({ ...kit, createdChannelId: id, hubNameIndex: kit.chosenIndex ?? nameIdx }); showToast(`Đã tạo kênh "${picked.name}" trong Quản lý Kênh.`, 'success'); }
        } catch (e: any) { showToast(e?.message || String(e), 'error'); }
        finally { setCreating(false); }
    };

    /** Keeps the channel already made from this kit and makes one more channel with the name now chosen. */
    const createAnotherInHub = async () => {
        const n = kit.names[contentFor];
        if (!n) return;
        if (!window.confirm(`Tạo thêm kênh MỚI "${n.name}" trong Hub (kèm DNA, mô tả, tags theo tên này)?\n\nKênh đã tạo trước đó vẫn giữ nguyên. Bộ khởi tạo và các bước tiếp theo (Bộ máy kịch bản, Ý tưởng, Tự động hóa) sẽ chuyển sang kênh mới.`)) return;
        setCreating(true);
        try {
            const id = await onCreateInHub(kit, contentFor, true);
            if (id) { await data.saveKit({ ...kit, createdChannelId: id, hubNameIndex: contentFor }); showToast(`Đã tạo kênh mới "${n.name}" trong Hub. Kênh cũ vẫn giữ nguyên.`, 'success'); }
        } catch (e: any) { showToast(e?.message || String(e), 'error'); }
        finally { setCreating(false); }
    };

    const statusIcon = (s?: string) => s === 'free' ? <span className="flex items-center gap-1 text-green-600 text-xs"><CheckCircle2 size={14} /> còn trống</span>
        : s === 'taken' ? <span className="flex items-center gap-1 text-red-500 text-xs"><XCircle size={14} /> đã có người dùng</span>
        : s === 'invalid' ? <span className="flex items-center gap-1 text-red-500 text-xs"><XCircle size={14} /> không hợp lệ</span>
        : <span className="flex items-center gap-1 text-gray-500 text-xs"><HelpCircle size={14} /> chưa kiểm tra</span>;

    const desc = fullDescription(kit);

    return (
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-4">
            <div className="space-y-1">
                {data.kits.map(k => (
                    <div key={k.id} className={`flex items-center gap-1 rounded-lg ${kit.id === k.id ? 'bg-primary/10 text-primary' : 'hover:bg-gray-100 dark:hover:bg-gray-800'}`}>
                        <button onClick={() => setOpenId(k.id)} className="flex-1 text-left p-2 min-w-0">
                            <div className="font-semibold text-sm truncate flex items-center gap-1"><Rocket size={14} /> {k.names[0]?.name || 'Kênh mới'}</div>
                            <div className="text-xs text-gray-500 truncate">từ ngách "{k.sourceChannelTitle}" · {new Date(k.createdAt).toLocaleDateString('vi-VN')}</div>
                        </button>
                        <button onClick={() => { if (window.confirm('Xóa bộ khởi tạo này?')) data.removeKit(k.id); }} className="p-2 text-red-500 opacity-60 hover:opacity-100"><Trash2 size={14} /></button>
                    </div>
                ))}
            </div>

            <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h3 className="text-lg font-bold">Bộ khởi tạo kênh mới</h3>
                        <p className="text-xs text-gray-500">Ngách học từ "{kit.sourceChannelTitle}" · {kit.market === 'en' ? 'Kênh tiếng Anh' : 'Tiếng Việt + một phần tiếng Anh'}{kit.direction ? ` · Hướng: ${kit.direction}` : ''}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <button onClick={() => copy(kitToText(kit), showToast, 'toàn bộ')} className="flex items-center gap-1 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm"><Copy size={15} /> Sao chép tất cả</button>
                        <button onClick={exportTxt} className="flex items-center gap-1 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm"><Download size={15} /> Xuất .txt</button>
                        {kit.createdChannelId
                            ? <span className="flex items-center gap-1 px-3 py-2 rounded-lg bg-green-500/10 text-green-700 dark:text-green-300 text-sm"><CheckCircle2 size={15} /> Đã tạo trong Hub</span>
                            : <button onClick={createInHub} disabled={creating} className="flex items-center gap-1 px-3 py-2 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-60">
                                {creating ? <Loader size={15} className="animate-spin" /> : <PlusCircle size={15} />} Tạo kênh này trong Hub
                            </button>}
                    </div>
                </div>

                {kit.warnings.length > 0 && (
                    <div className="p-3 rounded-lg bg-yellow-500/10 border border-yellow-500/30 text-sm text-yellow-800 dark:text-yellow-200 space-y-1">
                        {kit.warnings.map((w, i) => <div key={i} className="flex gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {w}</div>)}
                    </div>
                )}

                <Box title="1. Tên kênh" right={<button onClick={recheck} disabled={checking} className="flex items-center gap-1 text-primary disabled:opacity-50">{checking ? <Loader size={13} className="animate-spin" /> : <RefreshCw size={13} />} Kiểm tra handle</button>}>
                    <div className="space-y-2">
                        {kit.names.map((n, i) => (
                            <label key={i} className={`flex items-start gap-3 p-2 rounded-lg border ${rewriting ? 'cursor-wait opacity-70' : 'cursor-pointer'} ${i === nameIdx ? 'border-primary bg-primary/5' : 'border-gray-200 dark:border-gray-700'}`}>
                                <input type="radio" className="mt-1" disabled={!!rewriting} checked={i === nameIdx} onChange={() => chooseName(i)} />
                                <div className="flex-1 min-w-0 text-sm">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-bold">{n.name}</span>
                                        <span className="text-gray-500">@{n.handle}</span>
                                        {kit.custom?.[i] && <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300">tự đặt</span>}
                                        {i === contentFor && <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-500/15 text-green-700 dark:text-green-300">nội dung đang viết cho tên này</span>}
                                        {statusIcon(n.handleStatus)}
                                    </div>
                                    <div className="text-gray-500 text-xs">{n.why}</div>
                                </div>
                                <CopyBtn text={n.name} showToast={showToast} what="tên kênh" />
                                <CopyBtn text={`@${n.handle}`} showToast={showToast} what="handle" />
                            </label>
                        ))}
                    </div>
                    <div className="rounded-lg border border-dashed border-primary/50 p-3 space-y-2">
                        <div className="text-sm font-semibold">Hoặc tự đặt tên kênh</div>
                        <div className="flex flex-col md:flex-row gap-2">
                            <input value={customName} disabled={!!rewriting}
                                onChange={e => { setCustomName(e.target.value); if (!handleTouched) setCustomHandle(normalizeHandle(e.target.value)); }}
                                onKeyDown={e => { if (e.key === 'Enter') useCustomName(); }}
                                placeholder="Gõ tên kênh của anh, VD: Sử Việt Kỳ Thú" className="flex-1 p-2 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm" />
                            <div className="flex items-center gap-1 md:w-56">
                                <span className="text-gray-500 text-sm">@</span>
                                <input value={customHandle} disabled={!!rewriting} onChange={e => { setCustomHandle(normalizeHandle(e.target.value)); setHandleTouched(true); }}
                                    placeholder="handle" className="flex-1 p-2 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm" />
                            </div>
                            <button onClick={useCustomName} disabled={!customName.trim() || !!rewriting} className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-60">
                                <Wand2 size={15} /> Dùng tên này
                            </button>
                        </div>
                    </div>
                    {rewriting && <p className="text-sm text-primary flex items-center gap-2"><Loader size={14} className="animate-spin" /> Đang viết lại toàn bộ (avatar, ảnh bìa, màu, mô tả, hashtag, từ khóa, tags, định vị) theo tên "{rewriting}"… khoảng 20–40 giây.</p>}
                    <p className="text-xs text-gray-500">Chọn tên nào thì toàn bộ bộ khởi tạo được viết lại theo tên đó. Handle "còn trống" là tại lúc kiểm tra; hãy đăng ký sớm trên YouTube.</p>
                    {kit.createdChannelId && onUpdateInHub && (kit.hubNameIndex ?? 0) !== contentFor && (
                        <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-yellow-500/10 border border-yellow-500/30 text-sm">
                            <span>Bộ khởi tạo đang gắn với kênh <b>"{hubChannel?.name || 'đã tạo'}"</b>. Nội dung vừa viết cho tên <b>"{newName}"</b>, anh muốn làm gì?</span>
                            <div className="flex flex-wrap gap-2">
                                {sameNameChannel && (
                                    <button onClick={() => syncHub(sameNameChannel.id)} disabled={creating} className="px-3 py-1.5 rounded-lg bg-green-600 text-white text-sm font-semibold disabled:opacity-60" title="Kênh cùng tên đã có trong Hub: gắn bộ khởi tạo vào kênh đó">
                                        Dùng cho kênh "{sameNameChannel.name}" đã có
                                    </button>
                                )}
                                <button onClick={() => syncHub()} disabled={creating} className="px-3 py-1.5 rounded-lg border border-primary text-primary text-sm font-semibold disabled:opacity-60" title="Đổi tên, DNA và hồ sơ của kênh đang gắn">Đổi kênh "{hubChannel?.name || 'đã tạo'}" thành "{newName}"</button>
                                <button onClick={createAnotherInHub} disabled={creating} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-60" title="Giữ kênh cũ, tạo thêm một kênh mới với tên này">
                                    {creating ? <Loader size={14} className="animate-spin" /> : <PlusCircle size={14} />} Tạo kênh mới
                                </button>
                            </div>
                        </div>
                    )}
                </Box>

                <div className="grid md:grid-cols-2 gap-4">
                    <Box title={`2. Ảnh đại diện (${AVATAR_SIZE.w}×${AVATAR_SIZE.h} px)`}>
                        <p className="text-sm"><b>Chữ trên ảnh:</b> "{avatarText(kit)}" <span className="text-gray-500">(viết tắt từ tên kênh, đọc được cả khi hiển thị rất nhỏ)</span></p>
                        <p className="text-sm">{kit.avatar.concept}</p>
                        <PromptRow label="Prompt đầy đủ có chữ (Nano Banana / Gemini / ChatGPT)" text={composeAvatarPrompt(kit)} showToast={showToast} />
                        <PromptRow label="Prompt Midjourney" text={composeAvatarPrompt(kit, 'mj')} showToast={showToast} />
                        <ImageActions kind="avatar" />
                        {imgs.avatar && <AvatarPreview src={imgs.avatar} />}
                    </Box>

                    <Box title={`3. Ảnh bìa (${BANNER_SIZE.w}×${BANNER_SIZE.h} px)`}>
                        <p className="text-sm"><b>Chữ trên bìa:</b> "{kitName(kit)}"{kit.banner.tagline ? <> — "{kit.banner.tagline}"</> : ''}</p>
                        <p className="text-sm">{kit.banner.concept}</p>
                        <PromptRow label="Prompt đầy đủ có chữ (Nano Banana / Gemini / ChatGPT)" text={composeBannerPrompt(kit)} showToast={showToast} />
                        <PromptRow label="Prompt Midjourney" text={composeBannerPrompt(kit, 'mj')} showToast={showToast} />
                        <ImageActions kind="banner" />
                        {imgs.banner ? <BannerPreview src={imgs.banner} /> : <p className="text-xs text-gray-500">Mọi chữ được đặt trong vùng {BANNER_SAFE.w}×{BANNER_SAFE.h} px ở giữa: vùng duy nhất điện thoại, máy tính và TV đều hiển thị. Phần còn lại chỉ là nền.</p>}
                    </Box>
                </div>

                <Box title="4. Nhận diện thương hiệu">
                    <div className="flex flex-wrap gap-3">
                        {kit.brand.colors.map((c, i) => (
                            <button key={i} onClick={() => copy(c.hex, showToast, 'mã màu')} className="flex items-center gap-2 text-sm">
                                <span className="w-8 h-8 rounded border" style={{ background: c.hex }} /> {c.name} <span className="font-mono text-xs text-gray-500">{c.hex}</span>
                            </button>
                        ))}
                    </div>
                    {kit.brand.fonts.length > 0 && <p className="text-sm"><b>Font:</b> {kit.brand.fonts.join(', ')}</p>}
                </Box>

                <Box title="5. Mô tả kênh (đã kèm hashtag)" right={<><Meter used={desc.length} max={DESCRIPTION_MAX} /><CopyBtn text={desc} showToast={showToast} what="mô tả" /></>}>
                    <div className="text-sm whitespace-pre-wrap bg-gray-100 dark:bg-gray-800 rounded p-3">{desc}</div>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                        <b>Hashtag:</b> {kit.hashtags.map(h => <span key={h} className="px-2 py-0.5 rounded bg-primary/10 text-primary">{h}</span>)}
                        <CopyBtn text={kit.hashtags.join(' ')} showToast={showToast} what="hashtag" />
                    </div>
                </Box>

                <div className="grid md:grid-cols-2 gap-4">
                    <Box title="6. Từ khóa kênh" right={<><Meter used={tagsLength(kit.channelKeywords)} max={TAGS_MAX} /><CopyBtn text={kit.channelKeywords.join(', ')} showToast={showToast} what="từ khóa kênh" /></>}>
                        <div className="flex flex-wrap gap-1">{kit.channelKeywords.map(t => <span key={t} className="text-xs px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-800">{t}</span>)}</div>
                        <p className="text-xs text-gray-500">Dán vào YouTube Studio → Tùy chỉnh → Thông tin cơ bản / Cài đặt kênh → Từ khóa.</p>
                    </Box>
                    <Box title="7. Bộ tags video" right={<><Meter used={tagsLength(kit.videoTags)} max={TAGS_MAX} /><CopyBtn text={kit.videoTags.join(', ')} showToast={showToast} what="tags video" /></>}>
                        <div className="flex flex-wrap gap-1">{kit.videoTags.map(t => <span key={t} className="text-xs px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-800">{t}</span>)}</div>
                        <p className="text-xs text-gray-500">Dùng làm tags gốc cho mọi video, thêm vài tags riêng theo từng video.</p>
                    </Box>
                </div>

                <Box title="8. Định vị kênh">
                    <div className="text-sm space-y-1">
                        <p><b>Khán giả:</b> {kit.positioning.audience}</p>
                        <p><b>Chuyên mục:</b> {kit.positioning.pillars.join(' · ')}</p>
                        <p><b>Khác biệt:</b> {kit.positioning.differentiation}</p>
                        <p><b>Lịch đăng:</b> {kit.positioning.uploadSchedule}</p>
                        <div><b>5 video đầu tiên:</b>
                            <ol className="list-decimal pl-5">{kit.positioning.firstVideos.map((v, i) => <li key={i}>{v}</li>)}</ol>
                        </div>
                    </div>
                </Box>
            </div>
        </div>
    );
};

/** Options before generating a kit. */
export const KitOptionsModal: React.FC<{
    channelTitle: string;
    hasFormula: boolean;
    busy: boolean;
    progress?: string;
    onCancel: () => void;
    onConfirm: (o: { market: KitMarket; direction: string; useFormula: boolean }) => void;
}> = ({ channelTitle, hasFormula, busy, progress, onCancel, onConfirm }) => {
    const [market, setMarket] = useState<KitMarket>('vi-mixed');
    const [direction, setDirection] = useState('');
    const [useFormula, setUseFormula] = useState(true);
    return (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={busy ? undefined : onCancel}>
            <div className="w-full max-w-lg rounded-xl bg-light-card dark:bg-dark-card p-5 space-y-4" onClick={e => e.stopPropagation()}>
                <h3 className="text-lg font-bold flex items-center gap-2"><Rocket size={18} /> Lập kênh mới từ ngách "{channelTitle}"</h3>
                <div className="space-y-2 text-sm">
                    <div className="font-semibold">Thị trường</div>
                    <label className="flex items-start gap-2"><input type="radio" className="mt-1" checked={market === 'vi-mixed'} onChange={() => setMarket('vi-mixed')} /> <span><b>Việt Nam + quốc tế</b> — nội dung tiếng Việt, tags/hashtag có khoảng 30% tiếng Anh, mô tả có đoạn tiếng Anh ngắn.</span></label>
                    <label className="flex items-start gap-2"><input type="radio" className="mt-1" checked={market === 'en'} onChange={() => setMarket('en')} /> <span><b>Kênh tiếng Anh hoàn toàn</b> — cho khán giả quốc tế.</span></label>
                </div>
                <label className="block space-y-1 text-sm">
                    <span className="font-semibold">Hướng đi riêng (không bắt buộc)</span>
                    <textarea value={direction} onChange={e => setDirection(e.target.value)} rows={2} placeholder="VD: kể chuyện lịch sử Việt bằng bản đồ động, giọng trầm, video 30 phút"
                        className="w-full p-2 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700" />
                </label>
                {hasFormula && (
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={useFormula} onChange={e => setUseFormula(e.target.checked)} /> Dùng công thức đã phân tích của kênh này</label>
                )}
                <p className="text-xs text-gray-500"><ImageIcon size={12} className="inline -mt-0.5" /> Tên, hình ảnh sẽ khác kênh mẫu để tránh bị báo mạo danh. Mất khoảng 30–60 giây.</p>
                {busy && progress && <div className="flex items-center gap-2 text-sm text-gray-500"><Loader size={14} className="animate-spin" /> {progress}</div>}
                <div className="flex justify-end gap-2">
                    <button onClick={onCancel} disabled={busy} className="px-4 py-2 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-50">Hủy</button>
                    <button onClick={() => onConfirm({ market, direction: direction.trim(), useFormula })} disabled={busy}
                        className="px-4 py-2 rounded-lg bg-primary text-white font-semibold disabled:opacity-60 flex items-center gap-2">
                        {busy ? <Loader size={16} className="animate-spin" /> : <Wand2 size={16} />} Tạo bộ khởi tạo
                    </button>
                </div>
            </div>
        </div>
    );
};
