// Firestore security rules for YouTube Video Hub (role-based).
// Shown on the Admin / setup screens so they can be copied into Firebase Console → Firestore → Rules.
// Roles are mirrored on each channel as `rolePermissions: { roleId: [permission, ...] }` by the app.

export const FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // ===== Helpers =====
    function signedIn() { return request.auth != null; }

    function isAdmin() {
      return signedIn() && get(/databases/$(database)/documents/users/$(request.auth.uid)).data.isAdmin == true;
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
    match /users/{userId} {
      allow write: if request.auth.uid == userId;
      allow get: if signedIn();
      allow list, update: if isAdmin();
    }

    // Niche hunting: watchlist, formulas, search history, channel kits (private to each user)
    match /users/{userId}/niche_watchlist/{itemId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    match /users/{userId}/style_formulas/{itemId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    match /users/{userId}/niche_searches/{itemId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    match /users/{userId}/niche_search_results/{itemId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    match /users/{userId}/channel_kits/{itemId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    match /users/{userId}/script_engines/{itemId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    match /users/{userId}/channel_launches/{itemId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }

    // ===== SOP guides =====
    // Owner writes; people listed in sharedWith (and admins) can read.
    match /guides/{guideId} {
      allow create: if signedIn() && request.resource.data.ownerId == request.auth.uid;
      allow read: if signedIn() && (resource.data.ownerId == request.auth.uid
        || request.auth.uid in resource.data.sharedWith || isAdmin());
      allow update: if signedIn() && resource.data.ownerId == request.auth.uid
        && request.resource.data.ownerId == request.auth.uid;
      allow delete: if signedIn() && resource.data.ownerId == request.auth.uid;

      // Each reader's ticks and "I have read it" confirmation
      match /progress/{uid} {
        function guide() { return get(/databases/$(database)/documents/guides/$(guideId)).data; }
        allow read: if signedIn() && (request.auth.uid == uid || guide().ownerId == request.auth.uid);
        allow write: if signedIn() && request.auth.uid == uid
          && (request.auth.uid in guide().sharedWith || guide().ownerId == request.auth.uid);
        allow delete: if signedIn() && guide().ownerId == request.auth.uid;
      }
    }

    // ===== System settings =====
    match /system_settings/{settingId} {
      allow read: if signedIn();
      allow write: if isAdmin();
    }

    // ===== Channels =====
    match /users/{ownerId}/channels/{channelId} {
      allow create, delete: if request.auth.uid == ownerId;
      allow list: if request.auth.uid == ownerId;
      allow get: if request.auth.uid == ownerId || isMemberOf(resource.data);
      allow update: if request.auth.uid == ownerId
        || (hasPerm(resource.data, 'manage_channel_settings')
            && request.resource.data.diff(resource.data).affectedKeys().hasOnly(memberEditableChannelFields()))
        // Admin may save the latest AI expert review on channels shared with them
        || (isAdmin() && isMemberOf(resource.data)
            && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['expertReview']));

      // AI expert review history: everyone the channel is shared with can read it;
      // only the owner, or an admin the channel is shared with, can add a review.
      match /reviews/{reviewId} {
        function channelData() { return get(/databases/$(database)/documents/users/$(ownerId)/channels/$(channelId)).data; }
        allow read: if request.auth.uid == ownerId || isAdmin() || isMemberOf(channelData());
        allow create: if request.auth.uid == ownerId || (isAdmin() && isMemberOf(channelData()));
        allow update, delete: if request.auth.uid == ownerId;
      }
    }

    // Collection-group query used to find channels shared with me
    match /{path=**}/channels/{channelId} {
      allow list: if signedIn() && request.auth.uid in resource.data.memberIds;
      allow get: if isMemberOf(resource.data);
    }

    // ===== Projects =====
    match /users/{ownerId}/projects/{projectId} {
      function isOwner() { return request.auth.uid == ownerId; }
      function channelPath(cid) { return /databases/$(database)/documents/users/$(ownerId)/channels/$(cid); }
      function channelOf(cid) { return get(channelPath(cid)).data; }
      function channelExists(cid) { return cid is string && exists(channelPath(cid)); }

      allow read: if isOwner()
        || (resource != null && channelExists(resource.data.get('channelId', null))
            && isMemberOf(channelOf(resource.data.channelId)));

      allow create: if isOwner()
        || (channelExists(request.resource.data.get('channelId', null))
            && hasAnyPerm(channelOf(request.resource.data.channelId), ['edit_project_name', 'action_copy_project', 'action_move_project']));

      allow update: if isOwner()
        || (resource != null && channelExists(resource.data.get('channelId', null))
            && request.resource.data.channelId == resource.data.channelId
            && hasAnyPerm(channelOf(resource.data.channelId), editPerms()));

      allow delete: if isOwner()
        || (resource != null && channelExists(resource.data.get('channelId', null))
            && hasAnyPerm(channelOf(resource.data.channelId), ['action_delete_project', 'action_move_project']));

      // Large fields stored in a sub-collection
      match /data/{dataId} {
        function projectPath() { return /databases/$(database)/documents/users/$(ownerId)/projects/$(projectId); }
        function projectChannelId() {
          return exists(projectPath()) ? get(projectPath()).data.get('channelId', null) : null;
        }
        allow read: if isOwner()
          || (channelExists(projectChannelId()) && isMemberOf(channelOf(projectChannelId())));
        allow write: if isOwner()
          || (channelExists(projectChannelId()) && hasAnyPerm(channelOf(projectChannelId()), editPerms()));
      }
    }
  }
}`;
