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
    // Giọng đọc: chủ kênh và thành viên của kênh được đọc / ghi
    match /voices/{ownerId}/{channelId}/{rest=**} {
      allow read, write: if request.auth != null && (
        request.auth.uid == ownerId ||
        request.auth.uid in firestore.get(/databases/(default)/documents/users/$(ownerId)/channels/$(channelId)).data.memberIds
      ) && (request.resource == null || request.resource.size < 200 * 1024 * 1024);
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
