
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { auth, db, googleProvider, firebase } from './firebase';
import { getProfiles, syncMyProfile } from './services/publicProfiles';
import { loadApiKeys, loadApiKeysAsync, saveApiKeys } from './utils/keyStore';
import { runYoutubeRetention } from './services/youtubeRetention';
import { User, Channel, Project, ApiKeys, AIProvider, AIModel, ToastMessage, AutomationStep, Idea, IdeaStatus, Dream100Video, Dream100VideoStatus, Role, ProjectStatus } from './types';
import { NicheHunter } from './components/niche/NicheHunter';
import { useNicheData } from './components/niche/useWatchlist';
import { fetchFullVideoDetailsForDream100 } from './services/youtubeService';
import { ChannelKit, kitToDna, rewriteKitForName } from './services/channelKitService';
import { ScriptRequest } from './components/niche/EngineTab';
import { normalizeModel } from './services/modelCatalog';
import { ChannelHubModal } from './components/ChannelHubModal';
import { competitorTopTitles, generateIdeas } from './services/ideaGenerator';
import { ideaContent } from './components/niche/IdeasTab';
import { Header } from './components/Header';
import { LoginScreen } from './components/LoginScreen';
import { PendingApprovalScreen } from './components/PendingApprovalScreen';
import { ExpiredScreen } from './components/ExpiredScreen';
import { DbConnectionErrorScreen } from './components/DbConnectionErrorScreen';
import { AuthErrorScreen } from './components/AuthErrorScreen';
import { AuthConfigurationErrorScreen } from './components/AuthConfigurationErrorScreen';
import { EnableSignInMethodScreen } from './components/EnableSignInMethodScreen';
import { ProjectList } from './components/ProjectList';
import { AutomationEngine } from './components/AutomationEngine';
import { CalendarView } from './components/CalendarView';
import { AdminPanel } from './components/AdminPanel';
import { SettingsModal } from './components/SettingsModal';
import { ProjectModal } from './components/ProjectModal';
import { ShareChannelModal } from './components/ShareChannelModal';
import { Dream100Modal } from './components/Dream100Modal';
import { ChannelDashboard } from './components/ChannelDashboard';
import { GuidesView } from './components/guides/GuidesView';
import { TasksView } from './components/tasks/TasksView';
import { EngineRequestsModal } from './components/EngineRequestsModal';
import { useEngineMirror, useEngineRequests, markRequest, EngineRequest } from './services/engineSharing';
import { useTasks } from './services/tasksService';
import { useGuides } from './services/guidesService';
import { ForceDeleteChannelModal } from './components/ForceDeleteChannelModal';
import { ArchiveModal } from './components/ArchiveModal';
import { Toast } from './components/Toast';
import { useTranslation } from './hooks/useTranslation';
import { DEFAULT_AUTOMATION_STEPS, getDefaultRoles, ALL_PERMISSION_IDS } from './constants';
import { buildRolePermissions, getChannelRoles, getUserChannelPermissions, getUserProjectPermissions, rolePermissionsInSync, canCreateProject } from './utils/permissions';
import { Loader } from 'lucide-react';

// FIX: Helper function was destroying Date and Firestore objects.
// Updated to preserve instances of classes (like Date, FieldValue).
const stableJson = (v: any): string => Array.isArray(v) ? `[${v.map(stableJson).join(',')}]`
    : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}` : JSON.stringify(v ?? null);
/** True when a kit's current content is the one applied to its Hub channel (not a rewrite for another name still being decided). */
const kitMatchesHub = (k: ChannelKit) => (k.hubNameIndex ?? k.chosenIndex ?? 0) === (k.chosenIndex ?? 0);
const cleanUndefined = (obj: any): any => {
    if (obj === null || typeof obj !== 'object') {
        return obj;
    }
    
    // Preserve Dates
    if (obj instanceof Date) {
        return obj;
    }
    
    // Handle Arrays
    if (Array.isArray(obj)) {
        return obj.map(cleanUndefined);
    }
    
    // Preserve Firestore Types and other special objects
    // If it's not a plain object (created by {} or new Object()), leave it alone.
    if (obj.constructor !== Object) {
        return obj;
    }

    return Object.entries(obj).reduce((acc, [key, value]) => {
        if (value !== undefined) {
            acc[key] = cleanUndefined(value);
        }
        return acc;
    }, {} as any);
};

const App: React.FC = () => {
    const { t } = useTranslation();
    const [user, setUser] = useState<User | null>(null);
    const [authLoading, setAuthLoading] = useState(true);
    const [authError, setAuthError] = useState<{ code: string; domain?: string } | null>(null);
    const [dbError, setDbError] = useState(false);
    
    // View State
    const [activeView, setActiveView] = useState<'projects' | 'channels' | 'niche' | 'automation' | 'calendar' | 'guides' | 'tasks' | 'admin'>('projects');
    const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('theme') as 'light' | 'dark') || 'light');
    
    // --- Data State (Split for Safety) ---
    // Channels
    const [myChannels, setMyChannels] = useState<Channel[]>([]);
    const [sharedChannels, setSharedChannels] = useState<Channel[]>([]);
    const guides = useGuides(user);
    const tasks = useTasks(user);
    
    // Projects
    const [myProjects, setMyProjects] = useState<Project[]>([]);
    const [sharedProjects, setSharedProjects] = useState<Project[]>([]);
    
    // Unified Data
    const channels = useMemo(() => {
        const map = new Map<string, Channel>();
        // Add my channels first
        myChannels.forEach(c => map.set(c.id, c));
        // Add shared channels (deduplicated by ID)
        sharedChannels.forEach(c => {
            if (!map.has(c.id)) map.set(c.id, c);
        });
        return Array.from(map.values());
    }, [myChannels, sharedChannels]);

    const projects = useMemo(() => {
        const map = new Map<string, Project>();
        // Add my projects first
        myProjects.forEach(p => map.set(p.id, p));
        // Add shared projects
        sharedProjects.forEach(p => {
            if (!map.has(p.id)) map.set(p.id, p);
        });
        return Array.from(map.values());
    }, [myProjects, sharedProjects]);

    const [channelMembers, setChannelMembers] = useState<Record<string, User>>({});
    const [isLoadingData, setIsLoadingData] = useState(false);
    const [missingIndexError, setMissingIndexError] = useState<{ message: string, url: string | null } | null>(null);

    // Settings State
    const [apiKeys, setApiKeys] = useState<ApiKeys>(() => loadApiKeys(auth.currentUser?.uid || null));
    const [selectedProvider, setSelectedProvider] = useState<AIProvider>(() => (localStorage.getItem('ai-provider') as AIProvider) || 'gemini');
    const [selectedModel, setSelectedModel] = useState<AIModel>(() => normalizeModel(localStorage.getItem('ai-model') || '', localStorage.getItem('ai-provider') || 'gemini'));
    const [globalAutomationSteps, setGlobalAutomationSteps] = useState<AutomationStep[]>(DEFAULT_AUTOMATION_STEPS);

    // Modals State
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [editingProject, setEditingProject] = useState<Project | null>(null);
    const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
    const [isSavingProject, setIsSavingProject] = useState(false);
    const [shareChannel, setShareChannel] = useState<Channel | null>(null);
    const [dream100Channel, setDream100Channel] = useState<Channel | null>(null);
    const [forceDeleteChannel, setForceDeleteChannel] = useState<Channel | null>(null);
    const [archiveState, setArchiveState] = useState<{ open: boolean; ids: string[] | null }>({ open: false, ids: null });

    // Toast State
    const [toast, setToast] = useState<ToastMessage | null>(null);

    const showToast = (message: string, type: ToastMessage['type']) => {
        setToast({ id: Date.now(), message, type });
    };

    // Theme Effect
    useEffect(() => {
        if (theme === 'dark') {
            document.documentElement.classList.add('dark');
        } else {
            document.documentElement.classList.remove('dark');
        }
        localStorage.setItem('theme', theme);
    }, [theme]);

    // Auth Effect
    useEffect(() => {
        const unsubscribe = auth.onAuthStateChanged(async (firebaseUser) => {
            setAuthLoading(true);
            if (firebaseUser) {
                try {
                    const userDoc = await db.collection('users').doc(firebaseUser.uid).get();
                    if (userDoc.exists) {
                        const userData = userDoc.data() as User;
                        setUser({ ...userData, uid: firebaseUser.uid });
                        if (userData.status === 'active' || userData.isAdmin) syncMyProfile({ uid: firebaseUser.uid, name: userData.name || firebaseUser.displayName || '', email: userData.email || firebaseUser.email || '', avatar: userData.avatar || firebaseUser.photoURL || '' });
                    } else {
                        // New user, create profile
                        const newUser: User = {
                            uid: firebaseUser.uid,
                            name: firebaseUser.displayName || 'User',
                            email: firebaseUser.email || '',
                            avatar: firebaseUser.photoURL || '',
                            status: 'pending', // Default to pending until approved
                            expiresAt: null,
                            isAdmin: false,
                        };
                        await db.collection('users').doc(firebaseUser.uid).set(newUser);
                        setUser(newUser);
                    }
                } catch (error: any) {
                    console.error("Error fetching user profile:", error);
                    setDbError(true);
                }
            } else {
                setUser(null);
            }
            setAuthLoading(false);
        });
        return () => unsubscribe();
    }, []);

    // YouTube data older than 30 days is refreshed or removed (YouTube API policy), at most once a day
    useEffect(() => {
        if (!user?.uid || !(user.status === 'active' || user.isAdmin)) return;
        const t = window.setTimeout(() => runYoutubeRetention(user.uid, apiKeys.youtube), 15000);
        return () => window.clearTimeout(t);
    }, [user?.uid, user?.status]);

    // Each account has its own API keys on this browser
    useEffect(() => {
        if (!user?.uid) return;
        let live = true;
        setApiKeys(loadApiKeys(user.uid));
        loadApiKeysAsync(user.uid).then(k => { if (live) setApiKeys(k); });
        return () => { live = false; };
    }, [user?.uid]);
    const persistKeys = (k: ApiKeys) => {
        saveApiKeys(user?.uid, k).then(ok => { if (!ok) showToast('Trình duyệt không cho lưu API key (bộ nhớ đầy hoặc đang ở chế độ ẩn danh/chặn lưu trữ).', 'error'); });
    };

    // Fetch Global Automation Steps
    useEffect(() => {
        if (!user) return;
        const fetchGlobalSteps = async () => {
             try {
                const doc = await db.collection('system_settings').doc('automation_prompts').get();
                if (doc.exists && doc.data()?.steps) {
                    const dbSteps = doc.data()?.steps as AutomationStep[];
                    const mergedSteps = DEFAULT_AUTOMATION_STEPS.map(defaultStep => {
                        const dbStep = dbSteps.find(s => s.id === defaultStep.id);
                        return dbStep ? { ...defaultStep, ...dbStep } : defaultStep;
                    });
                    setGlobalAutomationSteps(mergedSteps);
                }
            } catch (error) {
                console.error("Error fetching global automation steps:", error);
            }
        };
        fetchGlobalSteps();
    }, [user]);

    // --- DATA FETCHING (ISOLATED STREAMS) ---

    // 1. My Channels (Listener)
    useEffect(() => {
        if (!user || user.status !== 'active') {
            setMyChannels([]);
            return;
        }
        setIsLoadingData(true);
        const unsubscribe = db.collection('users').doc(user.uid).collection('channels')
            .onSnapshot((snapshot) => {
                const loadedChannels = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as Channel[];
                setMyChannels(loadedChannels);
                setIsLoadingData(false);
            }, (error) => {
                console.error("My Channels Error:", error);
                setIsLoadingData(false);
            });
        return () => unsubscribe();
    }, [user]);

    // 1b. Keep roles + rolePermissions saved on every channel I own (needed by the Firestore security rules)
    useEffect(() => {
        if (!user || user.status !== 'active') return;
        myChannels.forEach(channel => {
            if (channel.ownerId !== user.uid) return;
            let roles = getChannelRoles(channel, t);
            let changed = !channel.roles || channel.roles.length === 0;
            if (!roles.some(r => r.id === 'full')) {        // new "full access" role for channels created before it existed
                const full = getDefaultRoles(t).find(r => r.id === 'full')!;
                const at = roles.findIndex(r => r.id === 'viewer');
                roles = at >= 0 ? [...roles.slice(0, at), full, ...roles.slice(at)] : [...roles, full];
                changed = true;
            }
            if (roles.some(r => r.id === 'owner' && r.permissions.length !== ALL_PERMISSION_IDS.length)) {   // owner always has every permission
                roles = roles.map(r => r.id === 'owner' ? { ...r, permissions: [...ALL_PERMISSION_IDS] } : r);
                changed = true;
            }
            if (!changed && rolePermissionsInSync(channel, roles)) return;
            const update: Record<string, any> = { rolePermissions: buildRolePermissions(roles) };
            if (changed) update.roles = roles;
            db.collection('users').doc(user.uid).collection('channels').doc(channel.id).update(update)
                .catch(err => console.error('Backfill roles failed', channel.id, err));
        });
    }, [myChannels, user, t]);

    // 2. My Projects (Listener)
    useEffect(() => {
        if (!user || user.status !== 'active') {
            setMyProjects([]);
            return;
        }
        const unsubscribe = db.collection('users').doc(user.uid).collection('projects')
            .onSnapshot((snapshot) => {
                const loadedProjects = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Project));
                setMyProjects(loadedProjects);
            }, (error) => {
                console.error("My Projects Error:", error);
            });
        return () => unsubscribe();
    }, [user]);

    // 3. Shared Channels (Fetcher - Realtime)
    useEffect(() => {
        if (!user || user.status !== 'active') {
            setSharedChannels([]);
            return;
        }
        
        // Using real-time listener for shared channels to ensure we catch invites immediately
        const unsubscribe = db.collectionGroup('channels')
            .where('memberIds', 'array-contains', user.uid)
            .onSnapshot((snapshot) => {
                const loadedSharedChannels = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as Channel[];
                setSharedChannels(loadedSharedChannels);
                setMissingIndexError(null);
            }, (error: any) => {
                console.error("Shared Channels Error:", error);
                if (error.code === 'failed-precondition') {
                     const urlMatch = error.message.match(/(https:\/\/[^\s]+)/);
                     setMissingIndexError({
                         message: t('projects.missingIndexError.title'),
                         url: urlMatch ? urlMatch[0] : null
                     });
                }
            });

        return () => unsubscribe();
    }, [user, t]);

    // 4. Shared Projects (Listener - Real-time for each shared channel)
    useEffect(() => {
        if (sharedChannels.length === 0) {
            setSharedProjects([]);
            return;
        }

        const unsubscribers: (() => void)[] = [];
        const projectsMap = new Map<string, Project>(); // Use a map to handle updates from multiple listeners
        const memberUids = new Set<string>();

        // Helper to update state safely
        const updateSharedProjects = () => {
            setSharedProjects(Array.from(projectsMap.values()));
        };

        // For each shared channel, set up a listener on its owner's projects collection
        // filtered by that channel ID.
        sharedChannels.forEach(channel => {
            if (channel.ownerId !== user?.uid) {
                // Collect Member UIDs for fetching later
                memberUids.add(channel.ownerId);
                channel.memberIds?.forEach(id => memberUids.add(id));

                const unsubscribe = db.collection('users').doc(channel.ownerId).collection('projects')
                    .where('channelId', '==', channel.id)
                    .onSnapshot((snapshot) => {
                        snapshot.docs.forEach(doc => {
                            projectsMap.set(doc.id, { id: doc.id, ...doc.data() } as Project);
                        });
                        
                        snapshot.docChanges().forEach(change => {
                            if (change.type === 'removed') {
                                projectsMap.delete(change.doc.id);
                            }
                        });
                        
                        updateSharedProjects();
                    }, (error) => {
                        console.error(`Error listening to shared channel ${channel.name}:`, error);
                    });
                
                unsubscribers.push(unsubscribe);
            }
        });

        // Fetch Member Details for display (One-time fetch when channels change)
        if (memberUids.size > 0) {
             const uidsArray = Array.from(memberUids);
             const chunks = [];
             for (let i = 0; i < uidsArray.length; i += 10) {
                 chunks.push(uidsArray.slice(i, i + 10));
             }
             
             chunks.forEach(async (chunk) => {
                 try {
                     const profiles = await getProfiles(chunk);
                     const membersMap: Record<string, User> = {};
                     profiles.forEach(pr => {
                         membersMap[pr.uid] = { uid: pr.uid, name: pr.name, email: pr.email, avatar: pr.avatar || '', status: 'active', expiresAt: null } as User;
                     });
                     setChannelMembers(prev => ({...prev, ...membersMap}));
                 } catch (e) { console.error("Error fetching members", e); }
             });
        }

        return () => {
            unsubscribers.forEach(unsub => unsub());
        };
    }, [sharedChannels, user]);


    // --- Handlers ---

    const handleLoginWithGoogle = async () => {
        try {
            await auth.signInWithPopup(googleProvider);
        } catch (error: any) {
            console.error("Login error:", error);
            setAuthError(error);
        }
    };

    const handleLoginWithEmail = async (email: string, pass: string) => {
        try {
            await auth.signInWithEmailAndPassword(email, pass);
        } catch (error: any) {
             console.error("Login error:", error);
             setAuthError(error);
             showToast(error.message, 'error');
        }
    };

    const handleRegisterWithEmail = async (email: string, pass: string) => {
        try {
            await auth.createUserWithEmailAndPassword(email, pass);
        } catch (error: any) {
            console.error("Register error:", error);
            setAuthError(error);
            showToast(error.message, 'error');
        }
    };

    const handleLogout = async () => {
        await auth.signOut();
        setUser(null);
    };

    const handleSaveSettings = (newSettings: { apiKeys: ApiKeys, selectedProvider: AIProvider, selectedModel: AIModel }) => {
        setApiKeys(newSettings.apiKeys);
        setSelectedProvider(newSettings.selectedProvider);
        setSelectedModel(newSettings.selectedModel);
        
        persistKeys(newSettings.apiKeys);
        localStorage.setItem('ai-provider', newSettings.selectedProvider);
        localStorage.setItem('ai-model', newSettings.selectedModel);
        
        showToast(t('toasts.settingsSaved'), 'success');
    };

    const handleAddChannel = async (channelData: Omit<Channel, 'id' | 'ownerId' | 'members' | 'roles'>) => {
        if (!user) return;
        try {
            const newChannelRef = db.collection('users').doc(user.uid).collection('channels').doc();
            const newChannel: Channel = {
                id: newChannelRef.id,
                ownerId: user.uid,
                members: {},
                memberIds: [],
                ...channelData,
                roles: getDefaultRoles(t),
                rolePermissions: buildRolePermissions(getDefaultRoles(t)),
            };
            await newChannelRef.set(newChannel);
            showToast(t('toasts.channelAdded'), 'success');
        } catch (error) {
            console.error("Error adding channel:", error);
            showToast(t('toasts.channelAddFailed'), 'error');
        }
    };

    const handleUpdateChannel = async (channel: Channel) => {
        if (!user) return;
        const ownerId = channel.ownerId || user.uid;
        try {
            const channelDocRef = db.collection('users').doc(ownerId).collection('channels').doc(channel.id);
            const payload = {
                name: channel.name,
                dna: channel.dna,
                channelUrl: channel.channelUrl,
                log: channel.log || {},
            };
            await channelDocRef.update(cleanUndefined(payload));
            showToast(t('toasts.channelUpdated'), 'success');
        } catch (error) {
            console.error("Error updating channel:", error);
            showToast(t('toasts.channelSaveFailed'), 'error');
        }
    };

    const handleDeleteChannel = async (channelId: string) => {
        if (!user) return;
        const channelProjects = projects.filter(p => p.channelId === channelId);
        if (channelProjects.length > 0) {
            // Channel still has projects: require the force-delete password
            const ch = channels.find(c => c.id === channelId);
            if (ch && ch.ownerId === user.uid) setForceDeleteChannel(ch);
            else showToast(t('settings.deleteChannelError'), 'error');
            return;
        }

        try {
            await db.collection('users').doc(user.uid).collection('channels').doc(channelId).delete();
            showToast(t('toasts.channelDeleted'), 'success');
        } catch (error) {
            console.error("Error deleting channel:", error);
            showToast(t('toasts.channelDeleteFailed'), 'error');
        }
    };
    
    const handleUpdateChannelRoles = async (channelId: string, roles: Role[]) => {
        if (!user) return;
        try {
            await db.collection('users').doc(user.uid).collection('channels').doc(channelId).update({ roles, rolePermissions: buildRolePermissions(roles) });
            showToast(t('toasts.rolesUpdated'), 'success');
        } catch (error) {
            console.error("Error updating roles:", error);
            showToast(t('toasts.updateRolesFailed'), 'error');
        }
    };

    const handleUpdateChannelMembers = async (channel: Channel, newMembers: Record<string, string>) => {
        if (!user) return;
        try {
            const memberIds = Object.keys(newMembers);
            await db.collection('users').doc(channel.ownerId).collection('channels').doc(channel.id).update({
                members: newMembers,
                memberIds: memberIds
            });
            showToast(t('toasts.membersUpdated'), 'success');
        } catch (error) {
            console.error("Error updating members:", error);
            showToast(t('toasts.updateMembersFailed'), 'error');
        }
    };

    const handleSaveProject = async (project: Project) => {
        if (!user) return;
        setIsSavingProject(true);
        try {
            const channel = channels.find(c => c.id === project.channelId);
            const ownerId = channel ? channel.ownerId : user.uid; // Fallback to current user if channel unknown
            
            let projectId = project.id;
            const isNew = project.id.startsWith('local_');
            
            if (isNew) {
                const newDoc = db.collection('users').doc(ownerId).collection('projects').doc();
                projectId = newDoc.id;
            }

            const projectData = {
                ...project,
                id: projectId,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
            };

            await db.collection('users').doc(ownerId).collection('projects').doc(projectId).set(cleanUndefined(projectData));
            
            showToast(t('toasts.projectSaved'), 'success');
            setIsProjectModalOpen(false);
            setEditingProject(null);
        } catch (error) {
            console.error("Error saving project:", error);
            showToast(t('toasts.projectSaveFailed'), 'error');
        } finally {
            setIsSavingProject(false);
        }
    };

    const handleDeleteProject = async (projectId: string) => {
        if (!user) return;
        try {
            const project = projects.find(p => p.id === projectId);
            if (!project) return;
            const channel = channels.find(c => c.id === project.channelId);
            const ownerId = channel ? channel.ownerId : user.uid;

            await db.collection('users').doc(ownerId).collection('projects').doc(projectId).delete();
            showToast(t('toasts.projectDeleted'), 'success');
            setIsProjectModalOpen(false);
        } catch (error) {
             showToast(t('toasts.projectDeleteFailed'), 'error');
        }
    };
    
    const handleDeleteMultipleProjects = async (projectIds: string[]) => {
        if (!user) return;
        const allowedIds = projectIds.filter(id => {
            const p = projects.find(pr => pr.id === id);
            return p && getPermissionsForProject(p).includes('action_delete_project');
        });
        if (allowedIds.length === 0) {
            showToast('Bạn không có quyền thực hiện thao tác này trên kênh.', 'error');
            return;
        }
        const skipped = projectIds.length - allowedIds.length;
        const confirm = window.confirm(t('projects.confirmDeleteMultiple', { count: allowedIds.length }) + (skipped ? `\n(${skipped} video bị bỏ qua vì bạn không có quyền xóa)` : ''));
        if (!confirm) return;

        try {
            const batch = db.batch();
            allowedIds.forEach(projectId => {
                const project = projects.find(p => p.id === projectId);
                if (project) {
                    const channel = channels.find(c => c.id === project.channelId);
                    const ownerId = channel ? channel.ownerId : user.uid;
                    const ref = db.collection('users').doc(ownerId).collection('projects').doc(projectId);
                    batch.delete(ref);
                }
            });
            await batch.commit();
            showToast(t('toasts.projectDeleted'), 'success');
        } catch (error) {
             console.error("Error deleting projects:", error);
             showToast(t('toasts.projectDeleteFailed'), 'error');
        }
    };
    
    const handleUpdateMultipleStatus = async (projectIds: string[], newStatus: ProjectStatus) => {
        if (!user) return;
        const allowedIds = projectIds.filter(id => {
            const p = projects.find(pr => pr.id === id);
            return p && getPermissionsForProject(p).includes('edit_status');
        });
        if (allowedIds.length === 0) {
            showToast('Bạn không có quyền thực hiện thao tác này trên kênh.', 'error');
            return;
        }

        try {
            const batch = db.batch();
            allowedIds.forEach(projectId => {
                const project = projects.find(p => p.id === projectId);
                if (project) {
                    const channel = channels.find(c => c.id === project.channelId);
                    const ownerId = channel ? channel.ownerId : user.uid;
                    const ref = db.collection('users').doc(ownerId).collection('projects').doc(projectId);
                    batch.update(ref, { 
                        status: newStatus, 
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp() 
                    });
                }
            });
            await batch.commit();
            const skipped = projectIds.length - allowedIds.length;
            showToast(skipped ? `Đã đổi trạng thái ${allowedIds.length} video, bỏ qua ${skipped} video không có quyền.` : t('toasts.projectSaved'), skipped ? 'info' : 'success');
        } catch (error) {
             console.error("Error updating projects status:", error);
             showToast(t('toasts.projectSaveFailed'), 'error');
        }
    };
    
    const handleCopyProject = (project: Project) => {
        const copy: Project = {
            ...project,
            id: `local_${Date.now()}`,
            projectName: `${project.projectName} (Copy)`,
            status: ProjectStatus.Idea,
        };
        setEditingProject(copy);
        showToast(t('toasts.projectCopied'), 'info');
    };
    
    const handleMoveProject = async (project: Project, newChannelId: string) => {
        if (!user) return;
        try {
            const oldChannel = channels.find(c => c.id === project.channelId);
            const oldOwnerId = oldChannel ? oldChannel.ownerId : user.uid;
            
            const newChannel = channels.find(c => c.id === newChannelId);
            const newOwnerId = newChannel ? newChannel.ownerId : user.uid;
            
            const projectData = { ...project, channelId: newChannelId };

            const newDocRef = db.collection('users').doc(newOwnerId).collection('projects').doc();
            await newDocRef.set({ ...cleanUndefined(projectData), id: newDocRef.id });
            
            await db.collection('users').doc(oldOwnerId).collection('projects').doc(project.id).delete();
            
            showToast(t('toasts.projectMoved'), 'success');
            setIsProjectModalOpen(false);
        } catch (error) {
            console.error("Move error:", error);
            showToast(t('toasts.moveFailed'), 'error');
        }
    };

    const handleRerunAutomation = (project: Project) => {
         localStorage.setItem('rerun-data', JSON.stringify({
            projectId: project.id,
            targetTitle: project.projectName,
            viralTranscript: project.script 
        }));
        setEditingProject(null);
        setIsProjectModalOpen(false);
        setActiveView('automation');
    };
    
    const handleUpdateIdeas = async (channelId: string, updatedIdeas: Idea[]) => {
        const channel = channels.find(c => c.id === channelId);
        if (channel && !getPermissionsForChannel(channelId).includes('manage_channel_settings')) {
            showToast('Bạn không có quyền thực hiện thao tác này trên kênh.', 'error');
            return;
        }
        if (channel) {
             try {
                const channelRef = db.collection('users').doc(channel.ownerId).collection('channels').doc(channelId);
                await channelRef.update({ ideas: updatedIdeas });
            } catch (error) {
                console.error("Error updating ideas:", error);
                showToast(t('toasts.saveFailed'), 'error');
            }
        }
    };
    
    const handleUpdateAutomationSteps = async (channelId: string, updatedSteps: AutomationStep[]) => {
        const channel = channels.find(c => c.id === channelId);
        if (channel && !getPermissionsForChannel(channelId).includes('manage_channel_settings')) {
            showToast('Bạn không có quyền thực hiện thao tác này trên kênh.', 'error');
            return;
        }
        if (channel) {
            try {
                const channelRef = db.collection('users').doc(channel.ownerId).collection('channels').doc(channelId);
                await channelRef.update({ automationSteps: updatedSteps });
                showToast(t('toasts.settingsSaved'), 'success');
            } catch (error) {
                 console.error("Error updating steps:", error);
                showToast(t('toasts.saveFailed'), 'error');
            }
        }
    };
    
    const handleUpdateDream100 = async (updatedVideos: Dream100Video[]) => {
        if (!dream100Channel) return;
        if (!getPermissionsForChannel(dream100Channel.id).includes('manage_channel_settings')) {
            showToast('Bạn không có quyền thực hiện thao tác này trên kênh.', 'error');
            return;
        }
        try {
            const channelRef = db.collection('users').doc(dream100Channel.ownerId).collection('channels').doc(dream100Channel.id);
            await channelRef.update({ dream100Videos: cleanUndefined(updatedVideos) });
            setDream100Channel({ ...dream100Channel, dream100Videos: updatedVideos });
        } catch (error) {
            console.error("Error updating Dream 100:", error);
            showToast(t('toasts.saveFailed'), 'error');
        }
    };

    const ownProjectIds = useMemo(() => new Set(myProjects.map(p => p.id)), [myProjects]);

    const getPermissionsForChannel = useCallback(
        (channelId: string) => getUserChannelPermissions(channels.find(c => c.id === channelId), user?.uid, t),
        [channels, user, t],
    );

    const getPermissionsForProject = useCallback(
        (project: Project) => getUserProjectPermissions(project, channels, user?.uid, ownProjectIds, t),
        [channels, user, ownProjectIds, t],
    );

    // Channels shared with me where my role may use the owner's script engines
    const sharedEngineSources = useMemo(() => !user ? [] : sharedChannels
        .filter(c => c.ownerId !== user.uid && getUserChannelPermissions(c, user.uid, t).includes('use_script_engine'))
        .map(c => ({ ownerId: c.ownerId, ownerName: channelMembers[c.ownerId]?.name || '', channelId: c.id })), [sharedChannels, user, t, channelMembers]);
    const nicheData = useNicheData(user?.uid, apiKeys.youtube || '', sharedEngineSources, user?.name || user?.email || '');
    useEngineMirror(user?.uid, myChannels, nicheData.ownEngines);
    const engineRequests = useEngineRequests(user?.uid, myChannels);
    const [engineReqChannel, setEngineReqChannel] = useState<string | null>(null);
    const approveEngineRequest = async (r: EngineRequest) => {
        if (!user) return;
        const cur = nicheData.ownEngines.find(e => e.id === r.engineId);
        if (!cur) throw new Error('Không tìm thấy bộ máy.');
        await nicheData.saveEngine({ ...cur, targetMinutes: r.proposed.targetMinutes || cur.targetMinutes, prompts: r.proposed.prompts || cur.prompts,
            thumbStyle: r.proposed.thumbStyle ?? cur.thumbStyle, updatedAt: new Date().toISOString() });
        await markRequest(user.uid, r, 'approved');
    };
    const [scriptRequest, setScriptRequest] = useState<ScriptRequest | null>(null);
    const [automationChannel, setAutomationChannel] = useState<string | null>(null);
    const [channelHub, setChannelHub] = useState<{ channelId: string; tab: 'profile' | 'log' } | null>(null);
    const handleSaveChannelLog = async (channelId: string, log: any) => {
        const channel = channels.find(c => c.id === channelId);
        if (!channel) return;
        if (channel.ownerId !== user?.uid) throw new Error('Chỉ chủ kênh mới sửa được nhật ký kênh.');
        await db.collection('users').doc(channel.ownerId).collection('channels').doc(channelId).update({ log: cleanUndefined(log) });
    };

    // Channel profiles live in the owner's private kits; keep a copy on the channel so people it is shared with can read it.
    useEffect(() => {
        if (!user?.uid) return;
        nicheData.kits.forEach(k => {
            const ch = k.createdChannelId ? myChannels.find(c => c.id === k.createdChannelId) : undefined;
            if (!ch || ch.ownerId !== user.uid) return;
            // Content rewritten for another name but not yet applied to this channel ("Cập nhật" / "Tạo kênh mới") stays private
            if (!kitMatchesHub(k)) return;
            const copy = JSON.parse(JSON.stringify(k));   // plain data only (no undefined anywhere, also inside arrays)
            if (stableJson(ch.profileKit || null) === stableJson(copy)) return;   // Firestore returns map keys in its own order
            db.collection('users').doc(user.uid).collection('channels').doc(ch.id).update({ profileKit: copy })
                .catch(e => { console.warn('Could not share channel profile', ch.id, e); showToast(`Không chia sẻ được hồ sơ kênh "${ch.name}" cho nhân sự: ${e?.code || e?.message || e}`, 'error'); });
        });
    }, [user?.uid, nicheData.kits, myChannels]);

    /** Rewrites a channel's profile for the channel's own name (repairs a profile that shows another name). */
    const handleRewriteChannelProfile = async (ch: Channel, base: ChannelKit) => {
        if (!user || ch.ownerId !== user.uid) throw new Error('Chỉ chủ kênh mới viết lại được hồ sơ.');
        const norm = (x: string) => x.trim().toLowerCase();
        let names = base.names;
        let idx = names.findIndex(n => norm(n.name) === norm(ch.name));
        if (idx < 0) { names = [...names, { name: ch.name, handle: '', why: 'Tên kênh trong Hub' } as any]; idx = names.length - 1; }
        const next = await rewriteKitForName({ ...base, names }, idx, { apiKeys, provider: selectedProvider, model: selectedModel });
        const fixed: ChannelKit = { ...next, chosenIndex: idx, hubNameIndex: idx, createdChannelId: ch.id };
        const own = nicheData.kits.find(k => k.createdChannelId === ch.id);
        if (own) await nicheData.saveKit({ ...fixed, id: own.id });
        await db.collection('users').doc(user.uid).collection('channels').doc(ch.id).update({ profileKit: JSON.parse(JSON.stringify(own ? { ...fixed, id: own.id } : fixed)) });
    };

    const handleWriteScriptFromIdea = (channelId: string, idea: Idea) => {
        setScriptRequest({ channelId, title: idea.title, brief: idea.content || '', ideaId: idea.id });
        setActiveView('automation');
    };

    /** Saves a project straight to Firestore (used by the automatic script queue). */
    const handleSaveProjectDirect = async (project: Project): Promise<string | null> => {
        if (!user) return null;
        if (!canCreateProject(getPermissionsForChannel(project.channelId))) throw new Error('Bạn không có quyền tạo dự án trong kênh này.');
        const channel = channels.find(c => c.id === project.channelId);
        const ownerId = channel ? channel.ownerId : user.uid;
        const ref = db.collection('users').doc(ownerId).collection('projects').doc();
        await ref.set(cleanUndefined({ ...project, id: ref.id, storage: 'cloud', updatedAt: firebase.firestore.FieldValue.serverTimestamp() }));
        return ref.id;
    };

    /** "Gợi ý thêm ý tưởng" in the Ideas bank: 10 from the competitor + 10 new, appended to the channel. */
    const handleSuggestMoreIdeas = async (channelId: string): Promise<number> => {
        const channel = channels.find(c => c.id === channelId);
        if (!channel) return 0;
        const engine = nicheData.engines.filter(e => e.myChannelId === channelId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] || null;
        const comp = engine && apiKeys.youtube ? await competitorTopTitles(engine.competitorChannelId, apiKeys.youtube) : [];
        const ref = db.collection('users').doc(channel.ownerId).collection('channels').doc(channelId);
        const current: Idea[] = ((await ref.get()).data()?.ideas as Idea[]) || [];
        const existing = [...current.map(i => i.title), ...(channel.recentVideos || []).map(v => v.title)];
        const ideas = await generateIdeas({ channelName: channel.name, dna: channel.dna, engine, competitorTitles: comp, existingTitles: existing, fromCompetitor: 10, fresh: 10, language: engine?.language || 'vi' }, { apiKeys, provider: selectedProvider, model: selectedModel });
        await handleNicheAddIdeas(channel, ideas.map(g => ({ title: g.title, content: ideaContent(g) })));
        return ideas.length;
    };

    const handleIdeaDone = async (channelId: string, ideaId: string) => {
        const channel = channels.find(c => c.id === channelId);
        if (!channel || !getPermissionsForChannel(channelId).includes('manage_channel_settings')) return;
        try {
            const ref = db.collection('users').doc(channel.ownerId).collection('channels').doc(channelId);
            const snap = await ref.get();
            const ideas: Idea[] = (snap.data()?.ideas as Idea[]) || [];
            if (!ideas.some(i => i.id === ideaId)) return;
            await ref.update({ ideas: ideas.map(i => i.id === ideaId ? { ...i, status: IdeaStatus.Done } : i) });
        } catch (e) { console.warn('mark idea done failed', e); }
    };

    const handleNicheAddToDream100 = async (channel: Channel, videoUrl: string) => {
        if (!getPermissionsForChannel(channel.id).includes('manage_channel_settings')) throw new Error('Bạn không có quyền sửa Dream 100 của kênh này.');
        const details = await fetchFullVideoDetailsForDream100(videoUrl, apiKeys.youtube || '');
        if (!details) throw new Error('Không đọc được video.');
        const ref = db.collection('users').doc(channel.ownerId).collection('channels').doc(channel.id);
        const snap = await ref.get();
        const current: Dream100Video[] = (snap.data()?.dream100Videos as Dream100Video[]) || [];
        if (current.some(v => v.id === details.id)) return;
        await ref.update({ dream100Videos: cleanUndefined([...current, { ...details, status: Dream100VideoStatus.Pending }]) });
    };

    const handleNicheAddIdeas = async (channel: Channel, newIdeas: { title: string; content: string }[]) => {
        if (!getPermissionsForChannel(channel.id).includes('manage_channel_settings')) throw new Error('Bạn không có quyền sửa Kho ý tưởng của kênh này.');
        const ref = db.collection('users').doc(channel.ownerId).collection('channels').doc(channel.id);
        const snap = await ref.get();
        const current: Idea[] = (snap.data()?.ideas as Idea[]) || [];
        const stamp = Date.now();
        const added: Idea[] = newIdeas
            .filter(n => !current.some(c => c.title.trim().toLowerCase() === n.title.trim().toLowerCase()))
            .map((n, i) => ({ id: `idea-${stamp}-${i}`, title: n.title, content: n.content, status: IdeaStatus.NotStarted }));
        await ref.update({ ideas: [...current, ...added] });
    };

    const handleCreateChannelFromKit = async (kit: ChannelKit, nameIndex: number): Promise<string | null> => {
        if (!user) return null;
        const n = kit.names[nameIndex] || kit.names[0];
        if (!n) throw new Error('Bộ khởi tạo chưa có tên kênh.');
        const ref = db.collection('users').doc(user.uid).collection('channels').doc();
        const roles = getDefaultRoles(t);
        const newChannel: Channel = {
            id: ref.id,
            ownerId: user.uid,
            members: {},
            memberIds: [],
            name: n.name,
            dna: kitToDna(kit, nameIndex),
            roles,
            rolePermissions: buildRolePermissions(roles),
        };
        await ref.set(cleanUndefined(newChannel));
        return ref.id;
    };

    const handleUpdateChannelFromKit = async (kit: ChannelKit, nameIndex: number, targetChannelId?: string) => {
        const channel = channels.find(c => c.id === (targetChannelId || kit.createdChannelId));
        if (!channel) throw new Error('Không tìm thấy kênh đã tạo trong Hub.');
        if (channel.ownerId !== user?.uid) throw new Error('Chỉ chủ kênh mới cập nhật được tên và DNA.');
        const n = kit.names[nameIndex] || kit.names[0];
        await db.collection('users').doc(channel.ownerId).collection('channels').doc(channel.id).update({ name: n.name, dna: kitToDna(kit, nameIndex) });
    };

    const handleNicheAppendDna = async (channel: Channel, text: string) => {
        if (channel.ownerId !== user?.uid) throw new Error('Chỉ chủ kênh mới sửa được DNA kênh.');
        const ref = db.collection('users').doc(channel.ownerId).collection('channels').doc(channel.id);
        const snap = await ref.get();
        const dna = String(snap.data()?.dna || '');
        await ref.update({ dna: `${dna.trim()}\n\n${text}`.trim() });
    };

    // Render Logic
    if (authLoading) {
        return <div className="min-h-screen flex justify-center items-center bg-light-bg dark:bg-dark-bg"><Loader className="animate-spin text-primary" size={48}/></div>;
    }
    
    if (dbError) {
        return <DbConnectionErrorScreen onReset={() => window.location.reload()} user={user} />;
    }

    if (authError) {
        if (authError.code === 'auth/configuration-not-found' || authError.code === 'auth/operation-not-allowed' || authError.code === 'auth/unauthorized-domain') {
            return <AuthConfigurationErrorScreen error={authError} onResolve={() => setAuthError(null)} />;
        }
        return <AuthErrorScreen domain={window.location.hostname} onResolve={() => setAuthError(null)} />;
    }

    if (!user) {
        return <LoginScreen onLoginWithGoogle={handleLoginWithGoogle} onLoginWithEmail={handleLoginWithEmail} onRegisterWithEmail={handleRegisterWithEmail} />;
    }

    if (user.status === 'pending') {
        return <PendingApprovalScreen onLogout={handleLogout} />;
    }
    
    if (user.status === 'expired') {
        return <ExpiredScreen onLogout={handleLogout} />;
    }

    const projectsByChannel = projects.reduce((acc, project) => {
        const cId = project.channelId || 'uncategorized';
        if (!acc[cId]) acc[cId] = [];
        acc[cId].push(project);
        return acc;
    }, {} as Record<string, Project[]>);

    return (
        <div className="flex min-h-screen bg-light-bg dark:bg-dark-bg text-light-text dark:text-dark-text font-sans transition-colors duration-300">
            
            <div className="flex-1 flex flex-col h-screen overflow-hidden">
                <Header
                    user={user}
                    theme={theme}
                    toggleTheme={() => setTheme(prev => prev === 'light' ? 'dark' : 'light')}
                    onOpenSettings={() => setIsSettingsOpen(true)}
                    onLogout={handleLogout}
                    activeView={activeView}
                    setActiveView={setActiveView}
                    nicheAlerts={nicheData.unseen}
                    guideAlerts={guides.unread}
                    taskAlerts={tasks.open}
                />
                
                <main className="flex-1 overflow-auto p-4 md:p-8">
                    {activeView === 'projects' && (
                        <ProjectList
                            projects={projects}
                            channels={channels}
                            projectsByChannel={projectsByChannel}
                            user={user}
                            channelMembers={channelMembers}
                            onSelectProject={(p) => { setEditingProject(p); setIsProjectModalOpen(true); }}
                            isLoading={isLoadingData}
                            onAddChannel={() => setIsSettingsOpen(true)}
                            getChannelPermissions={getPermissionsForChannel}
                            getProjectPermissions={getPermissionsForProject}
                            onOpenArchive={(ids) => setArchiveState({ open: true, ids })}
                            onOpenChannelHub={(channelId, tab) => setChannelHub({ channelId, tab })}
                            onShareChannel={(c) => setShareChannel(c)}
                            engineRequestCounts={Object.fromEntries(Object.entries(engineRequests).map(([k, v]) => [k, v.length]))}
                            onOpenEngineRequests={(id) => setEngineReqChannel(id)}
                            onAddVideo={(channelId) => {
                                if (!canCreateProject(getPermissionsForChannel(channelId))) {
                                    showToast('Bạn không có quyền thực hiện thao tác này trên kênh.', 'error');
                                    return;
                                }
                                const newProject: Project = {
                                    id: `local_${Date.now()}`,
                                    channelId,
                                    projectName: 'New Video',
                                    publishDateTime: new Date().toISOString(),
                                    status: ProjectStatus.Idea,
                                    videoTitle: '',
                                    thumbnailData: '',
                                    description: '',
                                    tags: [],
                                    pinnedComment: '',
                                    communityPost: '',
                                    facebookPost: '',
                                    youtubeLink: '',
                                    script: '',
                                    thumbnailPrompt: '',
                                    storage: 'local',
                                };
                                setEditingProject(newProject);
                                setIsProjectModalOpen(true);
                            }}
                            onManageDream100={(channelId) => {
                                const ch = channels.find(c => c.id === channelId);
                                if (ch) setDream100Channel(ch);
                            }}
                            missingIndexError={missingIndexError}
                            onDeleteMultiple={handleDeleteMultipleProjects}
                            onUpdateMultipleStatus={handleUpdateMultipleStatus}
                        />
                    )}
                    
                    {activeView === 'channels' && (
                        <ChannelDashboard
                            channels={channels}
                            user={user}
                            youtubeApiKey={apiKeys.youtube || ''}
                            apiKeys={apiKeys}
                            selectedProvider={selectedProvider}
                            selectedModel={selectedModel}
                            onOpenSettings={() => setIsSettingsOpen(true)}
                            showToast={showToast}
                        />
                    )}

                    {/* kept mounted so work in progress (pasted transcripts, running queue…) survives switching views */}
                    <div className={activeView === 'niche' ? '' : 'hidden'}>
                        <NicheHunter
                            user={user}
                            channels={channels}
                            data={nicheData}
                            apiKeys={apiKeys}
                            selectedProvider={selectedProvider}
                            selectedModel={selectedModel}
                            onOpenSettings={() => setIsSettingsOpen(true)}
                            showToast={showToast}
                            canManageChannel={(id) => getPermissionsForChannel(id).includes('manage_channel_settings')}
                            onAddToDream100={handleNicheAddToDream100}
                            onAddIdeas={handleNicheAddIdeas}
                            onAppendDna={handleNicheAppendDna}
                            onCreateChannelFromKit={handleCreateChannelFromKit}
                            onUpdateChannelFromKit={handleUpdateChannelFromKit}
                            onGoAutomation={(channelId) => { setAutomationChannel(channelId || null); setActiveView('automation'); }}
                            onOpenProject={(p) => { setEditingProject(p); setIsProjectModalOpen(true); }}
                            onIdeaDone={handleIdeaDone}
                            onSaveProjectDirect={handleSaveProjectDirect}
                        />
                    </div>

                    {activeView === 'automation' && (
                        <AutomationEngine
                            channels={channels}
                            onOpenProjectModal={(p) => {
                                if (p) {
                                    setEditingProject(p);
                                    setIsProjectModalOpen(true);
                                }
                            }}
                            showToast={showToast}
                            apiKeys={apiKeys}
                            selectedProvider={selectedProvider}
                            selectedModel={selectedModel}
                            onUpdateIdeas={handleUpdateIdeas}
                            onUpdateAutomationSteps={handleUpdateAutomationSteps}
                            globalAutomationSteps={globalAutomationSteps}
                            onWriteScript={handleWriteScriptFromIdea}
                            onSuggestMoreIdeas={handleSuggestMoreIdeas}
                            nicheData={nicheData}
                            projects={projects}
                            canManageChannel={(id) => getPermissionsForChannel(id).includes('manage_channel_settings')}
                            scriptRequest={scriptRequest}
                            onScriptRequestHandled={() => setScriptRequest(null)}
                            onIdeaDone={handleIdeaDone}
                            onSaveProjectDirect={handleSaveProjectDirect}
                            preselectChannelId={automationChannel}
                        />
                    )}
                    
                    {activeView === 'calendar' && (
                        <CalendarView
                            projects={projects}
                            onSelectProject={(p) => { setEditingProject(p); setIsProjectModalOpen(true); }}
                        />
                    )}
                    
                    {activeView === 'tasks' && user && (
                        <TasksView user={user} channels={channels} mine={tasks.mine} given={tasks.given} error={tasks.error} showToast={showToast} />
                    )}
                    {activeView === 'guides' && user && (
                        <GuidesView user={user} channels={channels} owned={guides.owned} shared={guides.shared}
                                    myProgress={guides.myProgress} error={guides.error} showToast={showToast} />
                    )}

                    {activeView === 'admin' && (
                        <AdminPanel showToast={showToast} user={user} />
                    )}
                </main>
            </div>
            
            {/* Modals */}
            {channelHub && channels.find(c => c.id === channelHub.channelId) && (() => {
                const ch = channels.find(c => c.id === channelHub.channelId)!;
                const own = nicheData.kits.find(k => k.createdChannelId === ch.id);
                const kit = (own && kitMatchesHub(own) ? own : null) || ch.profileKit || own || null;
                return (
                    <ChannelHubModal channel={ch} kit={kit} initialTab={channelHub.tab} canEdit={ch.ownerId === user?.uid}
                        onClose={() => setChannelHub(null)} onSaveLog={(log) => handleSaveChannelLog(ch.id, log)}
                        onOpenNiche={() => { setChannelHub(null); setActiveView('niche'); }} showToast={showToast}
                        onRewriteProfile={kit && ch.ownerId === user?.uid ? () => handleRewriteChannelProfile(ch, kit) : undefined} />
                );
            })()}
            {engineReqChannel && user && (
                <EngineRequestsModal channelName={channels.find(c => c.id === engineReqChannel)?.name || ''}
                    requests={engineRequests[engineReqChannel] || []} engines={nicheData.ownEngines}
                    onApprove={approveEngineRequest} onReject={(r, reason) => markRequest(user.uid, r, 'rejected', reason)}
                    onClose={() => setEngineReqChannel(null)} showToast={showToast} />
            )}
            {isSettingsOpen && <SettingsModal
                isOpen={isSettingsOpen}
                onClose={() => setIsSettingsOpen(false)}
                user={user}
                apiKeys={apiKeys}
                selectedProvider={selectedProvider}
                selectedModel={selectedModel}
                currentChannels={channels}
                onSave={handleSaveSettings}
                onKeysChange={(k) => { setApiKeys(k); persistKeys(k); }}
                onAddChannel={handleAddChannel}
                onUpdateChannel={handleUpdateChannel}
                onDeleteChannel={handleDeleteChannel}
                onShareChannel={(c) => setShareChannel(c)}
                showToast={showToast}
                onUpdateChannelRoles={handleUpdateChannelRoles}
            />}

            {isProjectModalOpen && (
                <ProjectModal
                    project={editingProject}
                    projects={projects}
                    channels={channels}
                    apiKeys={apiKeys}
                    selectedProvider={selectedProvider}
                    selectedModel={selectedModel}
                    isSaving={isSavingProject}
                    channelMembers={channelMembers}
                    currentUser={user}
                    onClose={() => { setIsProjectModalOpen(false); setEditingProject(null); }}
                    onSave={handleSaveProject}
                    onDelete={handleDeleteProject}
                    onCopy={handleCopyProject}
                    onRerun={handleRerunAutomation}
                    onMove={handleMoveProject}
                    showToast={showToast}
                    userPermissions={editingProject ? getPermissionsForProject(editingProject) : []}
                />
            )}
            
            {shareChannel && (
                <ShareChannelModal
                    isOpen={!!shareChannel}
                    onClose={() => setShareChannel(null)}
                    channel={shareChannel}
                    currentUser={user}
                    showToast={showToast}
                    onUpdateMembers={handleUpdateChannelMembers}
                />
            )}

            {dream100Channel && (
                <Dream100Modal
                    isOpen={!!dream100Channel}
                    onClose={() => setDream100Channel(null)}
                    channel={dream100Channel}
                    apiKeys={apiKeys}
                    onUpdate={handleUpdateDream100}
                />
            )}

            {archiveState.open && (
                <ArchiveModal
                    isOpen={archiveState.open}
                    onClose={() => setArchiveState({ open: false, ids: null })}
                    user={user}
                    channels={channels}
                    projects={projects}
                    preselectedIds={archiveState.ids}
                    getProjectPermissions={getPermissionsForProject}
                    getChannelPermissions={getPermissionsForChannel}
                    showToast={showToast}
                />
            )}

            {forceDeleteChannel && (
                <ForceDeleteChannelModal
                    channel={forceDeleteChannel}
                    projects={projects.filter(p => p.channelId === forceDeleteChannel.id)}
                    onClose={() => setForceDeleteChannel(null)}
                    onDeleted={({ projects: n }) => {
                        const name = forceDeleteChannel.name;
                        setForceDeleteChannel(null);
                        showToast(`Đã xóa kênh "${name}" và ${n} video/dự án.`, 'success');
                    }}
                />
            )}

            {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
        </div>
    );
};

export default App;
