import { Channel, Permission, Project, Role } from '../types';
import { ALL_PERMISSION_IDS, getDefaultRoles } from '../constants';

type T = (key: string) => string;

/** Roles of a channel; falls back to the default roles when none were saved (or an empty list was saved). */
export const getChannelRoles = (channel: Channel | undefined | null, t: T): Role[] =>
    channel?.roles && channel.roles.length > 0 ? channel.roles : getDefaultRoles(t);

/** roleId -> permissions map, stored on the channel so Firestore security rules can check roles server-side. */
export const buildRolePermissions = (roles: Role[]): Record<string, string[]> =>
    roles.reduce((acc, r) => {
        acc[r.id] = [...r.permissions];
        return acc;
    }, {} as Record<string, string[]>);

export const rolePermissionsInSync = (channel: Channel, roles: Role[]): boolean => {
    const expected = buildRolePermissions(roles);
    const actual = channel.rolePermissions || {};
    const ek = Object.keys(expected).sort();
    const ak = Object.keys(actual).sort();
    if (ek.join('|') !== ak.join('|')) return false;
    return ek.every(k => [...expected[k]].sort().join('|') === [...(actual[k] || [])].sort().join('|'));
};

/** Permissions the given user has on a channel. The owner always has everything. */
export const getUserChannelPermissions = (channel: Channel | undefined | null, uid: string | undefined, t: T): Permission[] => {
    if (!channel || !uid) return [];
    if (channel.ownerId === uid) return ALL_PERMISSION_IDS;
    const roleId = channel.members?.[uid];
    if (!roleId) return [];
    const role = getChannelRoles(channel, t).find(r => r.id === roleId);
    return role ? role.permissions : [];
};

/**
 * Permissions for a project. A project whose channel no longer exists ("orphan") is only fully
 * editable by the person who owns the project document (it sits in their own collection).
 */
export const getUserProjectPermissions = (
    project: Project,
    channels: Channel[],
    uid: string | undefined,
    ownProjectIds: Set<string>,
    t: T,
): Permission[] => {
    const channel = channels.find(c => c.id === project.channelId);
    if (!channel) {
        if (project.id.startsWith('local_') || ownProjectIds.has(project.id)) return ALL_PERMISSION_IDS;
        return [];
    }
    return getUserChannelPermissions(channel, uid, t);
};

/** Can create a video in this channel? (No dedicated permission exists; editing the project name is the closest.) */
export const canCreateProject = (perms: Permission[]) => perms.includes('edit_project_name');

/** Field is visible if the user may view OR edit it. */
export const canSee = (perms: Permission[], field: string) =>
    perms.includes(`view_${field}` as Permission) || perms.includes(`edit_${field}` as Permission);
