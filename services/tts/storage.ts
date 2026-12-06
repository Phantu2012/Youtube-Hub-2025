import { db, firebase } from '../../firebase';

// Optional cloud copy of a narration in Firebase Storage, linked from the project.

export interface ProjectVoice {
    provider: string;
    voice: string;
    durationSec: number;
    createdAt: string;
    audioUrl?: string;
    srtUrl?: string;
    timingUrl?: string;
    sizeBytes?: number;
}

export const STORAGE_RULES = `rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    // Tài khoản đã duyệt và còn hạn (admin luôn được)
    function isActive() {
      let u = firestore.get(/databases/(default)/documents/users/$(request.auth.uid)).data;
      return request.auth != null && (u.get('isAdmin', false) == true ||
        (u.get('status', '') == 'active' && (u.get('expiresAt', null) == null || u.expiresAt > request.time)));
    }
    // Giọng đọc: chủ kênh và thành viên của kênh được đọc / ghi; chỉ nhận âm thanh, phụ đề, JSON
    match /voices/{ownerId}/{channelId}/{rest=**} {
      allow read: if isActive() && (
        request.auth.uid == ownerId ||
        request.auth.uid in firestore.get(/databases/(default)/documents/users/$(ownerId)/channels/$(channelId)).data.memberIds);
      allow write: if isActive() && (
        request.auth.uid == ownerId ||
        request.auth.uid in firestore.get(/databases/(default)/documents/users/$(ownerId)/channels/$(channelId)).data.memberIds
      ) && (request.resource == null || (request.resource.size < 200 * 1024 * 1024
            && request.resource.contentType.matches('audio/.*|application/x-subrip|application/json')));
    }
    // Xưởng Video: bản xem trước / thumbnail do worker tải lên (chỉ worker ghi), chủ tài khoản xem
    match /video_jobs/{ownerId}/{rest=**} {
      allow read: if isActive() && request.auth.uid == ownerId;
      allow write: if false;
    }
  }
}`;

const storage = () => {
    if (!firebase.storage) throw new Error('STORAGE_MISSING');
    return firebase.storage();
};

const put = async (path: string, data: Blob, type: string) => {
    const ref = storage().ref(path);
    await ref.put(data, { contentType: type, cacheControl: 'public,max-age=31536000' });
    return String(await ref.getDownloadURL());
};

export const uploadNarration = async (
    target: { ownerId: string; channelId: string; projectId: string },
    files: { mp3: Blob; srt: string; timing: string },
    base: string,
): Promise<Pick<ProjectVoice, 'audioUrl' | 'srtUrl' | 'timingUrl' | 'sizeBytes'>> => {
    const dir = `voices/${target.ownerId}/${target.channelId}/${target.projectId}`;
    try {
        const [audioUrl, srtUrl, timingUrl] = await Promise.all([
            put(`${dir}/${base}.mp3`, files.mp3, 'audio/mpeg'),
            put(`${dir}/${base}.srt`, new Blob([files.srt], { type: 'application/x-subrip' }), 'application/x-subrip'),
            put(`${dir}/${base}.json`, new Blob([files.timing], { type: 'application/json' }), 'application/json'),
        ]);
        return { audioUrl, srtUrl, timingUrl, sizeBytes: files.mp3.size };
    } catch (e: any) {
        const m = String(e?.code || e?.message || e);
        if (/STORAGE_MISSING|no default bucket|bucket-not-found|storage\/unknown/i.test(m)) throw new Error('Firebase Storage chưa được bật cho dự án. Vào Firebase Console → Storage → Bắt đầu, rồi dán quy tắc Storage (nút "Quy tắc Storage").');
        if (/unauthorized|permission/i.test(m)) throw new Error('Storage từ chối ghi: hãy dán quy tắc Storage (nút "Quy tắc Storage") vào Firebase Console → Storage → Rules rồi bấm Publish.');
        throw e;
    }
};

export const saveProjectVoice = async (ownerId: string, projectId: string, voice: ProjectVoice) => {
    const clean = Object.fromEntries(Object.entries(voice).filter(([, v]) => v !== undefined));
    await db.collection('users').doc(ownerId).collection('projects').doc(projectId).update({ voice: clean });
};

export const saveChannelVoiceProfile = async (ownerId: string, channelId: string, profile: any) => {
    const clean = Object.fromEntries(Object.entries(profile).filter(([, v]) => v !== undefined));
    await db.collection('users').doc(ownerId).collection('channels').doc(channelId).update({ voiceProfile: clean });
};
