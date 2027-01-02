import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Ban,
  Check,
  CheckCheck,
  ChevronDown,
  Copy,
  CornerUpLeft,
  Forward,
  Lock,
  MessageSquare,
  MessageSquareText,
  Pin,
  PinOff,
  Radio,
  RefreshCw,
  Reply,
  Search,
  Send,
  Smile,
  Star,
  ThumbsDown,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { subscribeTaskSync } from '../components/liveSync';
import { broadcastChatUnreadCount, markChatMessagesSeen, playNotificationRingtone } from '../components/NotificationBell';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { ROLE_META, type ChatGroup, type ChatMessage, type ChatMessageReply } from '../types';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

function dmThreadId(a: string, b: string) {
  return `dm_${[a, b].sort().join('__')}`;
}

function formatLastSeen(iso?: string | null): string {
  if (!iso) return 'Offline';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Offline';
  const now = new Date();
  const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, now)) return `Offline · last seen today at ${timeStr}`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(d, yesterday)) return `Offline · last seen yesterday at ${timeStr}`;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `Offline · last seen ${dd}/${mm}/${d.getFullYear()}`;
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="rounded bg-amber-300/90 px-0.5 text-[#111827] dark:bg-amber-400/85 dark:text-[#0b131b]">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

export function TeamChatPage() {
  const { user, users, refreshData } = useAuth();
  const [chatEnabled, setChatEnabled] = useState(false);
  const [canManageChat, setCanManageChat] = useState(false);
  const [enabledMemberUids, setEnabledMemberUids] = useState<string[]>([]);
  const [enabledMembers, setEnabledMembers] = useState<
    {
      uid: string;
      displayName: string;
      role: string;
      designation?: string;
      avatarUrl?: string | null;
      online?: boolean;
      lastSeenAt?: string | null;
    }[]
  >([]);
  const [groups, setGroups] = useState<ChatGroup[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedThread, setSelectedThread] = useState<{ id: string; title: string; subtitle: string } | null>(null);
  const [draftsByThread, setDraftsByThread] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [showManageMembers, setShowManageMembers] = useState(false);
  const [memberBusyUid, setMemberBusyUid] = useState<string | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupMembers, setGroupMembers] = useState<string[]>([]);

  // WhatsApp-style message actions state
  const [contextMenu, setContextMenu] = useState<{ msg: ChatMessage; x: number; y: number } | null>(null);
  const [showReactRow, setShowReactRow] = useState(false);
  const [replyingByThread, setReplyingByThread] = useState<Record<string, ChatMessageReply | null>>({});
  const [pinnedIdx, setPinnedIdx] = useState(0);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [forwardTargets, setForwardTargets] = useState<string[]>([]);
  const [forwardSearch, setForwardSearch] = useState('');
  const [forwardBusy, setForwardBusy] = useState(false);
  const [showBroadcast, setShowBroadcast] = useState(false);
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastRecipients, setBroadcastRecipients] = useState<string[]>([]);
  const [broadcastSearch, setBroadcastSearch] = useState('');
  const [broadcastBusy, setBroadcastBusy] = useState(false);
  const [reportMsg, setReportMsg] = useState<ChatMessage | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [deleteMsg, setDeleteMsg] = useState<ChatMessage | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [showStarred, setShowStarred] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showInChatSearch, setShowInChatSearch] = useState(false);
  const [inChatSearch, setInChatSearch] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  const msgEndRef = useRef<HTMLDivElement>(null);
  const inChatSearchInputRef = useRef<HTMLInputElement>(null);
  const msgRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const toastTimerRef = useRef<number | null>(null);
  const prevMsgCountRef = useRef<number>(0);
  const userDismissedThreadRef = useRef<boolean>(false);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const replyingTo = selectedThread ? replyingByThread[selectedThread.id] || null : null;
  const setReplyingForThread = useCallback((threadId: string, reply: ChatMessageReply | null) => {
    setReplyingByThread((prev) => ({ ...prev, [threadId]: reply }));
  }, []);

  const lastChatStorageKey = user ? `avl_last_chat_thread_${user.uid}` : '';
  const draftsStorageKey = user ? `avl_chat_drafts_${user.uid}` : '';

  const draft = selectedThread ? draftsByThread[selectedThread.id] || '' : '';

  const updateDraftForThread = useCallback(
    (threadId: string, value: string) => {
      setDraftsByThread((prev) => {
        const next = { ...prev };
        if (value) next[threadId] = value;
        else delete next[threadId];
        if (draftsStorageKey) {
          try {
            localStorage.setItem(draftsStorageKey, JSON.stringify(next));
          } catch {
            // ignore storage errors
          }
        }
        return next;
      });
    },
    [draftsStorageKey]
  );

  // Restore saved unsent drafts per conversation
  useEffect(() => {
    if (!draftsStorageKey) {
      setDraftsByThread({});
      return;
    }
    try {
      const saved = localStorage.getItem(draftsStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, string>;
        if (parsed && typeof parsed === 'object') setDraftsByThread(parsed);
      } else {
        setDraftsByThread({});
      }
    } catch {
      setDraftsByThread({});
    }
  }, [draftsStorageKey]);

  const selectThread = useCallback(
    (t: { id: string; title: string; subtitle: string } | null) => {
      if (t) {
        userDismissedThreadRef.current = false;
      } else {
        userDismissedThreadRef.current = true;
      }
      setSelectedThread(t);
      if (lastChatStorageKey) {
        try {
          if (t) localStorage.setItem(lastChatStorageKey, JSON.stringify(t));
          else localStorage.removeItem(lastChatStorageKey);
        } catch {
          // ignore storage errors
        }
      }
    },
    [lastChatStorageKey]
  );

  // Close context menu / modals / reply bar / open chat on Escape key — just like WhatsApp Web!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (contextMenu) {
        setContextMenu(null);
        setShowReactRow(false);
        return;
      }
      if (forwardMsg) {
        setForwardMsg(null);
        return;
      }
      if (showBroadcast) {
        setShowBroadcast(false);
        return;
      }
      if (reportMsg) {
        setReportMsg(null);
        return;
      }
      if (deleteMsg) {
        setDeleteMsg(null);
        return;
      }
      if (showStarred) {
        setShowStarred(false);
        return;
      }
      if (showNewGroup) {
        setShowNewGroup(false);
        return;
      }
      if (showManageMembers) {
        setShowManageMembers(false);
        return;
      }
      if (selectedThread && showInChatSearch) {
        setShowInChatSearch(false);
        setInChatSearch('');
        return;
      }
      if (selectedThread && replyingByThread[selectedThread.id]) {
        setReplyingForThread(selectedThread.id, null);
        return;
      }
      if (selectedThread) {
        e.preventDefault();
        selectThread(null);
      }
    };
    const onGlobalClick = () => {
      setContextMenu(null);
      setShowReactRow(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('click', onGlobalClick);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('click', onGlobalClick);
    };
  }, [
    contextMenu,
    forwardMsg,
    showBroadcast,
    reportMsg,
    deleteMsg,
    showStarred,
    showNewGroup,
    showManageMembers,
    selectedThread,
    showInChatSearch,
    replyingByThread,
    setReplyingForThread,
    selectThread,
  ]);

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
        const unreadTotal = res.messages.filter(
          (m) => m.senderUid !== user.uid && !(m.readByUids || []).includes(user.uid)
        ).length;
        broadcastChatUnreadCount(unreadTotal);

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
      } else {
        broadcastChatUnreadCount(0);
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
    if (!lastChatStorageKey || selectedThread || userDismissedThreadRef.current) return;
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

  // Notify backend immediately when user closes tab/window so status flips to Offline right away
  useEffect(() => {
    const onUnload = () => {
      api.chatOffline().catch(() => {});
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  // Reset in-chat search when switching threads
  useEffect(() => {
    setShowInChatSearch(false);
    setInChatSearch('');
    setActiveMatchIdx(0);
  }, [selectedThread?.id]);

  // Auto-focus in-chat search bar when opened
  useEffect(() => {
    if (showInChatSearch) {
      window.setTimeout(() => inChatSearchInputRef.current?.focus(), 40);
    }
  }, [showInChatSearch]);

  const activeMessages = useMemo(
    () => (selectedThread ? messages.filter((m) => m.threadId === selectedThread.id) : []),
    [messages, selectedThread]
  );

  // Real-time search matches inside the currently open conversation
  const searchMatchedIds = useMemo(() => {
    const q = inChatSearch.trim().toLowerCase();
    if (!q) return [];
    return activeMessages
      .filter((m) => !m.deletedForEveryone && m.text.toLowerCase().includes(q))
      .map((m) => m.id);
  }, [activeMessages, inChatSearch]);

  const activePeerPresence = useMemo(() => {
    if (!selectedThread || !selectedThread.id.startsWith('dm_') || !user) return null;
    const otherUid = selectedThread.id.slice(3).split('__').find((id) => id !== user.uid);
    const peer = enabledMembers.find((u) => u.uid === otherUid);
    if (!peer) return { online: false, lastSeenAt: null };
    return { online: Boolean(peer.online), lastSeenAt: peer.lastSeenAt || null };
  }, [selectedThread, user, enabledMembers]);

  const activeGroupOnlineCount = useMemo(() => {
    if (!selectedThread || selectedThread.id.startsWith('dm_')) return 0;
    const grp = groups.find((g) => g.id === selectedThread.id);
    if (!grp) return 0;
    return grp.memberUids.filter((uid) => {
      if (uid === user?.uid) return true;
      return Boolean(enabledMembers.find((u) => u.uid === uid)?.online);
    }).length;
  }, [selectedThread, groups, enabledMembers, user?.uid]);

  const pinnedMessages = useMemo(
    () => activeMessages.filter((m) => Boolean(m.pinnedAt) && !m.deletedForEveryone),
    [activeMessages]
  );

  const starredMessages = useMemo(
    () => (user ? messages.filter((m) => !m.deletedForEveryone && (m.starredByUids || []).includes(user.uid)) : []),
    [messages, user]
  );

  const isActiveGroup = Boolean(selectedThread && !selectedThread.id.startsWith('dm_'));

  const threadTitleFor = useCallback(
    (threadId: string) => {
      if (!threadId.startsWith('dm_')) {
        return groups.find((g) => g.id === threadId)?.name || 'Group Chat';
      }
      const otherUid = threadId.slice(3).split('__').find((id) => id !== user?.uid);
      const other = enabledMembers.find((u) => u.uid === otherUid) || users.find((u) => u.uid === otherUid);
      return other?.displayName || 'Direct Message';
    },
    [groups, enabledMembers, users, user?.uid]
  );

  const scrollToMessage = useCallback((msgId: string) => {
    const el = msgRefs.current[msgId];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(msgId);
    window.setTimeout(() => setHighlightedMsgId((cur) => (cur === msgId ? null : cur)), 1800);
  }, []);

  // Jump to the newest matching message while typing in real-time in-chat search
  useEffect(() => {
    if (searchMatchedIds.length === 0) {
      setActiveMatchIdx(0);
      return;
    }
    const lastIdx = searchMatchedIds.length - 1;
    setActiveMatchIdx(lastIdx);
    const targetId = searchMatchedIds[lastIdx];
    msgRefs.current[targetId]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [searchMatchedIds.length, inChatSearch]);

  const jumpToSearchMatch = (direction: 'prev' | 'next') => {
    if (searchMatchedIds.length === 0) return;
    const nextIdx =
      direction === 'prev'
        ? (activeMatchIdx - 1 + searchMatchedIds.length) % searchMatchedIds.length
        : (activeMatchIdx + 1) % searchMatchedIds.length;
    setActiveMatchIdx(nextIdx);
    scrollToMessage(searchMatchedIds[nextIdx]);
  };

  const openMessageMenu = (e: React.MouseEvent, msg: ChatMessage) => {
    e.preventDefault();
    e.stopPropagation();
    const menuW = 248;
    const menuH = 420;
    const x = Math.min(Math.max(8, e.clientX), Math.max(8, window.innerWidth - menuW - 8));
    const y = Math.min(Math.max(8, e.clientY), Math.max(8, window.innerHeight - menuH - 8));
    setShowReactRow(false);
    setContextMenu({ msg, x, y });
  };

  const replaceMessageInState = useCallback((updated: ChatMessage) => {
    setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
  }, []);

  const handleCopyMessage = async (msg: ChatMessage) => {
    setContextMenu(null);
    if (!msg.text) return;
    try {
      await navigator.clipboard.writeText(msg.text);
      showToast('Message copied');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = msg.text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast('Message copied');
    }
  };

  const handleReactMessage = async (msg: ChatMessage, emoji: string) => {
    setContextMenu(null);
    setShowReactRow(false);
    try {
      const res = await api.reactChatMessage(msg.id, emoji);
      replaceMessageInState(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update reaction.');
    }
  };

  const handleTogglePin = async (msg: ChatMessage) => {
    setContextMenu(null);
    try {
      const res = await api.pinChatMessage(msg.id);
      replaceMessageInState(res.message);
      showToast(res.pinned ? 'Message pinned' : 'Message unpinned');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not pin message.');
    }
  };

  const handleToggleStar = async (msg: ChatMessage) => {
    setContextMenu(null);
    try {
      const res = await api.starChatMessage(msg.id);
      replaceMessageInState(res.message);
      showToast(res.starred ? 'Message starred' : 'Removed from starred');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not star message.');
    }
  };

  const handleOpenDmWithSender = (msg: ChatMessage, includeReply: boolean) => {
    if (!user) return;
    setContextMenu(null);
    const tId = dmThreadId(user.uid, msg.senderUid);
    const peer = enabledMembers.find((u) => u.uid === msg.senderUid) || users.find((u) => u.uid === msg.senderUid);
    const roleLabel = peer?.designation || ROLE_META[(peer?.role || msg.senderRole) as keyof typeof ROLE_META]?.label || msg.senderRole;
    const fromGroupName = selectedThread && !selectedThread.id.startsWith('dm_') ? selectedThread.title : null;
    if (includeReply) {
      setReplyingForThread(tId, {
        id: msg.id,
        senderUid: msg.senderUid,
        senderName: msg.senderName,
        text: msg.text,
        fromGroupName,
      });
    }
    selectThread({ id: tId, title: msg.senderName, subtitle: roleLabel });
  };

  const handleConfirmForward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forwardMsg || forwardTargets.length === 0 || forwardBusy) return;
    setForwardBusy(true);
    setError('');
    try {
      const res = await api.forwardChatMessage(forwardMsg.id, forwardTargets);
      setMessages((prev) => {
        const ids = new Set(prev.map((m) => m.id));
        const additions = res.messages.filter((m) => !ids.has(m.id));
        return [...prev, ...additions];
      });
      showToast(`Forwarded to ${res.count} chat${res.count === 1 ? '' : 's'}`);
      setForwardMsg(null);
      setForwardTargets([]);
      setForwardSearch('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not forward message.');
    } finally {
      setForwardBusy(false);
    }
  };

  const handleConfirmBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastText.trim() || broadcastRecipients.length === 0 || broadcastBusy) return;
    setBroadcastBusy(true);
    setError('');
    try {
      const res = await api.sendChatBroadcast({ recipientUids: broadcastRecipients, text: broadcastText.trim() });
      setMessages((prev) => {
        const ids = new Set(prev.map((m) => m.id));
        const additions = res.messages.filter((m) => !ids.has(m.id));
        return [...prev, ...additions];
      });
      showToast(`Broadcast sent to ${res.count} colleague${res.count === 1 ? '' : 's'}`);
      setShowBroadcast(false);
      setBroadcastText('');
      setBroadcastRecipients([]);
      setBroadcastSearch('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send broadcast.');
    } finally {
      setBroadcastBusy(false);
    }
  };

  const handleConfirmReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportMsg || reportReason.trim().length < 3 || reportBusy) return;
    setReportBusy(true);
    setError('');
    try {
      const res = await api.reportChatMessage(reportMsg.id, reportReason.trim());
      replaceMessageInState(res.message);
      showToast('Reported to Admin');
      setReportMsg(null);
      setReportReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not report message.');
    } finally {
      setReportBusy(false);
    }
  };

  const handleDeleteMessage = async (scope: 'me' | 'everyone') => {
    if (!deleteMsg || deleteBusy) return;
    setDeleteBusy(true);
    setError('');
    try {
      const res = await api.deleteChatMessage(deleteMsg.id, scope);
      if (scope === 'me') {
        setMessages((prev) => prev.filter((m) => m.id !== deleteMsg.id));
        showToast('Deleted for you');
      } else if (res.message) {
        replaceMessageInState(res.message);
        showToast('Deleted for everyone');
      }
      setDeleteMsg(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete message.');
    } finally {
      setDeleteBusy(false);
    }
  };

  // Smooth auto-scroll to newest message whenever a message arrives or thread changes
  useEffect(() => {
    if (activeMessages.length !== prevMsgCountRef.current) {
      prevMsgCountRef.current = activeMessages.length;
      msgEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [activeMessages.length, selectedThread?.id]);

  // If no thread is selected yet and there are previous messages, open the most recent thread automatically!
  useEffect(() => {
    if (selectedThread || userDismissedThreadRef.current || !user || !chatEnabled || messages.length === 0) return;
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

  // Auto-mark open thread's incoming messages as READ (triggers WhatsApp double blue ticks!)
  useEffect(() => {
    if (!selectedThread || !user || !chatEnabled) return;
    if (document.visibilityState !== 'visible') return;
    const hasUnreadInThread = messages.some(
      (m) =>
        m.threadId === selectedThread.id &&
        m.senderUid !== user.uid &&
        !(m.readByUids || []).includes(user.uid)
    );
    if (!hasUnreadInThread) return;

    const tid = selectedThread.id;
    const myUid = user.uid;
    const nowIso = new Date().toISOString();
    // Optimistically mark read locally so badge clears immediately
    setMessages((prev) => {
      const next = prev.map((m) => {
        if (m.threadId !== tid || m.senderUid === myUid) return m;
        const readBy = Array.isArray(m.readByUids) ? m.readByUids : [];
        const delivered = Array.isArray(m.deliveredToUids) ? m.deliveredToUids : [];
        if (readBy.includes(myUid) && delivered.includes(myUid)) return m;
        return {
          ...m,
          deliveredToUids: delivered.includes(myUid) ? delivered : [...delivered, myUid],
          deliveredAt: m.deliveredAt || nowIso,
          readByUids: readBy.includes(myUid) ? readBy : [...readBy, myUid],
          readAt: m.readAt || nowIso,
        };
      });
      const unreadTotal = next.filter(
        (m) => m.senderUid !== myUid && !(m.readByUids || []).includes(myUid)
      ).length;
      broadcastChatUnreadCount(unreadTotal);
      return next;
    });
    api.markChatRead(tid).catch(() => {});
  }, [selectedThread, messages, user, chatEnabled]);

  const lastMessageFor = (threadId: string) => {
    const list = messages.filter((m) => m.threadId === threadId);
    return list[list.length - 1] || null;
  };

  const messagePreviewText = (m: ChatMessage) => (m.deletedForEveryone ? 'This message was deleted' : m.text);

  const unreadCountFor = (threadId: string) => {
    if (!user) return 0;
    return messages.filter(
      (m) =>
        m.threadId === threadId &&
        m.senderUid !== user.uid &&
        !(m.readByUids || []).includes(user.uid)
    ).length;
  };

  const renderMessageTicks = (m: ChatMessage, onDarkBubble = false) => {
    if (!user || m.senderUid !== user.uid) return null;
    const delivered = (m.deliveredToUids || []).filter((id) => id !== user.uid);
    const readBy = (m.readByUids || []).filter((id) => id !== user.uid);
    let expectedOthers = 1;
    if (!m.threadId.startsWith('dm_')) {
      const grp = groups.find((g) => g.id === m.threadId);
      expectedOthers = grp ? Math.max(1, grp.memberUids.filter((id) => id !== user.uid).length) : 1;
    }
    const isRead = readBy.length >= expectedOthers;
    const isDelivered = isRead || delivered.length > 0;
    if (isRead) {
      return (
        <span title="Read" className="inline-flex shrink-0 items-center">
          <CheckCheck className={`h-3.5 w-3.5 ${onDarkBubble ? 'text-[#53bdeb]' : 'text-[#0ea5e9]'}`} />
        </span>
      );
    }
    if (isDelivered) {
      return (
        <span title="Delivered" className="inline-flex shrink-0 items-center">
          <CheckCheck className={`h-3.5 w-3.5 ${onDarkBubble ? 'text-white/75' : 'text-[#8c9aa6]'}`} />
        </span>
      );
    }
    return (
      <span title="Sent" className="inline-flex shrink-0 items-center">
        <Check className={`h-3.5 w-3.5 ${onDarkBubble ? 'text-white/70' : 'text-[#8c9aa6]'}`} />
      </span>
    );
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThread || !draft.trim() || sending) return;
    const threadId = selectedThread.id;
    const text = draft.trim();
    setSending(true);
    setError('');
    try {
      const res = await api.sendChatMessage({
        threadId,
        text,
        replyTo: replyingByThread[threadId] || null,
      });
      markChatMessagesSeen([res.message.id]);
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      updateDraftForThread(threadId, '');
      setReplyingForThread(threadId, null);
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
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowStarred(true)}
            className="btn-secondary py-1.5 text-[11px]"
          >
            <Star className="h-3 w-3 text-amber-500" /> Starred{starredMessages.length > 0 ? ` (${starredMessages.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => {
              setBroadcastText('');
              setBroadcastRecipients([]);
              setBroadcastSearch('');
              setShowBroadcast(true);
            }}
            className="btn-secondary py-1.5 text-[11px]"
          >
            <Radio className="h-3 w-3 text-[#4e6c87]" /> Broadcast
          </button>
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
              const unread = unreadCountFor(g.id);
              const savedDraft = (draftsByThread[g.id] || '').trim();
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
                      <span className={`truncate text-[12.5px] font-bold ${unread > 0 ? 'text-[#0b1926]' : 'text-[#16232e]'}`}>
                        {g.name}
                      </span>
                      {last && (
                        <span className={`shrink-0 text-[10px] ${unread > 0 ? 'font-bold text-[#15803d]' : 'text-[#7c8c99]'}`}>
                          {new Date(last.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[#7c8c99]">
                      <div className="flex min-w-0 items-center gap-1">
                        {savedDraft ? (
                          <span className="truncate text-[#4c5e6d]">
                            <strong className="font-semibold text-[#15803d]">Draft:</strong> {savedDraft}
                          </span>
                        ) : last ? (
                          <>
                            {!last.deletedForEveryone && renderMessageTicks(last, false)}
                            <span className={`truncate ${last.deletedForEveryone ? 'italic text-[#8c9aa6]' : unread > 0 ? 'font-semibold text-[#16232e]' : ''}`}>
                              {messagePreviewText(last)}
                            </span>
                          </>
                        ) : (
                          <span className="truncate">{g.memberUids.length} members</span>
                        )}
                      </div>
                      {unread > 0 && (
                        <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[#25D366] px-1.5 text-[10px] font-extrabold leading-none text-white">
                          {unread > 99 ? '99+' : unread}
                        </span>
                      )}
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
                const unread = unreadCountFor(tId);
                const savedDraft = (draftsByThread[tId] || '').trim();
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
                        <span className={`truncate text-[12.5px] font-bold ${unread > 0 ? 'text-[#0b1926]' : 'text-[#16232e]'}`}>
                          {c.displayName}
                        </span>
                        {last && (
                          <span className={`shrink-0 text-[10px] ${unread > 0 ? 'font-bold text-[#15803d]' : 'text-[#7c8c99]'}`}>
                            {new Date(last.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[#7c8c99]">
                        <div className="flex min-w-0 items-center gap-1">
                          {savedDraft ? (
                            <span className="truncate text-[#4c5e6d]">
                              <strong className="font-semibold text-[#15803d]">Draft:</strong> {savedDraft}
                            </span>
                          ) : last ? (
                            <>
                              {!last.deletedForEveryone && renderMessageTicks(last, false)}
                              <span className={`truncate ${last.deletedForEveryone ? 'italic text-[#8c9aa6]' : unread > 0 ? 'font-semibold text-[#16232e]' : 'italic'}`}>
                                {messagePreviewText(last)}
                              </span>
                            </>
                          ) : (
                            <span className="truncate italic">No messages yet</span>
                          )}
                        </div>
                        {unread > 0 && (
                          <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[#25D366] px-1.5 text-[10px] font-extrabold leading-none text-white">
                            {unread > 99 ? '99+' : unread}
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
          <div className="border-b border-[#e3e9ee] bg-white px-5 py-3.5 dark:border-[#2a3b4c] dark:bg-[#16232e]">
            {selectedThread ? (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-bold text-[#16232e] dark:text-white">{selectedThread.title}</div>
                    {activePeerPresence ? (
                      activePeerPresence.online ? (
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          <span>Online</span>
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[11px] text-[#738391] dark:text-[#94a3b8]">
                          {formatLastSeen(activePeerPresence.lastSeenAt)}
                        </div>
                      )
                    ) : (
                      <div className="mt-0.5 text-[11px] text-[#738391] dark:text-[#94a3b8]">
                        {selectedThread.subtitle}
                        {activeGroupOnlineCount > 0 && (
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            {' '}· {activeGroupOnlineCount} online
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setShowInChatSearch((v) => {
                          if (v) setInChatSearch('');
                          return !v;
                        });
                      }}
                      title="Search messages"
                      aria-label="Search messages"
                      className={`rounded-lg p-1.5 transition ${
                        showInChatSearch
                          ? 'bg-[#e8f0f6] text-[#2563eb] dark:bg-[#243442] dark:text-[#60a5fa]'
                          : 'text-[#738391] hover:bg-[#f1f5f9] hover:text-[#16232e] dark:hover:bg-[#243442] dark:hover:text-white'
                      }`}
                    >
                      <Search className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => selectThread(null)}
                      title="Close chat (Esc)"
                      aria-label="Close chat"
                      className="rounded-lg p-1.5 text-[#738391] transition hover:bg-[#f1f5f9] hover:text-[#16232e] dark:hover:bg-[#243442] dark:hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Real-time WhatsApp-style in-chat Search bar */}
                {showInChatSearch && (
                  <div className="flex items-center gap-2 rounded-full border border-[#dce3e9] bg-[#f8fafb] px-3 py-1.5 dark:border-[#334a5e] dark:bg-[#111c26]">
                    <Search className="h-3.5 w-3.5 shrink-0 text-[#738391]" />
                    <input
                      ref={inChatSearchInputRef}
                      type="text"
                      value={inChatSearch}
                      onChange={(e) => setInChatSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          jumpToSearchMatch(e.shiftKey ? 'next' : 'prev');
                        }
                      }}
                      placeholder="Search in this chat..."
                      className="min-w-0 flex-1 bg-transparent text-[12px] text-[#16232e] placeholder:text-[#8c9aa6] focus:outline-none dark:text-white"
                    />
                    {inChatSearch.trim() && (
                      <span className="shrink-0 text-[10.5px] font-semibold tabular-nums text-[#738391]">
                        {searchMatchedIds.length > 0 ? `${activeMatchIdx + 1}/${searchMatchedIds.length}` : '0 found'}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={searchMatchedIds.length === 0}
                      onClick={() => jumpToSearchMatch('prev')}
                      title="Previous match"
                      className="rounded p-0.5 text-[#738391] hover:bg-[#e2e8ef] disabled:opacity-35 dark:hover:bg-[#243442]"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={searchMatchedIds.length === 0}
                      onClick={() => jumpToSearchMatch('next')}
                      title="Next match"
                      className="rounded p-0.5 text-[#738391] hover:bg-[#e2e8ef] disabled:opacity-35 dark:hover:bg-[#243442]"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInChatSearch('');
                        setShowInChatSearch(false);
                      }}
                      title="Close search"
                      className="rounded p-0.5 text-[#738391] hover:bg-[#e2e8ef] dark:hover:bg-[#243442]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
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
              {/* WhatsApp-style Pinned Message Banner */}
              {pinnedMessages.length > 0 && (() => {
                const safeIdx = pinnedIdx % pinnedMessages.length;
                const pinned = pinnedMessages[safeIdx];
                return (
                  <div className="flex items-center justify-between gap-3 border-b border-[#e3e9ee] bg-[#f1f6fa] px-4 py-2 text-xs dark:border-[#2a3b4c] dark:bg-[#13202c]">
                    <button
                      type="button"
                      onClick={() => {
                        scrollToMessage(pinned.id);
                        if (pinnedMessages.length > 1) setPinnedIdx((i) => i + 1);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <Pin className="h-3.5 w-3.5 shrink-0 text-[#4e6c87] dark:text-[#7fb2e5]" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-bold text-[#4e6c87] dark:text-[#93c5fd]">
                          Pinned message{pinnedMessages.length > 1 ? ` (${safeIdx + 1}/${pinnedMessages.length})` : ''}
                        </div>
                        <div className="truncate text-[11.5px] text-[#16232e] dark:text-[#e2e8f0]">{pinned.text}</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleTogglePin(pinned)}
                      title="Unpin message"
                      className="rounded-md p-1 text-[#738391] hover:bg-[#e2e9ef] hover:text-[#16232e] dark:hover:bg-[#233240] dark:hover:text-white"
                    >
                      <PinOff className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })()}

              <div className="flex-1 space-y-3 overflow-y-auto p-5 max-h-[520px]">
                {activeMessages.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#738391]">No messages yet. Say hello!</div>
                ) : (
                  activeMessages.map((m) => {
                    const mine = m.senderUid === user.uid;
                    const isDeleted = Boolean(m.deletedForEveryone);
                    const isStarred = (m.starredByUids || []).includes(user.uid);
                    const isPinned = Boolean(m.pinnedAt) && !isDeleted;
                    const reactionEntries = Object.entries(m.reactions || {}).filter(([, uids]) => Array.isArray(uids) && uids.length > 0);
                    const isHighlighted = highlightedMsgId === m.id;
                    return (
                      <div
                        key={m.id}
                        ref={(el) => {
                          msgRefs.current[m.id] = el;
                        }}
                        className={`flex transition-colors ${mine ? 'justify-end' : 'justify-start'} ${
                          isHighlighted ? 'rounded-2xl bg-[#60a5fa]/15 p-1 -m-1' : ''
                        }`}
                      >
                        <div className={`group relative max-w-[75%] ${mine ? 'items-end' : 'items-start'} flex flex-col`}>
                          <div
                            onContextMenu={(e) => openMessageMenu(e, m)}
                            className={`relative rounded-2xl px-3.5 py-2 text-[12.5px] ${
                              isDeleted
                                ? 'border border-[#dce3e9] bg-[#f4f7f9] italic text-[#7c8c99] dark:border-[#2a3b4c] dark:bg-[#1a2733] dark:text-[#94a3b8]'
                                : mine
                                  ? 'bg-[#4e6c87] text-white'
                                  : 'border border-[#e3e9ee] bg-white text-[#16232e] dark:border-[#2a3b4c] dark:bg-[#1b2936] dark:text-[#f1f5f9]'
                            }`}
                          >
                            {/* Hover chevron trigger matching WhatsApp Web */}
                            <button
                              type="button"
                              onClick={(e) => openMessageMenu(e, m)}
                              title="Message options"
                              aria-label="Message options"
                              className={`absolute right-1.5 top-1.5 rounded-full p-0.5 opacity-0 transition group-hover:opacity-100 focus:opacity-100 ${
                                mine && !isDeleted
                                  ? 'bg-[#3f586e]/90 text-white hover:bg-[#314557]'
                                  : 'bg-[#edf1f4] text-[#4c5e6d] hover:bg-[#dce3e9] dark:bg-[#243442] dark:text-[#cbd5e1]'
                              }`}
                            >
                              <ChevronDown className="h-3.5 w-3.5" />
                            </button>

                            {!mine && !isDeleted && (
                              <div className="mb-0.5 pr-5 text-[10px] font-bold text-[#4e6c87] dark:text-[#7fb2e5]">
                                {m.senderName}
                              </div>
                            )}

                            {!isDeleted && m.forwarded && (
                              <div className={`mb-1 flex items-center gap-1 pr-5 text-[10px] italic ${mine ? 'text-white/75' : 'text-[#7c8c99]'}`}>
                                <Forward className="h-3 w-3" /> Forwarded
                              </div>
                            )}

                            {!isDeleted && m.broadcast && (
                              <div className={`mb-1 flex items-center gap-1 pr-5 text-[10px] italic ${mine ? 'text-white/75' : 'text-[#7c8c99]'}`}>
                                <Radio className="h-3 w-3" /> Broadcast
                              </div>
                            )}

                            {!isDeleted && m.replyTo && (
                              <button
                                type="button"
                                onClick={() => scrollToMessage(m.replyTo!.id)}
                                className={`mb-1.5 block w-full rounded-lg border-l-2 px-2.5 py-1.5 text-left text-[11px] ${
                                  mine
                                    ? 'border-[#93c5fd] bg-black/15 text-white/90 hover:bg-black/20'
                                    : 'border-[#4e6c87] bg-[#f1f5f9] text-[#334155] hover:bg-[#e5ecf3] dark:border-[#60a5fa] dark:bg-[#101a24] dark:text-[#cbd5e1]'
                                }`}
                              >
                                <div className={`text-[10px] font-bold ${mine ? 'text-[#bae6fd]' : 'text-[#4e6c87] dark:text-[#93c5fd]'}`}>
                                  {m.replyTo.senderName}
                                  {m.replyTo.fromGroupName ? ` · ${m.replyTo.fromGroupName}` : ''}
                                </div>
                                <div className="truncate">{m.replyTo.text}</div>
                              </button>
                            )}

                            {isDeleted ? (
                              <div className="flex items-center gap-1.5 pr-5">
                                <Ban className="h-3.5 w-3.5 shrink-0" />
                                <span>This message was deleted</span>
                              </div>
                            ) : (
                              <div className="whitespace-pre-wrap break-words pr-4">
                                {showInChatSearch && inChatSearch.trim()
                                  ? renderHighlightedText(m.text, inChatSearch)
                                  : m.text}
                              </div>
                            )}

                            <div className={`mt-1 flex items-center justify-end gap-1 text-[9.5px] ${mine && !isDeleted ? 'text-white/75' : 'text-[#8c9aa6]'}`}>
                              {isPinned && <Pin className="h-2.5 w-2.5" />}
                              {isStarred && !isDeleted && <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />}
                              <span>
                                {new Date(m.timestamp).toLocaleString([], {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                              {mine && !isDeleted && renderMessageTicks(m, true)}
                            </div>
                          </div>

                          {/* Reaction pills below bubble */}
                          {reactionEntries.length > 0 && !isDeleted && (
                            <div className={`mt-1 flex flex-wrap gap-1 ${mine ? 'justify-end' : 'justify-start'}`}>
                              {reactionEntries.map(([emoji, uids]) => {
                                const reactedByMe = uids.includes(user.uid);
                                return (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => void handleReactMessage(m, emoji)}
                                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] shadow-sm transition ${
                                      reactedByMe
                                        ? 'border-[#60a5fa] bg-[#eff6ff] text-[#1d4ed8] dark:border-[#60a5fa] dark:bg-[#1e3a5f] dark:text-[#e0f2fe]'
                                        : 'border-[#e3e9ee] bg-white text-[#334155] hover:bg-[#f4f7f9] dark:border-[#2a3b4c] dark:bg-[#1b2936] dark:text-[#e2e8f0]'
                                    }`}
                                  >
                                    <span>{emoji}</span>
                                    <span className="text-[10px] font-bold">{uids.length}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={msgEndRef} />
              </div>

              {/* Composer reply preview strip */}
              {replyingTo && (
                <div className="flex items-center justify-between gap-2 border-t border-[#e3e9ee] bg-[#f1f6fa] px-4 py-2 text-xs dark:border-[#2a3b4c] dark:bg-[#13202c]">
                  <div className="min-w-0 flex-1 border-l-2 border-[#4e6c87] pl-2.5 dark:border-[#60a5fa]">
                    <div className="text-[10.5px] font-bold text-[#4e6c87] dark:text-[#93c5fd]">
                      Replying to {replyingTo.senderName}
                      {replyingTo.fromGroupName ? ` (${replyingTo.fromGroupName})` : ''}
                    </div>
                    <div className="truncate text-[11.5px] text-[#334155] dark:text-[#cbd5e1]">{replyingTo.text}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectedThread && setReplyingForThread(selectedThread.id, null)}
                    className="rounded p-1 text-[#738391] hover:bg-[#e2e9ef] hover:text-[#16232e] dark:hover:bg-[#233240] dark:hover:text-white"
                    aria-label="Cancel reply"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <form onSubmit={handleSend} className="flex items-center gap-2 border-t border-[#e3e9ee] bg-white p-3 dark:border-[#2a3b4c] dark:bg-[#16232e]">
                <input
                  value={draft}
                  onChange={(e) => {
                    if (selectedThread) updateDraftForThread(selectedThread.id, e.target.value);
                  }}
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

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 z-[70] -translate-x-1/2 rounded-full bg-[#16232e] px-4 py-2 text-xs font-semibold text-white shadow-lg dark:bg-[#223447]">
          {toast}
        </div>
      )}

      {/* WhatsApp-Style Message Context Menu */}
      {contextMenu && (() => {
        const m = contextMenu.msg;
        const mine = m.senderUid === user.uid;
        const isDeleted = Boolean(m.deletedForEveryone);
        const isStarred = (m.starredByUids || []).includes(user.uid);
        const isPinned = Boolean(m.pinnedAt) && !isDeleted;
        const showGroupSenderActions = isActiveGroup && !mine && !isDeleted;
        return (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ left: contextMenu.x, top: contextMenu.y }}
            className="fixed z-[65] w-[248px] overflow-hidden rounded-2xl border border-[#dce3e9] bg-white py-1.5 text-[12.5px] font-medium text-[#16232e] shadow-2xl dark:border-[#2e4052] dark:bg-[#1e272e] dark:text-[#f1f5f9]"
          >
            {!isDeleted && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedThread) {
                      setReplyingForThread(selectedThread.id, {
                        id: m.id,
                        senderUid: m.senderUid,
                        senderName: m.senderName,
                        text: m.text,
                      });
                    }
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-[#f1f5f9] dark:hover:bg-white/10"
                >
                  <Reply className="h-4 w-4 text-[#64748b] dark:text-[#cbd5e1]" /> Reply
                </button>

                {showGroupSenderActions && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleOpenDmWithSender(m, true)}
                      className="flex w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-[#f1f5f9] dark:hover:bg-white/10"
                    >
                      <CornerUpLeft className="h-4 w-4 text-[#64748b] dark:text-[#cbd5e1]" /> Reply privately
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenDmWithSender(m, false)}
                      className="flex w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-[#f1f5f9] dark:hover:bg-white/10"
                    >
                      <MessageSquareText className="h-4 w-4 shrink-0 text-[#64748b] dark:text-[#cbd5e1]" />
                      <span className="truncate">Message {m.senderName}</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => void handleCopyMessage(m)}
                  className="flex w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-[#f1f5f9] dark:hover:bg-white/10"
                >
                  <Copy className="h-4 w-4 text-[#64748b] dark:text-[#cbd5e1]" /> Copy
                </button>

                <button
                  type="button"
                  onClick={() => setShowReactRow((v) => !v)}
                  className="flex w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-[#f1f5f9] dark:hover:bg-white/10"
                >
                  <Smile className="h-4 w-4 text-[#64748b] dark:text-[#cbd5e1]" /> React
                </button>

                {showReactRow && (
                  <div className="mx-2 my-1 flex items-center justify-between rounded-full bg-[#f1f5f9] px-2 py-1 dark:bg-[#131a20]">
                    {QUICK_REACTIONS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => void handleReactMessage(m, em)}
                        className="rounded-full p-1 text-[16px] transition hover:scale-125"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setForwardMsg(m);
                    setForwardTargets([]);
                    setForwardSearch('');
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-[#f1f5f9] dark:hover:bg-white/10"
                >
                  <Forward className="h-4 w-4 text-[#64748b] dark:text-[#cbd5e1]" /> Forward
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setBroadcastText(m.text);
                    setBroadcastRecipients([]);
                    setBroadcastSearch('');
                    setShowBroadcast(true);
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-[#f1f5f9] dark:hover:bg-white/10"
                >
                  <Radio className="h-4 w-4 text-[#64748b] dark:text-[#cbd5e1]" /> New business broadcast
                </button>

                <button
                  type="button"
                  onClick={() => void handleTogglePin(m)}
                  className="flex w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-[#f1f5f9] dark:hover:bg-white/10"
                >
                  {isPinned ? (
                    <PinOff className="h-4 w-4 text-[#64748b] dark:text-[#cbd5e1]" />
                  ) : (
                    <Pin className="h-4 w-4 text-[#64748b] dark:text-[#cbd5e1]" />
                  )}
                  {isPinned ? 'Unpin' : 'Pin'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleToggleStar(m)}
                  className="flex w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-[#f1f5f9] dark:hover:bg-white/10"
                >
                  <Star className={`h-4 w-4 ${isStarred ? 'fill-amber-400 text-amber-400' : 'text-[#64748b] dark:text-[#cbd5e1]'}`} />
                  {isStarred ? 'Unstar' : 'Star'}
                </button>

                <div className="my-1 border-t border-[#e3e9ee] dark:border-white/10" />

                {!mine && (
                  <button
                    type="button"
                    onClick={() => {
                      setReportMsg(m);
                      setReportReason('');
                      setContextMenu(null);
                    }}
                    className="flex w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-[#f1f5f9] dark:hover:bg-white/10"
                  >
                    <ThumbsDown className="h-4 w-4 text-[#64748b] dark:text-[#cbd5e1]" /> Report
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setDeleteMsg(m);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-3 px-4 py-2 text-left text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
            >
              <Trash2 className="h-4 w-4" /> Delete
            </button>
          </div>
        );
      })()}

      {/* Forward Message Modal */}
      {forwardMsg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4">
          <form onSubmit={handleConfirmForward} className="card-surface w-full max-w-md space-y-3 p-5">
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <h3 className="text-sm font-bold text-[#16232e]">Forward Message</h3>
              <button type="button" onClick={() => setForwardMsg(null)} className="rounded p-1 text-[#738391] hover:bg-[#f1f5f9]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-xl border border-[#e3e9ee] bg-[#f8fafb] px-3 py-2 text-[11.5px] text-[#334155] dark:border-[#2a3b4c] dark:bg-[#13202c] dark:text-[#cbd5e1]">
              <div className="truncate">{forwardMsg.text}</div>
            </div>
            <input
              type="text"
              value={forwardSearch}
              onChange={(e) => setForwardSearch(e.target.value)}
              placeholder="Search colleagues or groups..."
              className="field-input"
            />
            <div className="max-h-56 divide-y divide-[#edf1f4] overflow-y-auto rounded-xl border border-[#e8edf1]">
              {groups
                .filter((g) => !forwardSearch.trim() || g.name.toLowerCase().includes(forwardSearch.toLowerCase()))
                .map((g) => (
                  <label key={g.id} className="flex cursor-pointer items-center justify-between px-3 py-2 text-xs hover:bg-[#f8fafb]">
                    <span className="font-semibold text-[#16232e]">{g.name} <span className="font-normal text-[#738391]">(Group)</span></span>
                    <input
                      type="checkbox"
                      checked={forwardTargets.includes(g.id)}
                      onChange={(e) =>
                        setForwardTargets((prev) =>
                          e.target.checked ? [...prev, g.id] : prev.filter((id) => id !== g.id)
                        )
                      }
                    />
                  </label>
                ))}
              {colleagues
                .filter((c) => !forwardSearch.trim() || c.displayName.toLowerCase().includes(forwardSearch.toLowerCase()))
                .map((c) => {
                  const tid = dmThreadId(user.uid, c.uid);
                  return (
                    <label key={c.uid} className="flex cursor-pointer items-center justify-between px-3 py-2 text-xs hover:bg-[#f8fafb]">
                      <span className="font-semibold text-[#16232e]">{c.displayName}</span>
                      <input
                        type="checkbox"
                        checked={forwardTargets.includes(tid)}
                        onChange={(e) =>
                          setForwardTargets((prev) =>
                            e.target.checked ? [...prev, tid] : prev.filter((id) => id !== tid)
                          )
                        }
                      />
                    </label>
                  );
                })}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setForwardMsg(null)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={forwardBusy || forwardTargets.length === 0} className="btn-primary">
                <Forward className="h-3.5 w-3.5" /> {forwardBusy ? 'Sending…' : `Forward (${forwardTargets.length})`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New Business Broadcast Modal */}
      {showBroadcast && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4">
          <form onSubmit={handleConfirmBroadcast} className="card-surface w-full max-w-md space-y-3 p-5">
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-[#16232e]">New Business Broadcast</h3>
                <p className="text-[11px] text-[#738391]">Sends this message separately to each selected colleague.</p>
              </div>
              <button type="button" onClick={() => setShowBroadcast(false)} className="rounded p-1 text-[#738391] hover:bg-[#f1f5f9]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              required
              rows={3}
              value={broadcastText}
              onChange={(e) => setBroadcastText(e.target.value)}
              placeholder="Write broadcast message..."
              className="field-input"
            />
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={broadcastSearch}
                onChange={(e) => setBroadcastSearch(e.target.value)}
                placeholder="Search colleagues..."
                className="field-input flex-1"
              />
              <button
                type="button"
                onClick={() => setBroadcastRecipients(colleagues.map((c) => c.uid))}
                className="btn-secondary py-1.5 text-[10.5px]"
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setBroadcastRecipients([])}
                className="btn-secondary py-1.5 text-[10.5px]"
              >
                Clear
              </button>
            </div>
            <div className="max-h-48 divide-y divide-[#edf1f4] overflow-y-auto rounded-xl border border-[#e8edf1]">
              {colleagues
                .filter((c) => !broadcastSearch.trim() || c.displayName.toLowerCase().includes(broadcastSearch.toLowerCase()))
                .map((c) => (
                  <label key={c.uid} className="flex cursor-pointer items-center justify-between px-3 py-2 text-xs hover:bg-[#f8fafb]">
                    <span className="font-semibold text-[#16232e]">{c.displayName}</span>
                    <input
                      type="checkbox"
                      checked={broadcastRecipients.includes(c.uid)}
                      onChange={(e) =>
                        setBroadcastRecipients((prev) =>
                          e.target.checked ? [...prev, c.uid] : prev.filter((id) => id !== c.uid)
                        )
                      }
                    />
                  </label>
                ))}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowBroadcast(false)} className="btn-secondary">Cancel</button>
              <button
                type="submit"
                disabled={broadcastBusy || !broadcastText.trim() || broadcastRecipients.length === 0}
                className="btn-primary"
              >
                <Radio className="h-3.5 w-3.5" /> {broadcastBusy ? 'Sending…' : `Send (${broadcastRecipients.length})`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Report Message Modal (Compulsory Reason -> Admin notified) */}
      {reportMsg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4">
          <form onSubmit={handleConfirmReport} className="card-surface w-full max-w-md space-y-3 p-5">
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-[#16232e]">Report Message</h3>
                <p className="text-[11px] text-[#738391]">Admin will be notified with your reason.</p>
              </div>
              <button type="button" onClick={() => setReportMsg(null)} className="rounded p-1 text-[#738391] hover:bg-[#f1f5f9]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-xl border border-[#e3e9ee] bg-[#f8fafb] px-3 py-2 text-[11.5px] dark:border-[#2a3b4c] dark:bg-[#13202c]">
              <div className="font-bold text-[#4e6c87] dark:text-[#93c5fd]">{reportMsg.senderName}</div>
              <div className="mt-0.5 text-[#334155] dark:text-[#cbd5e1]">{reportMsg.text}</div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Reason (required)</label>
              <textarea
                required
                minLength={3}
                rows={3}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Explain why you are reporting this message..."
                className="field-input"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setReportMsg(null)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={reportBusy || reportReason.trim().length < 3} className="rounded-full bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50">
                {reportBusy ? 'Reporting…' : 'Report to Admin'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Message Modal */}
      {deleteMsg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4">
          <div className="card-surface w-full max-w-sm space-y-3 p-5">
            <h3 className="text-sm font-bold text-[#16232e]">Delete message?</h3>
            <p className="text-xs text-[#738391]">
              Choose whether to hide this message only for you or delete it for everyone in this chat.
            </p>
            <div className="flex flex-col gap-2 pt-1">
              {!deleteMsg.deletedForEveryone && (deleteMsg.senderUid === user.uid || user.role === 'admin') && (
                <button
                  type="button"
                  disabled={deleteBusy}
                  onClick={() => void handleDeleteMessage('everyone')}
                  className="w-full rounded-full bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  Delete for everyone
                </button>
              )}
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void handleDeleteMessage('me')}
                className="w-full rounded-full border border-[#dce3e9] bg-white px-4 py-2 text-xs font-semibold text-[#16232e] hover:bg-[#f4f7f9] disabled:opacity-50 dark:border-[#334a5e] dark:bg-[#1b2936] dark:text-[#f1f5f9]"
              >
                Delete for me
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteMsg(null)}
                className="w-full rounded-full px-4 py-1.5 text-xs font-semibold text-[#738391] hover:bg-[#f4f7f9] dark:hover:bg-white/10"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Starred Messages Modal */}
      {showStarred && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4">
          <div className="card-surface w-full max-w-lg space-y-3 p-5">
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <div className="flex items-center gap-2">
                <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                <h3 className="text-sm font-bold text-[#16232e]">Starred Messages ({starredMessages.length})</h3>
              </div>
              <button type="button" onClick={() => setShowStarred(false)} className="rounded p-1 text-[#738391] hover:bg-[#f1f5f9]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {starredMessages.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#738391]">
                  No starred messages yet. Right-click any message and choose Star.
                </div>
              ) : (
                starredMessages.map((sm) => (
                  <div
                    key={sm.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-[#e8edf1] bg-[#fafbfc] p-3 text-xs dark:border-[#2a3b4c] dark:bg-[#13202c]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const title = threadTitleFor(sm.threadId);
                        const subtitle = sm.threadId.startsWith('dm_')
                          ? 'Direct Message'
                          : `${groups.find((g) => g.id === sm.threadId)?.memberUids.length || 0} members`;
                        selectThread({ id: sm.threadId, title, subtitle });
                        setShowStarred(false);
                        window.setTimeout(() => scrollToMessage(sm.id), 180);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="text-[10.5px] font-bold text-[#4e6c87] dark:text-[#93c5fd]">
                        {sm.senderName} · {threadTitleFor(sm.threadId)}
                      </div>
                      <div className="mt-1 whitespace-pre-wrap break-words text-[#16232e] dark:text-[#e2e8f0]">{sm.text}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleStar(sm)}
                      title="Unstar"
                      className="rounded p-1 text-amber-500 hover:bg-amber-50 dark:hover:bg-white/10"
                    >
                      <Star className="h-3.5 w-3.5 fill-amber-400" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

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
