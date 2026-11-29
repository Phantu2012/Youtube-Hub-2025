import React, { useState, useRef, useEffect } from 'react';
import { Idea, IdeaStatus, ToastMessage } from '../types';
import { X, Plus, Trash2, Send, CornerDownLeft, FileText, PenLine, Sparkles, Loader } from 'lucide-react';
import { useTranslation } from '../hooks/useTranslation';
import { getIdeaStatusOptions, IDEA_STATUS_COLORS } from '../constants';

interface IdeaBankModalProps {
    isOpen: boolean;
    onClose: () => void;
    ideas: Idea[];
    onUpdateIdeas: (updatedIdeas: Idea[]) => void;
    onSelectAsMain: (title: string) => void;
    onSelectAsNext: (title: string) => void;
    onWriteScript?: (idea: Idea) => void;
    onSuggestMore?: () => Promise<number>;
    showToast: (message: string, type: ToastMessage['type']) => void;
}

export const IdeaBankModal: React.FC<IdeaBankModalProps> = ({ isOpen, onClose, ideas, onUpdateIdeas, onSelectAsMain, onSelectAsNext, onWriteScript, onSuggestMore, showToast }) => {
    const { t } = useTranslation();
    const [newIdeaInput, setNewIdeaInput] = useState('');
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const confirmTimerRef = useRef<number | null>(null);
    const statusOptions = getIdeaStatusOptions(t);
    const [localIdeas, setLocalIdeas] = useState(ideas);
    const [suggesting, setSuggesting] = useState(false);
    const pendingCount = localIdeas.filter(i => i.status !== IdeaStatus.Done).length;
    const suggestMore = async () => {
        if (!onSuggestMore) return;
        setSuggesting(true);
        try {
            const n = await onSuggestMore();
            showToast(n ? `Đã thêm ${n} ý tưởng mới vào kho.` : 'AI không tìm được ý tưởng mới không trùng, thử lại sau.', n ? 'success' : 'info');
        } catch (e: any) { showToast(e?.message || String(e), 'error'); }
        finally { setSuggesting(false); }
    };
    const [editingContentId, setEditingContentId] = useState<string | null>(null);
    const debounceTimeout = useRef<number | null>(null);

    useEffect(() => {
        setLocalIdeas(ideas);
    }, [ideas]);

    useEffect(() => {
        return () => {
            if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
            if (debounceTimeout.current) clearTimeout(debounceTimeout.current);
        };
    }, []);
    
    const debouncedUpdate = (updatedIdeas: Idea[]) => {
        if (debounceTimeout.current) {
            clearTimeout(debounceTimeout.current);
        }
        debounceTimeout.current = window.setTimeout(() => {
            onUpdateIdeas(updatedIdeas);
            showToast(t('toasts.ideaUpdated'), 'info');
        }, 1000);
    };

    const handleAddIdeas = () => {
        const lines = newIdeaInput.split('\n');
        const newIdeas: Idea[] = [];
        let currentIdea: { title: string, content: string } | null = null;
        
        lines.forEach(line => {
            const trimmed = line.trim();
            if (!trimmed) return;
            
            // Match lines starting with a number, e.g. "1. " or "1) "
            const newIdeaMatch = trimmed.match(/^(\d+[\.\)]\s+)(.*)/);
            
            if (newIdeaMatch) {
                if (currentIdea) {
                    newIdeas.push({
                        id: `idea_${Date.now()}_${Math.random()}`,
                        title: currentIdea.title,
                        content: currentIdea.content.trim(),
                        status: IdeaStatus.NotStarted
                    });
                }
                currentIdea = {
                    title: newIdeaMatch[2],
                    content: ''
                };
            } else if (currentIdea) {
                currentIdea.content += (currentIdea.content ? '\n' : '') + trimmed;
            } else {
                newIdeas.push({
                    id: `idea_${Date.now()}_${Math.random()}`,
                    title: trimmed,
                    status: IdeaStatus.NotStarted
                });
            }
        });
        
        if (currentIdea) {
            newIdeas.push({
                id: `idea_${Date.now()}_${Math.random()}`,
                title: currentIdea.title,
                content: currentIdea.content.trim(),
                status: IdeaStatus.NotStarted
            });
        }

        if (newIdeas.length === 0) return;

        const updatedIdeas = [...localIdeas, ...newIdeas];
        setLocalIdeas(updatedIdeas);
        onUpdateIdeas(updatedIdeas);
        setNewIdeaInput('');
        showToast(t('toasts.ideaAdded'), 'success');
    };

    const handleStatusChange = (ideaId: string, newStatus: IdeaStatus) => {
        const updatedIdeas = localIdeas.map(idea =>
            idea.id === ideaId ? { ...idea, status: newStatus } : idea
        );
        setLocalIdeas(updatedIdeas);
        debouncedUpdate(updatedIdeas);
    };
    
    const handleContentChange = (ideaId: string, content: string) => {
        const updatedIdeas = localIdeas.map(idea =>
            idea.id === ideaId ? { ...idea, content: content } : idea
        );
        setLocalIdeas(updatedIdeas);
        debouncedUpdate(updatedIdeas);
    }
    
    const handleDeleteClick = (ideaId: string) => {
        if (confirmTimerRef.current) {
            clearTimeout(confirmTimerRef.current);
        }

        if (confirmDeleteId === ideaId) {
            const updatedIdeas = localIdeas.filter(idea => idea.id !== ideaId);
            setLocalIdeas(updatedIdeas);
            onUpdateIdeas(updatedIdeas);
            showToast(t('toasts.ideaDeleted'), 'info');
            setConfirmDeleteId(null);
        } else {
            setConfirmDeleteId(ideaId);
            confirmTimerRef.current = window.setTimeout(() => {
                setConfirmDeleteId(null);
            }, 4000);
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black bg-opacity-70 flex justify-center items-center z-[60] p-4" onClick={onClose}>
            <div className="bg-light-card dark:bg-dark-card rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
                <div className="p-6 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
                    <div className="flex justify-between items-center">
                        <h2 className="text-2xl font-bold">{t('ideaBankModal.title')}</h2>
                        <button type="button" onClick={onClose} className="p-1 rounded-full hover:bg-gray-200 dark:hover:bg-gray-600"><X /></button>
                    </div>
                </div>

                {onSuggestMore && (
                    <div className={`px-6 py-3 flex-shrink-0 border-b border-gray-200 dark:border-gray-700 flex flex-wrap items-center justify-between gap-2 ${pendingCount === 0 ? 'bg-yellow-500/10' : ''}`}>
                        <span className="text-sm">{pendingCount === 0 ? 'Kho đã dùng hết ý tưởng.' : `Còn ${pendingCount} ý tưởng chưa làm.`} AI gợi ý thêm 20 ý tưởng (10 từ đối thủ, 10 sáng tạo), tự loại trùng.</span>
                        <button onClick={suggestMore} disabled={suggesting} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-60">
                            {suggesting ? <Loader size={15} className="animate-spin" /> : <Sparkles size={15} />} {suggesting ? 'Đang nghĩ ý tưởng…' : 'Gợi ý thêm ý tưởng'}
                        </button>
                    </div>
                )}
                <div className="p-6 flex-shrink-0 border-b border-gray-200 dark:border-gray-700">
                    <label className="font-semibold text-sm mb-2 block">{t('ideaBankModal.addNewIdea')}</label>
                    <div className="flex gap-2">
                        <textarea
                            value={newIdeaInput}
                            onChange={(e) => setNewIdeaInput(e.target.value)}
                            placeholder={t('ideaBankModal.addNewIdeaPlaceholder')}
                            rows={3}
                            className="flex-grow p-2 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md"
                        />
                        <button
                            onClick={handleAddIdeas}
                            className="flex items-center gap-2 bg-primary hover:bg-primary-dark text-white font-bold py-2 px-4 rounded-lg shadow-lg self-start"
                        >
                            <Plus size={16} />
                            {t('ideaBankModal.add')}
                        </button>
                    </div>
                </div>

                <div className="flex-grow overflow-y-auto">
                    {localIdeas.length === 0 ? (
                        <div className="text-center p-12">
                            <p className="font-semibold text-lg">{t('ideaBankModal.noIdeas')}</p>
                        </div>
                    ) : (
                        <div className="divide-y divide-gray-200 dark:divide-gray-700">
                            {localIdeas.map(idea => (
                                <React.Fragment key={idea.id}>
                                    <div className="p-4 flex items-center justify-between hover:bg-light-bg/50 dark:hover:bg-dark-bg/50">
                                        <div className="flex-1 font-medium mr-4">{idea.title}</div>
                                        <div className="flex items-center gap-2 md:gap-4">
                                            {onWriteScript && (
                                                <button
                                                    onClick={() => onWriteScript(idea)}
                                                    title="Viết kịch bản bằng Bộ máy kịch bản"
                                                    className="flex items-center gap-1 px-3 py-1.5 rounded-md bg-primary text-white text-sm font-semibold hover:bg-primary-dark whitespace-nowrap"
                                                >
                                                    <PenLine size={14} /> Viết kịch bản
                                                </button>
                                            )}
                                            <button 
                                                onClick={() => setEditingContentId(editingContentId === idea.id ? null : idea.id)} 
                                                title={t('ideaBankModal.actions.editContent')} 
                                                className={`p-2 rounded-md transition-colors ${editingContentId === idea.id ? 'bg-blue-500/10 text-blue-500' : 'text-gray-500 hover:text-blue-500'}`}
                                            >
                                                <FileText size={16} />
                                            </button>
                                            <button 
                                                onClick={() => {
                                                    const text = idea.content ? `${idea.title}\n${idea.content}` : idea.title;
                                                    onSelectAsMain(text);
                                                }} 
                                                title={t('ideaBankModal.actions.selectMain')} 
                                                className="p-2 text-green-600 hover:bg-green-500/10 rounded-md transition-colors"
                                            >
                                                <Send size={16} />
                                            </button>
                                            <button 
                                                onClick={() => {
                                                    const text = idea.content ? `${idea.title}\n${idea.content}` : idea.title;
                                                    onSelectAsNext(text);
                                                }} 
                                                title={t('ideaBankModal.actions.selectNext')} 
                                                className="p-2 text-purple-600 hover:bg-purple-500/10 rounded-md transition-colors"
                                            >
                                                <CornerDownLeft size={16} />
                                            </button>
                                            <select
                                                value={idea.status}
                                                onChange={(e) => handleStatusChange(idea.id, e.target.value as IdeaStatus)}
                                                className="bg-transparent border border-gray-300 dark:border-gray-600 rounded-md text-sm p-1"
                                            >
                                                {statusOptions.map(opt => (
                                                    <option key={opt.value} value={opt.value} className="bg-light-card dark:bg-dark-card text-light-text dark:text-dark-text">{opt.label}</option>
                                                ))}
                                            </select>
                                            <button 
                                                onClick={() => handleDeleteClick(idea.id)} 
                                                title={confirmDeleteId === idea.id ? t('ideaBankModal.deleteConfirm') : t('ideaBankModal.actions.delete')} 
                                                className={`p-2 rounded-md transition-colors ${
                                                    confirmDeleteId === idea.id 
                                                    ? 'bg-red-500 text-white' 
                                                    : 'text-gray-500 hover:text-red-500 hover:bg-red-500/10'
                                                }`}>
                                                <Trash2 size={16} />
                                            </button>
                                        </div>
                                    </div>
                                     {editingContentId === idea.id && (
                                        <div className="px-4 pb-4 bg-light-bg/50 dark:bg-dark-bg/50">
                                            <textarea
                                                value={idea.content || ''}
                                                onChange={(e) => handleContentChange(idea.id, e.target.value)}
                                                placeholder={t('ideaBankModal.contentPlaceholder')}
                                                rows={5}
                                                className="w-full p-2 text-sm bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md focus:ring-primary focus:border-primary"
                                            />
                                        </div>
                                    )}
                                </React.Fragment>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};