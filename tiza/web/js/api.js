// The only door to the server: pointing the app at another backend means changing this file.

export class ApiError extends Error {
  constructor(status, reason) {
    super(reason);
    this.status = status;
  }
}

async function request(method, path, body) {
  const isBlob = body instanceof Blob;
  const options = { method };
  if (body) {
    options.body = isBlob ? body : JSON.stringify(body);
    if (!isBlob) options.headers = { 'Content-Type': 'application/json' };
  }
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new ApiError(0, 'offline');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error || response.statusText);
  return data;
}

const BOARDS = '/api/boards';
const FOLDERS = '/api/folders';

/** Everything the library shows. */
export async function loadLibrary() {
  const [boards, folders, trash] = await Promise.all([
    api.list(),
    api.listFolders(),
    api.listTrash(),
  ]);
  return { boards, folders, trash };
}

export const api = {
  list: () => request('GET', BOARDS),
  create: (name, folder, content) => request('POST', BOARDS, { name, folder, content }),
  read: (id) => request('GET', `${BOARDS}/${id}`),
  save: (id, change) => request('PUT', `${BOARDS}/${id}`, change),
  update: (id, changes) => request('PATCH', `${BOARDS}/${id}`, changes),
  duplicate: (id, name) => request('POST', `${BOARDS}/${id}/duplicate`, { name }),
  remove: (id) => request('DELETE', `${BOARDS}/${id}`),
  saveThumbnail: (id, blob) => request('PUT', `${BOARDS}/${id}/thumbnail`, blob),
  listFolders: () => request('GET', FOLDERS),
  createFolder: (name) => request('POST', FOLDERS, { name }),
  renameFolder: (name, newName) =>
    request('PATCH', `${FOLDERS}/${encodeURIComponent(name)}`, { name: newName }),
  removeFolder: (name) => request('DELETE', `${FOLDERS}/${encodeURIComponent(name)}`),
  listTrash: () => request('GET', '/api/trash'),
  emptyTrash: () => request('DELETE', '/api/trash'),
  purge: (id) => request('DELETE', `/api/trash/${id}`),
  restore: (id) => request('POST', `/api/trash/${id}/restore`),
  uploadAsset: async (blob) => (await request('POST', '/api/assets', blob)).id,
  settings: () => request('GET', '/api/settings'),
  saveSettings: (settings) => request('PUT', '/api/settings', settings),
  checkUpdate: () => request('GET', '/api/update'),
  applyUpdate: () => request('POST', '/api/update'),
  tablet: () => request('GET', '/api/tablet'),
  startTablet: (options) => request('POST', '/api/tablet', options),
  stopTablet: () => request('DELETE', '/api/tablet'),
  record: (stroke) => request('POST', '/api/recording', stroke),
};

export const assetUrl = (name) => `/assets/${name}`;
export const thumbnailUrl = (board) => `${BOARDS}/${board.id}/thumbnail?v=${board.thumbnail}`;
