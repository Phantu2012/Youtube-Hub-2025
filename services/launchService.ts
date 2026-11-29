// "Mở kênh mới": one launch project ties the niche search, competitors, kit, new channel, engine, ideas and auto runs together.

export interface ChannelLaunch {
    id: string;
    createdAt: string;
    updatedAt: string;
    name: string;
    keywords?: string;
    competitorIds: string[];
    competitorTitles: Record<string, string>;
    kitId?: string;
    channelId?: string;
    engineId?: string;
    ideasAdded?: number;
    scriptsDone?: number;
}

export const newLaunch = (name = ''): ChannelLaunch => {
    const now = new Date().toISOString();
    return { id: `launch-${Date.now()}`, createdAt: now, updatedAt: now, name: name || `Kênh mới ${new Date().toLocaleDateString('vi-VN')}`, competitorIds: [], competitorTitles: {} };
};

export type LaunchStep = 1 | 2 | 3 | 4 | 5 | 6;

export const LAUNCH_STEPS: { step: LaunchStep; label: string; tab: string }[] = [
    { step: 1, label: 'Tìm ngách & chọn đối thủ', tab: 'find' },
    { step: 2, label: 'Theo dõi đối thủ', tab: 'watch' },
    { step: 3, label: 'Lập kênh mới', tab: 'kit' },
    { step: 4, label: 'Bộ máy kịch bản', tab: 'engine' },
    { step: 5, label: 'Ý tưởng', tab: 'ideas' },
    { step: 6, label: 'Chuyển sang Tự động hóa', tab: 'auto' },
];
