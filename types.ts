
export enum ProjectStatus {
    Idea = 'Idea',
    Production = 'Production',
    CreatingVoiceover = 'CreatingVoiceover',
    CreatingThumbnail = 'CreatingThumbnail',
    Optimization = 'Optimization',
    Completed = 'Completed',
    Scheduled = 'Scheduled',
    Published = 'Published',
}

export enum Dream100VideoStatus {
    Pending = 'Pending',
    Analyzed = 'Analyzed',
    Remade = 'Remade',
}

export enum IdeaStatus {
    NotStarted = 'Not Started',
    Done = 'Done',
    Redo = 'Redo',
}

export interface Idea {
    id: string;
    title: string;
    status: IdeaStatus;
    content?: string;
}

export interface Dream100Video {
    id: string; // YouTube video ID
    title: string;
    thumbnailUrl: string;
    channelTitle: string;
    tags: string[];
    description: string;
    viewCount: number;
    likeCount: number;
    commentCount: number;
    publishedAt: string; // ISO string
    youtubeLink: string;
    status: Dream100VideoStatus;
}

export interface ChannelStats {
    subscriberCount: number;
    viewCount: number;
    videoCount: number;
}

export interface ChannelLog {
    creationDate?: string;
    channelEmail?: string;
    recoveryEmail?: string; // Suggested
    phoneNumber?: string; // New: For 2FA/Sim management
    identityInfo?: string; // New: Name/DOB used for account
    postingSchedule?: string;
    firstVideoDate?: string;
    monetizationDate?: string;
    adsenseEmail?: string; // Suggested
    manager?: string;
    editor?: string;
    contentCreator?: string;
    country?: string;
    aiVoice?: string;
    imageSource?: string;
    videoSource?: string;
    proxyInfo?: string; // Suggested
    notes?: string;
    checklist?: Record<string, string>; // channel journey checklist: itemId -> date done
}

export type Permission =
  // Project Fields
  | 'view_project_name' | 'edit_project_name'
  | 'view_video_title' | 'edit_video_title'
  | 'view_script' | 'edit_script'
  | 'view_description' | 'edit_description'
  | 'view_tags' | 'edit_tags'
  | 'view_publish_date' | 'edit_publish_date'
  | 'view_status' | 'edit_status'
  | 'view_assigned_to' | 'edit_assigned_to'
  | 'view_youtube_link' | 'edit_youtube_link'
  | 'view_pinned_comment' | 'edit_pinned_comment'
  | 'view_community_post' | 'edit_community_post'
  | 'view_facebook_post' | 'edit_facebook_post'
  | 'view_tasks' | 'edit_tasks'
  // Thumbnail Tab
  | 'view_thumbnail' | 'edit_thumbnail'
  | 'view_thumbnail_prompt' | 'edit_thumbnail_prompt'
  // AI Assets Tab
  | 'view_voiceover_script' | 'edit_voiceover_script'
  | 'view_visual_prompts' | 'edit_visual_prompts'
  | 'view_prompt_table' | 'edit_prompt_table'
  | 'view_timecode_map' | 'edit_timecode_map'
  | 'view_seo_metadata' | 'edit_seo_metadata'
  | 'view_metadata' | 'edit_metadata'
  // AI Actions
  | 'action_generate_ai_content' // for title, desc, tags
  | 'action_generate_thumbnail_image'
  // Project Actions
  | 'action_delete_project'
  | 'action_copy_project'
  | 'action_rerun_automation'
  | 'action_move_project'
  // Channel Management (for settings)
  | 'manage_channel_settings' // Edit name, DNA, URL
  | 'manage_channel_members' // Invite, remove, change roles
  | 'manage_channel_roles'   // Create, edit, delete roles
  | 'delete_channel'
  | 'use_script_engine'; // use the owner's script engines (auto-run etc.); prompt edits need the owner's approval

export interface Role {
    id: string; // e.g., 'owner', 'editor', 'voice_actor', or a UUID
    name: string; // e.g., "Owner", "Editor", "Voice Actor"
    permissions: Permission[];
    isDefault?: boolean; // To prevent deletion of 'owner'
}

// --- Channel Dashboard (live YouTube data) ---
export interface YtChannelProfile {
    youtubeChannelId: string;
    title: string;
    handle?: string;
    avatarUrl?: string;
    bannerUrl?: string;
    country?: string;
    publishedAt?: string;
    uploadsPlaylistId?: string;
    hiddenSubscriberCount?: boolean;
    sourceUrl?: string; // channelUrl this profile was resolved from
}

export interface ChannelVideo {
    id: string;
    title: string;
    thumbnailUrl: string;
    publishedAt: string; // ISO
    durationSec: number;
    views: number;
    likes: number;
    comments: number;
}

export interface ChannelStatsSnapshot {
    date: string; // YYYY-MM-DD (local)
    subscriberCount: number;
    viewCount: number;
    videoCount: number;
}

export interface ExpertReviewReport {
    summary: string;
    scores: { titles: number; thumbnails: number; topics: number; consistency: number };
    strengths: string[];
    improvements: { issue: string; evidence: string; fix: string }[];
    titles: { verdict: string; patternsThatWork: string[]; rewrites: { old: string; new: string; why: string }[] };
    thumbnails: { verdict: string; do: string[]; dont: string[] };
    topics: { doubleDown: string[]; stop: string[]; newIdeas: string[] };
    actionPlan: string[];
}

export interface ChannelExpertReview {
    createdAt: string; // ISO
    provider: string;
    model: string;
    sawThumbnails: number; // how many thumbnails the AI actually looked at
    language: string;
    report: ExpertReviewReport;
    id?: string; // id of the history document (users/{owner}/channels/{channel}/reviews/{id})
    createdBy?: { uid: string; name: string; asAdmin?: boolean }; // who ran it (owner or admin)
}

export interface Channel {
    id: string;
    expertReview?: ChannelExpertReview;
    name: string;
    ownerId: string;
    members: Record<string, string>; // maps userId to roleId
    memberIds?: string[];
    dna: string;
    channelUrl?: string;
    stats?: ChannelStats;
    ytProfile?: YtChannelProfile;
    statsUpdatedAt?: string; // ISO time of last successful refresh
    statsHistory?: ChannelStatsSnapshot[]; // one entry per day
    recentVideos?: ChannelVideo[]; // latest uploads (max 50)
    dream100Videos?: Dream100Video[];
    ideas?: Idea[];
    automationSteps?: AutomationStep[];
    roles?: Role[];
    rolePermissions?: Record<string, string[]>; // roleId -> permissions (mirror of roles, read by Firestore rules)
    log?: ChannelLog;
    voiceProfile?: import('./services/tts/voices').VoiceProfile;
    profileKit?: import('./services/channelKitService').ChannelKit;   // copy of the owner's channel profile so shared members can see it   // fixed narration voice of the channel
}

export interface Project {
    id: string;
    channelId: string; // Link to the parent channel
    projectName: string;
    publishDateTime: string; // Changed from publishDate to include time
    plannedPublishDateTime?: string;
    status: ProjectStatus;
    assignedTo?: string; // UID of the assigned user
    videoTitle: string;
    thumbnailData: string;
    description: string;
    tags: string[];
    pinnedComment: string;
    communityPost: string;
    facebookPost: string;
    youtubeLink: string;
    script: string;
    thumbnailPrompt: string;
    stats?: YouTubeStats;
    voiceoverScript?: string;
    promptTable?: string;
    timecodeMap?: string;
    metadata?: string;
    seoMetadata?: string;
    visualPrompts?: string;
    storage?: 'local' | 'cloud';
    scriptEngineId?: string; // written by a channel's Bộ máy kịch bản
    voice?: import('./services/tts/storage').ProjectVoice;   // generated narration (MP3 + SRT + timing)
    tasks?: Record<string, boolean>;
    updatedAt?: any;
}

export interface YouTubeStats {
    views: number;
    likes: number;
    comments: number;
}

export interface YouTubeVideoDetails {
    title: string;
    description: string;
    tags: string[];
    thumbnailUrl: string;
    channelTitle: string;
    publishedAt: string;
}

export interface ViewHistoryData {
    daysAgo: number;
    views: number;
}

export interface ToastMessage {
    id: number;
    message: string;
    type: 'success' | 'error' | 'info';
}

export interface User {
    uid: string;
    name: string;
    email: string;
    avatar: string;
    status: 'pending' | 'active' | 'expired';
    expiresAt: string | null; // ISO date string
    isAdmin?: boolean;
}

/**
 * An array of Channel objects, each defining the identity of a different YouTube channel.
 */
export type ChannelDna = Channel[];

export enum AutomationStepStatus {
    Pending = 'Pending',
    Running = 'Running',
    Completed = 'Completed',
    Error = 'Error',
    Skipped = 'Skipped',
}

export interface AutomationStepSetting {
    key: string;
    label: string; // translation key
    type: 'number' | 'text';
    defaultValue: string | number;
}

export interface AutomationStep {
    id: number;
    name: string;
    description: string;
    promptTemplate: string;
    settings?: AutomationStepSetting[];
    enabled?: boolean;
    sourceStepIds?: number[]; // Override source steps for input
    modelOverride?: AIModel; // Override model for this step
}

export type AIProvider = 'gemini' | 'openai' | 'claude';

export type AIModel = string; // see services/modelCatalog.ts for the current list

export interface ApiKeys {
    gemini: string;
    openai: string;
    claude: string;
    youtube: string;
    elevenlabs?: string;   // one or more keys, one per line
    googleTts?: string;    // Google Cloud Text-to-Speech key(s)
}

// ===== SOP / Guides =====
export interface GuideShareInfo { name: string; email: string }

export interface Guide {
    id: string;
    ownerId: string;
    ownerName: string;
    title: string;
    content: string; // markdown (GFM: headings, tables, lists, [ ] checkboxes)
    sharedWith: string[]; // user ids allowed to read
    sharedInfo?: Record<string, GuideShareInfo>;
    createdAt: string; // ISO
    updatedAt: string; // ISO
}

export interface GuideProgress {
    uid: string;
    name: string;
    checks: Record<string, boolean>; // checkbox index -> ticked
    readAt?: string; // ISO — last time the person confirmed "I've read it"
    updatedAt: string;
}
