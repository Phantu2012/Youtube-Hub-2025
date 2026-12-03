
import { GEMINI_MODELS, OPENAI_MODELS, CLAUDE_MODELS, fetchGeminiTextModels, normalizeModel } from '../services/modelCatalog';
import { splitGeminiKeys } from '../services/geminiKeys';
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { X, Save, Key, Eye, EyeOff, Info, Bot, Youtube, Sparkles, PlusCircle, Trash2, Link, Loader, Share2, Users, Edit, Check, ClipboardList, ChevronDown, ChevronUp } from 'lucide-react';
import { ChannelDna, ApiKeys, AIProvider, AIModel, Channel, User, Role, Permission, ChannelLog } from '../types';
import { useTranslation } from '../hooks/useTranslation';
import { ChannelDnaWizard } from './ChannelDnaWizard';
import { ALL_PERMISSIONS, getDefaultRoles } from '../constants';
import { getChannelRoles } from '../utils/permissions';


interface SettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    user: User;
    apiKeys: ApiKeys;
    selectedProvider: AIProvider;
    selectedModel: AIModel;
    currentChannels: ChannelDna;
    onSave: (settings: { apiKeys: ApiKeys, selectedProvider: AIProvider, selectedModel: AIModel }) => void;
    /** Called on every key edit so keys are kept in this browser right away, without pressing Save. */
    onKeysChange?: (keys: ApiKeys) => void;
    onAddChannel: (channel: Omit<Channel, 'id' | 'ownerId' | 'members' | 'roles'>) => Promise<void>;
    onUpdateChannel: (channel: Channel) => void;
    onDeleteChannel: (channelId: string) => void;
    onShareChannel: (channel: Channel) => void;
    showToast: (message: string, type: 'success' | 'error' | 'info') => void;
    onUpdateChannelRoles: (channelId: string, roles: Role[]) => void;
}

const models: Record<AIProvider, { value: AIModel, label: string }[]> = {
    gemini: GEMINI_MODELS.map(m => ({ value: m.value, label: m.note ? `${m.label} — ${m.note}` : m.label })),
    openai: OPENAI_MODELS.map(m => ({ value: m.value, label: m.label })),
    claude: CLAUDE_MODELS.map(m => ({ value: m.value, label: m.note ? `${m.label} — ${m.note}` : m.label })),
};


/** Several Gemini keys, stored one per line in apiKeys.gemini. */
const MultiKeyInput: React.FC<{ value: string; onChange: (v: string) => void; label: string; placeholder: string; check: (k: string) => Promise<unknown>; hint: string; addLabel: string }> = ({ value, onChange, label, placeholder, check, hint, addLabel }) => {
    const [rows, setRows] = useState<string[]>(() => { const k = splitGeminiKeys(value); return k.length ? k : ['']; });
    const [show, setShow] = useState(false);
    const [status, setStatus] = useState<Record<number, 'ok' | 'bad' | 'checking'>>({});
    const joined = (r: string[]) => r.map(x => x.trim()).filter(Boolean).join('\n');
    // Follow the saved value when it arrives or changes from outside (keys load after the form is drawn).
    useEffect(() => {
        if ((value || '') !== joined(rows)) { const k = splitGeminiKeys(value || ''); setRows(k.length ? k : ['']); }
    }, [value]);
    const update = (next: string[]) => { setRows(next); onChange(joined(next)); };
    const checkAll = async () => {
        await Promise.all(rows.map(async (k, i) => {
            if (!k.trim()) return;
            setStatus(s => ({ ...s, [i]: 'checking' }));
            try { await check(k.trim()); setStatus(s => ({ ...s, [i]: 'ok' })); }
            catch { setStatus(s => ({ ...s, [i]: 'bad' })); }
        }));
    };
    const filled = rows.filter(r => r.trim()).length;
    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between">
                <label className="font-semibold text-sm">{label} {filled > 1 && <span className="font-normal text-xs text-gray-500">({filled} key — tự chuyển key khi key đang dùng hết lượt)</span>}</label>
                <button type="button" onClick={() => setShow(!show)} className="text-xs text-gray-500 hover:text-primary">{show ? 'Ẩn key' : 'Hiện key'}</button>
            </div>
            {rows.map((k, i) => (
                <div key={i} className="flex items-center gap-2">
                    <span className="text-xs text-gray-500 w-5 text-right">{i + 1}</span>
                    <input type={show ? 'text' : 'password'} value={k} onChange={e => { const n = [...rows]; n[i] = e.target.value; update(n); setStatus(s => { const c = { ...s }; delete c[i]; return c; }); }}
                        placeholder={placeholder} className="flex-1 p-2 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md text-sm" />
                    <span className="w-16 text-xs">{status[i] === 'ok' ? <span className="text-green-600">✓ dùng được</span> : status[i] === 'bad' ? <span className="text-red-600">✗ lỗi</span> : status[i] === 'checking' ? <span className="text-gray-500">đang thử…</span> : ''}</span>
                    <button type="button" onClick={() => update(rows.length > 1 ? rows.filter((_, j) => j !== i) : [''])} className="px-2 text-gray-400 hover:text-red-600" title="Xoá key này">✕</button>
                </div>
            ))}
            <div className="flex items-center gap-3 text-xs">
                <button type="button" onClick={() => update([...rows, ''])} className="px-3 py-1.5 rounded-md border border-gray-300 dark:border-gray-600 hover:border-primary">{addLabel}</button>
                <button type="button" onClick={checkAll} disabled={!filled} className="underline text-primary disabled:opacity-50">Kiểm tra tất cả key</button>
            </div>
            <p className="text-xs text-gray-500">{hint}</p>
        </div>
    );
};

const ApiKeyInput: React.FC<{
    id: string;
    label: string;
    value: string;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    placeholder: string;
}> = ({ id, label, value, onChange, placeholder }) => {
    const [isVisible, setIsVisible] = useState(false);
    const { t } = useTranslation();

    return (
        <div className="relative">
            <label htmlFor={id} className="font-semibold text-sm mb-1 block">{label}</label>
            <input
                id={id}
                type={isVisible ? 'text' : 'password'}
                value={value}
                onChange={onChange}
                className="w-full p-2 pr-10 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md"
                placeholder={placeholder}
            />
            <button
                type="button"
                onClick={() => setIsVisible(!isVisible)}
                className="absolute inset-y-0 right-0 top-6 px-3 flex items-center text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"
                aria-label={isVisible ? t('settings.hideApiKey') : t('settings.showApiKey')}
            >
                {isVisible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
        </div>
    );
};

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose, user, apiKeys, selectedProvider, selectedModel, currentChannels, onSave, onKeysChange, onAddChannel, onUpdateChannel, onDeleteChannel, onShareChannel, showToast, onUpdateChannelRoles }) => {
    const { t } = useTranslation();
    const [activeTab, setActiveTab] = useState<'general' | 'channels' | 'roles'>('general');
    const [localApiKeys, setLocalApiKeys] = useState(apiKeys);
    const [localProvider, setLocalProvider] = useState<AIProvider>(selectedProvider);
    const [localModel, setLocalModel] = useState<AIModel>(normalizeModel(selectedModel, selectedProvider));
    const [geminiLive, setGeminiLive] = useState<string[] | null>(null);
    const [checkingModels, setCheckingModels] = useState(false);
    const checkGeminiModels = async () => {
        if (!localApiKeys.gemini) return;
        setCheckingModels(true);
        try { setGeminiLive(await fetchGeminiTextModels(splitGeminiKeys(localApiKeys.gemini)[0])); }
        catch (e: any) { showToast(`Không đọc được danh sách model: ${e?.message || e}`, 'error'); }
        finally { setCheckingModels(false); }
    };
    const [editingChannel, setEditingChannel] = useState<Channel | null>(null);
    const [isWizardOpen, setIsWizardOpen] = useState(false);
    const [isAddingChannel, setIsAddingChannel] = useState(false);
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const confirmTimerRef = useRef<number | null>(null);
    const [expandedLogChannelId, setExpandedLogChannelId] = useState<string | null>(null);
    
    // State for roles management
    const ownedChannels = useMemo(() => currentChannels.filter(c => c.ownerId === user.uid), [currentChannels, user.uid]);
    const [managingRolesForChannelId, setManagingRolesForChannelId] = useState<string | null>(ownedChannels[0]?.id || null);
    const [editingRole, setEditingRole] = useState<Role | null>(null);

    const permissionGroups = useMemo(() => {
        return ALL_PERMISSIONS.reduce((acc, p) => {
            if (!acc[p.group]) acc[p.group] = [];
            acc[p.group].push(p);
            return acc;
        }, {} as Record<string, typeof ALL_PERMISSIONS>);
    }, []);

    useEffect(() => {
        return () => {
            if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
        };
    }, []);

    // The modal stays mounted while closed, so refresh the fields from the saved keys every time it opens
    // (otherwise it keeps the empty keys it was created with before the account's keys finished loading).
    useEffect(() => {
        if (!isOpen) return;
        setLocalApiKeys(apiKeys);
        setLocalProvider(selectedProvider);
        setLocalModel(normalizeModel(selectedModel, selectedProvider));
    }, [isOpen]);

    const handleApiKeyChange = (provider: keyof ApiKeys, value: string) => {
        const next = { ...localApiKeys, [provider]: value };
        setLocalApiKeys(next);
        onKeysChange?.(next);
    };
    
    const handleChannelChange = (id: string, field: 'name' | 'dna' | 'channelUrl', value: string) => {
        const channelToUpdate = currentChannels.find(ch => ch.id === id);
        if (channelToUpdate) {
            onUpdateChannel({ ...channelToUpdate, [field]: value });
        }
    };

    const handleChannelLogChange = (id: string, field: keyof ChannelLog, value: string) => {
        const channelToUpdate = currentChannels.find(ch => ch.id === id);
        if (channelToUpdate) {
            const currentLog = channelToUpdate.log || {};
            const updatedLog = { ...currentLog, [field]: value };
            onUpdateChannel({ ...channelToUpdate, log: updatedLog });
        }
    };

    const handleAddNewChannel = async () => {
        setIsAddingChannel(true);
        try {
            const newChannel: Omit<Channel, 'id' | 'ownerId' | 'members' | 'roles'> = {
                name: t('settings.newChannelName'),
                dna: '',
                channelUrl: '',
            };
            await onAddChannel(newChannel);
        } catch (error) {
            console.error("Failed to add channel:", error);
        } finally {
            setIsAddingChannel(false);
        }
    };
    
    const handleDeleteChannelClick = (channelId: string) => {
        if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);

        if (confirmDeleteId === channelId) {
            onDeleteChannel(channelId);
            setConfirmDeleteId(null);
        } else {
            setConfirmDeleteId(channelId);
            confirmTimerRef.current = window.setTimeout(() => {
                setConfirmDeleteId(null);
            }, 4000);
        }
    };
    
    const handleLaunchWizard = (channel: Channel) => {
        setEditingChannel(channel);
        setIsWizardOpen(true);
    };

    const handleDnaGenerated = (newDna: string) => {
        if (editingChannel) {
            handleChannelChange(editingChannel.id, 'dna', newDna);
        }
        setIsWizardOpen(false);
        setEditingChannel(null);
    };

    const handleSaveRole = () => {
        if (!editingRole || !managingRolesForChannelId) return;
        const channel = currentChannels.find(c => c.id === managingRolesForChannelId);
        if (!channel) return;
        
        let roles = [...getChannelRoles(channel, t)];
        const isNew = !roles.some(r => r.id === editingRole.id);

        if (isNew) {
            roles.push(editingRole);
        } else {
            roles = roles.map(r => r.id === editingRole.id ? editingRole : r);
        }
        
        onUpdateChannelRoles(channel.id, roles);
        setEditingRole(null);
    };
    
    const handleDeleteRole = (roleId: string) => {
        if (!managingRolesForChannelId) return;
        const channel = currentChannels.find(c => c.id === managingRolesForChannelId);
        if (!channel) return;
        
        // Ensure role is not in use
        const isRoleInUse = Object.values(channel.members).includes(roleId);
        if (isRoleInUse) {
            showToast(t('toasts.roleInUseError'), 'error');
            return;
        }

        const updatedRoles = getChannelRoles(channel, t).filter(r => r.id !== roleId);
        onUpdateChannelRoles(channel.id, updatedRoles);
    };
    
    const handleAddNewRole = () => {
        setEditingRole({
            id: `role_${Date.now()}`,
            name: '',
            permissions: [],
        });
    };
    
    const handlePermissionToggle = (permission: Permission, isChecked: boolean) => {
        if (!editingRole) return;
        let newPermissions = [...editingRole.permissions];
        if (isChecked) {
            if (!newPermissions.includes(permission)) {
                newPermissions.push(permission);
            }
        } else {
            newPermissions = newPermissions.filter(p => p !== permission);
        }
        setEditingRole({ ...editingRole, permissions: newPermissions });
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onSave({ apiKeys: localApiKeys, selectedProvider: localProvider, selectedModel: localModel });
        onClose();
    };

    const handleProviderChange = (provider: AIProvider) => {
        setLocalProvider(provider);
        setLocalModel(models[provider][0].value);
    };

    if (!isOpen) return null;
    
    const selectedChannelForRoles = currentChannels.find(c => c.id === managingRolesForChannelId);
    const rolesForSelectedChannel = getChannelRoles(selectedChannelForRoles, t);

    return (
        <>
            <div className="fixed inset-0 bg-black bg-opacity-60 flex justify-center items-center z-50 p-4" onClick={onClose}>
                <div className="bg-light-card dark:bg-dark-card rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
                    <form onSubmit={handleSubmit} className="flex flex-col flex-grow overflow-hidden">
                        <div className="p-6 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
                            <div className="flex justify-between items-center">
                                <h2 className="text-2xl font-bold">{t('settings.title')}</h2>
                                <button type="button" onClick={onClose} className="p-1 rounded-full hover:bg-gray-200 dark:hover:bg-gray-600"><X /></button>
                            </div>
                            <div className="border-b border-gray-200 dark:border-gray-700 mt-4">
                                <nav className="-mb-px flex space-x-4" aria-label="Tabs">
                                    <button type="button" onClick={() => setActiveTab('general')} className={`whitespace-nowrap py-3 px-1 border-b-2 font-medium text-sm ${activeTab === 'general' ? 'border-primary text-primary' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>General</button>
                                    <button type="button" onClick={() => setActiveTab('channels')} className={`whitespace-nowrap py-3 px-1 border-b-2 font-medium text-sm ${activeTab === 'channels' ? 'border-primary text-primary' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>Channels</button>
                                    <button type="button" onClick={() => setActiveTab('roles')} className={`whitespace-nowrap py-3 px-1 border-b-2 font-medium text-sm ${activeTab === 'roles' ? 'border-primary text-primary' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>Roles & Permissions</button>
                                </nav>
                            </div>
                        </div>

                        <div className="p-6 space-y-6 overflow-y-auto flex-grow">
                             {activeTab === 'general' && (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div>
                                        <h3 className="text-lg font-bold flex items-center gap-2 mb-3">
                                            <Bot size={20} /> {t('settings.aiProvider.title')}
                                        </h3>
                                        <div className="space-y-4">
                                            <div>
                                                <label className="font-semibold text-sm mb-2 block">{t('settings.aiProvider.selectProvider')}</label>
                                                <div className="flex gap-4">
                                                    {(['gemini', 'openai', 'claude'] as AIProvider[]).map(provider => (
                                                        <label key={provider} className="flex items-center gap-2 cursor-pointer">
                                                            <input
                                                                type="radio"
                                                                name="ai-provider"
                                                                value={provider}
                                                                checked={localProvider === provider}
                                                                onChange={() => handleProviderChange(provider)}
                                                                className="form-radio text-primary focus:ring-primary"
                                                            />
                                                            <span className="capitalize">{provider}</span>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>
                                            <div>
                                                <label htmlFor="ai-model" className="font-semibold text-sm mb-1 block">{t('settings.aiProvider.selectModel')}</label>
                                                <select
                                                    id="ai-model"
                                                    value={localModel}
                                                    onChange={(e) => setLocalModel(e.target.value as AIModel)}
                                                    className="w-full p-2 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md"
                                                >
                                                    {models[localProvider] && models[localProvider].map(model => (
                                                        <option key={model.value} value={model.value}>{model.label}{localProvider === 'gemini' && geminiLive && !geminiLive.includes(model.value) ? ' (key này không có)' : ''}</option>
                                                    ))}
                                                    {localProvider === 'gemini' && geminiLive && geminiLive.filter(m => !models.gemini.some(x => x.value === m) && /^gemini-[\d.]+-(flash|pro)/.test(m)).map(m => (
                                                        <option key={m} value={m}>{m} (mới phát hiện)</option>
                                                    ))}
                                                </select>
                                                {localProvider === 'gemini' && (
                                                    <div className="mt-1 text-xs text-gray-500 flex items-center gap-2">
                                                        <button type="button" onClick={checkGeminiModels} disabled={!localApiKeys.gemini || checkingModels} className="underline text-primary disabled:opacity-50">{checkingModels ? 'Đang kiểm tra…' : 'Kiểm tra model với key Gemini'}</button>
                                                        <span>Nếu model đang chọn quá tải hoặc hết lượt, app tự chuyển sang model dự phòng.</span>
                                                    </div>
                                                )}
                                            </div>
                                            <MultiKeyInput label="Gemini API Key" placeholder="AIza…" addLabel="+ Thêm key Gemini" value={localApiKeys.gemini || ''} onChange={v => handleApiKeyChange('gemini', v)} check={fetchGeminiTextModels}
                                                hint="Mỗi lần gọi AI (kể cả giọng đọc Gemini TTS), app chia đều cho các key. Key nào hết lượt hoặc lỗi thì tự chuyển sang key khác và tạm bỏ qua key đó 30–60 phút. Nên lấy mỗi key từ một dự án Google Cloud khác nhau để hạn mức không dùng chung." />
                                            <MultiKeyInput label="ElevenLabs API Key (giọng đọc)" placeholder="sk_…" addLabel="+ Thêm key ElevenLabs" value={localApiKeys.elevenlabs || ''} onChange={v => handleApiKeyChange('elevenlabs', v)}
                                                check={async k => { const r = await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': k } }); if (!r.ok) throw new Error(String(r.status)); }}
                                                hint="Dùng cho Tạo giọng đọc bằng ElevenLabs (Eleven v4). Key hết ký tự thì tự chuyển key khác." />
                                            <MultiKeyInput label="Google Cloud Text-to-Speech API Key (Chirp 3 HD)" placeholder="AIza…" addLabel="+ Thêm key Google TTS" value={localApiKeys.googleTts || ''} onChange={v => handleApiKeyChange('googleTts', v)}
                                                check={async k => { const r = await fetch(`https://texttospeech.googleapis.com/v1/voices?languageCode=vi-VN&key=${k}`); if (!r.ok) throw new Error(String(r.status)); }}
                                                hint="Key của dự án Google Cloud đã bật Cloud Text-to-Speech API và thanh toán. Không bắt buộc nếu chỉ dùng Gemini TTS hoặc ElevenLabs." />
                                            <ApiKeyInput
                                                id="openaiApiKey"
                                                label="OpenAI API Key"
                                                value={localApiKeys.openai}
                                                onChange={(e) => handleApiKeyChange('openai', e.target.value)}
                                                placeholder={t('settings.apiKeyPlaceholder')}
                                            />
                                            <ApiKeyInput
                                                id="claudeApiKey"
                                                label="Claude API Key"
                                                value={localApiKeys.claude}
                                                onChange={(e) => handleApiKeyChange('claude', e.target.value)}
                                                placeholder={t('settings.apiKeyPlaceholder')}
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <h3 className="text-lg font-bold flex items-center gap-2 mb-3">
                                            <Youtube size={20} /> {t('settings.youtubeApi.title')}
                                        </h3>
                                        <ApiKeyInput
                                            id="youtubeApiKey"
                                            label={t('settings.youtubeApiKey')}
                                            value={localApiKeys.youtube}
                                            onChange={(e) => handleApiKeyChange('youtube', e.target.value)}
                                            placeholder={t('settings.apiKeyPlaceholder')}
                                        />
                                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                                            {t('settings.youtubeApi.note')}
                                        </p>
                                    </div>
                                </div>
                             )}
                            
                            {activeTab === 'channels' && (
                                <div>
                                    <div className="flex justify-between items-center mb-3">
                                        <h3 className="text-lg font-bold flex items-center gap-2">
                                            <Info size={20} /> {t('settings.manageChannels')}
                                        </h3>
                                    </div>
                                    <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                                        {t('settings.channelDnaDescription')}
                                    </p>
                                    <div className="space-y-4">
                                        {currentChannels.map(channel => {
                                            const isOwner = user.uid === channel.ownerId;
                                            const isLogExpanded = expandedLogChannelId === channel.id;
                                            return (
                                            <div key={channel.id} className="p-4 border border-gray-200 dark:border-gray-700 rounded-lg space-y-3">
                                                <div className="flex items-center justify-between">
                                                    <input
                                                        type="text"
                                                        value={channel.name}
                                                        onChange={(e) => handleChannelChange(channel.id, 'name', e.target.value)}
                                                        className="text-lg font-semibold bg-transparent border-b border-gray-300 dark:border-gray-600 focus:outline-none focus:border-primary"
                                                        placeholder={t('settings.channelNamePlaceholder')}
                                                        readOnly={!isOwner}
                                                    />
                                                    <div className="flex items-center gap-2">
                                                        {isOwner && (
                                                            <>
                                                                <button type="button" onClick={() => onShareChannel(channel)} className="p-2 text-gray-500 hover:text-green-500" title={t('settings.shareChannel')}><Share2 size={16} /></button>
                                                                <button type="button" onClick={() => handleLaunchWizard(channel)} className="p-2 text-gray-500 hover:text-purple-500" title={t('settings.buildWithAI')}><Sparkles size={16} /></button>
                                                                {/* Nhật ký kênh đã chuyển ra trang Dự án (nút "Nhật ký kênh") */}
                                                                <button 
                                                                    type="button" 
                                                                    onClick={() => handleDeleteChannelClick(channel.id)} 
                                                                    className={`p-2 rounded-md transition-colors ${confirmDeleteId === channel.id ? 'bg-red-500 text-white' : 'text-gray-500 hover:text-red-500'}`} 
                                                                    title={confirmDeleteId === channel.id ? t('settings.deleteChannelConfirmation') : t('settings.deleteChannel')}
                                                                >
                                                                    <Trash2 size={16} />
                                                                </button>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>
                                                
                                                <div>
                                                    <label className="font-semibold text-sm mb-1 block flex items-center gap-2"><Link size={14}/>{t('settings.channelUrl')}</label>
                                                    <input
                                                        type="url"
                                                        value={channel.channelUrl || ''}
                                                        onChange={(e) => handleChannelChange(channel.id, 'channelUrl', e.target.value)}
                                                        className="w-full p-2 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md text-sm"
                                                        placeholder={t('settings.channelUrlPlaceholder')}
                                                        readOnly={!isOwner}
                                                    />
                                                </div>

                                                <textarea
                                                    value={channel.dna}
                                                    onChange={(e) => handleChannelChange(channel.id, 'dna', e.target.value)}
                                                    className="w-full p-2 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md text-sm"
                                                    placeholder={t('settings.dna.placeholder')}
                                                    rows={4}
                                                    readOnly={!isOwner}
                                                />

                                                {/* Channel Log Section */}
                                                {isLogExpanded && (
                                                    <div className="mt-4 p-4 bg-light-bg dark:bg-dark-bg/50 border border-gray-300 dark:border-gray-600 rounded-md">
                                                        <h4 className="font-bold text-sm mb-3 flex items-center gap-2 text-primary">
                                                            <ClipboardList size={16} /> {t('settings.channelLog.title')}
                                                        </h4>
                                                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.creationDate')}</label>
                                                                <input type="date" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.creationDate || ''} onChange={e => handleChannelLogChange(channel.id, 'creationDate', e.target.value)} />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.channelEmail')}</label>
                                                                <input type="email" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.channelEmail || ''} onChange={e => handleChannelLogChange(channel.id, 'channelEmail', e.target.value)} />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.recoveryEmail')}</label>
                                                                <input type="email" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.recoveryEmail || ''} onChange={e => handleChannelLogChange(channel.id, 'recoveryEmail', e.target.value)} />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.phoneNumber')}</label>
                                                                <input type="text" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.phoneNumber || ''} onChange={e => handleChannelLogChange(channel.id, 'phoneNumber', e.target.value)} placeholder="09xxxxxxx" />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.identityInfo')}</label>
                                                                <input type="text" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.identityInfo || ''} onChange={e => handleChannelLogChange(channel.id, 'identityInfo', e.target.value)} placeholder="Name/DOB" />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.postingSchedule')}</label>
                                                                <input type="text" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.postingSchedule || ''} onChange={e => handleChannelLogChange(channel.id, 'postingSchedule', e.target.value)} placeholder="e.g., Mon, Wed, Fri at 8 PM" />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.firstVideoDate')}</label>
                                                                <input type="date" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.firstVideoDate || ''} onChange={e => handleChannelLogChange(channel.id, 'firstVideoDate', e.target.value)} />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.monetizationDate')}</label>
                                                                <input type="date" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.monetizationDate || ''} onChange={e => handleChannelLogChange(channel.id, 'monetizationDate', e.target.value)} />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.adsenseEmail')}</label>
                                                                <input type="email" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.adsenseEmail || ''} onChange={e => handleChannelLogChange(channel.id, 'adsenseEmail', e.target.value)} />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.manager')}</label>
                                                                <input type="text" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.manager || ''} onChange={e => handleChannelLogChange(channel.id, 'manager', e.target.value)} />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.editor')}</label>
                                                                <input type="text" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.editor || ''} onChange={e => handleChannelLogChange(channel.id, 'editor', e.target.value)} />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.contentCreator')}</label>
                                                                <input type="text" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.contentCreator || ''} onChange={e => handleChannelLogChange(channel.id, 'contentCreator', e.target.value)} />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.country')}</label>
                                                                <input type="text" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.country || ''} onChange={e => handleChannelLogChange(channel.id, 'country', e.target.value)} />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.aiVoice')}</label>
                                                                <input type="text" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.aiVoice || ''} onChange={e => handleChannelLogChange(channel.id, 'aiVoice', e.target.value)} />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.imageSource')}</label>
                                                                <input type="text" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.imageSource || ''} onChange={e => handleChannelLogChange(channel.id, 'imageSource', e.target.value)} />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.videoSource')}</label>
                                                                <input type="text" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.videoSource || ''} onChange={e => handleChannelLogChange(channel.id, 'videoSource', e.target.value)} />
                                                            </div>
                                                            <div>
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.proxyInfo')}</label>
                                                                <input type="text" className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" value={channel.log?.proxyInfo || ''} onChange={e => handleChannelLogChange(channel.id, 'proxyInfo', e.target.value)} />
                                                            </div>
                                                            <div className="md:col-span-2 lg:col-span-3">
                                                                <label className="text-xs font-semibold block mb-1">{t('settings.channelLog.notes')}</label>
                                                                <textarea className="w-full p-2 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-card" rows={3} value={channel.log?.notes || ''} onChange={e => handleChannelLogChange(channel.id, 'notes', e.target.value)} placeholder="Strikes, important events, etc." />
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        )})}
                                        <button
                                            type="button"
                                            onClick={handleAddNewChannel}
                                            disabled={isAddingChannel}
                                            className="w-full flex items-center justify-center gap-2 text-sm text-primary font-semibold py-2 px-4 rounded-lg border-2 border-dashed border-primary/50 hover:bg-primary/10 disabled:opacity-50 disabled:cursor-wait"
                                        >
                                            {isAddingChannel ? <Loader size={16} className="animate-spin" /> : <PlusCircle size={16} />}
                                            {isAddingChannel ? t('settings.addingChannel') : t('settings.addChannel')}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {activeTab === 'roles' && (
                                <div className="space-y-4">
                                    <div className="flex justify-between items-center">
                                        <h3 className="text-lg font-bold flex items-center gap-2"><Users size={20} /> {t('settings.rolesPermissionsTab')}</h3>
                                        <select
                                            value={managingRolesForChannelId || ''}
                                            onChange={e => setManagingRolesForChannelId(e.target.value)}
                                            className="p-2 text-sm bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md"
                                        >
                                            <option value="" disabled>{t('automation.selectChannelPlaceholder')}</option>
                                            {ownedChannels.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                        </select>
                                    </div>

                                    {managingRolesForChannelId && !editingRole && (
                                        <div className="p-4 border border-gray-200 dark:border-gray-700 rounded-lg space-y-3">
                                            {rolesForSelectedChannel.map(role => (
                                                <div key={role.id} className="flex items-center justify-between p-2 rounded-md hover:bg-light-bg dark:hover:bg-dark-bg">
                                                    <span className="font-semibold">{role.name}</span>
                                                    <div className="flex items-center gap-2">
                                                        <button type="button" onClick={() => setEditingRole(role)} className="p-2 text-gray-500 hover:text-blue-500"><Edit size={16} /></button>
                                                        {!role.isDefault && (
                                                            <button type="button" onClick={() => handleDeleteRole(role.id)} className="p-2 text-gray-500 hover:text-red-500"><Trash2 size={16} /></button>
                                                        )}
                                                    </div>
                                                </div>
                                            ))}
                                            <button type="button" onClick={handleAddNewRole} className="w-full flex items-center justify-center gap-2 text-sm text-primary font-semibold py-2 px-4 rounded-lg border-2 border-dashed border-primary/50 hover:bg-primary/10">
                                                <PlusCircle size={16} /> {t('settings.roles.add')}
                                            </button>
                                        </div>
                                    )}

                                    {editingRole && (
                                        <div className="p-4 border border-primary/50 rounded-lg space-y-4">
                                            <h4 className="text-md font-bold">{editingRole.id.startsWith('role_') ? t('settings.roles.add') : t('settings.roles.edit', {name: editingRole.name})}</h4>
                                            <input
                                                type="text"
                                                value={editingRole.name}
                                                onChange={e => setEditingRole({ ...editingRole, name: e.target.value })}
                                                placeholder={t('settings.roles.namePlaceholder')}
                                                className="w-full p-2 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md"
                                            />
                                            <div className="space-y-3 max-h-64 overflow-y-auto pr-2">
                                                {Object.entries(permissionGroups).map(([group, permissions]) => (
                                                    <div key={group}>
                                                        <h5 className="font-semibold capitalize text-sm mb-2 text-primary">{t(`permissions.group.${group}`)}</h5>
                                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                            {/* FIX: Cast 'permissions' to the correct array type, as Object.entries can lose type information for indexed types. */}
                                                            {(permissions as typeof ALL_PERMISSIONS).map(p => (
                                                                <label key={p.id} className="flex items-center gap-2 text-sm cursor-pointer">
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={editingRole.permissions.includes(p.id)}
                                                                        onChange={e => handlePermissionToggle(p.id, e.target.checked)}
                                                                        className="form-checkbox h-4 w-4 rounded text-primary focus:ring-primary-dark"
                                                                    />
                                                                    <span>{t(p.labelKey)}</span>
                                                                </label>
                                                            ))}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                            <div className="flex justify-end gap-3">
                                                <button type="button" onClick={() => setEditingRole(null)} className="py-2 px-4 rounded-lg font-semibold bg-gray-200 dark:bg-gray-600">{t('common.cancel')}</button>
                                                <button type="button" onClick={handleSaveRole} className="flex items-center gap-2 bg-primary hover:bg-primary-dark text-white font-bold py-2 px-4 rounded-lg"><Check size={16} /> {t('settings.roles.save')}</button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                        </div>

                        <div className="p-4 bg-light-bg dark:bg-dark-bg/50 border-t border-gray-200 dark:border-gray-700 flex justify-end gap-4 flex-shrink-0">
                            <button type="button" onClick={onClose} className="py-2 px-4 rounded-lg font-semibold bg-gray-200 dark:bg-gray-600 hover:bg-gray-300 dark:hover:bg-gray-500">{t('common.cancel')}</button>
                            <button type="submit" className="flex items-center gap-2 bg-primary hover:bg-primary-dark text-white font-bold py-2 px-4 rounded-lg shadow-lg">
                                <Save size={16} /> {t('settings.save')}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
            
            {isWizardOpen && editingChannel && (
                <ChannelDnaWizard 
                    isOpen={isWizardOpen}
                    onClose={() => setIsWizardOpen(false)}
                    onComplete={handleDnaGenerated}
                    apiKeys={apiKeys}
                    selectedProvider={selectedProvider}
                    selectedModel={selectedModel}
                />
            )}
        </>
    );
};
