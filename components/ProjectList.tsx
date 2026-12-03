import React, { useState, useMemo, useEffect } from 'react';
import { Project, Channel, User, ProjectStatus, Permission } from '../types';
import { canCreateProject } from '../utils/permissions';
import { ProjectCard } from './ProjectCard';
import { DashboardSummary } from './DashboardSummary';
import { Loader, PlusCircle, Video, BookOpen, Users, Eye, Share2, AlertTriangle, ExternalLink, HelpCircle, CheckSquare, Trash2, X, Archive, IdCard, ClipboardList, ChevronDown, ChevronRight, FileText, Lightbulb } from 'lucide-react';
import { useTranslation } from '../hooks/useTranslation';
import { getStatusOptions } from '../constants';

interface ProjectListProps {
    projects: Project[];
    channels: Channel[];
    projectsByChannel: Record<string, Project[]>;
    user: User;
    channelMembers: Record<string, User>;
    onSelectProject: (project: Project) => void;
    isLoading: boolean;
    onAddChannel: () => void;
    onAddVideo: (channelId: string) => void;
    onManageDream100: (channelId: string) => void;
    missingIndexError: { message: string, url: string | null } | null;
    onDeleteMultiple: (projectIds: string[]) => void;
    onUpdateMultipleStatus: (projectIds: string[], newStatus: ProjectStatus) => void;
    getChannelPermissions: (channelId: string) => Permission[];
    getProjectPermissions: (project: Project) => Permission[];
    onOpenArchive: (projectIds: string[] | null) => void;
    onOpenChannelHub?: (channelId: string, tab: 'profile' | 'log') => void;
    onShareChannel?: (channel: Channel) => void;
    engineRequestCounts?: Record<string, number>;
    onOpenEngineRequests?: (channelId: string) => void;
}

export const ProjectList: React.FC<ProjectListProps> = ({ projects, channels, projectsByChannel, user, channelMembers, onSelectProject, isLoading, onAddChannel, onAddVideo, onManageDream100, missingIndexError, onDeleteMultiple, onUpdateMultipleStatus, getChannelPermissions, getProjectPermissions, onOpenArchive, onOpenChannelHub, onShareChannel, engineRequestCounts, onOpenEngineRequests }) => {
    // Collapsed channels (only the name and counts show). Remembered on this browser; channels start collapsed.
    const COLLAPSE_KEY = 'ytbhub-collapsed-channels';
    const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '{}'); } catch { return {}; } });
    useEffect(() => { try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(collapsed)); } catch { /* ignore */ } }, [collapsed]);
    const toggleCollapsed = (id: string) => setCollapsed(c => ({ ...c, [id]: !(c[id] ?? true) }));
    const setAllCollapsed = (v: boolean) => setCollapsed(Object.fromEntries(channels.map(c => [c.id, v])));

    const { t, language } = useTranslation();
    const statusOptions = getStatusOptions(t);
    
    const [sortBy, setSortBy] = useState<'date-desc' | 'date-asc' | 'name-asc' | 'status'>('date-desc');
    const [statusFilter, setStatusFilter] = useState<ProjectStatus[]>(() => {
        const saved = localStorage.getItem('projectStatusFilter');
        if (saved) {
            try {
                return JSON.parse(saved);
            } catch (e) {
                return [ProjectStatus.Idea];
            }
        }
        return [ProjectStatus.Idea];
    });

    useEffect(() => {
        localStorage.setItem('projectStatusFilter', JSON.stringify(statusFilter));
    }, [statusFilter]);

    // Multi-select state
    const [selectionMode, setSelectionMode] = useState(false);
    const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);

    const toggleSelectionMode = () => {
        setSelectionMode(!selectionMode);
        setSelectedProjectIds([]);
    };

    const toggleProjectSelection = (projectId: string) => {
        setSelectedProjectIds(prev => 
            prev.includes(projectId) 
                ? prev.filter(id => id !== projectId)
                : [...prev, projectId]
        );
    };

    const selectedProjects = useMemo(
        () => projects.filter(p => selectedProjectIds.includes(p.id)),
        [projects, selectedProjectIds],
    );
    const canDeleteSelected = selectedProjects.some(p => getProjectPermissions(p).includes('action_delete_project'));
    const canChangeStatusSelected = selectedProjects.some(p => getProjectPermissions(p).includes('edit_status'));

    const handleDeleteSelected = () => {
        if (selectedProjectIds.length > 0) {
            onDeleteMultiple(selectedProjectIds);
            setSelectionMode(false);
            setSelectedProjectIds([]);
        }
    };

    const toggleStatusFilter = (status: ProjectStatus) => {
        setStatusFilter(prev => {
            const isPresent = prev.includes(status);
            if (isPresent) {
                return prev.filter(s => s !== status);
            } else {
                return [...prev, status];
            }
        });
    };

    const displayedProjects = useMemo(() => {
        let processedProjects = [...projects];

        // Filter
        if (statusFilter.length > 0) {
            processedProjects = processedProjects.filter(p => statusFilter.includes(p.status));
        }

        // Sort
        processedProjects.sort((a, b) => {
            switch (sortBy) {
                case 'date-asc':
                    return new Date(a.publishDateTime).getTime() - new Date(b.publishDateTime).getTime();
                case 'name-asc':
                    return (a.projectName || a.videoTitle).localeCompare(b.projectName || b.videoTitle);
                case 'status':
                    const orderA = statusOptions.findIndex(opt => opt.value === a.status);
                    const orderB = statusOptions.findIndex(opt => opt.value === b.status);
                    return orderA - orderB;
                case 'date-desc':
                default:
                    try {
                        const dateA = new Date(a.publishDateTime).getTime();
                        const dateB = new Date(b.publishDateTime).getTime();
                        if (isNaN(dateB)) return -1;
                        if (isNaN(dateA)) return 1;
                        return dateB - dateA;
                    } catch (e) {
                        return 0;
                    }
            }
        });

        return processedProjects;
    }, [projects, sortBy, statusFilter, statusOptions]);

    const displayedProjectsByChannel = useMemo(() => {
        return displayedProjects.reduce((acc, project) => {
          const channelId = project.channelId || 'uncategorized';
          if (!acc[channelId]) {
            acc[channelId] = [];
          }
          acc[channelId].push(project);
          return acc;
        }, {} as Record<string, Project[]>);
    }, [displayedProjects]);

    const formatStat = (num: number): string => {
        if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
        if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
        return num.toLocaleString(language);
    };

    if (isLoading) {
        return (
            <div className="text-center py-16 px-6">
                <Loader className="w-8 h-8 animate-spin text-primary mx-auto" />
                <p className="mt-4 text-gray-500 dark:text-gray-400">{t('projects.loading')}</p>
            </div>
        );
    }

    // Determine Orphan Channels (Projects that exist but have no corresponding Channel in the list)
    const orphanChannelIds = Object.keys(displayedProjectsByChannel).filter(id => !channels.find(c => c.id === id));
    
    // Create Ghost Channel objects for display
    const ghostChannels: Channel[] = orphanChannelIds.map(id => ({
        id,
        name: t('projects.unknownChannel', { id: id.substring(0, 6) }),
        ownerId: user.uid, // Assume ownership to allow editing
        members: {},
        dna: '',
        stats: { videoCount: displayedProjectsByChannel[id].length, viewCount: 0, subscriberCount: 0 }
    }));

    const allChannelsToRender = [...channels, ...ghostChannels].sort((a, b) => a.name.localeCompare(b.name));

    if (allChannelsToRender.length === 0 && !missingIndexError) {
        return (
            <div className="text-center py-16 px-6 bg-light-card dark:bg-dark-card rounded-lg shadow-inner">
                <h2 className="text-2xl font-semibold text-gray-700 dark:text-gray-300">{t('projects.noChannels')}</h2>
                <p className="mt-2 text-gray-500 dark:text-gray-400 mb-6">{t('projects.getStartedChannels')}</p>
                <button
                    onClick={onAddChannel}
                    className="flex items-center gap-2 mx-auto bg-primary hover:bg-primary-dark text-white font-bold py-2 px-4 rounded-lg shadow-lg transition-transform transform hover:scale-105"
                >
                    <PlusCircle size={20} />
                    {t('projects.addChannel')}
                </button>
            </div>
        );
    }
    
    return (
        <div>
            {missingIndexError && (
                <div className="bg-red-100 dark:bg-red-900/50 border-l-4 border-red-500 text-red-800 dark:text-red-200 p-4 rounded-md mb-6 shadow-lg">
                    <div className="flex">
                        <div className="flex-shrink-0">
                            <AlertTriangle className="h-5 w-5 text-red-400" aria-hidden="true" />
                        </div>
                        <div className="ml-3">
                            <h3 className="text-sm font-bold">{t('projects.missingIndexError.title')}</h3>
                            <div className="mt-2 text-sm">
                                <p>{missingIndexError.message}</p>
                                {missingIndexError.url && (
                                    <a
                                        href={missingIndexError.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="font-bold underline hover:text-red-600 dark:hover:text-red-300 mt-2 inline-flex items-center gap-1"
                                    >
                                        {t('projects.missingIndexError.createButton')} <ExternalLink size={14} />
                                    </a>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
            <div className="flex justify-between items-center mb-6">
              <h1 className="text-3xl font-bold text-gray-800 dark:text-white">{t('projects.title')}</h1>
              <div className="flex items-center gap-3">
                  {selectionMode && selectedProjectIds.length > 0 && (
                      <div className="flex items-center gap-2">
                          {canChangeStatusSelected && (
                          <select 
                              className="bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-white py-2 px-3 rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-primary font-semibold text-sm"
                              onChange={(e) => {
                                  if (e.target.value) {
                                      onUpdateMultipleStatus(selectedProjectIds, e.target.value as ProjectStatus);
                                      setSelectionMode(false);
                                      setSelectedProjectIds([]);
                                      e.target.value = '';
                                  }
                              }}
                              defaultValue=""
                          >
                              <option value="" disabled>{t('projects.changeStatus')}</option>
                              {statusOptions.map(opt => (
                                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                              ))}
                          </select>
                          )}
                          {canDeleteSelected && (
                          <button
                              onClick={handleDeleteSelected}
                              className="flex items-center gap-2 bg-red-500 hover:bg-red-600 text-white font-bold py-2 px-4 rounded-lg shadow-lg transition-transform transform hover:scale-105"
                          >
                              <Trash2 size={20} />
                              {t('projects.deleteSelected').replace('{{count}}', selectedProjectIds.length.toString())}
                          </button>
                          )}
                          <button
                              onClick={() => { onOpenArchive(selectedProjectIds); setSelectionMode(false); setSelectedProjectIds([]); }}
                              className="flex items-center gap-2 bg-amber-600 hover:bg-amber-700 text-white font-bold py-2 px-4 rounded-lg shadow-lg"
                              title="Xuất các video đã chọn ra file .zip và gỡ khỏi hệ thống"
                          >
                              <Archive size={20} /> Lưu trữ ({selectedProjectIds.length})
                          </button>
                          {!canDeleteSelected && !canChangeStatusSelected && (
                              <span className="text-sm text-gray-500 italic">Bạn không có quyền sửa/xóa các video đã chọn.</span>
                          )}
                      </div>
                  )}
                  <button
                      onClick={toggleSelectionMode}
                      className={`flex items-center gap-2 font-bold py-2 px-4 rounded-lg shadow-lg transition-transform transform hover:scale-105 ${selectionMode ? 'bg-gray-500 hover:bg-gray-600 text-white' : 'bg-blue-500 hover:bg-blue-600 text-white'}`}
                  >
                      {selectionMode ? <X size={20} /> : <CheckSquare size={20} />}
                      {selectionMode ? t('projects.cancelSelection') : t('projects.selectMultiple')}
                  </button>
                  <button
                    onClick={() => onOpenArchive(null)}
                    className="flex items-center gap-2 bg-gray-700 hover:bg-gray-800 dark:bg-gray-600 dark:hover:bg-gray-500 text-white font-bold py-2 px-4 rounded-lg shadow-lg"
                    title="Lưu trữ video ít dùng, sao lưu toàn bộ, khôi phục từ file"
                  >
                    <Archive size={20} />
                    <span className="hidden md:inline">Lưu trữ & Khôi phục</span>
                  </button>
                  <button
                    onClick={onAddChannel}
                    className="flex items-center gap-2 bg-primary hover:bg-primary-dark text-white font-bold py-2 px-4 rounded-lg shadow-lg transition-transform transform hover:scale-105"
                  >
                    <PlusCircle size={20} />
                    {t('projects.manageChannels')}
                  </button>
              </div>
            </div>
            
            <DashboardSummary projects={projects} />
            
            {/* Filter and Sort Controls */}
            <div className="my-6 p-4 bg-light-card dark:bg-dark-card rounded-lg shadow-sm border border-gray-200 dark:border-gray-700">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    {/* Filter */}
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold mr-2">{t('projects.filterByStatus')}:</span>
                        <button
                            onClick={() => setStatusFilter([])}
                            className={`px-3 py-1 text-xs font-semibold rounded-full transition-colors ${
                                statusFilter.length === 0 
                                ? 'bg-primary text-white' 
                                : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-600'
                            }`}
                        >
                            {t('projects.all')}
                        </button>
                        {statusOptions.map(opt => (
                            <button
                                key={opt.value}
                                onClick={() => toggleStatusFilter(opt.value as ProjectStatus)}
                                className={`px-3 py-1 text-xs font-semibold rounded-full transition-colors ${
                                    statusFilter.includes(opt.value as ProjectStatus) 
                                    ? 'bg-primary text-white' 
                                    : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-600'
                                }`}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>
                    {/* Sort */}
                    <div className="flex items-center gap-2 flex-shrink-0">
                        <label htmlFor="sort-by" className="text-sm font-semibold">{t('projects.sortBy')}:</label>
                        <select
                            id="sort-by"
                            value={sortBy}
                            onChange={(e) => setSortBy(e.target.value as any)}
                            className="p-2 text-sm bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md"
                        >
                            <option value="date-desc">{t('projects.sortOptions.dateDesc')}</option>
                            <option value="date-asc">{t('projects.sortOptions.dateAsc')}</option>
                            <option value="name-asc">{t('projects.sortOptions.nameAsc')}</option>
                            <option value="status">{t('projects.sortOptions.status')}</option>
                        </select>
                    </div>
                </div>
            </div>

            <div className="flex justify-end gap-3 -mb-6 text-sm">
                <button onClick={() => setAllCollapsed(true)} className="text-gray-500 hover:text-primary">Thu gọn tất cả</button>
                <button onClick={() => setAllCollapsed(false)} className="text-gray-500 hover:text-primary">Mở rộng tất cả</button>
            </div>
            <div className="space-y-8">
                {allChannelsToRender.map(channel => {
                    const channelProjects = displayedProjectsByChannel[channel.id] || [];
                    const isOwner = channel.ownerId === user.uid;
                    const channelPerms = getChannelPermissions(channel.id);
                    const canAddVideo = canCreateProject(channelPerms);
                    const canManageDream100 = channelPerms.includes('manage_channel_settings');
                    const isGhost = channel.name.includes(t('projects.unknownChannel', { id: '' }).split(' ')[0]); // Check if it's a ghost channel
                    const allInChannel = projectsByChannel[channel.id] || [];
                    const ideaCount = allInChannel.filter(p => p.status === ProjectStatus.Idea).length;
                    const isCollapsed = collapsed[channel.id] ?? true;
                    const owner = channelMembers[channel.ownerId];
                    const ownerName = owner ? owner.name : t('projects.owner');

                    return (
                        <div key={channel.id}>
                            <div className={`flex flex-wrap justify-between items-center gap-y-2 border-b-2 border-primary/30 pb-2 ${isCollapsed ? '' : 'mb-4'}`}>
                                <div className="flex flex-wrap items-center gap-4">
                                    <button onClick={() => toggleCollapsed(channel.id)} className="flex items-center gap-2 text-left" title={isCollapsed ? 'Mở rộng để xem kịch bản' : 'Thu gọn'}>
                                        {isCollapsed ? <ChevronRight size={24} className="text-primary shrink-0" /> : <ChevronDown size={24} className="text-primary shrink-0" />}
                                        <h2 className={`text-2xl font-semibold ${isGhost ? 'text-orange-500 italic' : 'text-gray-800 dark:text-white'}`}>
                                            {channel.name} {isGhost && <span className="text-xs not-italic bg-orange-100 text-orange-800 px-2 py-1 rounded ml-2">Recovered</span>}
                                        </h2>
                                    </button>
                                    <span className="flex items-center gap-1.5 text-sm font-semibold bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 px-3 py-1 rounded-full" title="Tổng số kịch bản trong kênh">
                                        <FileText size={14} /> {allInChannel.length} kịch bản
                                    </span>
                                    <span className="flex items-center gap-1.5 text-sm font-semibold bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-200 px-3 py-1 rounded-full" title="Số kịch bản đang ở trạng thái Ý tưởng">
                                        <Lightbulb size={14} /> {ideaCount} ý tưởng
                                    </span>
                                    {!isOwner && !isGhost && (
                                        <span className="text-xs font-medium bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300 px-2 py-1 rounded-full flex items-center gap-1.5">
                                            <Share2 size={12}/>
                                            {t('projects.sharedBy', { name: ownerName })}
                                        </span>
                                    )}
                                    {channel.stats && !isGhost && (
                                        <div className="hidden md:flex items-center gap-4 text-sm text-gray-500 dark:text-gray-400 border-l border-gray-300 dark:border-gray-600 pl-4">
                                            <span className="flex items-center gap-1.5" title={`${channel.stats.videoCount.toLocaleString(language)} ${t('projects.videos')}`}>
                                                <Video size={14} /> {formatStat(channel.stats.videoCount)}
                                            </span>
                                            <span className="flex items-center gap-1.5" title={`${channel.stats.subscriberCount.toLocaleString(language)} ${t('projects.subscribers')}`}>
                                                <Users size={14} /> {formatStat(channel.stats.subscriberCount)}
                                            </span>
                                            <span className="flex items-center gap-1.5" title={`${channel.stats.viewCount.toLocaleString(language)} ${t('projects.totalViews')}`}>
                                                <Eye size={14} /> {formatStat(channel.stats.viewCount)}
                                            </span>
                                        </div>
                                    )}
                                </div>
                                <div className="flex items-center gap-2">
                                    {!isGhost && (
                                        <>
                                            {isOwner && onOpenEngineRequests && (engineRequestCounts?.[channel.id] || 0) > 0 && <button
                                                onClick={() => onOpenEngineRequests(channel.id)}
                                                className="flex items-center gap-2 text-sm bg-red-600 hover:bg-red-700 text-white font-bold py-2 px-3 rounded-lg animate-pulse"
                                            >
                                                <AlertTriangle size={16} /> {engineRequestCounts![channel.id]} đề xuất sửa bộ máy
                                            </button>}
                                            {onShareChannel && (isOwner || channelPerms.includes('manage_channel_members')) && <button
                                                onClick={() => onShareChannel(channel)}
                                                title="Chia sẻ kênh cho nhân sự"
                                                className="flex items-center gap-2 text-sm bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40 font-bold py-2 px-3 rounded-lg hover:bg-amber-100"
                                            >
                                                <Share2 size={16} /> Chia sẻ{(channel.memberIds?.length || 0) > 0 ? ` (${channel.memberIds!.length})` : ''}
                                            </button>}
                                            {onOpenChannelHub && <button
                                                onClick={() => onOpenChannelHub(channel.id, 'profile')}
                                                className="flex items-center gap-2 text-sm bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-500/40 font-bold py-2 px-3 rounded-lg hover:bg-indigo-100"
                                            >
                                                <IdCard size={16} /> Hồ sơ kênh
                                            </button>}
                                            {onOpenChannelHub && <button
                                                onClick={() => onOpenChannelHub(channel.id, 'log')}
                                                className="flex items-center gap-2 text-sm bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 border border-gray-300 dark:border-gray-600 font-bold py-2 px-3 rounded-lg hover:bg-gray-200"
                                            >
                                                <ClipboardList size={16} /> Nhật ký kênh
                                            </button>}
                                            {canManageDream100 && <button
                                                onClick={() => onManageDream100(channel.id)}
                                                className="flex items-center gap-2 text-sm bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-3 rounded-lg shadow-md transition-transform transform hover:scale-105"
                                            >
                                                <BookOpen size={16} />
                                                {t('projects.manageDream100')}
                                            </button>}
                                            {canAddVideo && <button
                                                onClick={() => onAddVideo(channel.id)}
                                                className="flex items-center gap-2 text-sm bg-green-600 hover:bg-green-700 text-white font-bold py-2 px-3 rounded-lg shadow-md transition-transform transform hover:scale-105"
                                            >
                                                <Video size={16} />
                                                {t('projects.addVideo')}
                                            </button>}
                                            {!canAddVideo && !canManageDream100 && (
                                                <span className="text-xs text-gray-500 italic">Chỉ xem</span>
                                            )}
                                        </>
                                    )}
                                    {isGhost && (
                                        <div className="text-sm text-gray-500 italic flex items-center gap-1">
                                            <HelpCircle size={14} /> {t('projects.ghostChannelHint')}
                                        </div>
                                    )}
                                </div>
                            </div>
                            {isCollapsed ? null : channelProjects.length > 0 ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                                    {channelProjects.map(project => (
                                        <ProjectCard key={project.id} project={project} onSelect={() => onSelectProject(project)} channelMembers={channelMembers} selectable={selectionMode} selected={selectedProjectIds.includes(project.id)} onToggleSelect={() => toggleProjectSelection(project.id)} />
                                    ))}
                                </div>
                            ) : (
                                <div className="text-center py-8 px-6 bg-light-bg dark:bg-dark-bg rounded-lg">
                                    <p className="text-gray-500 dark:text-gray-400">
                                        {(projectsByChannel[channel.id] || []).length > 0
                                            ? t('projects.noMatchingProjects')
                                            : t('projects.noProjectsInChannel')}
                                    </p>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};