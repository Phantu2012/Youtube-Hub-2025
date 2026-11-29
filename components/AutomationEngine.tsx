

import { EngineStudio } from './automation/EngineStudio';
import { NicheData } from './niche/useWatchlist';
import { ScriptRequest } from './niche/EngineTab';
import { geminiChain, isRetryableModelError, normalizeModel } from '../services/modelCatalog';
import React, { useState, useEffect, useRef } from 'react';
import { GoogleGenAI } from "@google/genai";
import { Channel, ChannelDna, Project, ProjectStatus, ToastMessage, AutomationStep, AutomationStepStatus, YouTubeVideoDetails, ApiKeys, AIProvider, AIModel, Idea, Dream100Video } from '../types';
import { Bot, Loader, Sparkles, FilePlus2, PlayCircle, Youtube, Search, RotateCcw, Trash2, ChevronDown, StopCircle, Lightbulb, BookOpen, Settings } from 'lucide-react';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { DEFAULT_AUTOMATION_STEPS } from '../constants';
import { AutomationStepCard } from './AutomationStepCard';
import { useTranslation } from '../hooks/useTranslation';
import { fetchVideoDetails } from '../services/youtubeService';
import { IdeaBankModal } from './IdeaBankModal';
import { Dream100SelectorModal } from './Dream100SelectorModal';

interface AutomationEngineProps {
    channels: Channel[];
    onOpenProjectModal: (project: Project | null) => void;
    showToast: (message: string, type: ToastMessage['type']) => void;
    apiKeys: ApiKeys;
    selectedProvider: AIProvider;
    selectedModel: AIModel;
    onUpdateIdeas: (channelId: string, updatedIdeas: Idea[]) => void;
    onUpdateAutomationSteps: (channelId: string, updatedSteps: AutomationStep[]) => void;
    globalAutomationSteps: AutomationStep[];
    onWriteScript?: (channelId: string, idea: Idea) => void;
    onSuggestMoreIdeas?: (channelId: string) => Promise<number>;
    nicheData?: NicheData;
    projects?: Project[];
    canManageChannel?: (id: string) => boolean;
    scriptRequest?: ScriptRequest | null;
    onScriptRequestHandled?: () => void;
    onIdeaDone?: (channelId: string, ideaId: string) => Promise<void> | void;
    onSaveProjectDirect?: (p: Project) => Promise<string | null>;
    preselectChannelId?: string | null;
}

interface AutomationInput {
    viralVideo: {
        link: string;
        transcript: string;
        details: YouTubeVideoDetails | null;
    };
    targetVideo: {
        title: string;
        wordCount: string;
        nextTitle?: string;
        imageCount: string;
    };
}

interface Step5Inputs {
    title: string;
    thumbOverlayL1: string;
    thumbOverlayL2: string;
    nextVideoUrl: string;
    keywords: string; // comma-separated
}

type StepSettings = Record<number, Record<string, string | number>>;


export const AutomationEngine: React.FC<AutomationEngineProps> = ({ channels, onOpenProjectModal, showToast, apiKeys, selectedProvider, selectedModel, onUpdateIdeas, onUpdateAutomationSteps, globalAutomationSteps, onWriteScript, onSuggestMoreIdeas, nicheData, projects, canManageChannel, scriptRequest, onScriptRequestHandled, onIdeaDone, onSaveProjectDirect, preselectChannelId }) => {
    const { t } = useTranslation();
    const [selectedChannelId, setSelectedChannelId] = useLocalStorage<string>('automation-selected-channel', '');
    const selectedChannel = channels.find(c => c.id === selectedChannelId);

    const [automationInput, setAutomationInput] = useLocalStorage<AutomationInput>('automation-input', {
        viralVideo: { link: '', transcript: '', details: null },
        targetVideo: { title: '', wordCount: '3500', nextTitle: '', imageCount: '40' }
    });
    const [srtContent, setSrtContent] = useLocalStorage<string>('automation-srt-content', '');
    const [step5Inputs, setStep5Inputs] = useLocalStorage<Step5Inputs>('automation-step5-inputs', {
        title: '',
        thumbOverlayL1: '',
        thumbOverlayL2: '',
        nextVideoUrl: '',
        keywords: ''
    });
    const [isFetchingDetails, setIsFetchingDetails] = useState(false);
    const [isRunning, setIsRunning] = useState(false);
    const [isStopping, setIsStopping] = useState(false);
    const stopExecutionRef = useRef(false);
    const [steps, setSteps] = useState<AutomationStep[]>(globalAutomationSteps);
    const [stepStatus, setStepStatus] = useLocalStorage<Record<number, AutomationStepStatus>>('automation-status', {});
    const [stepOutputs, setStepOutputs] = useLocalStorage<Record<number, string>>('automation-outputs', {});
    const [currentStep, setCurrentStep] = useState<number | null>(null);
    const [pausedAtStep, setPausedAtStep] = useLocalStorage<number | null>('automation-paused-step', null);
    const [stepSettings, setStepSettings] = useLocalStorage<StepSettings>('automation-settings', {});
    const [isIdeaBankOpen, setIsIdeaBankOpen] = useState(false);
    const [studioMode, setStudioMode] = useLocalStorage<'engine' | 'legacy'>('automation-studio-mode', 'engine');
    const [localRequest, setLocalRequest] = useState<ScriptRequest | null>(null);
    useEffect(() => { if (preselectChannelId) setSelectedChannelId(preselectChannelId); }, [preselectChannelId]);
    useEffect(() => {
        if (scriptRequest) { setSelectedChannelId(scriptRequest.channelId); setStudioMode('engine'); setLocalRequest(scriptRequest); onScriptRequestHandled?.(); }
    }, [scriptRequest]);
    const [isDream100SelectorOpen, setIsDream100SelectorOpen] = useState(false);
    const [rerunProjectId, setRerunProjectId] = useLocalStorage<string | null>('automation-rerun-project-id', null);
    
    // Local provider override state
    const [localProvider, setLocalProvider] = useState<AIProvider>(selectedProvider);
    
    useEffect(() => {
        setLocalProvider(selectedProvider);
    }, [selectedProvider]);

    useEffect(() => {
        // Load user-specific custom steps for the channel, or fall back to global defaults
        if (selectedChannel?.automationSteps && selectedChannel.automationSteps.length > 0) {
            // Merge with global steps to ensure all steps are present, even if new ones were added to the app
            const mergedSteps = globalAutomationSteps.map(globalStep => {
                const customStep = selectedChannel.automationSteps!.find(cs => cs.id === globalStep.id);
                return customStep ? { ...globalStep, ...customStep } : globalStep;
            });
            setSteps(mergedSteps);
        } else {
            // No custom steps for this channel, use the global ones
            setSteps(globalAutomationSteps);
        }
    }, [selectedChannel, globalAutomationSteps]);


    useEffect(() => {
        const rerunDataString = localStorage.getItem('rerun-data');
        if (rerunDataString) {
            try {
                const rerunData = JSON.parse(rerunDataString);
                
                if (rerunData.projectId) {
                    setRerunProjectId(rerunData.projectId);
                }
                
                setAutomationInput(prev => ({
                    ...prev,
                    targetVideo: { ...prev.targetVideo, title: rerunData.targetTitle || '' },
                }));
                // Reset automation progress for the new run
                setStepStatus({});
                
                // Đặt kịch bản cũ vào Bước 5 để tự động chạy tiếp từ Bước 6
                if (rerunData.viralTranscript) {
                    setStepOutputs({ [5]: rerunData.viralTranscript });
                } else {
                    setStepOutputs({});
                }
                setPausedAtStep(null);
                setSrtContent('');
                showToast(t('toasts.rerunDataLoaded', { projectName: rerunData.targetTitle }), 'info');
            } catch (e) {
                console.error("Failed to parse rerun data", e);
            } finally {
                localStorage.removeItem('rerun-data');
            }
        }
    }, [t, setAutomationInput, setPausedAtStep, setSrtContent, setStepOutputs, setStepStatus, showToast]);


    const handleInputChange = (section: 'viralVideo' | 'targetVideo', field: string, value: string) => {
        setAutomationInput(prev => ({
            ...prev,
            [section]: {
                ...prev[section],
                [field]: value
            }
        }));
    };
    
    const handleStep5InputChange = (field: keyof Step5Inputs, value: string) => {
        setStep5Inputs(prev => ({ ...prev, [field]: value }));
    };

    const handleFetchVideoDetails = async (linkToFetch?: string) => {
        const link = linkToFetch || automationInput.viralVideo.link;
        if (!link.trim()) {
            showToast(t('toasts.youtubeLinkRequired'), 'info');
            return;
        }
        if (!apiKeys.youtube) {
            showToast(t('settings.youtubeApi.note'), 'error');
            return;
        }
        setIsFetchingDetails(true);
        try {
            const details = await fetchVideoDetails(link, apiKeys.youtube);
            setAutomationInput(prev => ({
                ...prev,
                viralVideo: { ...prev.viralVideo, details }
            }));
            if (details) {
                showToast(t('toasts.fetchVideoDetailsSuccess'), 'success');
            } else {
                showToast(t('toasts.fetchVideoDetailsError'), 'error');
            }
        } catch (error: any) {
            showToast(error.message, 'error');
            setAutomationInput(prev => ({
                ...prev,
                viralVideo: { ...prev.viralVideo, details: null }
            }));
        } finally {
            setIsFetchingDetails(false);
        }
    };

    const handlePromptChange = (id: number, newPrompt: string) => {
        const updatedSteps = steps.map(step => step.id === id ? { ...step, promptTemplate: newPrompt } : step);
        setSteps(updatedSteps);
        if (selectedChannelId) {
            onUpdateAutomationSteps(selectedChannelId, updatedSteps);
        }
    };
    
    const handleToggleStep = (stepId: number) => {
        const updatedSteps = steps.map(step => {
            if (step.id === stepId) {
                // Default to true if undefined, then toggle
                return { ...step, enabled: !(step.enabled ?? true) };
            }
            return step;
        });
        setSteps(updatedSteps);
        if (selectedChannelId) {
            onUpdateAutomationSteps(selectedChannelId, updatedSteps);
        }
    };

    const handleRestoreDefaultPrompt = (stepId: number) => {
        const globalStep = globalAutomationSteps.find(s => s.id === stepId);
        if (globalStep) {
            const updatedSteps = steps.map(step => 
                step.id === stepId 
                ? { ...step, promptTemplate: globalStep.promptTemplate } 
                : step
            );
            setSteps(updatedSteps);
             if (selectedChannelId) {
                onUpdateAutomationSteps(selectedChannelId, updatedSteps);
            }
            showToast(t('toasts.promptRestored', { id: stepId }), 'success');
        }
    };

    const handleSettingChange = (stepId: number, key: string, value: string | number) => {
        setStepSettings(prev => ({
            ...prev,
            [stepId]: {
                ...prev[stepId],
                [key]: value
            }
        }));
    };

    const handleOverrideChange = (id: number, field: 'sourceStepIds' | 'modelOverride', value: any) => {
        const updatedSteps = steps.map(step => {
            if (step.id === id) {
                const newStep = { ...step };
                if (value === undefined) {
                    delete newStep[field];
                } else {
                    newStep[field] = value;
                }
                return newStep;
            }
            return step;
        });
        setSteps(updatedSteps);
        if (selectedChannelId) {
            onUpdateAutomationSteps(selectedChannelId, updatedSteps);
        }
    };
    
    const buildContext = (currentOutputs: Record<number, string>): Record<string, string> => {
        const context: Record<string, string> = {
            CHANNEL_DNA: selectedChannel?.dna || '',
            VIRAL_VIDEO_LINK: automationInput.viralVideo.link,
            VIRAL_VIDEO_TRANSCRIPT: automationInput.viralVideo.transcript,
            VIRAL_VIDEO_TITLE: automationInput.viralVideo.details?.title || 'N/A',
            VIRAL_VIDEO_DESCRIPTION: automationInput.viralVideo.details?.description || 'N/A',
            VIRAL_VIDEO_TAGS: (automationInput.viralVideo.details?.tags || []).join(', '),
            TARGET_VIDEO_TITLE: automationInput.targetVideo.title,
            TARGET_VIDEO_WORD_COUNT: automationInput.targetVideo.wordCount,
            TARGET_VIDEO_IMAGE_COUNT: automationInput.targetVideo.imageCount,
            NEXT_VIDEO_TITLE: automationInput.targetVideo.nextTitle || 'Not provided',
            SRT_CONTENT: srtContent,
            TITLE_FINAL: step5Inputs.title,
            THUMB_FINAL_OVERLAY: JSON.stringify({ L1: step5Inputs.thumbOverlayL1, L2: step5Inputs.thumbOverlayL2 }),
            VIDEO_URL_NEXT: step5Inputs.nextVideoUrl,
            TOPIC_MAIN_KEYWORDS: JSON.stringify(step5Inputs.keywords.split(',').map(k => k.trim()).filter(Boolean)),
        };

        // Add settings to context
        steps.forEach(step => {
            if (step.settings) {
                step.settings.forEach(setting => {
                    const value = stepSettings[step.id]?.[setting.key] ?? setting.defaultValue;
                    context[setting.key] = String(value);
                });
            }
        });

        // Populate context with step outputs
        Object.keys(currentOutputs).forEach(stepId => {
            context[`STEP_${stepId}_OUTPUT`] = currentOutputs[Number(stepId)];
        });

        return context;
    };
    
    const hydratePrompt = (template: string, context: Record<string, string>): string => {
        let hydrated = template;
        for (const key in context) {
            hydrated = hydrated.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), () => context[key] || '');
        }
        return hydrated;
    };

    const runSingleStep = async (step: AutomationStep, context: Record<string, string>): Promise<string> => {
        let providerToUse = localProvider; // Default local provider
        let modelToUse = normalizeModel(providerToUse === selectedProvider ? selectedModel : 'default', providerToUse);

        // Apply Model Override
        if (step.modelOverride) {
            modelToUse = normalizeModel(step.modelOverride, step.modelOverride.startsWith('gpt') ? 'openai' : step.modelOverride.startsWith('claude') ? 'claude' : 'gemini');
            if (modelToUse.startsWith('gemini')) providerToUse = 'gemini';
            else if (modelToUse.startsWith('gpt')) providerToUse = 'openai';
            else if (modelToUse.startsWith('claude')) providerToUse = 'claude';
        }

        const aiApiKey = providerToUse === 'gemini' ? apiKeys.gemini : (providerToUse === 'openai' ? apiKeys.openai : apiKeys.claude);
        if (!aiApiKey) {
             throw new Error(`API_KEY_MISSING:${providerToUse}`);
        }

        // Smart Replace for Source Override
        let template = step.promptTemplate;
        if (step.sourceStepIds && step.sourceStepIds.length > 0) {
            const combinedOutputs = step.sourceStepIds.map(id => `{{STEP_${id}_OUTPUT}}`).join('\n\n---\n\n');
            if (template.match(/\{\{STEP_\d+_OUTPUT\}\}/)) {
                template = template.replace(/\{\{STEP_\d+_OUTPUT\}\}/g, combinedOutputs);
            } else {
                template = template.trim() ? `${template}\n\n${combinedOutputs}` : combinedOutputs;
            }
        }

        let prompt = hydratePrompt(template, context);
        
        // Failsafe cho Bước 2: Nếu người dùng xóa sạch mẫu câu lệnh, ép AI phải nghiên cứu thật dài và chi tiết
        if (step.id === 2 && !template.toLowerCase().includes('nghiên cứu')) {
             prompt = `Dưới đây là nội dung bạn cần tập trung nghiên cứu sâu. Hãy đóng vai một chuyên gia nghiên cứu và thực hiện chi tiết theo yêu cầu dưới đây. Bạn PHẢI sử dụng công cụ tìm kiếm trên internet để thu thập một lượng lớn dữ kiện thật 100%. \n\nYÊU CẦU BẮT BUỘC:\n- Bài báo cáo phải cực kỳ chi tiết, độ dài tối thiểu 1500 - 2000 từ.\n- Cung cấp số liệu, bằng chứng, bối cảnh lịch sử, và phân tích sâu sắc đa chiều.\n- Tuyệt đối không trả lời ngắn gọn qua loa.\n\nNội dung cần nghiên cứu:\n${prompt}`;
        }

        // Bắt buộc Bước 6 phải chốt 1 tiêu đề duy nhất để Bước 7 không bị loạn
        if (step.id === 6) {
             prompt += `\n\n[YÊU CẦU ĐẶC BIỆT]: Sau khi phân tích và gợi ý, bạn PHẢI CHỌN RA MỘT TIÊU ĐỀ DUY NHẤT XUẤT SẮC NHẤT để hệ thống dùng cho bước thiết kế Metadata tiếp theo. Hãy ghi rõ ở cuối cùng bài viết với định dạng chính xác: "CHỐT TIÊU ĐỀ: [Tiêu đề bạn chọn]".`;
        }

        // Bắt buộc Bước 8 phải tuân thủ chính xác số lượng hình ảnh
        if (step.id === 8 && context['TARGET_VIDEO_IMAGE_COUNT']) {
             prompt += `\n\n[LỆNH GIỚI HẠN TUYỆT ĐỐI]: Kịch bản này có thể rất dài, nhưng bạn CHỈ ĐƯỢC PHÉP TẠO CHÍNH XÁC ${context['TARGET_VIDEO_IMAGE_COUNT']} HÌNH ẢNH. Hãy chọn lọc ra đúng ${context['TARGET_VIDEO_IMAGE_COUNT']} cảnh quan trọng và đắt giá nhất. KHÔNG ĐƯỢC VƯỢT QUÁ HOẶC THẤP HƠN CON SỐ NÀY DƯỚI MỌI HÌNH THỨC!`;
        }

        // English channel → force English output (the shared 8-step prompts are written in Vietnamese)
        const isEnglishChannel = !!(nicheData?.engines.some(e => e.myChannelId === selectedChannelId && e.language === 'en'))
            || /ngôn ngữ:\s*tiếng anh|language:\s*english|kênh tiếng anh/i.test(selectedChannel?.dna || '');
        if (isEnglishChannel) {
            prompt = `>>> OUTPUT LANGUAGE: ENGLISH ONLY (this is a US/international channel). The instructions may be in Vietnamese, but write everything you output in natural American English. <<<\n\n${prompt}\n\n>>> REMINDER: ENGLISH ONLY. <<<`;
        }

        // Global Anti-Pause Rule: Đảm bảo AI chạy automation không bao giờ dừng lại hỏi người dùng
        prompt += `\n\n[QUY TẮC BẮT BUỘC CỦA HỆ THỐNG TỰ ĐỘNG HÓA]: \n1. TUYỆT ĐỐI KHÔNG chia nhỏ câu trả lời. PHẢI xuất TOÀN BỘ nội dung hoàn chỉnh trong MỘT LẦN duy nhất.\n2. KHÔNG BAO GIỜ được dừng lại hỏi người dùng bất kỳ câu hỏi nào (ví dụ: "gõ 1 để tiếp tục", "bạn muốn bao nhiêu hình", "bạn đã sẵn sàng chưa?", v.v.).\n3. Nếu Yêu cầu bị thiếu thông tin hoặc thông số (ví dụ: số lượng, định dạng), bạn PHẢI TỰ ĐỘNG ĐƯA RA QUYẾT ĐỊNH hợp lý nhất và thực hiện ngay lập tức mà KHÔNG ĐƯỢC HỎI LẠI.`;

        const MAX_RETRIES = 4;
        const INITIAL_DELAY_MS = 2000;

        for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
            try {
                let output = '';
                if (providerToUse === 'gemini') {
                    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelToUse}:generateContent?key=${aiApiKey}`;
                    const payload: any = {
                        contents: [{ parts: [{ text: prompt }] }]
                    };
                    
                    // Bật tính năng Deep Research (Google Search grounding) cho bước 2
                    if (step.id === 2) {
                        payload.tools = [{ google_search: {} }];
                    }
                    
                    const response = await fetch(endpoint, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(payload)
                    });
                    
                    if (!response.ok) {
                        const errorData = await response.json().catch(() => ({}));
                        throw new Error(`Gemini API Error: ${errorData.error?.message || response.statusText}`);
                    }
                    
                    const data = await response.json();
                    if (!data.candidates?.[0]?.content?.parts?.[0]?.text) {
                        throw new Error('Gemini API returned an unexpected or empty response format.');
                    }
                    output = data.candidates[0].content.parts[0].text.trim();
                } else if (providerToUse === 'openai') { 
                    const response = await fetch('https://api.openai.com/v1/chat/completions', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${aiApiKey}` },
                        body: JSON.stringify({ model: modelToUse, messages: [{ role: 'user', content: prompt }] }),
                    });

                    if (!response.ok) {
                        if (response.status >= 500 && response.status < 600) {
                            const errorBody = await response.text();
                            throw new Error(`Server error with status ${response.status}: ${errorBody}`);
                        }
                        const errorData = await response.json();
                        throw new Error(`OpenAI API error: ${errorData.error?.message || 'Unknown error'}`);
                    }
                    const data = await response.json();
                    output = data.choices[0].message.content.trim();
                } else if (providerToUse === 'claude') {
                    const response = await fetch('https://api.anthropic.com/v1/messages', {
                        method: 'POST',
                        headers: {
                            'x-api-key': aiApiKey,
                            'anthropic-version': '2023-06-01',
                            'content-type': 'application/json',
                            'anthropic-dangerous-direct-browser-access': 'true',
                            // NOTE: Browsers will block this by default due to CORS. 
                            // Users typically need a proxy or a browser extension to bypass CORS for direct API calls.
                            // 'anthropic-dangerously-allow-browser': 'true' // Some SDKs use this, raw fetch is strict.
                        },
                        body: JSON.stringify({
                            model: modelToUse,
                            max_tokens: 4096,
                            messages: [{ role: 'user', content: prompt }]
                        })
                    });

                    if (!response.ok) {
                        const errorBody = await response.text();
                        throw new Error(`Claude API error: ${response.status} - ${errorBody}`);
                    }
                    const data = await response.json();
                    output = data.content[0].text.trim();
                }
                
                return output; // Success
            } catch (error: any) {
                const errorMessage = String(error.message || '').toUpperCase();
                // More robust check for retryable server-side errors
                // Gemini: model retired / overloaded / free quota used up → switch to the next current model
                if (providerToUse === 'gemini' && isRetryableModelError(errorMessage)) {
                    const chain = geminiChain(modelToUse);
                    if (chain[1]) { console.info(`[Automation] ${modelToUse} lỗi, chuyển sang ${chain[1]}`); modelToUse = chain[1]; }
                }
                const isRetryable = (
                    errorMessage.includes('404') || errorMessage.includes('NO LONGER AVAILABLE') ||
                    errorMessage.includes('503') || // Service Unavailable / Overloaded
                    errorMessage.includes('500') || // Internal Server Error
                    errorMessage.includes('429') || // Too Many Requests
                    errorMessage.includes('UNAVAILABLE') ||
                    errorMessage.includes('INTERNAL')
                );

                if (isRetryable && attempt < MAX_RETRIES) {
                    // Exponential backoff with jitter
                    const baseDelay = INITIAL_DELAY_MS * Math.pow(2, attempt - 1);
                    const jitter = Math.random() * 1000; // Add up to 1 second of randomness
                    const delay = baseDelay + jitter;

                    console.warn(`Attempt ${attempt} failed with a retryable error. Retrying in ${Math.round(delay)}ms...`, error.message);
                    await new Promise(resolve => setTimeout(resolve, delay));
                } else {
                    console.error(`Final attempt (${attempt}) failed or error is not retryable.`, error);
                    throw error; // Re-throw the last error to be handled by the caller
                }
            }
        }
        // This should not be reached if MAX_RETRIES > 0
        throw new Error('Failed to get a response from the AI model after multiple retries.');
    };
    
    const parseValueFromBlock = (block: string, key: string): string => {
        const match = block.match(new RegExp(`^${key}:\\s*(.+)`, 'm'));
        return match ? match[1].trim() : '';
    };

    const runChain = async (startingStepId?: number) => {
        if (!selectedChannelId) {
            showToast(t('toasts.channelRequired'), 'info');
            return;
        }

        const isRerunning = typeof startingStepId === 'number';

        if (!isRerunning) {
            if (!automationInput.targetVideo.title.trim()) {
                showToast(t('toasts.targetTitleRequired') || 'Vui lòng cung cấp tiêu đề mục tiêu.', 'info');
                return;
            }
        }
        stopExecutionRef.current = false;
        setIsStopping(false);
        setIsRunning(true);
        setCurrentStep(null);
        
        let startingStepIndex = 0;
        if (isRerunning) {
            startingStepIndex = steps.findIndex(step => step.id === startingStepId);
        } else {
            const isResuming = pausedAtStep !== null;
            if (isResuming) {
                startingStepIndex = steps.findIndex(step => step.id === pausedAtStep);
            } else {
                // Smart Resume Logic: Tìm bước cuối cùng đã có kết quả
                let highestCompletedIndex = -1;
                for (let i = steps.length - 1; i >= 0; i--) {
                    if (stepOutputs[steps[i].id] && stepOutputs[steps[i].id].trim() !== '') {
                        highestCompletedIndex = i;
                        break;
                    }
                }
                
                // Nếu có bước đã làm và chưa tới bước cuối cùng -> Chạy tiếp từ bước tiếp theo
                if (highestCompletedIndex !== -1 && highestCompletedIndex < steps.length - 1) {
                    startingStepIndex = highestCompletedIndex + 1;
                } else {
                    // Nếu trống trơn hoặc đã xong tất cả -> Bắt đầu lại từ đầu
                    setStepStatus({});
                    setStepOutputs({});
                    startingStepIndex = 0;
                }
            }
            setPausedAtStep(null);
        }

        if (startingStepIndex === -1) {
            console.error("Starting step not found");
            setIsRunning(false);
            return;
        }
        
        const stepsToRun = steps.slice(startingStepIndex);
        const currentOutputs = { ...stepOutputs };
        let stoppedByUser = false;

        for (const step of stepsToRun) {
            // Check if step is enabled. Default to true if property is missing.
            if ((step.enabled ?? true) === false) {
                setStepStatus(prev => ({ ...prev, [step.id]: AutomationStepStatus.Skipped }));
                currentOutputs[step.id] = ''; // Ensure skipped steps have empty output
                setStepOutputs(prev => ({ ...prev, [step.id]: '' }));
                continue; // Skip to the next step
            }
            
            const isFirstRunOfStep9 = step.id === 9 && !srtContent.trim() && pausedAtStep !== 9;
            if (isFirstRunOfStep9 && !isRerunning) {
                setPausedAtStep(9);
                setIsRunning(false);
                setCurrentStep(null);
                showToast(t('automation.srtInput.prompt'), 'info');
                return; 
            }

            if (stopExecutionRef.current) {
                stoppedByUser = true;
                setPausedAtStep(step.id);
                showToast(t('toasts.automationStopped'), 'info');
                break;
            }

            setCurrentStep(step.id);
            setStepStatus(prev => ({ ...prev, [step.id]: AutomationStepStatus.Running }));
            try {
                const context = buildContext(currentOutputs);
                const output = await runSingleStep(step, context);
                
                currentOutputs[step.id] = output;
                setStepOutputs(prev => ({ ...prev, [step.id]: output }));
                setStepStatus(prev => ({ ...prev, [step.id]: AutomationStepStatus.Completed }));
                
                if (step.id === 4) {
                    const bestChoiceMatch = output.match(/\[BEST_CHOICE\]\s*([\s\S]*)/);
                    if (bestChoiceMatch) {
                        const block = bestChoiceMatch[1];
                        const bestTitle = parseValueFromBlock(block, 'TITLE');
                        const bestL1 = parseValueFromBlock(block, 'THUMBNAIL_OVERLAY_L1');
                        const bestL2 = parseValueFromBlock(block, 'THUMBNAIL_OVERLAY_L2');
                        
                        if (bestTitle) {
                             setStep5Inputs(prev => ({
                                ...prev,
                                title: bestTitle,
                                thumbOverlayL1: bestL1,
                                thumbOverlayL2: bestL2,
                             }));
                             showToast(t('toasts.step5AutoFilled'), 'info');
                        }
                    }
                }

            } catch (error: any) {
                console.error(`Error in step ${step.id}:`, error);
                
                if (error.message && error.message.startsWith('API_KEY_MISSING:')) {
                    const missingProvider = error.message.split(':')[1];
                    showToast(t('toasts.aiKeyMissing', { provider: missingProvider }), 'error');
                } else {
                    let errorMessage = t('toasts.stepError', { stepName: t(step.name) });
                    if (error.message && (error.message.includes('500') || error.message.includes('INTERNAL') || error.message.includes('Server error'))) {
                        errorMessage = t('toasts.stepError500', { stepName: t(step.name) });
                    } else if (error.message && error.message.includes('Claude')) {
                        errorMessage = `Claude AI Error: ${error.message}`;
                    }
                    showToast(errorMessage, 'error');
                }
                
                setStepStatus(prev => ({ ...prev, [step.id]: AutomationStepStatus.Error }));
                setIsRunning(false);
                return;
            }
        }
        
        setIsRunning(false);
        setCurrentStep(null);
        setIsStopping(false);
        if (!stoppedByUser) {
            setPausedAtStep(null);
            showToast(t('toasts.chainCompleted'), 'success');
        }
    };

    const handleStopChain = () => {
        stopExecutionRef.current = true;
        setIsStopping(true);
        showToast(t('toasts.stoppingAutomation'), 'info');
    };

    const handleRerun = async (stepIdToRerun: number, mode: 'single' | 'from_here') => {
        setIsRunning(true);
        setCurrentStep(stepIdToRerun);

        const stepIndex = steps.findIndex(s => s.id === stepIdToRerun);
        if (stepIndex === -1) {
            setIsRunning(false);
            setCurrentStep(null);
            return;
        }

        const newStatus = { ...stepStatus };
        const newOutputs = { ...stepOutputs };
        const stepsToReset = mode === 'single' ? [steps[stepIndex]] : steps.slice(stepIndex);
        
        stepsToReset.forEach(step => {
             newStatus[step.id] = AutomationStepStatus.Pending;
            if (newOutputs[step.id]) {
                delete newOutputs[step.id];
            }
        });
        
        setStepStatus(newStatus);
        setStepOutputs(newOutputs);

        if (mode === 'single') {
            try {
                const step = steps[stepIndex];
                setStepStatus(prev => ({ ...prev, [stepIdToRerun]: AutomationStepStatus.Running }));
                const context = buildContext(newOutputs);
                const output = await runSingleStep(step, context);

                setStepOutputs(prev => ({ ...prev, [stepIdToRerun]: output }));
                setStepStatus(prev => ({ ...prev, [stepIdToRerun]: AutomationStepStatus.Completed }));
                showToast(t('toasts.stepRerunSuccess', { stepName: t(step.name) }), 'success');
            } catch (error: any) {
                console.error(`Error re-running step ${stepIdToRerun}:`, error);
                
                if (error.message && error.message.startsWith('API_KEY_MISSING:')) {
                    const missingProvider = error.message.split(':')[1];
                    showToast(t('toasts.aiKeyMissing', { provider: missingProvider }), 'error');
                } else {
                    let errorMessage = t('toasts.stepError', { stepName: t(steps[stepIndex].name) });
                    if (error.message && (error.message.includes('500') || error.message.includes('INTERNAL') || error.message.includes('Server error'))) {
                        errorMessage = t('toasts.stepError500', { stepName: t(steps[stepIndex].name) });
                    }
                    showToast(errorMessage, 'error');
                }
                
                setStepStatus(prev => ({ ...prev, [stepIdToRerun]: AutomationStepStatus.Error }));
            } finally {
                setIsRunning(false);
                setCurrentStep(null);
            }
        } else { // mode === 'from_here'
            setIsRunning(false); // runChain will set its own running state
            setCurrentStep(null);
            await runChain(stepIdToRerun);
        }
    };
    
    const handleCreateProject = () => {
        if (!selectedChannelId) {
            showToast(t('toasts.channelRequired'), 'error');
            return;
        }
        
        const scriptOutput = stepOutputs[5] || '';
        
        const creativeOutput = stepOutputs[6] || '';
        let titleOutput = '';
        const finalTitleMatch = creativeOutput.match(/CHỐT TIÊU ĐỀ:\s*([^\n]+)/i);
        if (finalTitleMatch) {
            titleOutput = finalTitleMatch[1].replace(/["*[\]]/g, '').trim();
        } else {
            const titlesMatch = creativeOutput.match(/\[TITLES\]([\s\S]*?)(?=\[[A-Z_]+\]|$)/i);
            titleOutput = titlesMatch ? titlesMatch[1].trim().split('\n')[0].replace(/^\d+\.\s*/, '').replace(/["*[\]]/g, '') : '';
        }
        // Failsafe cho tiêu đề
        if (!titleOutput && creativeOutput.trim()) {
            titleOutput = creativeOutput.split('\n')[0].replace(/["*[\]#]/g, '').trim() || 'Tiêu đề chưa xác định';
        }

        const promptsMatch = creativeOutput.match(/\[THUMBNAIL_PROMPTS\]([\s\S]*?)(?=\[[A-Z_]+\]|$)/i);
        const thumbnailPromptOutput = promptsMatch ? promptsMatch[1].trim().split('\n')[0].replace(/^\d+\.\s*/, '').replace(/^[\s*#]+|[\s*#]+$/g, '') : '';
        
        const distributionOutput = stepOutputs[7] || '';
        
        // Hàm rút trích nội dung siêu linh hoạt
        const extractSection = (text: string, tags: string[]) => {
            for (const tag of tags) {
                const regex = new RegExp(`\\[${tag}\\]([\\s\\S]*?)(?=\\[[A-Z_]+\\]|$)`, 'i');
                const match = text.match(regex);
                if (match && match[1].trim()) {
                    return match[1].replace(/^[\s*#]+|[\s*#]+$/g, '').trim();
                }
            }
            return '';
        };

        let description = extractSection(distributionOutput, ['YT_DESCRIPTION', 'MÔ TẢ', 'MÔ TẢ YOUTUBE', 'DESCRIPTION']);
        const pinnedComment = extractSection(distributionOutput, ['PINNED_COMMENT', 'BÌNH LUẬN', 'BÌNH LUẬN ĐÃ GHIM']);
        const communityPost = extractSection(distributionOutput, ['COMMUNITY_POST', 'CỘNG ĐỒNG', 'BÀI ĐĂNG CỘNG ĐỒNG']);
        const facebookPost = extractSection(distributionOutput, ['FACEBOOK_POST', 'FACEBOOK', 'BÀI ĐĂNG FACEBOOK']);
        
        const tagsRaw = extractSection(distributionOutput, ['VIDEO_TAGS', 'TAGS', 'THẺ']);
        const tags = tagsRaw ? tagsRaw.split(',').map(t => t.replace(/^[\s*#]+|[\s*#]+$/g, '').trim()).filter(Boolean) : [];

        // Ultimate Failsafe: Nếu bóc tách thất bại hoàn toàn nhưng có dữ liệu, nhồi hết vào Mô tả để người dùng tự copy
        if (!description && distributionOutput.trim()) {
            description = `[HỆ THỐNG KHÔNG THỂ BÓC TÁCH TỰ ĐỘNG - BẠN HÃY TỰ COPY/PASTE NHÉ]\n\n${distributionOutput.trim()}`;
        } else if (!description) {
            description = t('automation.defaultDescription');
        }
        
        const promptTableOutput = stepOutputs[8] || '';

        const newProject: Project = {
            id: rerunProjectId || `local_${Date.now()}`,
            channelId: selectedChannelId,
            projectName: automationInput.targetVideo.title,
            publishDateTime: new Date().toISOString(),
            status: ProjectStatus.Idea,
            videoTitle: titleOutput,
            thumbnailData: '',
            description: description,
            tags: tags,
            pinnedComment: pinnedComment,
            communityPost: communityPost,
            facebookPost: facebookPost,
            youtubeLink: '',
            script: scriptOutput,
            thumbnailPrompt: thumbnailPromptOutput,
            voiceoverScript: '',
            visualPrompts: '',
            promptTable: promptTableOutput,
            timecodeMap: '',
            metadata: '',
            seoMetadata: creativeOutput, // Lưu toàn bộ kết quả Bước 6 (Các lựa chọn Tiêu đề & Thumbnail)
            storage: 'local',
        };
        onOpenProjectModal(newProject);
        setRerunProjectId(null); // Clear the rerun project ID
    };

    const handleResetChainProgress = () => {
        setStepStatus({});
        setStepOutputs({});
        setPausedAtStep(null);
        showToast(t('toasts.resetChainSuccess'), 'info');
    };

    const handleResetInputs = () => {
        setAutomationInput({
            viralVideo: { link: '', transcript: '', details: null },
            targetVideo: { title: '', wordCount: '3500', nextTitle: '', imageCount: '40' }
        });
        setSrtContent('');
        setStep5Inputs({
            title: '',
            thumbOverlayL1: '',
            thumbOverlayL2: '',
            nextVideoUrl: '',
            keywords: ''
        });
        showToast(t('toasts.resetInputsSuccess'), 'info');
    };

    const handleOutputChange = (stepId: number, newOutput: string) => {
        setStepOutputs(prev => ({ ...prev, [stepId]: newOutput }));
    };

    const handleUpdateIdeasForChannel = (updatedIdeas: Idea[]) => {
        if (selectedChannelId) {
            onUpdateIdeas(selectedChannelId, updatedIdeas);
        }
    };
    
    const handleSelectIdeaAsMain = (title: string) => {
        handleInputChange('targetVideo', 'title', title);
        setIsIdeaBankOpen(false);
    };

    const handleSelectIdeaAsNext = (title: string) => {
        handleInputChange('targetVideo', 'nextTitle', title);
        setIsIdeaBankOpen(false);
    };
    
    const handleSelectDream100Video = (video: Dream100Video) => {
        const newViralVideoState = {
            ...automationInput.viralVideo,
            link: video.youtubeLink,
            transcript: video.description, 
        };
    
        setAutomationInput(prev => ({
            ...prev,
            viralVideo: newViralVideoState
        }));
        
        setIsDream100SelectorOpen(false);
        showToast(t('toasts.dream100VideoSelected'), 'success');
        
        handleFetchVideoDetails(video.youtubeLink);
    };

    const canCreateProject = Object.values(stepStatus).some(s => s === AutomationStepStatus.Completed);
    const details = automationInput.viralVideo.details;
    const sortedChannels = [...channels].sort((a, b) => a.name.localeCompare(b.name));

    return (
        <div>
            <div className="flex justify-between items-center mb-6">
                <h1 className="text-3xl font-bold text-gray-800 dark:text-white flex items-center gap-3">
                    <Bot size={32} /> {t('automation.title')}
                </h1>
            </div>

            {(() => {
                const hasEngine = !!(nicheData && selectedChannelId && nicheData.engines.some(e => e.myChannelId === selectedChannelId));
                if (!nicheData) return null;
                return (
                    <div className="max-w-6xl mx-auto mb-6 space-y-4">
                        <div className="flex flex-wrap items-center gap-3 p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
                            <select value={selectedChannelId} onChange={e => setSelectedChannelId(e.target.value)} disabled={isRunning} className="p-2 rounded-lg bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 min-w-[220px]">
                                <option value="" disabled>{t('automation.selectChannelPlaceholder')}</option>
                                {sortedChannels.map(c => <option key={c.id} value={c.id}>{c.name}{nicheData.engines.some(e => e.myChannelId === c.id) ? ' ⚙' : ''}</option>)}
                            </select>
                            {hasEngine ? (
                                <div className="flex rounded-lg border border-gray-300 dark:border-gray-600 overflow-hidden text-sm">
                                    <button onClick={() => setStudioMode('engine')} className={`px-3 py-2 font-semibold ${studioMode === 'engine' ? 'bg-primary text-white' : ''}`}>Bộ máy kịch bản (mới)</button>
                                    <button onClick={() => setStudioMode('legacy')} className={`px-3 py-2 font-semibold ${studioMode === 'legacy' ? 'bg-primary text-white' : ''}`}>Quy trình 8 bước</button>
                                </div>
                            ) : selectedChannelId ? (
                                <span className="text-sm text-gray-500">Kênh này chưa có Bộ máy kịch bản nên dùng quy trình 8 bước. Tạo bộ máy ở Săn ngách → Bộ máy kịch bản.</span>
                            ) : null}
                        </div>
                        {hasEngine && studioMode === 'engine' && selectedChannel && (
                            <EngineStudio channel={selectedChannel} channels={channels} projects={projects || []} data={nicheData}
                                canManageChannel={canManageChannel || (() => true)} apiKeys={apiKeys} selectedProvider={selectedProvider} selectedModel={selectedModel}
                                showToast={showToast as any} request={localRequest} onRequestHandled={() => setLocalRequest(null)}
                                onOpenProject={(p) => onOpenProjectModal(p)} onIdeaDone={onIdeaDone || (() => {})}
                                onSaveProjectDirect={onSaveProjectDirect || (async () => null)} onOpenIdeaBank={() => setIsIdeaBankOpen(true)} />
                        )}
                    </div>
                );
            })()}

            <div className={`max-w-4xl mx-auto ${nicheData && selectedChannelId && studioMode === 'engine' && nicheData.engines.some(e => e.myChannelId === selectedChannelId) ? 'hidden' : ''}`}>
                <div className="bg-light-card dark:bg-dark-card p-6 rounded-xl shadow-lg space-y-6 mb-8">
                    {/* Input Section */}
                     <div className="p-4 border border-gray-200 dark:border-gray-700 rounded-lg">
                        <label htmlFor="channel-select" className="font-bold text-lg mb-2 block">{t('automation.selectChannel')}</label>
                        <div className="relative">
                            <select
                                id="channel-select"
                                value={selectedChannelId}
                                onChange={(e) => setSelectedChannelId(e.target.value)}
                                disabled={isRunning || channels.length === 0}
                                className="w-full p-3 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md appearance-none"
                            >
                                <option value="" disabled>{channels.length > 0 ? t('automation.selectChannelPlaceholder') : t('automation.noChannelsPlaceholder')}</option>
                                {sortedChannels.map(channel => (
                                    <option key={channel.id} value={channel.id}>{channel.name}</option>
                                ))}
                            </select>
                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400 pointer-events-none" />
                        </div>
                    </div>

                    <div className="space-y-6">
                        {/* Target Video Section */}
                        <div className="space-y-4 p-4 border border-gray-200 dark:border-gray-700 rounded-lg">
                             <h3 className="font-bold text-lg flex items-center gap-2"><Sparkles size={20} className="text-yellow-500" /> {t('automation.targetVideo.title')}</h3>
                            <div>
                                <label className="font-semibold text-sm">{t('automation.targetVideo.newTitle')}</label>
                                <div className="flex gap-2 mt-1">
                                    <textarea
                                        value={automationInput.targetVideo.title}
                                        onChange={(e) => handleInputChange('targetVideo', 'title', e.target.value)}
                                        placeholder={t('automation.targetVideo.newTitlePlaceholder')}
                                        className="w-full p-2 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md text-sm"
                                        disabled={isRunning}
                                        rows={3}
                                    />
                                     <button 
                                        type="button"
                                        onClick={() => setIsIdeaBankOpen(true)}
                                        disabled={!selectedChannelId}
                                        title={t('automation.ideaBank')}
                                        className="p-2 bg-yellow-500 text-white rounded-md hover:bg-yellow-600 disabled:bg-gray-400"
                                     >
                                        <Lightbulb size={20} />
                                    </button>
                                </div>
                            </div>
                            <div>
                                <label className="font-semibold text-sm">{t('automation.targetVideo.nextTitle')}</label>
                                <textarea
                                    value={automationInput.targetVideo.nextTitle}
                                    onChange={(e) => handleInputChange('targetVideo', 'nextTitle', e.target.value)}
                                    placeholder={t('automation.targetVideo.nextTitlePlaceholder')}
                                    className="w-full mt-1 p-2 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md text-sm"
                                    disabled={isRunning}
                                    rows={3}
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="font-semibold text-sm">{t('automation.targetVideo.wordCount')}</label>
                                    <input
                                        type="number"
                                        value={automationInput.targetVideo.wordCount}
                                        onChange={(e) => handleInputChange('targetVideo', 'wordCount', e.target.value)}
                                        className="w-full mt-1 p-2 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md text-sm"
                                        disabled={isRunning}
                                    />
                                </div>
                                <div>
                                    <label className="font-semibold text-sm">Số lượng Hình ảnh (Bước 8)</label>
                                    <input
                                        type="number"
                                        value={automationInput.targetVideo.imageCount || '40'}
                                        onChange={(e) => handleInputChange('targetVideo', 'imageCount', e.target.value)}
                                        className="w-full mt-1 p-2 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md text-sm"
                                        disabled={isRunning}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                    
                    <button
                        onClick={isRunning ? handleStopChain : () => runChain()}
                        disabled={!isRunning && !selectedChannelId}
                        className={`w-full flex items-center justify-center gap-3 font-bold py-3 px-4 rounded-lg shadow-lg transition-all transform hover:scale-105 disabled:bg-opacity-70 disabled:cursor-wait ${
                            isRunning ? 'bg-red-600 hover:bg-red-700 text-white' : 'bg-primary hover:bg-primary-dark text-white'
                        }`}
                    >
                        {isRunning ? (
                            isStopping ? (
                                <><Loader size={20} className="animate-spin" /> {t('automation.stoppingButton')}</>
                            ) : (
                                <><StopCircle size={20} /> {t('automation.stopButton')}</>
                            )
                        ) : (
                            <><PlayCircle size={20} /> {pausedAtStep ? t('automation.resumeButton') : t('automation.runButton')}</>
                        )}
                    </button>
                    
                    <div className="flex justify-center gap-4 pt-2">
                        <button
                            onClick={handleResetChainProgress}
                            disabled={isRunning}
                            className="text-sm flex items-center gap-2 text-yellow-600 hover:text-yellow-800 dark:hover:text-yellow-400 font-semibold py-2 px-3 rounded-lg hover:bg-yellow-500/10 disabled:opacity-50"
                        >
                            <RotateCcw size={14} /> {t('automation.resetChainProgress')}
                        </button>
                        <button
                            onClick={handleResetInputs}
                            disabled={isRunning}
                            className="text-sm flex items-center gap-2 text-red-500 hover:text-red-700 dark:hover:text-red-400 font-semibold py-2 px-3 rounded-lg hover:bg-red-500/10 disabled:opacity-50"
                        >
                            <Trash2 size={14} /> {t('automation.resetInputs')}
                        </button>
                    </div>
                </div>
                
                <div className="space-y-4">
                    {steps.map((step) => (
                        <div key={step.id}>
                            <AutomationStepCard 
                                step={step}
                                status={stepStatus[step.id] || AutomationStepStatus.Pending}
                                output={stepOutputs[step.id] || ''}
                                onPromptChange={handlePromptChange}
                                onRestoreDefault={handleRestoreDefaultPrompt}
                                onToggle={handleToggleStep}
                                settings={stepSettings[step.id] || {}}
                                onSettingChange={(key, value) => handleSettingChange(step.id, key, value)}
                                isRunning={isRunning}
                                showToast={showToast}
                                onRerun={handleRerun}
                                step5Inputs={step5Inputs}
                                onStep5InputChange={handleStep5InputChange}
                                onOverrideChange={handleOverrideChange}
                                availableSteps={steps}
                                onOutputChange={handleOutputChange}
                            />
                            {step.id === 9 && (
                                <div className="bg-light-card dark:bg-dark-card rounded-b-lg p-4 -mt-2 shadow-md border-t border-gray-200 dark:border-gray-700">
                                    <label className="font-semibold text-sm block mb-2">{t('automation.srtInput.label')}</label>
                                    <textarea
                                        value={srtContent}
                                        onChange={(e) => setSrtContent(e.target.value)}
                                        disabled={isRunning}
                                        className="w-full p-2 bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 rounded-md text-sm font-mono"
                                        rows={8}
                                        placeholder={t('automation.srtInput.placeholder')}
                                    />
                                    {pausedAtStep === 9 && (
                                        <div className="mt-4 flex justify-end">
                                            <button
                                                onClick={() => runChain()}
                                                disabled={isRunning || !srtContent.trim()}
                                                className="flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white font-bold py-2 px-4 rounded-lg shadow-lg transition-transform transform hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed"
                                            >
                                                <PlayCircle size={20} /> {t('automation.resumeButton')}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ))}
                </div>

                {canCreateProject && (
                    <div className="mt-8 flex justify-center">
                        <button
                            onClick={handleCreateProject}
                            className="flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white font-bold py-3 px-6 rounded-lg shadow-lg transition-transform transform hover:scale-105"
                        >
                            <FilePlus2 size={20} /> {t('automation.createProjectButton')}
                        </button>
                    </div>
                )}
            </div>
            {isIdeaBankOpen && selectedChannel && (
                <IdeaBankModal
                    isOpen={isIdeaBankOpen}
                    onClose={() => setIsIdeaBankOpen(false)}
                    ideas={selectedChannel.ideas || []}
                    onUpdateIdeas={handleUpdateIdeasForChannel}
                    onSelectAsMain={handleSelectIdeaAsMain}
                    onSelectAsNext={handleSelectIdeaAsNext}
                    onWriteScript={(idea) => {
                        setIsIdeaBankOpen(false);
                        const hasEngine = !!nicheData?.engines.some(e => e.myChannelId === selectedChannel.id);
                        if (hasEngine) { setStudioMode('engine'); setLocalRequest({ channelId: selectedChannel.id, title: idea.title, brief: idea.content || '', ideaId: idea.id }); }
                        else handleSelectIdeaAsMain(idea.content ? `${idea.title}\n${idea.content}` : idea.title);
                    }}
                    onSuggestMore={onSuggestMoreIdeas ? () => onSuggestMoreIdeas(selectedChannel.id) : undefined}
                    showToast={showToast}
                />
            )}
            {isDream100SelectorOpen && selectedChannel && (
                <Dream100SelectorModal
                    isOpen={isDream100SelectorOpen}
                    onClose={() => setIsDream100SelectorOpen(false)}
                    videos={selectedChannel.dream100Videos || []}
                    onSelect={handleSelectDream100Video}
                />
            )}
        </div>
    );
};