import React, { useEffect, useState } from 'react';
import { Sparkles, RefreshCw, CheckCircle2, Wrench, Type, Image as ImageIcon, Lightbulb, ListChecks, Ban, ThumbsUp, History, Lock, ShieldCheck } from 'lucide-react';
import { Channel, ChannelExpertReview } from '../types';
import { loadExpertReviewHistory } from '../services/expertReviewStore';
import { timeAgo, useTr } from './channelDashboardUtils';

interface Props {
    channel: Channel;
    review?: ChannelExpertReview;
    isRunning: boolean;
    error?: string;
    canRun: boolean;
    isAllowed: boolean; // owner or admin
    historyTick: number;
    onRun: () => void;
    language: string;
}

const ScoreBar: React.FC<{ label: string; value: number }> = ({ label, value }) => {
    const color = value >= 7 ? 'bg-green-500' : value >= 5 ? 'bg-yellow-500' : 'bg-red-500';
    return (
        <div>
            <div className="flex justify-between text-sm mb-1"><span>{label}</span><b>{value}/10</b></div>
            <div className="h-2 rounded bg-light-bg dark:bg-dark-bg overflow-hidden"><div className={`h-full ${color}`} style={{ width: `${value * 10}%` }} /></div>
        </div>
    );
};

const Card: React.FC<{ title: string; icon: React.ReactNode; children: React.ReactNode }> = ({ title, icon, children }) => (
    <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
        <h3 className="font-semibold flex items-center gap-2 mb-3">{icon}{title}</h3>
        {children}
    </div>
);

const List: React.FC<{ items: string[]; empty?: string }> = ({ items, empty }) =>
    items.length ? (
        <ul className="space-y-2 text-sm">{items.map((it, i) => <li key={i} className="pl-3 border-l-2 border-gray-200 dark:border-gray-600">{it}</li>)}</ul>
    ) : <p className="text-sm text-gray-500">{empty || '—'}</p>;

const avgScore = (rv: ChannelExpertReview) => {
    const s = rv.report.scores;
    return ((s.titles + s.thumbnails + s.topics + s.consistency) / 4).toFixed(1);
};

export const ExpertReviewPanel: React.FC<Props> = ({ channel, review: latest, isRunning, error, canRun, isAllowed, historyTick, onRun, language }) => {
    const tr = useTr(language);
    const [history, setHistory] = useState<ChannelExpertReview[]>([]);
    const [historyError, setHistoryError] = useState('');
    const [pickedAt, setPickedAt] = useState<string | null>(null); // createdAt of the review being viewed (null = latest)

    useEffect(() => {
        let alive = true;
        setHistoryError('');
        loadExpertReviewHistory(channel)
            .then(list => { if (alive) setHistory(list); })
            .catch(err => {
                console.error('Load review history failed', err);
                if (alive) {
                    setHistory(latest ? [latest] : []);
                    setHistoryError(tr('Không tải được lịch sử đánh giá (admin cần cập nhật Firestore Rules mới).', 'Could not load review history (admin must update Firestore rules).'));
                }
            });
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [channel.id, channel.ownerId, latest?.createdAt, historyTick]);

    useEffect(() => { setPickedAt(null); }, [latest?.createdAt]);

    const review = (pickedAt && history.find(h => h.createdAt === pickedAt)) || latest || history[0];
    const isOld = !!review && !!latest && review.createdAt !== latest.createdAt;
    const r = review?.report;
    const byLine = (rv: ChannelExpertReview) => rv.createdBy
        ? `${rv.createdBy.name}${rv.createdBy.asAdmin ? ' (admin)' : tr(' (chủ kênh)', ' (owner)')}`
        : tr('chủ kênh', 'owner');
    const fmtDate = (iso: string) => new Date(iso).toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US', { dateStyle: 'short', timeStyle: 'short' });

    return (
        <div className="space-y-4">
            <div className="p-5 rounded-xl bg-gradient-to-r from-primary/10 to-purple-500/10 border border-primary/20 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h3 className="text-lg font-bold flex items-center gap-2"><Sparkles size={20} className="text-primary" />{tr('Đánh giá chuyên gia YouTube (AI)', 'YouTube expert review (AI)')}</h3>
                    <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                        {review
                            ? tr(`${isOld ? 'Bản cũ — ' : ''}Đánh giá bởi ${byLine(review)} · ${timeAgo(review.createdAt, language)} · ${review.provider} · ${review.model} · đã xem ${review.sawThumbnails} thumbnail.`,
                                 `${isOld ? 'Older review — ' : ''}By ${byLine(review)} · ${timeAgo(review.createdAt, language)} · ${review.provider} · ${review.model} · looked at ${review.sawThumbnails} thumbnails.`)
                            : tr('AI đọc 30 tiêu đề gần nhất kèm số liệu, xem thumbnail của video tốt nhất và kém nhất, rồi đưa ra nhận xét và việc cần làm.',
                                 'AI reads the last 30 titles with stats, looks at the best and worst thumbnails, and gives concrete recommendations.')}
                    </p>
                    {error && <p className="text-sm text-red-500 mt-2">⚠ {error}</p>}
                </div>
                {!isAllowed ? (
                    <div className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-light-bg dark:bg-dark-bg text-sm text-gray-500 whitespace-nowrap">
                        <Lock size={16} />{tr('Chỉ chủ kênh / admin được chạy đánh giá', 'Only the owner / admin can run reviews')}
                    </div>
                ) : (
                <button onClick={onRun} disabled={isRunning || !canRun}
                        className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-white font-semibold hover:bg-primary-dark disabled:opacity-60 whitespace-nowrap">
                    {isRunning ? <RefreshCw size={18} className="animate-spin" /> : <Sparkles size={18} />}
                    {isRunning ? tr('Đang phân tích… (30–90 giây)', 'Analysing… (30–90 s)') : latest ? tr('Phân tích lại', 'Re-analyse') : tr('Phân tích bằng AI', 'Analyse with AI')}
                </button>
                )}
            </div>

            {(history.length > 1 || historyError) && (
                <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
                    <h3 className="font-semibold flex items-center gap-2 mb-3"><History size={18} className="text-primary" />{tr(`Lịch sử đánh giá (${history.length})`, `Review history (${history.length})`)}</h3>
                    {historyError && <p className="text-sm text-red-500 mb-2">⚠ {historyError}</p>}
                    <div className="flex gap-2 overflow-x-auto pb-1">
                        {history.map((h, i) => {
                            const active = review?.createdAt === h.createdAt;
                            return (
                                <button key={h.id || h.createdAt} onClick={() => setPickedAt(i === 0 ? null : h.createdAt)}
                                        className={`flex-shrink-0 text-left px-3 py-2 rounded-lg text-sm border ${active ? 'border-primary bg-primary/10' : 'border-gray-200 dark:border-gray-600 hover:border-primary/50'}`}>
                                    <div className="font-semibold">{fmtDate(h.createdAt)}{i === 0 && <span className="ml-1 text-xs text-primary">{tr('mới nhất', 'latest')}</span>}</div>
                                    <div className="text-xs text-gray-500 flex items-center gap-1">
                                        {h.createdBy?.asAdmin && <ShieldCheck size={12} />}{byLine(h)} · <b>{avgScore(h)}/10</b>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {r && (
                <>
                    <div className="grid lg:grid-cols-3 gap-4">
                        <div className="lg:col-span-2 p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
                            <h3 className="font-semibold mb-2">{tr('Nhận định chung', 'Overall verdict')}</h3>
                            <p className="text-sm leading-relaxed whitespace-pre-line">{r.summary}</p>
                        </div>
                        <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm space-y-3">
                            <ScoreBar label={tr('Tiêu đề', 'Titles')} value={r.scores.titles} />
                            <ScoreBar label="Thumbnail" value={r.scores.thumbnails} />
                            <ScoreBar label={tr('Chủ đề', 'Topics')} value={r.scores.topics} />
                            <ScoreBar label={tr('Nhịp đăng', 'Consistency')} value={r.scores.consistency} />
                        </div>
                    </div>

                    <Card title={tr('Cần cải thiện', 'What to improve')} icon={<Wrench size={18} className="text-yellow-500" />}>
                        {r.improvements.length ? (
                            <div className="space-y-3">
                                {r.improvements.map((it, i) => (
                                    <div key={i} className="p-3 rounded-lg bg-light-bg dark:bg-dark-bg text-sm">
                                        <div className="font-semibold">{i + 1}. {it.issue}</div>
                                        {it.evidence && <div className="text-gray-500 mt-1">{tr('Dẫn chứng', 'Evidence')}: {it.evidence}</div>}
                                        {it.fix && <div className="mt-1"><span className="text-green-600 dark:text-green-400 font-semibold">→ {tr('Cách sửa', 'Fix')}:</span> {it.fix}</div>}
                                    </div>
                                ))}
                            </div>
                        ) : <p className="text-sm text-gray-500">—</p>}
                    </Card>

                    <div className="grid lg:grid-cols-2 gap-4">
                        <Card title={tr('Tiêu đề', 'Titles')} icon={<Type size={18} className="text-blue-500" />}>
                            <p className="text-sm mb-3">{r.titles.verdict}</p>
                            {r.titles.patternsThatWork.length > 0 && (
                                <>
                                    <div className="text-xs font-semibold uppercase text-gray-500 mb-1">{tr('Công thức đang hiệu quả', 'Patterns that work')}</div>
                                    <List items={r.titles.patternsThatWork} />
                                </>
                            )}
                        </Card>
                        <Card title="Thumbnail" icon={<ImageIcon size={18} className="text-purple-500" />}>
                            <p className="text-sm mb-3">{r.thumbnails.verdict}</p>
                            <div className="grid sm:grid-cols-2 gap-3">
                                <div>
                                    <div className="text-xs font-semibold uppercase text-green-600 mb-1 flex items-center gap-1"><ThumbsUp size={12} />{tr('Nên làm', 'Do')}</div>
                                    <List items={r.thumbnails.do} />
                                </div>
                                <div>
                                    <div className="text-xs font-semibold uppercase text-red-500 mb-1 flex items-center gap-1"><Ban size={12} />{tr('Nên tránh', "Don't")}</div>
                                    <List items={r.thumbnails.dont} />
                                </div>
                            </div>
                        </Card>
                    </div>

                    {r.titles.rewrites.length > 0 && (
                        <Card title={tr('Gợi ý viết lại tiêu đề', 'Suggested title rewrites')} icon={<Type size={18} className="text-blue-500" />}>
                            <div className="space-y-3">
                                {r.titles.rewrites.map((w, i) => (
                                    <div key={i} className="text-sm p-3 rounded-lg bg-light-bg dark:bg-dark-bg">
                                        <div className="text-gray-500 line-through">{w.old}</div>
                                        <div className="font-semibold mt-1">→ {w.new}</div>
                                        {w.why && <div className="text-xs text-gray-500 mt-1">{w.why}</div>}
                                    </div>
                                ))}
                            </div>
                        </Card>
                    )}

                    <div className="grid lg:grid-cols-3 gap-4">
                        <Card title={tr('Điểm mạnh', 'Strengths')} icon={<CheckCircle2 size={18} className="text-green-500" />}><List items={r.strengths} /></Card>
                        <Card title={tr('Chủ đề nên làm tiếp / nên dừng', 'Topics: double down / stop')} icon={<Lightbulb size={18} className="text-yellow-500" />}>
                            <div className="text-xs font-semibold uppercase text-green-600 mb-1">{tr('Làm tiếp', 'Double down')}</div>
                            <List items={r.topics.doubleDown} />
                            <div className="text-xs font-semibold uppercase text-red-500 mt-3 mb-1">{tr('Giảm / dừng', 'Stop')}</div>
                            <List items={r.topics.stop} />
                        </Card>
                        <Card title={tr('Ý tưởng video mới', 'New video ideas')} icon={<Lightbulb size={18} className="text-primary" />}><List items={r.topics.newIdeas} /></Card>
                    </div>

                    <Card title={tr('Kế hoạch 30 ngày', '30-day action plan')} icon={<ListChecks size={18} className="text-primary" />}>
                        <ol className="list-decimal pl-5 space-y-1.5 text-sm">{r.actionPlan.map((s, i) => <li key={i}>{s}</li>)}</ol>
                    </Card>
                </>
            )}
        </div>
    );
};
