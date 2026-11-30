import { db } from '../firebase';
import { Channel, ChannelExpertReview, User } from '../types';
import { stripUndefined } from './channelAnalyticsService';

// Expert reviews are shared with everyone the channel is shared with.
// - Latest review: `expertReview` on the channel document (dashboard summary).
// - Full history: users/{ownerId}/channels/{channelId}/reviews/{reviewId}.
// Only the channel owner, or an admin the channel is shared with, may run/save a review.

const reviewsRef = (channel: Channel) =>
    db.collection('users').doc(channel.ownerId).collection('channels').doc(channel.id).collection('reviews');

export const canRunExpertReview = (channel: Channel, user: User): boolean =>
    channel.ownerId === user.uid || !!user.isAdmin;

export const saveExpertReview = async (channel: Channel, user: User, review: ChannelExpertReview): Promise<ChannelExpertReview> => {
    const doc = reviewsRef(channel).doc();
    const saved: ChannelExpertReview = {
        ...review,
        id: doc.id,
        createdBy: { uid: user.uid, name: user.name || user.email || 'User', asAdmin: channel.ownerId !== user.uid },
    };
    const clean = stripUndefined(saved);
    await doc.set(clean);
    await db.collection('users').doc(channel.ownerId).collection('channels').doc(channel.id).update({ expertReview: clean });
    return saved;
};

export const loadExpertReviewHistory = async (channel: Channel, limit = 30): Promise<ChannelExpertReview[]> => {
    const snap = await reviewsRef(channel).orderBy('createdAt', 'desc').limit(limit).get();
    const list = snap.docs.map(d => ({ ...(d.data() as ChannelExpertReview), id: d.id }));
    // Reviews saved before history existed live only on the channel document — keep them visible.
    const latest = channel.expertReview;
    if (latest && !list.some(r => r.createdAt === latest.createdAt)) {
        list.push(latest);
        list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    return list;
};
