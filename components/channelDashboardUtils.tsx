import React from 'react';
import { HealthLevel } from '../services/channelHealth';

export type Lang = 'vi' | 'en';

export const useTr = (lang: string) => (vi: string, en: string) => (lang === 'vi' ? vi : en);

export const formatCompact = (n: number | null | undefined, lang: string): string => {
    if (n === null || n === undefined || isNaN(n)) return '—';
    const abs = Math.abs(n);
    const sign = n < 0 ? '-' : '';
    if (lang === 'vi') {
        if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(abs >= 1e10 ? 0 : 1)} tỷ`;
        if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(abs >= 1e7 ? 0 : 1)} Tr`;
        if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(abs >= 1e4 ? 0 : 1)} N`;
        return `${sign}${Math.round(abs)}`;
    }
    if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(1)}B`;
    if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1)}M`;
    if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`;
    return `${sign}${Math.round(abs)}`;
};

export const formatFull = (n: number | null | undefined, lang: string) =>
    n === null || n === undefined ? '—' : Math.round(n).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US');

export const formatDelta = (n: number | null | undefined, lang: string) => {
    if (n === null || n === undefined) return '—';
    return `${n > 0 ? '+' : ''}${formatCompact(n, lang)}`;
};

export const timeAgo = (iso: string | undefined, lang: string): string => {
    if (!iso) return lang === 'vi' ? 'chưa cập nhật' : 'never';
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    const vi = lang === 'vi';
    if (diff < 60) return vi ? 'vừa xong' : 'just now';
    if (diff < 3600) return vi ? `${Math.floor(diff / 60)} phút trước` : `${Math.floor(diff / 60)} min ago`;
    if (diff < 86400) return vi ? `${Math.floor(diff / 3600)} giờ trước` : `${Math.floor(diff / 3600)} h ago`;
    const days = Math.floor(diff / 86400);
    return vi ? `${days} ngày trước` : `${days} days ago`;
};

export const formatDuration = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};

export const levelStyles: Record<HealthLevel, { ring: string; badge: string; dot: string }> = {
    good: { ring: 'ring-green-500/40', badge: 'bg-green-500/15 text-green-700 dark:text-green-300', dot: 'bg-green-500' },
    warn: { ring: 'ring-yellow-500/40', badge: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300', dot: 'bg-yellow-500' },
    bad: { ring: 'ring-red-500/40', badge: 'bg-red-500/15 text-red-700 dark:text-red-300', dot: 'bg-red-500' },
    unknown: { ring: 'ring-gray-400/30', badge: 'bg-gray-500/15 text-gray-600 dark:text-gray-300', dot: 'bg-gray-400' },
};

export const HealthBadge: React.FC<{ score: number | null; level: HealthLevel; lang: string; large?: boolean }> = ({ score, level, lang, large }) => {
    const s = levelStyles[level];
    const label = level === 'good' ? (lang === 'vi' ? 'Tốt' : 'Good')
        : level === 'warn' ? (lang === 'vi' ? 'Cần chú ý' : 'Needs attention')
        : level === 'bad' ? (lang === 'vi' ? 'Yếu' : 'Weak')
        : (lang === 'vi' ? 'Chưa có dữ liệu' : 'No data');
    return (
        <span className={`inline-flex items-center gap-1.5 rounded-full font-semibold ${s.badge} ${large ? 'px-3 py-1.5 text-sm' : 'px-2 py-0.5 text-xs'}`}
              title={lang === 'vi' ? 'Điểm sức khỏe kênh (0–100)' : 'Channel health score (0–100)'}>
            <span className={`w-2 h-2 rounded-full ${s.dot}`} />
            {score !== null ? `${score}` : '—'} · {label}
        </span>
    );
};

export const ChannelAvatar: React.FC<{ url?: string; name: string; size?: number }> = ({ url, name, size = 48 }) => (
    url
        ? <img src={url} alt={name} referrerPolicy="no-referrer" className="rounded-full object-cover flex-shrink-0 bg-gray-200 dark:bg-gray-700" style={{ width: size, height: size }} />
        : <div className="rounded-full flex-shrink-0 bg-primary/15 text-primary font-bold flex items-center justify-center" style={{ width: size, height: size, fontSize: size * 0.4 }}>
            {(name || '?').trim().charAt(0).toUpperCase()}
          </div>
);
