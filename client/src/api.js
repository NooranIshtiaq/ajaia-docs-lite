/** Thin fetch wrapper: JSON in/out, errors carry the server's message and status. */
export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function request(method, url, body) {
  const init = { method, credentials: 'same-origin', headers: {} };
  if (body instanceof FormData) {
    init.body = body;
  } else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiError('Could not reach the server. Check your connection.', 0);
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data);
  return data;
}

export const api = {
  me: () => request('GET', '/api/auth/me'),
  login: (email, password) => request('POST', '/api/auth/login', { email, password }),
  logout: () => request('POST', '/api/auth/logout'),
  users: () => request('GET', '/api/users'),
  listDocs: () => request('GET', '/api/documents'),
  createDoc: (title) => request('POST', '/api/documents', { title }),
  importDoc: (file) => {
    const form = new FormData();
    form.append('file', file);
    return request('POST', '/api/documents/import', form);
  },
  getDoc: (id) => request('GET', `/api/documents/${id}`),
  updateDoc: (id, patch) => request('PATCH', `/api/documents/${id}`, patch),
  deleteDoc: (id) => request('DELETE', `/api/documents/${id}`),
  share: (id, email, role) => request('POST', `/api/documents/${id}/shares`, { email, role }),
  unshare: (id, userId) => request('DELETE', `/api/documents/${id}/shares/${userId}`),
  requestAccess: (id) => request('POST', `/api/documents/${id}/access-request`),
  accessRequests: (id) => request('GET', `/api/documents/${id}/access-requests`),
  resolveAccessRequest: (id, requestId, action) =>
    request('PATCH', `/api/documents/${id}/access-requests/${requestId}`, { action }),
  heartbeatPresence: (id) => request('POST', `/api/documents/${id}/presence`),
};
