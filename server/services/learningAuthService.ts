import crypto from 'crypto';
import { AccountStatus, AuditLogType } from '../../types.ts';
import { RESOURCES } from '../config/permissions.ts';
import { AuditLog } from '../models/AuditLog.ts';
import { Group } from '../models/Group.ts';
import { LoginAttempt } from '../models/LoginAttempt.ts';
import { User } from '../models/User.ts';

export interface LearningAccessResult {
  status: number;
  body: {
    allowed: boolean;
    message: string;
    user?: {
      id: string;
      username: string;
      fullName: string;
      groupName: string;
    };
    locked?: boolean;
    remainingMinutes?: number;
    lockUntil?: string | null;
  };
}

interface GroupAccessInfo {
  name?: string;
  permissions?: string[];
  priority?: number;
  isActive?: boolean;
}

function hashPassword(password: string): string {
  return crypto.createHash('sha256').update(password).digest('hex');
}

function passwordMatches(storedHash: unknown, password: string): boolean {
  if (typeof storedHash !== 'string') return false;
  const expected = Buffer.from(storedHash, 'utf8');
  const actual = Buffer.from(hashPassword(password), 'utf8');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function normalizedPriority(group: GroupAccessInfo | null | undefined): number | null {
  return typeof group?.priority === 'number' && Number.isFinite(group.priority)
    ? group.priority
    : null;
}

/**
 * HLV là mốc quyền tối thiểu. Nhóm có priority nhỏ hơn hoặc bằng nhóm
 * "Huấn luyện viên" được coi là bằng/cao hơn HLV. Quyền coach:access và
 * admin:panel cũng được chấp nhận để không phụ thuộc duy nhất vào tên nhóm.
 */
export function isLearningAccessAllowed(
  group: GroupAccessInfo | null | undefined,
  coachGroup: GroupAccessInfo | null | undefined,
): boolean {
  if (!group || group.isActive === false) return false;
  const permissions = Array.isArray(group.permissions) ? group.permissions : [];
  if (
    permissions.includes(RESOURCES.COACH.ACCESS)
    || permissions.includes(RESOURCES.ADMIN.PANEL)
  ) {
    return true;
  }

  const groupPriority = normalizedPriority(group);
  const coachPriority = normalizedPriority(coachGroup);
  return groupPriority !== null
    && coachPriority !== null
    && groupPriority <= coachPriority;
}

async function recordFailedAttempt(identifier: string, now: Date) {
  let attempt = await LoginAttempt.findOne({ identifier });
  if (!attempt) {
    attempt = new LoginAttempt({ identifier, count: 1, lastAttempt: now });
  } else {
    attempt.count = (attempt.count || 0) + 1;
    attempt.lastAttempt = now;
  }

  if (attempt.count >= 5) {
    const blockIndex = Math.floor(attempt.count / 5);
    const lockMinutes = blockIndex === 1
      ? 1
      : Math.min(1 + (blockIndex - 1) * 5, 60);
    attempt.lockUntil = new Date(now.getTime() + lockMinutes * 60 * 1000);
  }

  await attempt.save();
  return attempt;
}

/**
 * Xác minh tài khoản LuckyHub cho hệ thống học auto.
 * Hàm này cố ý không tạo ActiveSession và không hủy phiên LuckyHub hiện có.
 */
export async function verifyLearningAccess(
  rawIdentifier: unknown,
  rawPassword: unknown,
): Promise<LearningAccessResult> {
  console.log('[LearningAuth] Verification started');
  if (
    typeof rawIdentifier !== 'string'
    || typeof rawPassword !== 'string'
    || !rawIdentifier.trim()
    || !rawPassword
    || rawIdentifier.length > 254
    || rawPassword.length > 200
  ) {
    return {
      status: 400,
      body: { allowed: false, message: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' },
    };
  }

  const identifier = rawIdentifier.toLowerCase().trim();
  const now = new Date();
  const existingAttempt = await LoginAttempt.findOne({ identifier });
  if (existingAttempt?.lockUntil && existingAttempt.lockUntil > now) {
    const remainingMinutes = Math.ceil(
      (existingAttempt.lockUntil.getTime() - now.getTime()) / 60000,
    );
    console.log('[LearningAuth] Verification blocked by login lockout');
    return {
      status: 429,
      body: {
        allowed: false,
        message: `Quá nhiều lần đăng nhập sai. Vui lòng thử lại sau ${remainingMinutes} phút.`,
        locked: true,
        remainingMinutes,
        lockUntil: existingAttempt.lockUntil.toISOString(),
      },
    };
  }

  const user = await User.findOne({
    $or: [{ username: identifier }, { email: identifier }],
  }).select('username email password fullName status groupId');

  if (!user || !passwordMatches(user.password, rawPassword)) {
    const attempt = await recordFailedAttempt(identifier, now);
    console.log('[LearningAuth] Verification failed: invalid credentials');
    return {
      status: 401,
      body: {
        allowed: false,
        message: 'Sai thông tin đăng nhập',
        locked: Boolean(attempt.lockUntil && attempt.lockUntil > now),
        lockUntil: attempt.lockUntil?.toISOString() || null,
      },
    };
  }

  await LoginAttempt.deleteOne({ identifier });

  if (user.status !== AccountStatus.ACTIVE) {
    console.log('[LearningAuth] Verification denied: account is not active');
    return {
      status: 403,
      body: {
        allowed: false,
        message: 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ Quản trị viên.',
      },
    };
  }

  let group: any = null;
  if (user.groupId) {
    group = await Group.findById(user.groupId).select('name permissions priority isActive');
  }
  if (!group) {
    group = await Group.findOne({ members: user._id, isActive: true })
      .select('name permissions priority isActive');
  }

  const coachGroup = await Group.findOne({
    name: { $regex: '^Huấn luyện viên$', $options: 'i' },
    isActive: true,
  }).select('name permissions priority isActive');

  if (!isLearningAccessAllowed(group, coachGroup)) {
    console.log('[LearningAuth] Verification denied: permission below coach level');
    try {
      await new AuditLog({
        actorId: String(user._id),
        actorName: user.fullName,
        type: AuditLogType.LOGIN,
        details: 'Đăng nhập hệ thống học auto bị từ chối vì quyền dưới HLV',
        timestamp: new Date().toISOString(),
      }).save();
    } catch (error: any) {
      console.error(`[LearningAuth] Could not write audit log: ${error.message}`);
    }
    return {
      status: 403,
      body: {
        allowed: false,
        message: 'Tài khoản của bạn chưa có quyền HLV để đăng nhập hệ thống học.',
      },
    };
  }

  try {
    await new AuditLog({
      actorId: String(user._id),
      actorName: user.fullName,
      type: AuditLogType.LOGIN,
      details: 'Xác minh đăng nhập hệ thống học auto thành công',
      timestamp: new Date().toISOString(),
    }).save();
  } catch (error: any) {
    console.error(`[LearningAuth] Could not write audit log: ${error.message}`);
  }

  console.log('[LearningAuth] Verification completed: access allowed');
  return {
    status: 200,
    body: {
      allowed: true,
      message: 'Đăng nhập thành công',
      user: {
        id: String(user._id),
        username: user.username,
        fullName: user.fullName,
        groupName: group?.name || '',
      },
    },
  };
}
