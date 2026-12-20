import React, {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import PropTypes from 'prop-types';
import {
  fetchMessages,
  fetchMyConversations,
  leaveConversation,
  searchContacts,
  sendMessage,
  startDirectConversation,
} from './inboxApi';
import './Inbox.css';

/**
 * Inbox — dashboard messaging panel, connected to the Rails API.
 *
 *  - Groups tab: one group chat per course. Students join it automatically
 *    when they enroll; the course mentor is always a member and welcomes them.
 *    The ⋮ menu in a group shows its members (message any of them privately)
 *    and lets students leave the group.
 *  - Chats tab: private 1-to-1 chats. "+" finds anyone with an account by name.
 *  - New messages arrive by polling (thread every 5s, list every 15s),
 *    paused while the browser tab is hidden.
 *  - Unread state is tracked per browser (the backend does not store it).
 *  - People show their profile picture; without one, the first letter of their name.
 */

const THREAD_POLL_MS = 5000;
const LIST_POLL_MS = 15000;
const SEARCH_DELAY_MS = 300;
const NOTICE_MS = 4000;
const LAST_SEEN_KEY = 'inbox:lastSeen';
const SKELETON_ROWS = [1, 2, 3];

// --- Date helpers --------------------------------------------------------

const isSameDay = (a, b) => a.toDateString() === b.toDateString();

const dayBefore = (date) => {
  const copy = new Date(date);
  copy.setDate(copy.getDate() - 1);
  return copy;
};

/** "14:05" */
const formatClock = (date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Divider label above a day's messages: "Today", "Yesterday", "26 Nov 2026". */
const formatDay = (date) => {
  const now = new Date();
  if (isSameDay(date, now)) return 'Today';
  if (isSameDay(date, dayBefore(now))) return 'Yesterday';
  return date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
};

/** Time in the conversation list: "14:05" today, "Yesterday", otherwise "26 Nov". */
const formatListTime = (iso) => {
  const date = new Date(iso);
  const now = new Date();
  if (isSameDay(date, now)) return formatClock(date);
  if (isSameDay(date, dayBefore(now))) return 'Yesterday';
  return date.toLocaleDateString([], { day: '2-digit', month: 'short' });
};

// --- Other helpers -------------------------------------------------------

const fullName = (user) => `${user.first_name || ''} ${user.last_name || ''}`.trim();

/** Full name, or "Member" when the user has no name saved. */
const displayName = (user) => fullName(user) || 'Member';

/** { [conversationId]: ISO time of the newest message the user has seen } */
const readLastSeen = () => {
  try {
    return JSON.parse(localStorage.getItem(LAST_SEEN_KEY)) || {};
  } catch (e) {
    return {};
  }
};

const writeLastSeen = (conversationId, createdAt) => {
  try {
    const seen = readLastSeen();
    seen[conversationId] = createdAt;
    localStorage.setItem(LAST_SEEN_KEY, JSON.stringify(seen));
  } catch (e) {
    // Storage unavailable (private mode); unread badges just won't persist.
  }
};

/** Turn an axios error into a message for the user. */
const errorMessage = (error, fallback) => {
  if (error.response && error.response.status === 401) {
    return 'Your session has expired. Please log in again.';
  }
  const data = (error.response && error.response.data) || {};
  if (data.error) return data.error;
  if (Array.isArray(data.errors) && data.errors.length) return data.errors.join(', ');
  return fallback;
};

/** API message -> bubble shape used by the UI. */
const toUiMessage = (message, myId) => {
  // Works whether the API sends { user: {..} } or only user_id
  const sender = message.user || { id: message.user_id };
  const date = new Date(message.created_at);
  return {
    id: message.id,
    senderId: sender.id,
    from: sender.id === myId ? 'me' : 'them',
    sender: displayName(sender),
    text: message.body || '',
    files: message.files || [],
    time: formatClock(date),
    dayKey: date.toDateString(),
    dayLabel: formatDay(date),
  };
};

/** "You: " for my messages, "John: " in groups, nothing in private chats. */
const getPreviewPrefix = (last, myId, participants, isGroup) => {
  if (last.user_id === myId) return 'You: ';
  if (!isGroup) return '';
  const author = participants.find((person) => person.id === last.user_id);
  return author && author.first_name ? `${author.first_name}: ` : '';
};

/** API conversation -> list-row shape used by the UI. */
const toUiConversation = (conversation, myId, lastSeen) => {
  const last = conversation.last_message;
  const isGroup = conversation.type === 'group';
  const participants = conversation.participants || [];
  const seenAt = lastSeen[conversation.id];
  const isUnread = Boolean(last)
    && last.user_id !== myId
    && (!seenAt || new Date(last.created_at) > new Date(seenAt));

  return {
    id: conversation.id,
    type: isGroup ? 'group' : 'dm',
    name: conversation.name,
    courseId: conversation.course_id,
    courseName: conversation.course_name,
    ownerId: conversation.owner_id,
    avatarUrl: conversation.avatar_url || null,
    members: conversation.members,
    participants,
    unread: isUnread ? 1 : 0,
    lastMessage: last
      ? {
        preview: `${getPreviewPrefix(last, myId, participants, isGroup)}${last.body || 'Attachment'}`,
        time: formatListTime(last.created_at),
      }
      : null,
  };
};

const getThreadSubtitle = (conversation) => {
  if (!conversation) return '';
  if (conversation.type === 'group') return `Course group · ${conversation.members} members`;
  return conversation.courseName ? `Direct message · ${conversation.courseName}` : 'Direct message';
};

/**
 * Thread messages + a date divider before each new day.
 * "continued" = same sender as the message before (same day), so the
 * sender name is not repeated and the bubbles sit closer together.
 */
const buildThreadItems = (messages) => {
  const items = [];
  messages.forEach((msg, index) => {
    const prev = messages[index - 1];
    const isNewDay = !prev || prev.dayKey !== msg.dayKey;
    if (isNewDay) items.push({ kind: 'day', key: `day-${msg.dayKey}`, label: msg.dayLabel });
    items.push({
      kind: 'message',
      key: `msg-${msg.id}`,
      msg,
      continued: !isNewDay && prev.senderId === msg.senderId,
    });
  });
  return items;
};

/** Members in display order: mentor first, then you, then everyone else A–Z. */
const sortMembers = (members, ownerId, myId) => {
  const rank = (person) => {
    if (person.id === ownerId) return 0;
    if (person.id === myId) return 1;
    return 2;
  };
  return [...members].sort(
    (a, b) => rank(a) - rank(b) || displayName(a).localeCompare(displayName(b)),
  );
};

const personShape = PropTypes.shape({
  id: PropTypes.number.isRequired,
  first_name: PropTypes.string,
  last_name: PropTypes.string,
  avatar_url: PropTypes.string,
});

// --- Small components ----------------------------------------------------

/** Three vertical dots (⋮) */
const DotsIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <circle cx="12" cy="5" r="2" fill="currentColor" />
    <circle cx="12" cy="12" r="2" fill="currentColor" />
    <circle cx="12" cy="19" r="2" fill="currentColor" />
  </svg>
);

/**
 * Profile picture, or the first letter of the name when there is no picture
 * (or it fails to load). Groups are rounded squares, people are circles.
 */
const Avatar = ({
  name, src, size, hasUnread, isGroup,
}) => {
  // The URL that failed to load, so we fall back to the letter for it.
  // A new URL (e.g. the user uploads a new picture) gets a fresh try.
  const [failedSrc, setFailedSrc] = useState(null);
  const showImage = Boolean(src) && src !== failedSrc;

  const classes = [
    'inbox-avatar',
    size === 'sm' && 'avatar-sm',
    isGroup && 'avatar-group',
    hasUnread && 'avatar-unread',
    showImage && 'has-image',
  ].filter(Boolean).join(' ');

  return (
    <span className={classes} aria-hidden="true">
      {showImage ? (
        <img
          className="inbox-avatar-img"
          src={src}
          alt=""
          loading="lazy"
          draggable="false"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        (name || '?').charAt(0).toUpperCase()
      )}
    </span>
  );
};

Avatar.propTypes = {
  name: PropTypes.string.isRequired,
  src: PropTypes.string,
  size: PropTypes.oneOf(['sm', 'md']),
  hasUnread: PropTypes.bool,
  isGroup: PropTypes.bool,
};

Avatar.defaultProps = {
  src: null,
  size: 'md',
  hasUnread: false,
  isGroup: false,
};

/** Small pill showing an unread count. Renders nothing when zero. */
const UnreadBadge = ({ count }) => {
  if (!count) return null;
  return <span className="inbox-unread-badge">{count}</span>;
};

UnreadBadge.propTypes = {
  count: PropTypes.number.isRequired,
};

/** Grey shimmering placeholder rows shown during the first load. */
const ListSkeleton = () => (
  <div className="inbox-skeleton">
    <span className="inbox-sr-only">Loading conversations...</span>
    {SKELETON_ROWS.map((row) => (
      <div key={row} className="inbox-skeleton-row" aria-hidden="true">
        <span className="inbox-skeleton-avatar" />
        <span className="inbox-skeleton-lines">
          <span className="inbox-skeleton-line" />
          <span className="inbox-skeleton-line short" />
        </span>
      </div>
    ))}
  </div>
);

/** ⋮ button in a group chat header, with a small dropdown menu. */
const GroupMenu = ({
  memberCount, canLeave, onShowMembers, onLeave,
}) => {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef(null);

  // Close the menu on a click outside it, or on Escape
  useEffect(() => {
    if (!open) return undefined;

    const handlePointerDown = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) setOpen(false);
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  /** Close the menu, then run the chosen action. */
  const choose = (action) => {
    setOpen(false);
    action();
  };

  return (
    <div className="inbox-menu" ref={wrapperRef}>
      <button
        type="button"
        className={`inbox-menu-btn${open ? ' is-open' : ''}`}
        onClick={() => setOpen((value) => !value)}
        aria-label="Group options"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <DotsIcon />
      </button>

      {open && (
        <div className="inbox-menu-list" role="menu">
          <button
            type="button"
            role="menuitem"
            className="inbox-menu-item"
            onClick={() => choose(onShowMembers)}
          >
            <span className="inbox-menu-icon" aria-hidden="true">👥</span>
            <span className="inbox-menu-text">
              <span className="inbox-menu-label">Members</span>
              <span className="inbox-menu-hint">See who is here · message privately</span>
            </span>
            <span className="inbox-menu-count">{memberCount}</span>
          </button>

          {canLeave && (
            <>
              <span className="inbox-menu-divider" aria-hidden="true" />
              <button
                type="button"
                role="menuitem"
                className="inbox-menu-item is-danger"
                onClick={() => choose(onLeave)}
              >
                <span className="inbox-menu-icon" aria-hidden="true">🚪</span>
                <span className="inbox-menu-text">
                  <span className="inbox-menu-label">Leave group</span>
                </span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};

GroupMenu.propTypes = {
  memberCount: PropTypes.number.isRequired,
  canLeave: PropTypes.bool.isRequired,
  onShowMembers: PropTypes.func.isRequired,
  onLeave: PropTypes.func.isRequired,
};

/** Full-panel list of a group's members, each with a "Message" button. */
const MembersPanel = ({
  groupName, members, ownerId, myId, busyId, error, onClose, onMessage,
}) => {
  const backRef = useRef(null);

  // Move keyboard focus into the panel when it opens (once)
  useEffect(() => {
    if (backRef.current) backRef.current.focus();
  }, []);

  // Escape closes the panel
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const sorted = useMemo(() => sortMembers(members, ownerId, myId), [members, ownerId, myId]);

  return (
    <div className="inbox-sheet" role="dialog" aria-label={`Members of ${groupName}`}>
      <div className="inbox-thread-header">
        <button
          ref={backRef}
          type="button"
          className="inbox-back-btn"
          onClick={onClose}
          aria-label="Back to chat"
        >
          ‹
        </button>
        <div className="inbox-thread-titles">
          <span className="inbox-thread-name">Members</span>
          <span className="inbox-thread-subtitle">
            {`${groupName} · ${members.length} ${members.length === 1 ? 'person' : 'people'}`}
          </span>
        </div>
      </div>

      {error && <div className="inbox-error" role="alert">{error}</div>}

      <ul className="inbox-member-list">
        {sorted.map((person) => {
          const isMe = person.id === myId;
          const isMentor = person.id === ownerId;
          const name = displayName(person);

          return (
            <li key={person.id} className="inbox-member">
              <Avatar name={name} src={person.avatar_url} />
              <span className="inbox-member-body">
                <span className="inbox-member-name">
                  {name}
                  {isMe && <span className="inbox-member-you"> (you)</span>}
                </span>
                {isMentor && <span className="inbox-chip">Mentor</span>}
              </span>
              {!isMe && (
                <button
                  type="button"
                  className="inbox-member-action"
                  onClick={() => onMessage(person)}
                  disabled={busyId !== null}
                  aria-label={`Message ${name} privately`}
                >
                  {busyId === person.id ? 'Opening…' : 'Message'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

MembersPanel.propTypes = {
  groupName: PropTypes.string.isRequired,
  members: PropTypes.arrayOf(personShape).isRequired,
  ownerId: PropTypes.number,
  myId: PropTypes.number,
  busyId: PropTypes.number,
  error: PropTypes.string,
  onClose: PropTypes.func.isRequired,
  onMessage: PropTypes.func.isRequired,
};

MembersPanel.defaultProps = {
  ownerId: null,
  myId: null,
  busyId: null,
  error: null,
};

/** "Leave <group>?" confirmation dialog. */
const LeaveGroupDialog = ({
  groupName, leaving, error, onCancel, onConfirm,
}) => {
  const cancelRef = useRef(null);

  // Focus "Cancel" first, so Enter never leaves the group by accident
  useEffect(() => {
    if (cancelRef.current) cancelRef.current.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !leaving) onCancel();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [leaving, onCancel]);

  return (
    <div className="inbox-dialog-backdrop">
      <div
        className="inbox-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="inbox-leave-title"
        aria-describedby="inbox-leave-text"
      >
        <span className="inbox-dialog-icon" aria-hidden="true">🚪</span>
        <h4 id="inbox-leave-title" className="inbox-dialog-title">
          {`Leave ${groupName}?`}
        </h4>
        <p id="inbox-leave-text" className="inbox-dialog-text">
          You will stop receiving messages from this group. You stay enrolled in the course.
        </p>

        {error && <div className="inbox-error" role="alert">{error}</div>}

        <div className="inbox-dialog-actions">
          <button
            ref={cancelRef}
            type="button"
            className="inbox-dialog-btn"
            onClick={onCancel}
            disabled={leaving}
          >
            Cancel
          </button>
          <button
            type="button"
            className="inbox-dialog-btn is-danger"
            onClick={onConfirm}
            disabled={leaving}
          >
            {leaving ? 'Leaving…' : 'Leave group'}
          </button>
        </div>
      </div>
    </div>
  );
};

LeaveGroupDialog.propTypes = {
  groupName: PropTypes.string.isRequired,
  leaving: PropTypes.bool.isRequired,
  error: PropTypes.string,
  onCancel: PropTypes.func.isRequired,
  onConfirm: PropTypes.func.isRequired,
};

LeaveGroupDialog.defaultProps = {
  error: null,
};

// --- Main component ------------------------------------------------------

const Inbox = () => {
  const [conversations, setConversations] = useState([]);
  const [myId, setMyId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState(null);
  const [notice, setNotice] = useState(null); // e.g. "You left Test."

  const [activeTab, setActiveTab] = useState('chats');
  const [search, setSearch] = useState('');

  const [openId, setOpenId] = useState(null);
  const [threadMessages, setThreadMessages] = useState([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadError, setThreadError] = useState(null);

  // Group extras: which overlay is open ('members' | 'leave' | null)
  const [sheet, setSheet] = useState(null);
  const [memberBusyId, setMemberBusyId] = useState(null);
  const [memberError, setMemberError] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState(null);

  // Compose window ("+")
  const [composeOpen, setComposeOpen] = useState(false);
  const [recipient, setRecipient] = useState(null); // { id, name, avatarUrl }
  const [peopleQuery, setPeopleQuery] = useState('');
  const [peopleResults, setPeopleResults] = useState([]);
  const [peopleLoading, setPeopleLoading] = useState(false);
  const [peopleError, setPeopleError] = useState(null);
  const [messageText, setMessageText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);

  const threadEndRef = useRef(null);
  const peopleInputRef = useRef(null);
  const composeTextRef = useRef(null);
  // true once the tab was picked (automatically after the first load, or by a click)
  const tabChosenRef = useRef(false);

  const openConversation = conversations.find((c) => c.id === openId) || null;
  const isGroupOpen = Boolean(openConversation) && openConversation.type === 'group';
  const canLeaveOpenGroup = isGroupOpen && openConversation.ownerId !== myId;
  const hasPeopleQuery = peopleQuery.trim() !== '';

  // Load (or refresh) the conversation list
  const loadConversations = useCallback(async () => {
    try {
      const data = await fetchMyConversations();
      const lastSeen = readLastSeen();
      setMyId(data.current_user_id);
      setConversations(
        data.conversations.map((c) => toUiConversation(c, data.current_user_id, lastSeen)),
      );
      setListError(null);
    } catch (error) {
      setListError(errorMessage(error, 'Could not load conversations.'));
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load + refresh every LIST_POLL_MS (skipped while the browser tab is hidden)
  useEffect(() => {
    loadConversations();

    const timer = setInterval(() => {
      if (!document.hidden) loadConversations();
    }, LIST_POLL_MS);

    // Coming back to the browser tab: refresh right away
    const handleVisibility = () => {
      if (!document.hidden) loadConversations();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [loadConversations]);

  // Load the open thread + refresh it every THREAD_POLL_MS
  useEffect(() => {
    if (!openId || myId === null) return undefined;

    let cancelled = false;

    const loadThread = async () => {
      try {
        const data = await fetchMessages(openId);
        if (cancelled) return;

        setThreadMessages(data.map((m) => toUiMessage(m, myId)));
        setThreadError(null);

        // Mark everything up to the newest message as seen
        if (data.length) writeLastSeen(openId, data[data.length - 1].created_at);
        setConversations((prev) => prev.map(
          (c) => (c.id === openId ? { ...c, unread: 0 } : c),
        ));
      } catch (error) {
        if (!cancelled) setThreadError(errorMessage(error, 'Could not load messages.'));
      } finally {
        if (!cancelled) setThreadLoading(false);
      }
    };

    loadThread();
    const timer = setInterval(() => {
      if (!document.hidden) loadThread();
    }, THREAD_POLL_MS);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [openId, myId]);

  // Auto-scroll the thread to the newest message
  useEffect(() => {
    if (openId && threadEndRef.current) {
      threadEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [openId, threadMessages.length]);

  // Compose: focus the search field, or the message box once a person is picked
  useEffect(() => {
    if (!composeOpen) return;
    const target = recipient ? composeTextRef.current : peopleInputRef.current;
    if (target) target.focus();
  }, [composeOpen, recipient]);

  // Hide the "You left …" notice after a few seconds
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // Search people by name, SEARCH_DELAY_MS after the user stops typing
  useEffect(() => {
    const query = peopleQuery.trim();
    if (!composeOpen || recipient || !query) {
      setPeopleResults([]);
      setPeopleLoading(false);
      setPeopleError(null);
      return undefined;
    }

    let cancelled = false;
    setPeopleLoading(true);

    const timer = setTimeout(async () => {
      try {
        const results = await searchContacts(query);
        if (!cancelled) {
          setPeopleResults(results);
          setPeopleError(null);
        }
      } catch (error) {
        if (!cancelled) setPeopleError(errorMessage(error, 'Search failed.'));
      } finally {
        if (!cancelled) setPeopleLoading(false);
      }
    }, SEARCH_DELAY_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [composeOpen, recipient, peopleQuery]);

  // Unread totals per tab (shown on the tab labels)
  const unreadCounts = useMemo(() => {
    const chats = conversations
      .filter((c) => c.type === 'dm')
      .reduce((sum, c) => sum + c.unread, 0);
    const groups = conversations
      .filter((c) => c.type === 'group')
      .reduce((sum, c) => sum + c.unread, 0);
    return { chats, groups, total: chats + groups };
  }, [conversations]);

  // After the first load, open the tab where the news is (only once)
  useEffect(() => {
    if (loading || tabChosenRef.current) return;
    tabChosenRef.current = true;

    const hasChats = conversations.some((c) => c.type === 'dm');
    const hasGroups = conversations.some((c) => c.type === 'group');
    const groupsHaveNews = unreadCounts.groups > 0 && unreadCounts.chats === 0;

    if ((hasGroups && !hasChats) || groupsHaveNews) setActiveTab('groups');
  }, [loading, conversations, unreadCounts]);

  // Conversations for the active tab, filtered by search
  const visibleConversations = useMemo(() => {
    const wantedType = activeTab === 'chats' ? 'dm' : 'group';
    const query = search.trim().toLowerCase();
    return conversations
      .filter((c) => c.type === wantedType)
      .filter((c) => !query || c.name.toLowerCase().includes(query));
  }, [conversations, activeTab, search]);

  // Thread messages with date dividers
  const threadItems = useMemo(() => buildThreadItems(threadMessages), [threadMessages]);

  // { [userId]: profile picture URL } for the people in the open chat
  const avatarById = useMemo(() => {
    const map = new Map();
    if (openConversation) {
      openConversation.participants.forEach((person) => map.set(person.id, person.avatar_url));
    }
    return map;
  }, [openConversation]);

  // People from your course groups: suggestions shown before you type a name
  const courseContacts = useMemo(() => {
    const byId = new Map();
    conversations
      .filter((c) => c.type === 'group')
      .forEach((group) => {
        group.participants.forEach((person) => {
          if (person.id === myId) return;
          const entry = byId.get(person.id) || {
            id: person.id,
            name: displayName(person),
            avatarUrl: person.avatar_url || null,
            courses: [],
          };
          entry.courses.push(group.name);
          byId.set(person.id, entry);
        });
      });
    return [...byId.values()]
      .map((entry) => ({
        id: entry.id,
        name: entry.name,
        avatarUrl: entry.avatarUrl,
        hint: entry.courses.join(', '),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [conversations, myId]);

  // What the compose window lists: suggestions, or search results while typing
  const peopleOptions = useMemo(() => {
    if (!hasPeopleQuery) return courseContacts;
    const hints = new Map(courseContacts.map((c) => [c.id, c.hint]));
    return peopleResults.map((person) => ({
      id: person.id,
      name: displayName(person),
      avatarUrl: person.avatar_url || null,
      hint: hints.get(person.id) || '',
    }));
  }, [hasPeopleQuery, courseContacts, peopleResults]);

  /** Switch tab by hand (stops the automatic tab choice). */
  const handleSelectTab = (tab) => {
    tabChosenRef.current = true;
    setActiveTab(tab);
  };

  /** Retry after a failed list load. */
  const handleRetry = () => {
    setListError(null);
    setLoading(true);
    loadConversations();
  };

  /** Open a conversation's thread. */
  const handleOpenConversation = (id) => {
    setOpenId(id);
    setThreadMessages([]);
    setThreadError(null);
    setSendError(null);
    setThreadLoading(true);
    setSheet(null);
    setMemberError(null);
    setLeaveError(null);
  };

  /** Back from thread view to the list. */
  const handleBack = () => {
    setOpenId(null);
    setThreadMessages([]);
    setSendError(null);
    setSheet(null);
  };

  /** Close the members panel / leave dialog (stable, so child effects don't re-run). */
  const handleCloseSheet = useCallback(() => {
    setSheet(null);
    setMemberError(null);
    setLeaveError(null);
  }, []);

  /** "Message" next to a group member: open (or create) your private chat with them. */
  const handleMessageMember = async (person) => {
    setMemberBusyId(person.id);
    setMemberError(null);
    try {
      const conversation = await startDirectConversation(person.id);
      await loadConversations();
      handleSelectTab('chats');
      handleOpenConversation(conversation.id);
    } catch (error) {
      setMemberError(errorMessage(error, 'Could not open the chat.'));
    } finally {
      setMemberBusyId(null);
    }
  };

  /** "Leave group" confirmed. */
  const handleConfirmLeave = async () => {
    if (!openConversation) return;
    const { id, name } = openConversation;

    setLeaving(true);
    setLeaveError(null);
    try {
      await leaveConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      setSheet(null);
      setOpenId(null);
      setThreadMessages([]);
      setNotice(`You left ${name}.`);
      loadConversations();
    } catch (error) {
      setLeaveError(errorMessage(error, 'Could not leave the group.'));
    } finally {
      setLeaving(false);
    }
  };

  /** Open the Gmail-style compose window. */
  const handleOpenCompose = () => {
    setComposeOpen(true);
    setRecipient(null);
    setPeopleQuery('');
    setSendError(null);
  };

  /** Close compose and discard the draft. */
  const handleCloseCompose = () => {
    setComposeOpen(false);
    setRecipient(null);
    setPeopleQuery('');
    setMessageText('');
    setSendError(null);
  };

  /** Pick who the new message goes to. */
  const handlePickRecipient = (person) => {
    setRecipient({ id: person.id, name: person.name, avatarUrl: person.avatarUrl });
    setPeopleQuery('');
    setSendError(null);
  };

  const hasText = messageText.trim() !== '';
  const canSend = !sending && hasText && (Boolean(openConversation) || Boolean(recipient));

  const handleSend = async () => {
    if (!canSend) return;
    const text = messageText.trim();
    setSending(true);
    setSendError(null);

    try {
      if (openConversation) {
        // Reply inside the open thread
        const saved = await sendMessage(openConversation.id, text);
        setThreadMessages((prev) => [...prev, toUiMessage(saved, myId)]);
        setMessageText('');
        loadConversations();
      } else if (recipient) {
        // New private message from the compose window (reuses an existing chat)
        const conversation = await startDirectConversation(recipient.id);
        await sendMessage(conversation.id, text);

        handleCloseCompose();
        await loadConversations();
        handleSelectTab('chats');
        handleOpenConversation(conversation.id);
      }
    } catch (error) {
      setSendError(errorMessage(error, 'Message could not be sent.'));
    } finally {
      setSending(false);
    }
  };

  // Enter sends, Shift+Enter makes a new line, Escape closes compose
  const handleMessageKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
    if (e.key === 'Escape' && composeOpen) {
      handleCloseCompose();
    }
  };

  // In the "To" search: Enter picks the first person, Escape closes compose
  const handlePeopleKeyDown = (e) => {
    if (e.key === 'Escape') {
      handleCloseCompose();
      return;
    }
    if (e.key === 'Enter' && peopleOptions.length > 0) {
      e.preventDefault();
      handlePickRecipient(peopleOptions[0]);
    }
  };

  let emptyListText = activeTab === 'groups'
    ? 'No groups yet. Enroll in a course to join its group chat.'
    : 'No chats yet. Tap + to message anyone.';
  if (search.trim()) emptyListText = `No conversations match "${search.trim()}".`;

  let peopleNote = null;
  if (!peopleLoading && !peopleError && peopleOptions.length === 0) {
    peopleNote = hasPeopleQuery
      ? 'No one found with that name.'
      : 'Type a name to find anyone with an account.';
  }

  return (
    <div className="inbox inbox-panel">
      {openConversation ? (
        /* ============ THREAD VIEW ============ */
        <>
          <div className="inbox-thread-header">
            <button
              type="button"
              className="inbox-back-btn"
              onClick={handleBack}
              aria-label="Back to inbox"
            >
              ‹
            </button>
            <Avatar
              name={openConversation.name}
              src={openConversation.avatarUrl}
              isGroup={isGroupOpen}
            />
            <div className="inbox-thread-titles">
              <span className="inbox-thread-name">{openConversation.name}</span>
              <span className="inbox-thread-subtitle">{getThreadSubtitle(openConversation)}</span>
            </div>
            {isGroupOpen && (
              <GroupMenu
                memberCount={openConversation.members}
                canLeave={canLeaveOpenGroup}
                onShowMembers={() => setSheet('members')}
                onLeave={() => setSheet('leave')}
              />
            )}
          </div>

          <div className="inbox-thread">
            {threadError && <div className="inbox-error" role="alert">{threadError}</div>}
            {threadLoading && threadMessages.length === 0 && (
              <div className="inbox-empty">Loading messages...</div>
            )}
            {!threadLoading && !threadError && threadMessages.length === 0 && (
              <div className="inbox-empty">
                <span className="inbox-empty-icon" aria-hidden="true">👋</span>
                No messages yet. Say hello!
              </div>
            )}

            {threadItems.map((item) => {
              if (item.kind === 'day') {
                return (
                  <div key={item.key} className="inbox-day-divider">
                    <span>{item.label}</span>
                  </div>
                );
              }

              const { msg, continued } = item;
              const showSender = isGroupOpen && msg.from === 'them' && !continued;
              const rowClasses = [
                'inbox-bubble-row',
                msg.from === 'me' ? 'from-me' : 'from-them',
                continued && 'is-continued',
              ].filter(Boolean).join(' ');

              return (
                <div key={item.key} className={rowClasses}>
                  {/* Their picture next to the first message of each run */}
                  {msg.from === 'them' && (
                    <span className="inbox-bubble-avatar">
                      {!continued && (
                        <Avatar name={msg.sender} src={avatarById.get(msg.senderId)} size="sm" />
                      )}
                    </span>
                  )}
                  <div className="inbox-bubble">
                    {showSender && <span className="inbox-bubble-sender">{msg.sender}</span>}
                    {msg.text && <span className="inbox-bubble-text">{msg.text}</span>}
                    {msg.files.map((file) => (
                      <a
                        key={file.id}
                        className="inbox-bubble-file"
                        href={file.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        📎
                        {' '}
                        {file.filename}
                      </a>
                    ))}
                    <span className="inbox-bubble-time">{msg.time}</span>
                  </div>
                </div>
              );
            })}
            <div ref={threadEndRef} />
          </div>

          <div className="inbox-composer">
            {sendError && <div className="inbox-error" role="alert">{sendError}</div>}
            <div className="inbox-composer-row">
              <textarea
                className="inbox-input inbox-textarea"
                placeholder={`Message ${openConversation.name}...`}
                rows={2}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                onKeyDown={handleMessageKeyDown}
                aria-label="Message"
              />
              <button
                type="button"
                className="inbox-send-btn"
                onClick={handleSend}
                disabled={!canSend}
                aria-label={sending ? 'Sending' : 'Send message'}
              >
                {sending ? '…' : '➤'}
              </button>
            </div>
          </div>

          {isGroupOpen && sheet === 'members' && (
            <MembersPanel
              groupName={openConversation.name}
              members={openConversation.participants}
              ownerId={openConversation.ownerId}
              myId={myId}
              busyId={memberBusyId}
              error={memberError}
              onClose={handleCloseSheet}
              onMessage={handleMessageMember}
            />
          )}

          {isGroupOpen && sheet === 'leave' && (
            <LeaveGroupDialog
              groupName={openConversation.name}
              leaving={leaving}
              error={leaveError}
              onCancel={handleCloseSheet}
              onConfirm={handleConfirmLeave}
            />
          )}
        </>
      ) : (
        /* ============ LIST VIEW ============ */
        <>
          <div className="inbox-header">
            <h3>Inbox</h3>
            {unreadCounts.total > 0 && (
              <span className="inbox-total-unread">
                {unreadCounts.total}
                {' '}
                new
              </span>
            )}
          </div>

          <input
            type="text"
            className="inbox-input inbox-search"
            placeholder="Search conversations..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search conversations"
          />

          {/* Tabs with sliding indicator */}
          <div
            className={`inbox-tabs ${activeTab === 'groups' ? 'tab-groups' : 'tab-chats'}`}
            role="tablist"
            aria-label="Conversation type"
          >
            <span className="inbox-tab-indicator" aria-hidden="true" />
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'chats'}
              className={`inbox-tab${activeTab === 'chats' ? ' is-active' : ''}`}
              onClick={() => handleSelectTab('chats')}
            >
              Chats
              {unreadCounts.chats > 0 && (
                <span className="inbox-tab-count">{unreadCounts.chats}</span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'groups'}
              className={`inbox-tab${activeTab === 'groups' ? ' is-active' : ''}`}
              onClick={() => handleSelectTab('groups')}
            >
              Groups
              {unreadCounts.groups > 0 && (
                <span className="inbox-tab-count">{unreadCounts.groups}</span>
              )}
            </button>
          </div>

          {notice && <div className="inbox-notice" role="status">{notice}</div>}

          <div className="inbox-list" aria-busy={loading}>
            {loading && <ListSkeleton />}

            {!loading && listError && (
              <div className="inbox-error" role="alert">
                <span>{listError}</span>
                <button type="button" className="inbox-retry" onClick={handleRetry}>
                  Try again
                </button>
              </div>
            )}

            {!loading && !listError && visibleConversations.length === 0 && (
              <div className="inbox-empty">
                <span className="inbox-empty-icon" aria-hidden="true">
                  {activeTab === 'groups' ? '👥' : '💬'}
                </span>
                {emptyListText}
              </div>
            )}

            {!loading && visibleConversations.map((conv) => (
              <button
                type="button"
                className={`inbox-row${conv.unread > 0 ? ' is-unread' : ''}`}
                key={conv.id}
                onClick={() => handleOpenConversation(conv.id)}
              >
                <Avatar
                  name={conv.name}
                  src={conv.avatarUrl}
                  hasUnread={conv.unread > 0}
                  isGroup={conv.type === 'group'}
                />
                <span className="inbox-row-body">
                  <span className="inbox-row-top">
                    <span className="inbox-row-name">{conv.name}</span>
                    <span className="inbox-row-time">
                      {conv.lastMessage ? conv.lastMessage.time : ''}
                    </span>
                  </span>
                  <span className="inbox-row-preview">
                    {conv.lastMessage ? conv.lastMessage.preview : 'No messages yet'}
                  </span>
                  {conv.type === 'group' && (
                    <span className="inbox-row-meta">
                      <span className="inbox-chip">Course</span>
                      {conv.members}
                      {' '}
                      members
                    </span>
                  )}
                </span>
                <UnreadBadge count={conv.unread} />
              </button>
            ))}
          </div>

          {/* Floating "+" — opens the Gmail-style compose window */}
          {!composeOpen && (
            <button
              type="button"
              className="inbox-fab"
              onClick={handleOpenCompose}
              aria-label="New message"
              title="New message"
            >
              +
            </button>
          )}

          {/* Gmail-style compose window (slides up from the bottom) */}
          {composeOpen && (
            <div
              className="inbox-compose"
              role="dialog"
              aria-label="New message"
            >
              <div className="inbox-compose-header">
                <span className="inbox-compose-title">New Message</span>
                <button
                  type="button"
                  className="inbox-compose-close"
                  onClick={handleCloseCompose}
                  aria-label="Close compose"
                >
                  ✕
                </button>
              </div>

              <div className="inbox-compose-body">
                <div className="inbox-compose-field">
                  <span className="inbox-compose-field-label">To</span>
                  {recipient ? (
                    <span className="inbox-recipient-chip">
                      <Avatar name={recipient.name} src={recipient.avatarUrl} size="sm" />
                      {recipient.name}
                      <button
                        type="button"
                        className="inbox-recipient-remove"
                        onClick={() => setRecipient(null)}
                        aria-label={`Remove ${recipient.name}`}
                      >
                        ✕
                      </button>
                    </span>
                  ) : (
                    <input
                      ref={peopleInputRef}
                      type="text"
                      className="inbox-compose-input"
                      placeholder="Search anyone by name..."
                      value={peopleQuery}
                      onChange={(e) => setPeopleQuery(e.target.value)}
                      onKeyDown={handlePeopleKeyDown}
                      aria-label="Search people"
                    />
                  )}
                </div>

                {!recipient && (
                  <div className="inbox-people">
                    <span className="inbox-people-heading">
                      {hasPeopleQuery ? 'Search results' : 'People from your courses'}
                    </span>
                    {peopleLoading && <span className="inbox-people-note">Searching...</span>}
                    {peopleError && (
                      <span className="inbox-people-note is-error">{peopleError}</span>
                    )}
                    {peopleNote && <span className="inbox-people-note">{peopleNote}</span>}

                    <ul className="inbox-people-list">
                      {peopleOptions.map((person) => (
                        <li key={person.id}>
                          <button
                            type="button"
                            className="inbox-person"
                            onClick={() => handlePickRecipient(person)}
                          >
                            <Avatar name={person.name} src={person.avatarUrl} />
                            <span className="inbox-person-body">
                              <span className="inbox-person-name">{person.name}</span>
                              {person.hint && (
                                <span className="inbox-person-hint">{person.hint}</span>
                              )}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <textarea
                  ref={composeTextRef}
                  className="inbox-compose-textarea"
                  placeholder="Write your message..."
                  rows={4}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  onKeyDown={handleMessageKeyDown}
                  aria-label="Message"
                />

                {sendError && <div className="inbox-error" role="alert">{sendError}</div>}
              </div>

              <div className="inbox-compose-footer">
                <button
                  type="button"
                  className="inbox-compose-send"
                  onClick={handleSend}
                  disabled={!canSend}
                >
                  {sending ? 'Sending...' : 'Send'}
                  {' '}
                  <span className="inbox-compose-send-icon">➤</span>
                </button>
                <button
                  type="button"
                  className="inbox-compose-discard"
                  onClick={handleCloseCompose}
                  aria-label="Discard draft"
                  title="Discard draft"
                >
                  🗑
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default Inbox;
