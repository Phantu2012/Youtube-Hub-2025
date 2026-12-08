import React, { useEffect, useMemo, useState } from 'react';
import { X, IdCard, ClipboardList, Copy, CheckSquare, Square, RotateCcw, Save, Loader, Rocket } from 'lucide-react';
import { Channel, ChannelLog } from '../types';
import { ChannelKit, fullDescription, tagsLength, AVATAR_SIZE, BANNER_SIZE, BANNER_SAFE } from '../services/channelKitService';
import { CHECKLIST, ChecklistState, checklistProgress } from '../services/channelChecklist';

type Toast = (m: string, t: 'success' | 'error' | 'info') => void;

interface Props {
    channel: Channel;
    kit: ChannelKit | null;
    initialTab: 'profile' | 'log';
    canEdit: boolean;
    onClose: () => void;
    onSaveLog: (log: ChannelLog) => Promise<void>;
    onOpenNiche: () => void;
    showToast: Toast;
    /** Owner only: rewrite the profile (name, images, description, tags…) for this channel's own name. */
    onRewriteProfile?: () => Promise<void>;
}

const copy = (text: string, toast: Toast, what: string) => navigator.clipboard?.writeText(text).then(() => toast(`Đã sao chép ${what}.`, 'success'));
const inputCls = 'w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card';

const Field: React.FC<{ title: string; text: string; toast: Toast; mono?: boolean; meta?: string }> = ({ title, text, toast, mono, meta }) => text ? (
    <div className="space-y-1">
        <div className="flex items-center justify-between">
            <h4 className="font-semibold text-sm">{title} {meta && <span className="text-xs text-gray-500 font-normal">{meta}</span>}</h4>
            <button onClick={() => copy(text, toast, title.toLowerCase())} className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700" title="Sao chép"><Copy size={14} /></button>
        </div>
        <div className={`text-sm whitespace-pre-wrap bg-gray-100 dark:bg-gray-800 rounded p-2 ${mono ? 'font-mono text-xs' : ''}`}>{text}</div>
    </div>
) : null;

const LOG_FIELDS: { key: keyof ChannelLog; label: string; type?: string; placeholder?: string }[] = [
    { key: 'creationDate', label: 'Ngày lập kênh', type: 'date' },
    { key: 'channelEmail', label: 'Mail kênh', type: 'email' },
    { key: 'recoveryEmail', label: 'Email khôi phục', type: 'email' },
    { key: 'phoneNumber', label: 'Số điện thoại (2FA)' },
    { key: 'identityInfo', label: 'Thông tin danh tính (tên/ngày sinh)' },
    { key: 'proxyInfo', label: 'Proxy / profile trình duyệt' },
    { key: 'country', label: 'Quốc gia kênh' },
    { key: 'postingSchedule', label: 'Lịch đăng video', placeholder: 'VD: thứ 3, 5, 7 lúc 19h' },
    { key: 'firstVideoDate', label: 'Ngày đăng video đầu', type: 'date' },
    { key: 'monetizationDate', label: 'Ngày bật kiếm tiền', type: 'date' },
    { key: 'adsenseEmail', label: 'Mail AdSense liên kết', type: 'email' },
    { key: 'manager', label: 'Người quản lý' },
    { key: 'contentCreator', label: 'Người làm nội dung' },
    { key: 'editor', label: 'Người edit' },
    { key: 'aiVoice', label: 'Giọng AI' },
    { key: 'imageSource', label: 'Nguồn ảnh' },
    { key: 'videoSource', label: 'Nguồn video' },
];

export const ChannelHubModal: React.FC<Props> = ({ channel, kit, initialTab, canEdit, onClose, onSaveLog, onOpenNiche, showToast, onRewriteProfile }) => {
    const [tab, setTab] = useState<'profile' | 'log'>(initialTab);
    const [log, setLog] = useState<ChannelLog>(channel.log || {});
    const [saving, setSaving] = useState(false);
    useEffect(() => { setLog(channel.log || {}); }, [channel.id]);
    const dirty = JSON.stringify(log) !== JSON.stringify(channel.log || {});
    const checklist: ChecklistState = (log as any).checklist || {};
    const progress = useMemo(() => checklistProgress(checklist), [checklist]);

    const setField = (k: keyof ChannelLog, v: string) => setLog(l => ({ ...l, [k]: v }));
    const toggle = (id: string) => setLog(l => {
        const c: ChecklistState = { ...((l as any).checklist || {}) };
        if (c[id]) delete c[id]; else c[id] = new Date().toISOString().slice(0, 10);
        return { ...l, checklist: c } as any;
    });
    const resetPhase = (phaseId: string) => setLog(l => {
        const c: ChecklistState = { ...((l as any).checklist || {}) };
        CHECKLIST.find(p => p.id === phaseId)?.items.forEach(i => delete c[i.id]);
        return { ...l, checklist: c } as any;
    });
    const save = async () => {
        setSaving(true);
        try { await onSaveLog(log); showToast('Đã lưu nhật ký kênh.', 'success'); }
        catch (e: any) { showToast(e?.message || String(e), 'error'); }
        finally { setSaving(false); }
    };
    const close = () => { if (dirty && !window.confirm('Nhật ký có thay đổi chưa lưu. Đóng mà không lưu?')) return; onClose(); };

    const name = kit ? kit.names[kit.hubNameIndex ?? kit.chosenIndex ?? 0] : null;
    // The content (images, description, tags…) was written for names[chosenIndex]; flag it when that is not this channel's name
    const contentName = kit ? kit.names[kit.chosenIndex ?? 0]?.name || '' : '';
    const mismatch = !!kit && !!contentName && contentName.trim().toLowerCase() !== channel.name.trim().toLowerCase();
    const [rewriting, setRewriting] = useState(false);
    const rewrite = async () => {
        if (!onRewriteProfile || !window.confirm(`Viết lại toàn bộ hồ sơ (ảnh, mô tả, từ khóa, tags…) theo đúng tên kênh "${channel.name}"? Mất khoảng 20–40 giây.`)) return;
        setRewriting(true);
        try { await onRewriteProfile(); showToast(`Đã viết lại hồ sơ theo tên "${channel.name}".`, 'success'); }
        catch (e: any) { showToast(`Không viết lại được: ${e?.message || e}`, 'error'); }
        finally { setRewriting(false); }
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={close}>
            <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-xl bg-light-card dark:bg-dark-card shadow-xl" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
                    <h2 className="text-lg font-bold">{channel.name}</h2>
                    <button onClick={close} className="p-2 rounded hover:bg-gray-200 dark:hover:bg-gray-700"><X size={18} /></button>
                </div>
                <div className="flex gap-1 px-4 border-b border-gray-200 dark:border-gray-700">
                    {([['profile', 'Hồ sơ kênh', <IdCard size={16} key="i" />], ['log', `Nhật ký kênh · ${progress.done}/${progress.total}`, <ClipboardList size={16} key="c" />]] as const).map(([id, label, icon]) => (
                        <button key={id} onClick={() => setTab(id as any)} className={`flex items-center gap-2 px-4 py-2 text-sm font-semibold border-b-2 -mb-px ${tab === id ? 'border-primary text-primary' : 'border-transparent text-gray-500'}`}>{icon}{label}</button>
                    ))}
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {tab === 'profile' && (kit ? (
                        <>
                            {mismatch && (
                                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-sm">
                                    <span>Hồ sơ này đang viết cho tên <b>"{contentName}"</b>, không phải tên kênh <b>"{channel.name}"</b>.{!canEdit && ' Chủ kênh cần viết lại hồ sơ.'}</span>
                                    {canEdit && onRewriteProfile && (
                                        <button onClick={rewrite} disabled={rewriting} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-60">
                                            {rewriting ? <Loader size={14} className="animate-spin" /> : null} Viết lại hồ sơ theo tên "{channel.name}"
                                        </button>
                                    )}
                                </div>
                            )}
                            <div className="flex flex-wrap items-center gap-3">
                                <div className="text-xl font-bold">{name?.name}</div>
                                <span className="text-gray-500">@{name?.handle}</span>
                                <button onClick={() => copy(name?.name || '', showToast, 'tên kênh')} className="p-1"><Copy size={14} /></button>
                                <button onClick={() => copy(`@${name?.handle}`, showToast, 'handle')} className="text-xs underline text-primary">sao chép handle</button>
                                <span className="text-xs text-gray-500 ml-auto">Ngách học từ "{kit.sourceChannelTitle}" · {kit.market === 'en' ? 'kênh tiếng Anh' : 'Việt Nam + quốc tế'}</span>
                            </div>
                            <div className="grid md:grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <Field title={`Ảnh đại diện ${AVATAR_SIZE.w}×${AVATAR_SIZE.h}`} text={kit.avatar.concept} toast={showToast} />
                                    <Field title="Prompt avatar (Midjourney)" text={kit.avatar.promptMidjourney} toast={showToast} mono />
                                    <Field title="Prompt avatar (Gemini/ChatGPT)" text={kit.avatar.promptGeneral} toast={showToast} mono />
                                </div>
                                <div className="space-y-2">
                                    <Field title={`Ảnh bìa ${BANNER_SIZE.w}×${BANNER_SIZE.h}`} meta={`chữ trong vùng an toàn ${BANNER_SAFE.w}×${BANNER_SAFE.h}`} text={`${kit.banner.bannerText}${kit.banner.tagline ? ` — ${kit.banner.tagline}` : ''}\n${kit.banner.concept}`} toast={showToast} />
                                    <Field title="Prompt bìa (Midjourney)" text={kit.banner.promptMidjourney} toast={showToast} mono />
                                    <Field title="Prompt bìa (Gemini/ChatGPT)" text={kit.banner.promptGeneral} toast={showToast} mono />
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-3 text-sm">
                                {kit.brand.colors.map((c, i) => <button key={i} onClick={() => copy(c.hex, showToast, 'mã màu')} className="flex items-center gap-2"><span className="w-6 h-6 rounded border" style={{ background: c.hex }} />{c.name} <span className="font-mono text-xs text-gray-500">{c.hex}</span></button>)}
                                {kit.brand.fonts.length > 0 && <span className="text-gray-500">Font: {kit.brand.fonts.join(', ')}</span>}
                            </div>
                            <Field title="Mô tả kênh (kèm hashtag)" meta={`${fullDescription(kit).length}/1000 ký tự`} text={fullDescription(kit)} toast={showToast} />
                            <div className="grid md:grid-cols-2 gap-4">
                                <Field title="Từ khóa kênh" meta={`${tagsLength(kit.channelKeywords)}/500`} text={kit.channelKeywords.join(', ')} toast={showToast} />
                                <Field title="Tags video" meta={`${tagsLength(kit.videoTags)}/500`} text={kit.videoTags.join(', ')} toast={showToast} />
                            </div>
                            <Field title="Định vị kênh" text={`Khán giả: ${kit.positioning.audience}\nChuyên mục: ${kit.positioning.pillars.join(' · ')}\nKhác biệt: ${kit.positioning.differentiation}\nLịch đăng: ${kit.positioning.uploadSchedule}\n5 video đầu:\n${kit.positioning.firstVideos.map((v, i) => `${i + 1}. ${v}`).join('\n')}`} toast={showToast} />
                        </>
                    ) : (
                        <div className="text-sm space-y-3">
                            {canEdit ? <p className="text-gray-500">Kênh này không được tạo từ Bộ khởi tạo kênh nên chưa có hồ sơ (tên, ảnh, mô tả, tags…).</p>
                                : <p className="text-gray-500">Chủ kênh chưa chia sẻ hồ sơ kênh này. Hồ sơ sẽ hiện ở đây sau khi chủ kênh mở app (bản mới nhất) một lần; bấm F5 để tải lại.</p>}
                            {canEdit && <button onClick={onOpenNiche} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white font-semibold"><Rocket size={15} /> Mở Săn ngách → Lập kênh mới</button>}
                            <Field title="DNA kênh" text={channel.dna || ''} toast={showToast} />
                        </div>
                    ))}

                    {tab === 'log' && (
                        <>
                            {!canEdit && <p className="text-xs text-yellow-700 dark:text-yellow-300">Chỉ chủ kênh sửa được nhật ký. Anh đang xem ở chế độ chỉ đọc.</p>}
                            <div className="space-y-3">
                                <div className="flex items-center gap-3">
                                    <div className="flex-1 h-2 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden"><div className="h-full bg-green-500" style={{ width: `${progress.pct}%` }} /></div>
                                    <span className="text-sm font-semibold">{progress.pct}%</span>
                                </div>
                                {CHECKLIST.map(phase => {
                                    const done = phase.items.filter(i => checklist[i.id]).length;
                                    return (
                                        <details key={phase.id} open={done < phase.items.length} className="rounded-lg border border-gray-200 dark:border-gray-700">
                                            <summary className="flex items-center justify-between gap-2 px-3 py-2 cursor-pointer bg-gray-50 dark:bg-gray-800/60 rounded-t-lg">
                                                <span className="font-semibold text-sm">{phase.title} <span className="text-xs text-gray-500 font-normal">· {phase.when}</span></span>
                                                <span className="flex items-center gap-2 text-xs">
                                                    <span className={done === phase.items.length ? 'text-green-600 font-semibold' : 'text-gray-500'}>{done}/{phase.items.length}</span>
                                                    {phase.repeat && canEdit && done > 0 && <button onClick={e => { e.preventDefault(); resetPhase(phase.id); }} className="flex items-center gap-1 text-primary" title="Bỏ tick để làm cho video tiếp theo"><RotateCcw size={12} /> cho video mới</button>}
                                                </span>
                                            </summary>
                                            <div className="p-2 space-y-1">
                                                {phase.items.map(item => (
                                                    <button key={item.id} disabled={!canEdit} onClick={() => toggle(item.id)} className="w-full flex items-start gap-2 text-left p-1.5 rounded hover:bg-gray-100 dark:hover:bg-gray-800 disabled:cursor-default">
                                                        {checklist[item.id] ? <CheckSquare size={17} className="text-green-600 shrink-0 mt-0.5" /> : <Square size={17} className="text-gray-400 shrink-0 mt-0.5" />}
                                                        <span className={`text-sm ${checklist[item.id] ? 'line-through text-gray-400' : ''}`}>
                                                            {item.text}{item.tip && <span className="block text-xs text-gray-500 no-underline">{item.tip}</span>}
                                                        </span>
                                                        {checklist[item.id] && <span className="ml-auto text-[11px] text-gray-400 shrink-0">{new Date(checklist[item.id]).toLocaleDateString('vi-VN')}</span>}
                                                    </button>
                                                ))}
                                            </div>
                                        </details>
                                    );
                                })}
                            </div>
                            <h3 className="font-bold pt-2">Thông tin kênh</h3>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                {LOG_FIELDS.map(f => (
                                    <label key={f.key} className="space-y-1">
                                        <span className="text-xs font-semibold block">{f.label}</span>
                                        <input type={f.type || 'text'} disabled={!canEdit} value={(log[f.key] as string) || ''} placeholder={f.placeholder} onChange={e => setField(f.key, e.target.value)} className={inputCls} />
                                    </label>
                                ))}
                                <label className="space-y-1 md:col-span-3">
                                    <span className="text-xs font-semibold block">Ghi chú (gậy, cảnh báo, sự cố…)</span>
                                    <textarea disabled={!canEdit} rows={3} value={log.notes || ''} onChange={e => setField('notes', e.target.value)} className={inputCls} />
                                </label>
                            </div>
                        </>
                    )}
                </div>

                {tab === 'log' && canEdit && (
                    <div className="p-3 border-t border-gray-200 dark:border-gray-700 flex justify-end">
                        <button onClick={save} disabled={!dirty || saving} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-green-600 text-white font-semibold disabled:opacity-50">
                            {saving ? <Loader size={15} className="animate-spin" /> : <Save size={15} />} Lưu nhật ký
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};
