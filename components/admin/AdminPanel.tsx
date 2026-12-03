
import React, { useState, useEffect } from 'react';
import { User, AIKnowledge, AIRule, AuditLog } from '../../types.ts';
import { Database } from '../../services/database.ts';

// Import sub-modules
import UserManagement from './UserManagement.tsx';
import AITraining from './AITraining.tsx';
import AuditLogs from './AuditLogs.tsx';
import GroupManager from './groups/GroupManager.tsx';

// Import new AI admin components
import AIProviderPanel from './ai/AIProviderPanel.tsx';
import AITaskMappingPanel from './ai/AITaskMappingPanel.tsx';
import AILogPanel from './ai/AILogPanel.tsx';

// Import System Settings
import SystemSettings from './SystemSettings.tsx';

interface AdminPanelProps {
  currentUser: User;
  users: User[];
  knowledge: AIKnowledge[];
  rules: AIRule[];
  onRefresh: () => void;
}

type AdminSubTab = 'users' | 'ai' | 'audit' | 'groups' | 'ai-providers' | 'ai-tasks' | 'ai-logs' | 'system-settings';
type AdminGroupId = 'people' | 'ai' | 'audit' | 'system-settings';

interface AdminTabGroup {
  id: AdminGroupId;
  label: string;
  icon: string;
  tabs: Array<{ id: AdminSubTab; label: string; icon: string }>;
}

// Gom chức năng quản trị thành 4 nhóm chính cho gọn trên di động:
// Người dùng (Hội viên, Phân quyền), AI (Dạy AI, Nhà cung cấp AI,
// Phân công AI, Nhật ký AI), Nhật ký và Cài đặt giữ nguyên.
const ADMIN_GROUPS: AdminTabGroup[] = [
  {
    id: 'people',
    label: 'Người dùng',
    icon: '👥',
    tabs: [
      { id: 'users', label: 'Hội viên', icon: '👥' },
      { id: 'groups', label: 'Phân quyền', icon: '🔐' },
    ],
  },
  {
    id: 'ai',
    label: 'AI',
    icon: '🤖',
    tabs: [
      { id: 'ai', label: 'Dạy AI', icon: '🤖' },
      { id: 'ai-providers', label: 'Nhà cung cấp AI', icon: '🔑' },
      { id: 'ai-tasks', label: 'Phân công AI', icon: '📋' },
      { id: 'ai-logs', label: 'Nhật ký AI', icon: '📊' },
    ],
  },
  {
    id: 'audit',
    label: 'Nhật ký',
    icon: '📜',
    tabs: [{ id: 'audit', label: 'Nhật ký', icon: '📜' }],
  },
  {
    id: 'system-settings',
    label: 'Cài đặt',
    icon: '⚙️',
    tabs: [{ id: 'system-settings', label: 'Cài đặt', icon: '⚙️' }],
  },
];

const AdminPanel: React.FC<AdminPanelProps> = ({ currentUser, users, knowledge, rules, onRefresh }) => {
  const [activeTab, setActiveTab] = useState<AdminSubTab>('users');
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  // Nhớ tab phụ đang mở của từng nhóm để quay lại đúng chỗ khi chuyển nhóm.
  const [lastTabByGroup, setLastTabByGroup] = useState<Partial<Record<AdminGroupId, AdminSubTab>>>({});

  const activeGroup = ADMIN_GROUPS.find(group => group.tabs.some(tab => tab.id === activeTab)) ?? ADMIN_GROUPS[0];

  const selectTab = (group: AdminTabGroup, tab: AdminSubTab) => {
    console.log('[AdminPanel] SelectTab:', { group: group.id, tab });
    setLastTabByGroup(prev => ({ ...prev, [group.id]: tab }));
    setActiveTab(tab);
  };

  const selectGroup = (group: AdminTabGroup) => {
    selectTab(group, lastTabByGroup[group.id] ?? group.tabs[0].id);
  };

  // Tải nhật ký hệ thống khi chuyển sang tab Audit
  useEffect(() => {
    try {
      if (activeTab === 'audit') {
        console.log(`[AdminPanel] Loading audit logs`);
        Database.getAuditLogs().then(logs => {
          setAuditLogs(logs);
          console.log(`[AdminPanel] Loaded ${logs.length} audit logs`);
        });
      } else {
        console.log(`[AdminPanel] Switched to tab: ${activeTab}`);
      }
    } catch (error) {
      console.error(`[AdminPanel] Error in useEffect:`, error);
    }
  }, [activeTab]);

  return (
    <div className="min-h-[75vh] overflow-visible rounded-[32px] border border-slate-200 bg-white shadow-[0_24px_70px_rgba(15,23,42,0.06)]">
      {/* Header Điều hướng Tab - Responsive */}
      <div className="sticky top-[60px] z-30 space-y-2 border-b border-slate-200 bg-slate-50/95 p-2.5 backdrop-blur-md md:top-[72px] md:p-4">
        {/* Nhóm chức năng chính: Người dùng / AI / Nhật ký / Cài đặt */}
        <div className="grid grid-cols-4 gap-1.5 rounded-2xl border border-slate-200 bg-white/80 p-1.5 shadow-sm">
          {ADMIN_GROUPS.map(group => (
            <button
              key={group.id}
              type="button"
              onClick={() => selectGroup(group)}
              aria-label={group.label}
              aria-current={activeGroup.id === group.id ? 'page' : undefined}
              className={`flex min-w-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl px-0.5 py-2 text-center text-[10px] font-black uppercase tracking-normal transition-all sm:flex-row sm:gap-1.5 sm:px-2 sm:py-2.5 sm:tracking-wide md:px-3 md:text-[11px] ${activeGroup.id === group.id ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'}`}
            >
              <span className="shrink-0 text-base leading-none sm:text-sm" aria-hidden="true">{group.icon}</span>
              <span>{group.label}</span>
            </button>
          ))}
        </div>

        {/* Tab phụ của nhóm đang chọn (Nhật ký và Cài đặt không có tab phụ) */}
        {activeGroup.tabs.length > 1 && (
          <div className={`grid gap-1.5 rounded-2xl border border-slate-200 bg-white/80 p-1.5 shadow-sm ${activeGroup.tabs.length > 2 ? 'grid-cols-2 md:grid-cols-4' : 'grid-cols-2'}`}>
            {activeGroup.tabs.map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => selectTab(activeGroup, tab.id)}
                aria-label={tab.label}
                aria-current={activeTab === tab.id ? 'page' : undefined}
                className={`flex min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl px-1 py-2 text-center text-[10px] font-black uppercase tracking-normal transition-all sm:gap-1.5 sm:px-2 sm:tracking-wide md:text-[11px] ${activeTab === tab.id ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'}`}
              >
                <span className="shrink-0 text-sm" aria-hidden="true">{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main Content Area */}
      <div className="flex-grow overflow-y-auto bg-slate-50/40 p-3 md:p-6">
        {activeTab === 'users' && (
          <UserManagement users={users} currentUserId={String((currentUser as any).id || (currentUser as any)._id || '')} onRefresh={onRefresh} canManageMemberLevels={(currentUser as any).permissions?.includes('members:level:manage:any') || false} />
        )}

        {activeTab === 'ai' && (
          <AITraining knowledge={knowledge} rules={rules} onRefresh={onRefresh} />
        )}

        {activeTab === 'groups' && (
          <GroupManager users={users} onRefresh={onRefresh} />
        )}

        {activeTab === 'audit' && (
          <AuditLogs logs={auditLogs} />
        )}

        {activeTab === 'ai-providers' && (
          <AIProviderPanel />
        )}

        {activeTab === 'ai-tasks' && (
          <AITaskMappingPanel />
        )}

        {activeTab === 'ai-logs' && (
          <AILogPanel />
        )}

        {activeTab === 'system-settings' && (
          <SystemSettings currentUser={currentUser} onRefresh={onRefresh} />
        )}
      </div>
    </div>
  );
};

export default AdminPanel;
