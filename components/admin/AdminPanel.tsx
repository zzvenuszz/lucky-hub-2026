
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

const ADMIN_TABS: Array<{ id: AdminSubTab; label: string; icon: string }> = [
  { id: 'users', label: 'Hội viên', icon: '👥' },
  { id: 'groups', label: 'Phân quyền', icon: '🔐' },
  { id: 'ai', label: 'DẠY AI', icon: '🤖' },
  { id: 'ai-providers', label: 'Nhà cung cấp AI', icon: '🔑' },
  { id: 'ai-tasks', label: 'Phân công AI', icon: '📋' },
  { id: 'ai-logs', label: 'Nhật ký AI', icon: '📊' },
  { id: 'audit', label: 'Nhật ký', icon: '📜' },
  { id: 'system-settings', label: 'Cài đặt', icon: '⚙️' },
];

const parseAdminSubTabFromHash = (): AdminSubTab => {
  const segments = window.location.hash.replace(/^#\/?/, '').split('/');
  if (segments[0] !== 'admin') return 'users';
  const subTab = ADMIN_TABS.find(tab => tab.id === segments[1]);
  return subTab ? subTab.id : 'users';
};

const AdminPanel: React.FC<AdminPanelProps> = ({ currentUser, users, knowledge, rules, onRefresh }) => {
  const [activeTab, setActiveTab] = useState<AdminSubTab>(() => parseAdminSubTabFromHash());
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  // Đồng bộ subtab với hash #/admin/<subtab> (Back/Forward, tải lại trang).
  useEffect(() => {
    const handleHashChange = () => {
      const segments = window.location.hash.replace(/^#\/?/, '').split('/');
      if (segments[0] !== 'admin') return;
      const subTab = parseAdminSubTabFromHash();
      console.log('[AdminPanel] Hash navigation:', { hash: window.location.hash, subTab });
      setActiveTab(subTab);
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Chuẩn hóa #/admin thành #/admin/<subtab> mà không thêm mục lịch sử mới.
  useEffect(() => {
    if (window.location.hash === '#/admin' || window.location.hash === '#/admin/') {
      window.history.replaceState(null, '', `#/admin/${activeTab}`);
    }
  }, [activeTab]);

  const selectTab = (tab: AdminSubTab) => {
    setActiveTab(tab);
    const targetHash = `#/admin/${tab}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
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
      <div className="sticky top-[60px] z-30 border-b border-slate-200 bg-slate-50/95 p-3 backdrop-blur-md md:top-[72px] md:p-4">
        <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white/80 p-1.5 shadow-sm">
          {ADMIN_TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => selectTab(tab.id)}
              aria-label={tab.label}
              aria-current={activeTab === tab.id ? 'page' : undefined}
              className={`flex-none w-auto rounded-xl px-2 py-2.5 text-center text-[10px] font-black uppercase tracking-[0.15em] transition-all md:px-3 ${activeTab === tab.id ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'}`}
            >
              <span className="block text-base" aria-hidden="true">{tab.icon}</span>
              <span className="block whitespace-nowrap">{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-grow overflow-y-auto bg-slate-50/40 p-4 md:p-6">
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
