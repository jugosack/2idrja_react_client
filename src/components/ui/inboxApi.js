import axios from 'axios';

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:3000';

// Where the login page saves the JWT: sessionStorage.setItem('auth_token', ...)
const TOKEN_KEY = 'auth_token';

// A JWT is three base64url parts joined by dots; the first part always starts with "eyJ".
const JWT_PATTERN = /eyJ[\w-]+\.[\w-]+\.[\w-]+/;

/** Pull a JWT out of a stored value: "eyJ..", "Bearer eyJ..", or '{"token":"eyJ.."}'. */
const findJwt = (value) => {
  const match = (value || '').match(JWT_PATTERN);
  return match ? match[0] : '';
};

/** The login token (sessionStorage first, localStorage as a fallback). */
const getToken = () => {
  try {
    return findJwt(sessionStorage.getItem(TOKEN_KEY))
      || findJwt(localStorage.getItem(TOKEN_KEY))
      || '';
  } catch (e) {
    return ''; // storage blocked by the browser
  }
};

// A fresh client per request, so it always uses the current token.
const client = () => axios.create({
  baseURL: API_URL,
  headers: { Authorization: `Bearer ${getToken()}` },
});

/** The logged-in user's id from the JWT payload ("sub"); null if missing or expired. */
const getMyUserId = () => {
  const token = getToken();
  if (!token) return null;
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64));
    if (payload.exp && payload.exp * 1000 < Date.now()) return null; // expired
    return Number(payload.sub) || null;
  } catch (e) {
    return null;
  }
};

/**
 * Get the array out of an API response, whatever it is wrapped in:
 * [..], { data: [..] }, { conversations: [..] }, { data: { users: [..] } } ...
 */
const toList = (data) => {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];

  // First array found directly inside the object
  const direct = Object.values(data).find(Array.isArray);
  if (direct) return direct;

  // One level deeper, e.g. { data: { users: [..] } }
  const nested = Object.values(data)
    .filter((value) => value && typeof value === 'object')
    .map((value) => Object.values(value).find(Array.isArray))
    .find(Boolean);
  return nested || [];
};

/** { message: {..} } -> {..}; a plain object is returned as it is. */
const unwrap = (data, key) => (
  data && data[key] && typeof data[key] === 'object' ? data[key] : data
);

const fullName = (user) => `${user.first_name || ''} ${user.last_name || ''}`.trim();

/** "/rails/active_storage/..." -> "http://localhost:3000/rails/active_storage/..." */
const absoluteUrl = (url) => {
  if (!url) return null;
  return url.startsWith('/') ? `${API_URL}${url}` : url;
};

/** API user -> { id, first_name, last_name, avatar_url }. Nothing else (no emails). */
const toPerson = (person) => ({
  id: person.id,
  first_name: person.first_name,
  last_name: person.last_name,
  avatar_url: absoluteUrl(person.avatar_url),
});

/** GET /conversations item -> the shape Inbox.jsx uses. */
const normalizeConversation = (conversation, myId) => {
  const participants = (conversation.participants || []).map(toPerson);
  const course = conversation.course || null; // null for direct messages
  const isGroup = conversation.conversation_type === 'group';
  const other = participants.find((person) => person.id !== myId);
  const courseName = course ? course.course_name : '';
  const groupImage = course ? absoluteUrl(course.image_url) : null;
  const personImage = other ? other.avatar_url : null;

  let name = courseName || 'Course group';
  if (!isGroup) name = other ? (fullName(other) || 'Member') : 'Unknown user';

  return {
    id: conversation.id,
    type: conversation.conversation_type,
    name,
    course_id: conversation.course_id || null,
    course_name: courseName,
    owner_id: course ? course.user_id : null, // the course mentor
    // Group: the course picture. Private chat: the other person's profile picture.
    avatar_url: isGroup ? groupImage : personImage,
    members: participants.length,
    participants,
    last_message: conversation.last_message || null,
    updated_at: conversation.updated_at,
  };
};

/** Newest activity first. */
const activityTime = (conversation) => new Date(
  (conversation.last_message && conversation.last_message.created_at)
    || conversation.updated_at
    || 0,
).getTime();

/** All chats of the logged-in user (course groups + private chats): GET /conversations */
export const fetchMyConversations = async () => {
  const myId = getMyUserId();

  // No valid token: show "session expired" instead of an empty list
  if (!myId) {
    const error = new Error('No valid login token found');
    error.response = { status: 401, data: {} };
    throw error;
  }

  const response = await client().get('/conversations');
  const conversations = toList(response.data)
    .map((conversation) => normalizeConversation(conversation, myId))
    .sort((a, b) => activityTime(b) - activityTime(a));

  return { current_user_id: myId, conversations };
};

/** GET /conversations/:id/messages */
export const fetchMessages = async (conversationId) => {
  const response = await client().get(`/conversations/${conversationId}/messages`);
  return toList(response.data);
};

/** POST /conversations/:id/messages */
export const sendMessage = async (conversationId, body) => {
  const response = await client().post(`/conversations/${conversationId}/messages`, { body });
  return unwrap(response.data, 'message');
};

/** POST /conversations/direct: private chat with anyone (returns the existing one if any). */
export const startDirectConversation = async (userId) => {
  const response = await client().post('/conversations/direct', { user_id: userId });
  return unwrap(response.data, 'conversation');
};

/** DELETE /conversations/:id/leave: leave a group chat. */
export const leaveConversation = async (conversationId) => {
  await client().delete(`/conversations/${conversationId}/leave`);
};

/** GET /contacts?q=name: people you can message (names + profile pictures). */
export const searchContacts = async (query) => {
  const response = await client().get('/contacts', { params: { q: query } });
  return toList(response.data).map(toPerson);
};
