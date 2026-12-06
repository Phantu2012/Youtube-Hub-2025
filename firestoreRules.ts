// Firestore security rules for YouTube Video Hub (role-based).
// Shown on the Admin / setup screens so they can be copied into Firebase Console → Firestore → Rules.
// Roles are mirrored on each channel as `rolePermissions: { roleId: [permission, ...] }` by the app.

export const FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // ===== Helpers =====
    function signedIn() { return request.auth != null; }

    function me() { return get(/databases/$(database)/documents/users/$(request.auth.uid)).data; }

    function isAdmin() {
      return signedIn() && me().get('isAdmin', false) == true;
    }

    // Approved account that has not expired (admins are always active)
    function isActive() {
      return signedIn() && (
        me().get('isAdmin', false) == true ||
        (me().get('status', '') == 'active'
          && (me().get('expiresAt', null) == null || (me().expiresAt is timestamp && me().expiresAt > request.time)))
      );
    }

    // ch = channel document data
    function isMemberOf(ch) {
      return signedIn() && (
        ('memberIds' in ch && ch.memberIds is list && request.auth.uid in ch.memberIds) ||
        ('members' in ch && ch.members is map && request.auth.uid in ch.members)
      );
    }

    // Permissions of the signed-in member in channel ch (empty list if none)
    function permsOf(ch) {
      return ('members' in ch && ch.members is map && request.auth.uid in ch.members
              && 'rolePermissions' in ch && ch.rolePermissions is map
              && ch.members[request.auth.uid] in ch.rolePermissions)
        ? ch.rolePermissions[ch.members[request.auth.uid]]
        : [];
    }

    function hasPerm(ch, p) { return isMemberOf(ch) && permsOf(ch).hasAny([p]); }
    function hasAnyPerm(ch, ps) { return isMemberOf(ch) && permsOf(ch).hasAny(ps); }

    // Any permission that allows changing a project
    function editPerms() {
      return ['edit_project_name', 'edit_video_title', 'edit_script', 'edit_description', 'edit_tags',
              'edit_publish_date', 'edit_status', 'edit_assigned_to', 'edit_youtube_link',
              'edit_pinned_comment', 'edit_community_post', 'edit_facebook_post', 'edit_tasks',
              'edit_thumbnail', 'edit_thumbnail_prompt', 'edit_voiceover_script', 'edit_visual_prompts',
              'edit_prompt_table', 'edit_timecode_map', 'edit_seo_metadata', 'edit_metadata',
              'action_generate_ai_content', 'action_generate_thumbnail_image', 'action_rerun_automation'];
    }

    // Channel fields a member with "manage_channel_settings" may update
    function memberEditableChannelFields() {
      return ['ideas', 'dream100Videos', 'automationSteps',
              'stats', 'ytProfile', 'statsUpdatedAt', 'statsHistory', 'recentVideos'];
    }

    // ===== Users =====
    // A user may create their own profile only as "pending", and may never change
    // their own status, expiry or admin flag. Other people's profiles: admins only.
    match /users/{userId} {
      allow get: if signedIn() && (request.auth.uid == userId || isAdmin());
      allow list: if isAdmin();
      allow create: if signedIn() && request.auth.uid == userId
        && request.resource.data.get('status', '') == 'pending'
        && request.resource.data.get('isAdmin', false) == false
        && request.resource.data.get('expiresAt', null) == null;
      allow update: if isAdmin()
        || (signedIn() && request.auth.uid == userId
            && !request.resource.data.diff(resource.data).affectedKeys().hasAny(['status', 'expiresAt', 'isAdmin']));
      allow delete: if isAdmin();
    }

    // Name / email / avatar only, so teammates can find and show each other.
    // Readable by active accounts; written by the person themselves (own email) or an admin.
    match /public_profiles/{userId} {
      allow read: if isActive();
      allow write: if isAdmin()
        || (signedIn() && request.auth.uid == userId
            && request.resource.data.keys().hasOnly(['name', 'email', 'emailLower', 'avatar', 'updatedAt'])
            && request.resource.data.get('emailLower', '') == request.auth.token.get('email', '').lower());
    }

    // Niche hunting: watchlist, formulas, search history, channel kits (private to each user)
    match /users/{userId}/niche_watchlist/{itemId} {
      allow read, write: if isActive() && request.auth.uid == userId;
    }
    match /users/{userId}/style_formulas/{itemId} {
      allow read, write: if isActive() && request.auth.uid == userId;
    }
    match /users/{userId}/niche_searches/{itemId} {
      allow read, write: if isActive() && request.auth.uid == userId;
    }
    match /users/{userId}/niche_search_results/{itemId} {
      allow read, write: if isActive() && request.auth.uid == userId;
    }
    match /users/{userId}/channel_kits/{itemId} {
      allow read, write: if isActive() && request.auth.uid == userId;
    }
    match /users/{userId}/script_engines/{itemId} {
      allow read, write: if isActive() && request.auth.uid == userId;
    }
    match /users/{userId}/channel_launches/{itemId} {
      allow read, write: if isActive() && request.auth.uid == userId;
    }

    // ===== SOP guides =====
    // Owner writes; people listed in sharedWith (and admins) can read.
    match /tasks/{taskId} {
      allow create: if isActive() && request.resource.data.creatorId == request.auth.uid
        && request.resource.data.assigneeIds is list
        && request.resource.data.assigneeIds.size() >= 1 && request.resource.data.assigneeIds.size() <= 20;
      allow read: if isActive() && (resource.data.creatorId == request.auth.uid
        || request.auth.uid in resource.data.assigneeIds || isAdmin());
      allow update: if isActive() && (
        (resource.data.creatorId == request.auth.uid && request.resource.data.creatorId == request.auth.uid)
        || (request.auth.uid in resource.data.assigneeIds
            && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['progress', 'updatedAt', 'log'])
            && request.resource.data.progress.diff(resource.data.progress).affectedKeys().hasOnly([request.auth.uid])
            && request.resource.data.progress[request.auth.uid].status in ['todo', 'doing', 'review'])
      );
      allow delete: if isActive() && resource.data.creatorId == request.auth.uid;
    }

    match /guides/{guideId} {
      allow create: if isActive() && request.resource.data.ownerId == request.auth.uid;
      allow read: if isActive() && (resource.data.ownerId == request.auth.uid
        || request.auth.uid in resource.data.sharedWith || isAdmin());
      allow update: if isActive() && resource.data.ownerId == request.auth.uid
        && request.resource.data.ownerId == request.auth.uid;
      allow delete: if isActive() && resource.data.ownerId == request.auth.uid;

      // Each reader's ticks and "I have read it" confirmation
      match /progress/{uid} {
        function guide() { return get(/databases/$(database)/documents/guides/$(guideId)).data; }
        allow read: if isActive() && (request.auth.uid == uid || guide().ownerId == request.auth.uid);
        allow write: if isActive() && request.auth.uid == uid
          && (request.auth.uid in guide().sharedWith || guide().ownerId == request.auth.uid);
        allow delete: if isActive() && guide().ownerId == request.auth.uid;
      }
    }

    // ===== System settings =====
    match /system_settings/{settingId} {
      allow read: if isActive();
      allow write: if isAdmin();
    }

    // ===== Channels =====
    match /users/{ownerId}/channels/{channelId} {
      allow create, delete: if isActive() && request.auth.uid == ownerId;
      allow list: if isActive() && request.auth.uid == ownerId;
      allow get: if isActive() && (request.auth.uid == ownerId || isMemberOf(resource.data));
      allow update: if isActive() && (request.auth.uid == ownerId
        || (hasPerm(resource.data, 'manage_channel_settings')
            && request.resource.data.diff(resource.data).affectedKeys().hasOnly(memberEditableChannelFields()))
        // Members allowed to manage members may share the channel (never handing out the owner role)
        || (hasPerm(resource.data, 'manage_channel_members')
            && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['members', 'memberIds'])
            && request.resource.data.members is map
            && !request.resource.data.members.values().hasAny(['owner'])
            && request.resource.data.memberIds is list
            && request.resource.data.memberIds.size() <= 50)
        // Admin may save the latest AI expert review on channels shared with them
        || (isAdmin() && isMemberOf(resource.data)
            && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['expertReview'])));

      // AI expert review history: everyone the channel is shared with can read it;
      // only the owner, or an admin the channel is shared with, can add a review.
      match /reviews/{reviewId} {
        function channelData() { return get(/databases/$(database)/documents/users/$(ownerId)/channels/$(channelId)).data; }
        allow read: if isActive() && (request.auth.uid == ownerId || isAdmin() || isMemberOf(channelData()));
        allow create: if isActive() && (request.auth.uid == ownerId || (isAdmin() && isMemberOf(channelData())));
        allow update, delete: if isActive() && request.auth.uid == ownerId;
      }

      // Copies of the owner's script engines for members with "use_script_engine" (written by the owner's app)
      match /shared_engines/{engineId} {
        function chData() { return get(/databases/$(database)/documents/users/$(ownerId)/channels/$(channelId)).data; }
        allow read: if isActive() && (request.auth.uid == ownerId || hasPerm(chData(), 'use_script_engine'));
        allow write: if isActive() && request.auth.uid == ownerId;
      }

      // Prompt changes proposed by members; only the owner approves or rejects them
      match /engine_requests/{requestId} {
        function chData() { return get(/databases/$(database)/documents/users/$(ownerId)/channels/$(channelId)).data; }
        allow create: if isActive() && hasPerm(chData(), 'use_script_engine')
          && request.resource.data.by == request.auth.uid
          && request.resource.data.status == 'pending';
        allow read: if isActive() && (request.auth.uid == ownerId || resource.data.by == request.auth.uid);
        allow update: if isActive() && request.auth.uid == ownerId;
        allow delete: if isActive() && (request.auth.uid == ownerId || resource.data.by == request.auth.uid);
      }
    }

    // Collection-group query used to find channels shared with me
    match /{path=**}/channels/{channelId} {
      allow list: if isActive() && request.auth.uid in resource.data.memberIds;
      allow get: if isActive() && isMemberOf(resource.data);
    }

    // ===== Xưởng Video =====
    // Job dựng video tự động: chủ tài khoản tạo / duyệt / từ chối / huỷ / dựng lại.
    // Worker (VPS) ghi tiến độ bằng Firebase Admin nên không đi qua các quy tắc này.
    match /users/{ownerId}/video_jobs/{jobId} {
      allow read, delete: if isActive() && request.auth.uid == ownerId;
      allow create: if isActive() && request.auth.uid == ownerId
        && request.resource.data.get('status', '') == 'queued';
      allow update: if isActive() && request.auth.uid == ownerId
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'publish', 'approvedBy', 'approvedAt',
             'rejectReason', 'restartFrom', 'cancelRequested', 'error', 'progress', 'message', 'updatedAt', 'log'])
        && (request.resource.data.status == resource.data.status
            || request.resource.data.status in ['queued', 'approved', 'rejected', 'canceled']);
    }
    // Trạng thái các máy worker (chỉ worker ghi)
    match /users/{ownerId}/video_workers/{workerId} {
      allow read: if isActive() && request.auth.uid == ownerId;
    }

    // ===== Projects =====
    match /users/{ownerId}/projects/{projectId} {
      function isOwner() { return request.auth.uid == ownerId; }
      function channelPath(cid) { return /databases/$(database)/documents/users/$(ownerId)/channels/$(cid); }
      function channelOf(cid) { return get(channelPath(cid)).data; }
      function channelExists(cid) { return cid is string && exists(channelPath(cid)); }

      allow read: if isActive() && (isOwner()
        || (resource != null && channelExists(resource.data.get('channelId', null))
            && isMemberOf(channelOf(resource.data.channelId))));

      allow create: if isActive() && (isOwner()
        || (channelExists(request.resource.data.get('channelId', null))
            && hasAnyPerm(channelOf(request.resource.data.channelId), ['edit_project_name', 'action_copy_project', 'action_move_project'])));

      allow update: if isActive() && (isOwner()
        || (resource != null && channelExists(resource.data.get('channelId', null))
            && request.resource.data.channelId == resource.data.channelId
            && hasAnyPerm(channelOf(resource.data.channelId), editPerms())));

      allow delete: if isActive() && (isOwner()
        || (resource != null && channelExists(resource.data.get('channelId', null))
            && hasAnyPerm(channelOf(resource.data.channelId), ['action_delete_project', 'action_move_project'])));

      // Large fields stored in a sub-collection
      match /data/{dataId} {
        function projectPath() { return /databases/$(database)/documents/users/$(ownerId)/projects/$(projectId); }
        function projectChannelId() {
          return exists(projectPath()) ? get(projectPath()).data.get('channelId', null) : null;
        }
        allow read: if isActive() && (isOwner()
          || (channelExists(projectChannelId()) && isMemberOf(channelOf(projectChannelId()))));
        allow write: if isActive() && (isOwner()
          || (channelExists(projectChannelId()) && hasAnyPerm(channelOf(projectChannelId()), editPerms())));
      }
    }
  }
}`;
