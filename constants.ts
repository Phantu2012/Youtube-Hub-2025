import { ProjectStatus, AutomationStep, Dream100VideoStatus, IdeaStatus, Permission, Role } from './types';

// The 't' function will be provided by the useTranslation hook in the component
export const getStatusOptions = (t: (key: string) => string) => [
    { value: ProjectStatus.Idea, label: t('status.idea') },
    { value: ProjectStatus.Production, label: t('status.production') },
    { value: ProjectStatus.CreatingVoiceover, label: t('status.creatingVoiceover') },
    { value: ProjectStatus.CreatingThumbnail, label: t('status.creatingThumbnail') },
    { value: ProjectStatus.Optimization, label: t('status.optimization') },
    { value: ProjectStatus.Completed, label: t('status.completed') },
    { value: ProjectStatus.Scheduled, label: t('status.scheduled') },
    { value: ProjectStatus.Published, label: t('status.published') },
];

export const STATUS_COLORS: { [key in ProjectStatus]: string } = {
    [ProjectStatus.Idea]: 'bg-blue-500',
    [ProjectStatus.Production]: 'bg-purple-500',
    [ProjectStatus.CreatingVoiceover]: 'bg-teal-500',
    [ProjectStatus.CreatingThumbnail]: 'bg-orange-500',
    [ProjectStatus.Optimization]: 'bg-yellow-500',
    [ProjectStatus.Completed]: 'bg-green-500',
    [ProjectStatus.Scheduled]: 'bg-slate-500',
    [ProjectStatus.Published]: 'bg-red-500',
};

export const getDream100StatusOptions = (t: (key: string) => string) => [
    { value: Dream100VideoStatus.Pending, label: t('dream100.status.pending') },
    { value: Dream100VideoStatus.Analyzed, label: t('dream100.status.analyzed') },
    { value: Dream100VideoStatus.Remade, label: t('dream100.status.remade') },
];

export const DREAM100_STATUS_COLORS: { [key in Dream100VideoStatus]: string } = {
    [Dream100VideoStatus.Pending]: 'bg-gray-500',
    [Dream100VideoStatus.Analyzed]: 'bg-blue-500',
    [Dream100VideoStatus.Remade]: 'bg-green-500',
};

export const getIdeaStatusOptions = (t: (key: string) => string) => [
    { value: IdeaStatus.NotStarted, label: t('ideaBankModal.status.notStarted') },
    { value: IdeaStatus.Done, label: t('ideaBankModal.status.done') },
    { value: IdeaStatus.Redo, label: t('ideaBankModal.status.redo') },
];

export const IDEA_STATUS_COLORS: { [key in IdeaStatus]: string } = {
    [IdeaStatus.NotStarted]: 'bg-gray-500',
    [IdeaStatus.Done]: 'bg-green-500',
    [IdeaStatus.Redo]: 'bg-yellow-500',
};

export const PROJECT_TASKS = [
    { id: 'check_voice', labelKey: 'projectTasks.checkVoice' },
    { id: 'create_voice', labelKey: 'projectTasks.createVoice' },
    { id: 'create_image', labelKey: 'projectTasks.createImage' },
    { id: 'create_thumbnail', labelKey: 'projectTasks.createThumbnail' },
];

export const ALL_PERMISSIONS: { id: Permission; labelKey: string; group: string; }[] = [
    // Group: Project Details
    { id: 'view_project_name', labelKey: 'permissions.view_project_name', group: 'project' },
    { id: 'edit_project_name', labelKey: 'permissions.edit_project_name', group: 'project' },
    { id: 'view_video_title', labelKey: 'permissions.view_video_title', group: 'project' },
    { id: 'edit_video_title', labelKey: 'permissions.edit_video_title', group: 'project' },
    { id: 'view_script', labelKey: 'permissions.view_script', group: 'project' },
    { id: 'edit_script', labelKey: 'permissions.edit_script', group: 'project' },
    { id: 'view_description', labelKey: 'permissions.view_description', group: 'project' },
    { id: 'edit_description', labelKey: 'permissions.edit_description', group: 'project' },
    { id: 'view_tags', labelKey: 'permissions.view_tags', group: 'project' },
    { id: 'edit_tags', labelKey: 'permissions.edit_tags', group: 'project' },
    { id: 'view_publish_date', labelKey: 'permissions.view_publish_date', group: 'project' },
    { id: 'edit_publish_date', labelKey: 'permissions.edit_publish_date', group: 'project' },
    { id: 'view_status', labelKey: 'permissions.view_status', group: 'project' },
    { id: 'edit_status', labelKey: 'permissions.edit_status', group: 'project' },
    { id: 'view_assigned_to', labelKey: 'permissions.view_assigned_to', group: 'project' },
    { id: 'edit_assigned_to', labelKey: 'permissions.edit_assigned_to', group: 'project' },
    { id: 'view_youtube_link', labelKey: 'permissions.view_youtube_link', group: 'project' },
    { id: 'edit_youtube_link', labelKey: 'permissions.edit_youtube_link', group: 'project' },
    { id: 'view_pinned_comment', labelKey: 'permissions.view_pinned_comment', group: 'project' },
    { id: 'edit_pinned_comment', labelKey: 'permissions.edit_pinned_comment', group: 'project' },
    { id: 'view_community_post', labelKey: 'permissions.view_community_post', group: 'project' },
    { id: 'edit_community_post', labelKey: 'permissions.edit_community_post', group: 'project' },
    { id: 'view_facebook_post', labelKey: 'permissions.view_facebook_post', group: 'project' },
    { id: 'edit_facebook_post', labelKey: 'permissions.edit_facebook_post', group: 'project' },
    { id: 'view_tasks', labelKey: 'permissions.view_tasks', group: 'project' },
    { id: 'edit_tasks', labelKey: 'permissions.edit_tasks', group: 'project' },
    // Group: Thumbnail
    { id: 'view_thumbnail', labelKey: 'permissions.view_thumbnail', group: 'thumbnail' },
    { id: 'edit_thumbnail', labelKey: 'permissions.edit_thumbnail', group: 'thumbnail' },
    { id: 'view_thumbnail_prompt', labelKey: 'permissions.view_thumbnail_prompt', group: 'thumbnail' },
    { id: 'edit_thumbnail_prompt', labelKey: 'permissions.edit_thumbnail_prompt', group: 'thumbnail' },
    // Group: AI Assets
    { id: 'view_voiceover_script', labelKey: 'permissions.view_voiceover_script', group: 'ai_assets' },
    { id: 'edit_voiceover_script', labelKey: 'permissions.edit_voiceover_script', group: 'ai_assets' },
    { id: 'view_visual_prompts', labelKey: 'permissions.view_visual_prompts', group: 'ai_assets' },
    { id: 'edit_visual_prompts', labelKey: 'permissions.edit_visual_prompts', group: 'ai_assets' },
    { id: 'view_prompt_table', labelKey: 'permissions.view_prompt_table', group: 'ai_assets' },
    { id: 'edit_prompt_table', labelKey: 'permissions.edit_prompt_table', group: 'ai_assets' },
    { id: 'view_timecode_map', labelKey: 'permissions.view_timecode_map', group: 'ai_assets' },
    { id: 'edit_timecode_map', labelKey: 'permissions.edit_timecode_map', group: 'ai_assets' },
    { id: 'view_seo_metadata', labelKey: 'permissions.view_seo_metadata', group: 'ai_assets' },
    { id: 'edit_seo_metadata', labelKey: 'permissions.edit_seo_metadata', group: 'ai_assets' },
    { id: 'view_metadata', labelKey: 'permissions.view_metadata', group: 'ai_assets' },
    { id: 'edit_metadata', labelKey: 'permissions.edit_metadata', group: 'ai_assets' },
    // Group: Actions
    { id: 'action_generate_ai_content', labelKey: 'permissions.action_generate_ai_content', group: 'actions' },
    { id: 'action_generate_thumbnail_image', labelKey: 'permissions.action_generate_thumbnail_image', group: 'actions' },
    { id: 'action_delete_project', labelKey: 'permissions.action_delete_project', group: 'actions' },
    { id: 'action_copy_project', labelKey: 'permissions.action_copy_project', group: 'actions' },
    { id: 'action_rerun_automation', labelKey: 'permissions.action_rerun_automation', group: 'actions' },
    { id: 'action_move_project', labelKey: 'permissions.action_move_project', group: 'actions' },
    // Group: Channel Management
    { id: 'manage_channel_settings', labelKey: 'permissions.manage_channel_settings', group: 'channel' },
    { id: 'manage_channel_members', labelKey: 'permissions.manage_channel_members', group: 'channel' },
    { id: 'manage_channel_roles', labelKey: 'permissions.manage_channel_roles', group: 'channel' },
    { id: 'delete_channel', labelKey: 'permissions.delete_channel', group: 'channel' },
    { id: 'use_script_engine', labelKey: 'permissions.use_script_engine', group: 'channel' },
];

export const ALL_PERMISSION_IDS = ALL_PERMISSIONS.map(p => p.id as Permission);

export const getDefaultRoles = (t: (key: string) => string): Role[] => {
    const allPermissions = ALL_PERMISSION_IDS;
    
    const editorPermissions = allPermissions.filter(p => ![
        'delete_channel',
        'manage_channel_roles',
        'manage_channel_members',
        'use_script_engine'
    ].includes(p));

    return [
        {
            id: 'owner',
            name: t('roles.owner'),
            permissions: allPermissions,
            isDefault: true,
        },
        {
            id: 'editor',
            name: t('roles.editor'),
            permissions: editorPermissions,
            isDefault: true,
        },
        {
            // Everything the owner can do except deleting the channel and editing roles.
            // Script-engine prompt changes are sent to the owner for approval.
            id: 'full',
            name: t('roles.full'),
            permissions: allPermissions.filter(p => !['delete_channel', 'manage_channel_roles'].includes(p)),
            isDefault: true,
        },
        {
            id: 'viewer',
            name: t('roles.viewer'),
            permissions: allPermissions.filter(p => p.startsWith('view_')),
            isDefault: true,
        }
    ];
};


// Automation steps now use translation keys for name and description
export const DEFAULT_AUTOMATION_STEPS: AutomationStep[] = [
    {
        id: 1,
        name: 'automation.step1.name',
        description: 'automation.step1.description',
        promptTemplate: `ROLE & GOAL
- Role: "The Deep Research Architect"
- Goal: Based on the provided video title, create a highly detailed, optimal prompt that will be used to instruct an AI historian to conduct deep research. This research prompt must ask for historical facts, context, key figures, timelines, and verified sources.

MANDATORY INPUTS
- Target Video Title (Sử dụng tiêu đề này để sinh prompt nghiên cứu): {{TARGET_VIDEO_TITLE}}
- Channel DNA (for context/angle): {{CHANNEL_DNA}}

RULES
- The output should ONLY be the prompt itself, ready to be sent to another AI.
- Ensure the prompt demands accuracy, objectivity, and comprehensive coverage of the topic.
- Do not include any conversational filler.`
    },
    {
        id: 2,
        name: 'automation.step2.name',
        description: 'automation.step2.description',
        promptTemplate: `Thực hiện một báo cáo nghiên cứu chuyên sâu về chủ đề được cung cấp bên dưới. 
Hãy sử dụng công cụ tìm kiếm để thu thập thông tin thực tế, bằng chứng xác đáng, số liệu và bối cảnh lịch sử nhằm đảm bảo tính chính xác 100%. 
Tuyệt đối KHÔNG nghiên cứu về AI hay bản thân bạn. Chỉ tập trung vào chủ đề được yêu cầu dưới đây:

=== NỘI DUNG CHỦ ĐỀ CẦN NGHIÊN CỨU ===
{{STEP_1_OUTPUT}}`
    },
    {
        id: 3,
        name: 'automation.step3.name',
        description: 'automation.step3.description',
        promptTemplate: `ROLE & GOAL
- Role: "The Master Storyteller & Scriptwriter"
- Goal: Viết một kịch bản video YouTube hoàn chỉnh và hấp dẫn.

MANDATORY INPUTS
- Tiêu đề Video Mục Tiêu (Bắt buộc dùng làm chủ đề chính): {{TARGET_VIDEO_TITLE}}
- Tài liệu nghiên cứu (Lấy dữ liệu chính xác từ Bước 2): 
{{STEP_2_OUTPUT}}
- Target Word Count: Khoảng {{TARGET_VIDEO_WORD_COUNT}} từ.

RULES
- Kết hợp khéo léo Tiêu đề và Tài liệu nghiên cứu để tạo thành một mạch truyện lôi cuốn.
- Viết theo văn phong tự nhiên, giữ chân người xem tốt (retention).
- Không thêm các thông tin sai lệch ngoài tài liệu nghiên cứu.`
    },
    {
        id: 4,
        name: 'automation.step4.name',
        description: 'automation.step4.description',
        promptTemplate: `ROLE & GOAL
- Role: "The Historical Content Auditor"
- Goal: Review the provided script against 3 critical safety criteria for historical content: 1) Historical Accuracy, 2) Objectivity/Bias, 3) Cultural Sensitivity.

MANDATORY INPUTS
- Video Script (from Step 3):
{{STEP_3_OUTPUT}}

RULES
- Point out any factual errors, biased language, or culturally insensitive framing.
- If the script passes all checks, respond with "PASS". If there are issues, list them clearly with suggestions for correction.`
    },
    {
        id: 5,
        name: 'automation.step5.name',
        description: 'automation.step5.description',
        promptTemplate: `ROLE & GOAL
- Role: "The Final Polish Editor"
- Goal: Rewrite and finalize the video script based on the safety audit feedback.

MANDATORY INPUTS
- Original Script (from Step 3):
{{STEP_3_OUTPUT}}
- Audit Feedback (from Step 4):
{{STEP_4_OUTPUT}}
- Channel DNA: {{CHANNEL_DNA}}
- Target Word Count: Approximately {{TARGET_VIDEO_WORD_COUNT}} words.

RULES
- If the audit feedback is "PASS", simply output the original script, perhaps with minor flow improvements.
- If the audit feedback contains corrections, rewrite the relevant sections to fix the issues while maintaining the Channel DNA.
- Output ONLY the final spoken script, clean and ready for voiceover.`
    },
    {
        id: 6,
        name: 'automation.step6.name',
        description: 'automation.step6.description',
        promptTemplate: `ROLE & GOAL
You are a "Creative Content Packager". Your goal is to create a viral-ready title and thumbnail concept based on the final script.

MANDATORY INPUTS
- Final Script:
{{STEP_5_OUTPUT}}
- Channel DNA: {{CHANNEL_DNA}}

TASKS
1. Generate 5 Viral Titles: Catchy, SEO-optimized YouTube titles.
2. Generate 3 Thumbnail Prompts: Distinct, compelling prompts for an AI image generator (in English).
3. Select the ONE best title and ONE best thumbnail concept.

OUTPUT FORMAT (Strict)
[TITLES]
1. Title Option 1
2. Title Option 2
3. Title Option 3
4. Title Option 4
5. Title Option 5

[THUMBNAIL_PROMPTS]
1. Prompt Option A
2. Prompt Option B
3. Prompt Option C

[BEST_CHOICE]
TITLE: <The single best title>
THUMBNAIL_PROMPT: <The single best thumbnail prompt>
THUMBNAIL_OVERLAY_L1: <Text for line 1>
THUMBNAIL_OVERLAY_L2: <Text for line 2>
CONFIDENCE_SCORE: 95/100
REASONING: <Brief explanation>`
    },
    {
        id: 7,
        name: 'automation.step7.name',
        description: 'automation.step7.description',
        promptTemplate: `ROLE & GOAL
- Role: "The Viral Distribution Finisher"
- Create a concise, high-CTR publishing package: YouTube Description, Pinned Comment, Community Tab Post, Facebook Post, and Tags.

MANDATORY INPUTS
- Final Script:
{{STEP_5_OUTPUT}}
- Best Title & Thumbnail concepts:
{{STEP_6_OUTPUT}}
- Channel DNA: {{CHANNEL_DNA}}

RULES
- Description <= 4 lines, with 2-3 hashtags.
- Pinned comment <= 2 lines, ask an engaging question.
- Community Post: 2-3 lines, engaging.
- Facebook Post: Slightly longer, include link placeholder.
- Tags: 10-15 relevant tags, comma-separated.

OUTPUT FORMAT (Strict)
[YT_DESCRIPTION]
<description>

[PINNED_COMMENT]
<comment>

[COMMUNITY_POST]
<post>

[FACEBOOK_POST]
<post>

[VIDEO_TAGS]
<tags>`
    },
    {
        id: 8,
        name: 'automation.step8.name',
        description: 'automation.step8.description',
        promptTemplate: `ROLE & GOAL
- Role: "The Visual Historian"
- Goal: Based on the final script, generate a list of historical scenes/entities and create a table with search terms for finding real historical illustration images on Google.

MANDATORY INPUTS
- Final Script:
{{STEP_5_OUTPUT}}

RULES
- Extract key scenes, figures, or events mentioned in the script.
- For each item, provide a clear search term in English and Vietnamese that would yield good results on Google Images.
- Format as a Markdown table.

OUTPUT FORMAT (Strict)
[IMAGE_SEARCH_TABLE]
| No. | Scene/Entity | Search Term (English) | Search Term (Vietnamese) |
|-----|---|---|---|
| 1   | ... | ... | ... |`
    }
];