import { AlertCircle, Lock, MessageSquare, RefreshCw, Send, UserCheck, Users, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { subscribeTaskSync } from '../components/liveSync';
import { markChatMessagesSeen, playNotificationRingtone } from '../components/NotificationBell';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { ROLE_META, type ChatGroup, type ChatMessage } from '../types';

function dmThreadId(a: string, b: string) {
  return `dm_${[a, b].sort().join('__')}`;
}

export function TeamChatPage() {
  const { user, users, refreshData } = useAuth();
  const [chatEnabled, setChatEnabled] = useState(false);
  const [canManageChat, setCanManageChat] = useState(false);
  const [enabledMemberUids, setEnabledMemberUids] = useState<string[]>([]);
  const [enabledMembers, setEnabledMembers] = useState<
    { uid: string; displayName: string; role: string; designation?: string; avatarUrl?: string | null }[]
  >([]);
  const [groups, setGroups] = useState<ChatGroup[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedThread, setSelectedThread] = useState<{ id: string; title: string; subtitle: string } | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [showManageMembers, setShowManageMembers] = useState(false);
  const [memberBusyUid, setMemberBusyUid] = useState<string | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupMembers, setGroupMembers] = useState<string[]>([]);

  const msgEndRef = useRef<HTMLDivElement>(null);
  const prevMsgCountRef = useRef<number>(0);

  const lastChatStorageKey = user ? `avl_last_chat_thread_${user.uid}` : '';

  const selectThread = useCallback(
    (t: { id: string; title: string; subtitle: string } | null) => {
      setSelectedThread(t);
      if (lastChatStorageKey && t) {
        try {
          localStorage.setItem(lastChatStorageKey, JSON.stringify(t));
        } catch {
          // ignore storage errors
        }
      }
    },
    [lastChatStorageKey]
  );

  // Silent real-time loader — NEVER flashes full-screen loading spinner on background updates!
  const loadChat = useCallback(async (opts: { initial?: boolean; manual?: boolean } = {}) => {
    if (opts.initial) setLoading(true);
    if (opts.manual) setRefreshing(true);
    try {
      const res = await api.chat();
      setChatEnabled(res.chatEnabled);
      setCanManageChat(res.canManageChat);
      setEnabledMemberUids(res.enabledMemberUids);
      setEnabledMembers(res.enabledMembers || []);
      setGroups(res.groups);
      setMessages(res.messages);
      if (res.chatEnabled && Array.isArray(res.messages) && user) {
        const freshIds = markChatMessagesSeen(res.messages.map((m) => m.id));
        if (freshIds.length > 0) {
          const freshSet = new Set(freshIds);
          const hasIncoming = res.messages.some(
            (m) => freshSet.has(m.id) && m.senderUid !== user.uid
          );
          if (hasIncoming && localStorage.getItem('avl_notif_sound') !== 'off') {
            void playNotificationRingtone(user.ringtoneId, user.customRingtoneDataUrl);
          }
        }
      }
      setError('');
    } catch (e) {
      if (opts.initial || opts.manual) {
        setError(e instanceof Error ? e.message : 'Unable to load Team Chat.');
      }
    } finally {
      if (opts.initial) setLoading(false);
      if (opts.manual) window.setTimeout(() => setRefreshing(false), 300);
    }
  }, [user]);

  // Restore last active conversation right after login so old chat is immediately visible!
  useEffect(() => {
    if (!lastChatStorageKey || selectedThread) return;
    try {
      const saved = localStorage.getItem(lastChatStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { id: string; title: string; subtitle: string };
        if (parsed?.id && parsed?.title) {
          setSelectedThread(parsed);
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }, [lastChatStorageKey, selectedThread]);

  // Initial load + real-time 3-second polling + instant sync on Refresh button!
  useEffect(() => {
    void loadChat({ initial: true });
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadChat();
      }
    }, 3000);
    const unsub = subscribeTaskSync(() => void loadChat({ manual: true }));
    const onVisible = () => {
      if (document.visibilityState === 'visible') void loadChat();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(interval);
      unsub();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadChat]);

  const enabledSet = useMemo(() => new Set(enabledMemberUids), [enabledMemberUids]);

  // Show all HR-approved colleagues PLUS Admin (so everyone can chat with Admin directly!)
  const colleagues = useMemo(() => {
    const source =
      enabledMembers.length > 0
        ? enabledMembers
        : users
            .filter((u) => enabledSet.has(u.uid))
            .map((u) => ({
              uid: u.uid,
              displayName: u.displayName,
              role: u.role,
              designation: u.designation,
              avatarUrl: u.avatarUrl || null,
            }));
    return source
      .filter((u) => u.uid !== user?.uid && u.role !== 'client')
      .filter((u) => !search.trim() || u.displayName.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => (a.role === 'admin' ? -1 : b.role === 'admin' ? 1 : a.displayName.localeCompare(b.displayName)));
  }, [enabledMembers, users, user?.uid, enabledSet, search]);

  const manageableEmployees = useMemo(
    () => users.filter((u) => u.role !== 'client' && u.role !== 'hr_manager' && u.role !== 'admin'),
    [users]
  );

  const visibleGroups = useMemo(
    () => groups.filter((g) => !search.trim() || g.name.toLowerCase().includes(search.toLowerCase())),
    [groups, search]
  );

  const activeMessages = useMemo(
    () => (selectedThread ? messages.filter((m) => m.threadId === selectedThread.id) : []),
    [messages, selectedThread]
  );

  // Smooth auto-scroll to newest message whenever a message arrives or thread changes
  useEffect(() => {
    if (activeMessages.length !== prevMsgCountRef.current) {
      prevMsgCountRef.current = activeMessages.length;
      msgEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [activeMessages.length, selectedThread?.id]);

  // If no thread is selected yet and there are previous messages, open the most recent thread automatically!
  useEffect(() => {
    if (selectedThread || !user || !chatEnabled || messages.length === 0) return;
    const latest = messages[messages.length - 1];
    if (!latest) return;
    if (latest.threadId.startsWith('dm_')) {
      const otherUid = latest.threadId.slice(3).split('__').find((id) => id !== user.uid);
      const other = users.find((u) => u.uid === otherUid);
      if (other) {
        selectThread({ id: latest.threadId, title: other.displayName, subtitle: ROLE_META[other.role].label });
      }
    } else {
      const grp = groups.find((g) => g.id === latest.threadId);
      if (grp) {
        selectThread({ id: grp.id, title: grp.name, subtitle: `${grp.memberUids.length} members` });
      }
    }
  }, [selectedThread, user, chatEnabled, messages, users, groups, selectThread]);

  const lastMessageFor = (threadId: string) => {
    const list = messages.filter((m) => m.threadId === threadId);
    return list[list.length - 1] || null;
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThread || !draft.trim() || sending) return;
    const text = draft.trim();
    setSending(true);
    setError('');
    try {
      const res = await api.sendChatMessage({ threadId: selectedThread.id, text });
      markChatMessagesSeen([res.message.id]);
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setDraft('');
      msgEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    setError('');
    try {
      const res = await api.createChatGroup({ name: groupName.trim(), memberUids: groupMembers });
      setGroups((prev) => [res.group, ...prev]);
      selectThread({ id: res.group.id, title: res.group.name, subtitle: `${res.group.memberUids.length} members` });
      setGroupName('');
      setGroupMembers([]);
      setShowNewGroup(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create group.');
    }
  };

  const toggleMember = async (uid: string, next: boolean) => {
    setError('');
    setMemberBusyUid(uid);
    // Optimistic update so checkbox feels instant!
    setEnabledMemberUids((prev) =>
      next ? Array.from(new Set([...prev, uid])) : prev.filter((id) => id !== uid)
    );
    try {
      await api.setChatMember(uid, next);
      await loadChat();
      await refreshData();
    } catch (err) {
      // Revert if server failed
      setEnabledMemberUids((prev) =>
        next ? prev.filter((id) => id !== uid) : Array.from(new Set([...prev, uid]))
      );
      setError(err instanceof Error ? err.message : 'Permission denied.');
    } finally {
      setMemberBusyUid(null);
    }
  };

  if (!user) return null;

  if (loading) {
    return <div className="card-surface p-8 text-center text-xs text-[#738391]">Checking Team Chat access…</div>;
  }

  // STRICT HR-CONTROLLED GATE: Show locked screen if HR has not added this employee yet!
  // Auto-unlocks live within 3 seconds as soon as HR enables access!
  if (!chatEnabled) {
    return (
      <div className="card-surface mx-auto max-w-xl p-10 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#eef3f7] text-[#4e6c87]">
          <Lock className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-[17px] font-bold text-[#16232e]">Team Chat Access Not Enabled</h2>
        <p className="mt-2 text-[12.5px] leading-relaxed text-[#5c6e7e]">
          You can only use Team Chat after <strong>HR Manager</strong> adds your account. Please contact HR to enable
          Team Chat access for <strong>{user.displayName}</strong>.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#fdf4df] px-3 py-1 text-[11px] font-bold text-[#9b6b12]">
            <UserCheck className="h-3.5 w-3.5" /> Pending HR Approval
          </div>
          <button
            type="button"
            onClick={() => void loadChat({ manual: true })}
            className="btn-secondary py-1 text-[11px]"
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} /> Check Again
          </button>
        </div>
        <p className="mt-3 text-[10.5px] text-[#8c9aa6]">
          Auto-checking every 3 seconds — once HR allows you, access stays ON permanently until HR removes you.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px] text-[#738391]">
          <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          <span>
            Live real-time chat · Access stays permanently enabled until <strong>HR</strong> removes you.
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadChat({ manual: true })}
            className="btn-secondary py-1.5 text-[11px]"
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} /> Sync
          </button>
          {canManageChat && (
            <button
              type="button"
              onClick={() => setShowManageMembers(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#dce3e9] bg-white px-3 py-1.5 text-[11.5px] font-semibold text-[#16232e] hover:bg-[#f4f7f9]"
            >
              <Users className="h-3.5 w-3.5 text-[#4e6c87]" /> HR: Manage Chat Members ({enabledMemberUids.length})
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="card-surface grid min-h-[580px] overflow-hidden lg:grid-cols-12">
        {/* Left conversation list (HR-added members only!) */}
        <aside className="flex flex-col border-b border-[#e3e9ee] lg:col-span-3 lg:border-b-0 lg:border-r">
          <div className="flex items-center gap-2 border-b border-[#edf1f4] p-3">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search..."
              className="flex-1 rounded-full border border-[#dce3e9] bg-[#fafbfc] px-3 py-1.5 text-[12px] text-[#16232e] focus:border-[#4e6c87] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowNewGroup(true)}
              className="shrink-0 rounded-full bg-[#4e6c87] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#3f586e]"
            >
              + New group
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#f2f5f7]">
            {visibleGroups.map((g) => {
              const last = lastMessageFor(g.id);
              const selected = selectedThread?.id === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => selectThread({ id: g.id, title: g.name, subtitle: `${g.memberUids.length} members` })}
                  className={`flex w-full items-center gap-3 px-3.5 py-3 text-left transition ${
                    selected ? 'bg-[#eef3f7]' : 'hover:bg-[#f7f9fb]'
                  }`}
                >
                  <UserAvatar name={g.name} size="sm" className="bg-[#334e66]" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[12.5px] font-bold text-[#16232e]">{g.name}</span>
                      <span className="h-2 w-2 rounded-full bg-[#249a62]" />
                    </div>
                    <div className="truncate text-[11px] text-[#7c8c99]">
                      {last ? last.text : `${g.memberUids.length} members`}
                    </div>
                  </div>
                </button>
              );
            })}

            {colleagues.length === 0 ? (
              <div className="p-5 text-center text-[11.5px] text-[#7c8c99]">
                {canManageChat
                  ? 'No employees added yet. Click "HR: Manage Chat Members" above to add team members.'
                  : 'No colleagues added by HR yet.'}
              </div>
            ) : (
              colleagues.map((c) => {
                const tId = dmThreadId(user.uid, c.uid);
                const last = lastMessageFor(tId);
                const selected = selectedThread?.id === tId;
                return (
                  <button
                    key={c.uid}
                    type="button"
                    onClick={() => selectThread({ id: tId, title: c.displayName, subtitle: c.designation || ROLE_META[c.role as keyof typeof ROLE_META]?.label || c.role })}
                    className={`flex w-full items-center gap-3 px-3.5 py-3 text-left transition ${
                      selected ? 'bg-[#eef3f7]' : 'hover:bg-[#f7f9fb]'
                    }`}
                  >
                    <UserAvatar name={c.displayName} avatarUrl={c.avatarUrl} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[12.5px] font-bold text-[#16232e]">{c.displayName}</span>
                        <span className="h-2 w-2 shrink-0 rounded-full bg-[#249a62]" />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#7c8c99]">
                        <span className="truncate italic">{last ? last.text : 'No messages yet'}</span>
                        {last && (
                          <span className="shrink-0 text-[10px]">
                            {new Date(last.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right chat pane */}
        <section className="flex flex-col bg-[#f8fafb] lg:col-span-9">
          <div className="border-b border-[#e3e9ee] bg-white px-5 py-3.5">
            {selectedThread ? (
              <div>
                <div className="text-[13.5px] font-bold text-[#16232e]">{selectedThread.title}</div>
                <div className="text-[11px] text-[#738391]">{selectedThread.subtitle}</div>
              </div>
            ) : (
              <div className="text-[12.5px] text-[#738391]">Choose a colleague or a group to start messaging.</div>
            )}
          </div>

          {!selectedThread ? (
            <div className="flex flex-1 items-center justify-center p-8">
              <div className="card-surface max-w-sm px-8 py-7 text-center">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-[#e9f0ec] text-[#3a6b54]">
                  <MessageSquare className="h-5 w-5" />
                </div>
                <h3 className="mt-3 text-[14px] font-bold text-[#16232e]">Select a conversation to start messaging.</h3>
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#738391]">
                  All messages persist permanently across logout &amp; login. Select a colleague or group on the left.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="flex-1 space-y-2.5 overflow-y-auto p-5 max-h-[520px]">
                {activeMessages.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#738391]">No messages yet. Say hello!</div>
                ) : (
                  activeMessages.map((m) => {
                    const mine = m.senderUid === user.uid;
                    return (
                      <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[75%] rounded-2xl px-3.5 py-2 text-[12.5px] ${
                            mine
                              ? 'bg-[#4e6c87] text-white'
                              : 'border border-[#e3e9ee] bg-white text-[#16232e]'
                          }`}
                        >
                          {!mine && <div className="mb-0.5 text-[10px] font-bold text-[#4e6c87]">{m.senderName}</div>}
                          <div className="whitespace-pre-wrap break-words">{m.text}</div>
                          <div className={`mt-1 text-[9.5px] ${mine ? 'text-white/70' : 'text-[#8c9aa6]'}`}>
                            {new Date(m.timestamp).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={msgEndRef} />
              </div>

              <form onSubmit={handleSend} className="flex items-center gap-2 border-t border-[#e3e9ee] bg-white p-3">
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={`Message ${selectedThread.title}...`}
                  className="field-input flex-1 rounded-full py-2"
                />
                <button type="submit" disabled={sending || !draft.trim()} className="btn-primary py-2">
                  <Send className="h-3.5 w-3.5" /> {sending ? 'Sending…' : 'Send'}
                </button>
              </form>
            </>
          )}
        </section>
      </div>

      {/* HR Manage Chat Members Modal */}
      {showManageMembers && canManageChat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4">
          <div className="card-surface w-full max-w-lg space-y-3 p-5">
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-[#16232e]">HR: Manage Team Chat Members</h3>
                <p className="text-[11px] text-[#738391]">
                  Once enabled, access stays permanently ON until HR unchecks it.
                </p>
              </div>
              <button type="button" onClick={() => setShowManageMembers(false)} className="rounded p-1 text-[#738391] hover:bg-[#f1f5f9]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-80 divide-y divide-[#edf1f4] overflow-y-auto rounded-xl border border-[#e8edf1]">
              {manageableEmployees.map((emp) => {
                const isIn = enabledSet.has(emp.uid);
                return (
                  <label key={emp.uid} className="flex cursor-pointer items-center justify-between px-4 py-2.5 text-xs hover:bg-[#f8fafb]">
                    <div>
                      <div className="font-semibold text-[#16232e]">{emp.displayName}</div>
                      <div className="text-[10.5px] text-[#738391]">{emp.designation || ROLE_META[emp.role].label}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${isIn ? 'bg-[#e4f3ea] text-[#177045]' : 'bg-[#f1f4f7] text-[#6d7f8e]'}`}>
                        {isIn ? 'Allowed' : 'Locked'}
                      </span>
                      <input
                        type="checkbox"
                        disabled={memberBusyUid === emp.uid}
                        checked={isIn}
                        onChange={(e) => void toggleMember(emp.uid, e.target.checked)}
                      />
                    </div>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setShowManageMembers(false)} className="btn-primary">Done</button>
            </div>
          </div>
        </div>
      )}

      {/* New Group Modal (HR-added members only) */}
      {showNewGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4">
          <form onSubmit={handleCreateGroup} className="card-surface w-full max-w-md space-y-3 p-5">
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <h3 className="text-sm font-bold text-[#16232e]">New Group</h3>
              <button type="button" onClick={() => setShowNewGroup(false)} className="rounded p-1 text-[#738391] hover:bg-[#f1f5f9]"><X className="h-4 w-4" /></button>
            </div>
            <input required value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Group name" className="field-input" />
            <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-[#e8edf1] p-2.5">
              {colleagues.length === 0 ? (
                <p className="text-xs text-[#738391]">No HR-approved colleagues available yet.</p>
              ) : (
                colleagues.map((c) => (
                  <label key={c.uid} className="flex items-center gap-2 text-xs text-[#2c3f4e]">
                    <input
                      type="checkbox"
                      checked={groupMembers.includes(c.uid)}
                      onChange={(e) =>
                        setGroupMembers((prev) =>
                          e.target.checked ? [...prev, c.uid] : prev.filter((id) => id !== c.uid)
                        )
                      }
                    />
                    <span>{c.displayName} ({ROLE_META[c.role as keyof typeof ROLE_META]?.short || c.role})</span>
                  </label>
                ))
              )}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowNewGroup(false)} className="btn-secondary">Cancel</button>
              <button type="submit" className="btn-primary">Create Group</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
