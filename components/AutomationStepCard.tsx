import React, { useState, useRef, useEffect } from 'react';
import { AutomationStep, AutomationStepStatus, ToastMessage } from '../types';
import { CheckCircle, Loader, XCircle, AlertTriangle, Sparkles, ChevronDown, ClipboardCopy, Settings, Check, RotateCcw, Play, ListVideo, SkipForward } from 'lucide-react';
import { useTranslation } from '../hooks/useTranslation';

interface Step5Inputs {
    title: string;
    thumbOverlayL1: string;
    thumbOverlayL2: string;
    nextVideoUrl: string;
    keywords: string;
}

interface AutomationStepCardProps {
    step: AutomationStep;
    status: AutomationStepStatus;
    output: string;
    onPromptChange: (id: number, newPrompt: string) => void;
    onRestoreDefault: (stepId: number) => void;
    onToggle: (id: number) => void;
    settings: Record<string, string | number>;
    onSettingChange: (key: string, value: string | number) => void;
    isRunning: boolean;
    showToast: (message: string, type: ToastMessage['type']) => void;
    onRerun: (stepId: number, mode: 'single' | 'from_here') => void;
    step5Inputs?: Step5Inputs;
    onStep5InputChange?: (field: keyof Step5Inputs, value: string) => void;
    onOverrideChange?: (id: number, field: 'sourceStepId' | 'modelOverride', value: any) => void;
    availableSteps?: AutomationStep[];
    onOutputChange?: (id: number, newOutput: string) => void;
}

const StatusIcon: React.FC<{ status: AutomationStepStatus }> = ({ status }) => {
    switch (status) {
        case AutomationStepStatus.Running:
            return <Loader size={20} className="animate-spin text-blue-500" />;
        case AutomationStepStatus.Completed:
            return <CheckCircle size={20} className="text-green-500" />;
        case AutomationStepStatus.Error:
            return <XCircle size={20} className="text-red-500" />;
        case AutomationStepStatus.Skipped:
            return <SkipForward size={20} className="text-gray-500" />;
        case AutomationStepStatus.Pending:
        default:
            return <AlertTriangle size={20} className="text-gray-400" />;
    }
};

export const AutomationStepCard: React.FC<AutomationStepCardProps> = ({ step, status, output, onPromptChange, onRestoreDefault, onToggle, settings, onSettingChange, isRunning, showToast, onRerun, step5Inputs, onStep5InputChange, onOverrideChange, availableSteps, onOutputChange }) => {
    const { t } = useTranslation();
    const [isExpanded, setIsExpanded] = useState(false);
    const [isCopied, setIsCopied] = useState(false);
    const [isRerunMenuOpen, setIsRerunMenuOpen] = useState(false);
    const rerunMenuRef = useRef<HTMLDivElement>(null);
    const [confirmRestore, setConfirmRestore] = useState(false);
    const confirmTimerRef = useRef<number | null>(null);
    const isEnabled = step.enabled ?? true;
    const [isSourceMenuOpen, setIsSourceMenuOpen] = useState(false);
    const sourceMenuRef = useRef<HTMLDivElement>(null);
    const selectedSources = step.sourceStepIds || [];

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (rerunMenuRef.current && !rerunMenuRef.current.contains(event.target as Node)) {
                setIsRerunMenuOpen(false);
            }
            if (sourceMenuRef.current && !sourceMenuRef.current.contains(event.target as Node)) {
                setIsSourceMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, []);

    useEffect(() => {
        // Clear timeout on unmount
        return () => {
            if (confirmTimerRef.current) {
                clearTimeout(confirmTimerRef.current);
            }
        };
    }, []);

    const handleCopy = () => {
        if (output) {
            navigator.clipboard.writeText(output);
            showToast(t('toasts.copied'), 'success');
            setIsCopied(true);
            setTimeout(() => setIsCopied(false), 2000);
        }
    };

    const handleRerunClick = (mode: 'single' | 'from_here') => {
        onRerun(step.id, mode);
        setIsRerunMenuOpen(false);
    };

    const handleRestoreDefaultClick = () => {
        if (confirmTimerRef.current) {
            clearTimeout(confirmTimerRef.current);
        }

        if (confirmRestore) {
            onRestoreDefault(step.id);
            setConfirmRestore(false);
        } else {
            setConfirmRestore(true);
            confirmTimerRef.current = window.setTimeout(() => {
                setConfirmRestore(false);
            }, 4000);
        }
    };

    return (
        <div className={`bg-light-card dark:bg-dark-card rounded-lg shadow-md transition-all duration-300 ${!isEnabled ? 'opacity-60 bg-gray-50 dark:bg-dark-bg/50' : ''}`}>
            <div className="p-4 border-b border-gray-200 dark:border-gray-700 flex justify-between items-center">
                <div className="flex items-center gap-3">
                    <label htmlFor={`toggle-step-${step.id}`} className="flex items-center cursor-pointer" title={t(isEnabled ? 'automation.disableStep' : 'automation.enableStep')}>
                        <div className="relative">
                            <input
                                id={`toggle-step-${step.id}`}
                                type="checkbox"
                                className="sr-only"
                                checked={isEnabled}
                                onChange={() => onToggle(step.id)}
                                disabled={isRunning}
                            />
                            <div className={`block w-10 h-6 rounded-full transition-colors ${isEnabled ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}></div>
                            <div className={`dot absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform ${isEnabled ? 'translate-x-4' : ''}`}></div>
                        </div>
                    </label>
                    <StatusIcon status={status} />
                    <div className="flex items-baseline gap-2">
                        <h3 className="font-bold text-lg">{t('automation.stepLabel', { id: step.id })}</h3>
                        <span className="font-semibold text-gray-700 dark:text-gray-300">{t(step.name)}</span>
                    </div>
                </div>

                {/* Override Selectors */}
                <div className="hidden md:flex items-center gap-4 text-sm ml-auto mr-4">
                    {step.id > 1 && (
                        <div className="flex items-center gap-1 relative" ref={sourceMenuRef}>
                            <label className="text-gray-500 whitespace-nowrap">Nguồn:</label>
                            <button
                                onClick={() => setIsSourceMenuOpen(!isSourceMenuOpen)}
                                disabled={isRunning}
                                className="border border-gray-300 dark:border-gray-600 rounded px-2 py-1 bg-transparent text-gray-700 dark:text-gray-300 min-w-[100px] text-left focus:border-red-500 flex justify-between items-center"
                            >
                                <span className="truncate">
                                    {selectedSources.length === 0 ? 'Mặc định' : `${selectedSources.length} bước`}
                                </span>
                                <ChevronDown size={14} className="ml-1 flex-shrink-0" />
                            </button>
                            {isSourceMenuOpen && (
                                <div className="absolute top-full left-0 mt-1 w-48 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-md shadow-xl z-50 py-1 max-h-60 overflow-y-auto">
                                    <label className="flex items-center px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer">
                                        <input 
                                            type="checkbox" 
                                            className="mr-2"
                                            checked={selectedSources.length === 0}
                                            onChange={() => {
                                                onOverrideChange?.(step.id, 'sourceStepIds', undefined);
                                                setIsSourceMenuOpen(false);
                                            }}
                                        />
                                        Mặc định
                                    </label>
                                    <div className="h-px bg-gray-200 dark:bg-gray-700 my-1"></div>
                                    {availableSteps?.filter(s => s.id < step.id).map(s => (
                                        <label key={s.id} className="flex items-center px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer text-sm">
                                            <input 
                                                type="checkbox" 
                                                className="mr-2"
                                                checked={selectedSources.includes(s.id)}
                                                onChange={(e) => {
                                                    const newSources = e.target.checked 
                                                        ? [...selectedSources, s.id]
                                                        : selectedSources.filter(id => id !== s.id);
                                                    onOverrideChange?.(step.id, 'sourceStepIds', newSources.length > 0 ? newSources : undefined);
                                                }}
                                            />
                                            Bước {s.id}
                                        </label>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                    <div className="flex items-center gap-1">
                        <label className="text-gray-500 whitespace-nowrap">Model:</label>
                        <select
                            value={step.modelOverride || 'default'}
                            onChange={(e) => onOverrideChange?.(step.id, 'modelOverride', e.target.value === 'default' ? undefined : e.target.value)}
                            disabled={isRunning}
                            className="border border-gray-300 dark:border-gray-600 rounded px-2 py-1 bg-transparent text-gray-700 dark:text-gray-300 w-40 focus:border-red-500"
                        >
                            <option value="default">Mặc định</option>
                            <optgroup label="Gemini">
                                <option value="gemini-3.5-flash">Gemini 3.5 Flash</option>
                                <option value="gemini-3.1-pro-preview">Gemini 3.1 Pro Preview</option>
                                <option value="gemini-3-flash-preview">Gemini 3 Flash Preview</option>
                                <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite</option>
                                <option value="gemini-2.5-flash">Gemini 2.5 Flash</option>
                                <option value="gemini-2.0-flash">Gemini 2.0 Flash</option>
                                <option value="gemini-2.0-pro-exp-02-05">Gemini 2.0 Pro Exp</option>
                                <option value="gemini-1.5-pro">Gemini 1.5 Pro</option>
                                <option value="gemini-1.5-flash">Gemini 1.5 Flash</option>
                            </optgroup>
                            <optgroup label="OpenAI">
                                <option value="gpt-5.5">GPT-5.5</option>
                                <option value="gpt-5">GPT-5</option>
                                <option value="gpt-5-thinking">GPT-5 Thinking</option>
                                <option value="gpt-4.1">GPT-4.1</option>
                                <option value="o3-mini">o3-mini</option>
                                <option value="o1-preview">o1-preview</option>
                                <option value="o1-mini">o1-mini</option>
                                <option value="gpt-4o">GPT-4o</option>
                                <option value="gpt-4o-mini">GPT-4o Mini</option>
                                <option value="gpt-4-turbo">GPT-4 Turbo</option>
                                <option value="gpt-3.5-turbo">GPT-3.5 Turbo</option>
                            </optgroup>
                            <optgroup label="Claude">
                                <option value="claude-5-fable">Claude 5 Fable</option>
                                <option value="claude-5-sonnet">Claude 5 Sonnet</option>
                                <option value="claude-4.8-opus">Claude 4.8 Opus</option>
                                <option value="claude-4.5-haiku">Claude 4.5 Haiku</option>
                                <option value="claude-3-7-sonnet-20250219">Claude 3.7 Sonnet</option>
                                <option value="claude-3-5-sonnet-20241022">Claude 3.5 Sonnet v2</option>
                                <option value="claude-3-5-sonnet-20240620">Claude 3.5 Sonnet</option>
                                <option value="claude-3-5-haiku-20241022">Claude 3.5 Haiku</option>
                                <option value="claude-3-opus-20240229">Claude 3 Opus</option>
                                <option value="claude-3-sonnet-20240229">Claude 3 Sonnet</option>
                                <option value="claude-3-haiku-20240307">Claude 3 Haiku</option>
                            </optgroup>
                        </select>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <div className="relative" ref={rerunMenuRef}>
                        <button
                            onClick={() => setIsRerunMenuOpen(prev => !prev)}
                            disabled={isRunning}
                            className="p-1 rounded-full hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-500 hover:text-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
                            aria-label={t('automation.rerunStep')}
                            title={t('automation.rerunStep')}
                        >
                            <RotateCcw size={16} />
                        </button>
                        {isRerunMenuOpen && (
                            <div className="absolute right-0 mt-2 w-56 bg-light-card dark:bg-dark-card border border-gray-200 dark:border-gray-700 rounded-md shadow-lg z-10">
                                <button onClick={() => handleRerunClick('single')} className="flex items-center gap-3 w-full text-left px-4 py-2 text-sm text-light-text dark:text-dark-text hover:bg-gray-100 dark:hover:bg-gray-700">
                                    <Play size={14} />
                                    <span>{t('automation.rerunStepOnly')}</span>
                                </button>
                                <button onClick={() => handleRerunClick('from_here')} className="flex items-center gap-3 w-full text-left px-4 py-2 text-sm text-light-text dark:text-dark-text hover:bg-gray-100 dark:hover:bg-gray-700">
                                    <ListVideo size={14} />
                                    <span>{t('automation.rerunFromThisStep')}</span>
                                </button>
                            </div>
                        )}
                    </div>
                    <button
                        onClick={() => setIsExpanded(!isExpanded)}
                        className="p-1 rounded-full hover:bg-gray-200 dark:hover:bg-gray-600"
                        aria-label={isExpanded ? t('automation.collapse') : t('automation.expand')}
                    >
                        <ChevronDown size={20} className={`transition-transform duration-300 ${isExpanded ? 'rotate-180' : ''}`} />
                    </button>
                </div>
            </div>

            {isExpanded && (
                <div className="p-4 space-y-3">
                    <p className="text-sm text-gray-500 dark:text-gray-400">{t(step.description)}</p>



                    {step.settings && step.settings.length > 0 && (
                        <div className="pt-3 border-t border-gray-200 dark:border-gray-700">
                            <h4 className="font-semibold text-sm mb-2 flex items-center gap-2">
                                <Settings size={14} /> {t('automation.settings')}
                            </h4>
                            <div className="space-y-2">
                                {step.settings.map(setting => (
                                    <div key={setting.key}>
                                        <label className="text-sm text-gray-600 dark:text-gray-400">{t(setting.label)}</label>
                                        <input
                                            type={setting.type}
                                            value={settings[setting.key] ?? setting.defaultValue}
                                            onChange={(e) => onSettingChange(setting.key, e.target.value)}
                                            disabled={isRunning}
                                            className="w-full mt-1 p-2 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md text-sm"
                                        />
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="pt-3 border-t border-gray-200 dark:border-gray-700">
                        <div className="flex justify-between items-center mb-1">
                            <label className="font-semibold text-sm block flex items-center gap-2">
                                <Sparkles size={14} /> {t('automation.promptTemplate')}
                            </label>
                            <button
                                type="button"
                                onClick={handleRestoreDefaultClick}
                                disabled={isRunning}
                                className={`text-xs flex items-center gap-1 transition-colors duration-200 disabled:opacity-50 rounded-md px-2 py-1 ${confirmRestore
                                        ? 'bg-red-500/10 text-red-500 font-bold'
                                        : 'text-gray-500 hover:text-blue-500 hover:bg-blue-500/10'
                                    }`}
                            >
                                <RotateCcw size={12} />
                                {confirmRestore ? t('automation.restoreConfirmButton') : t('automation.restoreDefaultPrompt')}
                            </button>
                        </div>
                        <textarea
                            value={step.promptTemplate}
                            onChange={(e) => onPromptChange(step.id, e.target.value)}
                            disabled={isRunning}
                            rows={8}
                            className="w-full p-2 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md text-sm font-mono disabled:opacity-70"
                        />
                        <p className="text-xs text-gray-500 mt-1">
                            {t('automation.promptHint')}
                        </p>
                    </div>
                </div>
            )}

            <div className="p-4 border-t border-gray-200 dark:border-gray-700">
                <div className="flex justify-between items-center mb-2">
                    <h4 className="font-semibold text-sm">
                        {output ? t('automation.output') + ':' : 'Dán nội dung thủ công vào đây:'}
                    </h4>
                        <button onClick={handleCopy} className="p-1 text-gray-400 hover:text-primary disabled:text-gray-600" aria-label={t('automation.copyOutput')} disabled={isCopied}>
                            {isCopied ? <Check size={16} className="text-green-500" /> : <ClipboardCopy size={16} />}
                        </button>
                    </div>
                    <div className="bg-light-bg dark:bg-dark-bg rounded-md overflow-hidden">
                        <textarea
                            value={output || ''}
                            onChange={(e) => onOutputChange && onOutputChange(step.id, e.target.value)}
                            placeholder={step.id === 5 && !output ? "Dán kịch bản cuối cùng của bạn vào đây để chạy tiếp các Bước 6, 7, 8..." : ""}
                            className="w-full min-h-[160px] p-3 bg-transparent border border-gray-300 dark:border-gray-600 rounded-md text-sm text-gray-700 dark:text-gray-300 resize-y focus:ring-1 focus:ring-green-500 outline-none"
                        />
                    </div>
                </div>
        </div>
    );
};