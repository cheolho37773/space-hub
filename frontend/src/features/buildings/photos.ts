import { AuthError, authResponse } from '../auth/session.ts';
import type { AuthTransport, SessionController } from '../auth/session.ts';
import { canReadBuildings } from './buildings.ts';
import { isFresh } from '../membership/review.ts';
import { parseSpace, responseObject, spaceMessage } from './spaces.ts';
import type { Space } from './spaces.ts';

export type SpacePhoto = { id: string; position: number; width: number; height: number; byteSize: number; contentUrl: string };
export type PhotoView = {
  photos: SpacePhoto[] | null;
  urls: Record<string, string>;
  imageErrors: string[];
  selected: string | null;
  file: File | null;
  preview: string | null;
  order: string[];
  deleting: string | null;
  version: number | null;
  busy: boolean;
  blocked: boolean;
  message: string;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function exact(row: Record<string, unknown>, keys: string[]) {
  return Object.keys(row).length === keys.length && keys.every((key) => Object.hasOwn(row, key));
}
function version(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1) throw new Error('Invalid photo version');
  return value as number;
}
export function parsePhoto(value: unknown, prefix: string): SpacePhoto {
  const row = responseObject(value);
  if (!exact(row, ['id', 'position', 'width', 'height', 'byteSize', 'contentUrl'])
    || typeof row.id !== 'string' || !uuid.test(row.id)
    || !Number.isSafeInteger(row.position) || Number(row.position) < 0 || Number(row.position) > 4
    || ['width', 'height', 'byteSize'].some((key) => !Number.isSafeInteger(row[key]) || Number(row[key]) < 1)
    || Number(row.width) > 2048 || Number(row.height) > 2048 || Number(row.byteSize) > 5_000_000
    || row.contentUrl !== `${prefix}/photos/${row.id}/content`) throw new Error('Invalid photo');
  return row as SpacePhoto;
}
export function parsePhotos(value: unknown, prefix: string, admin: boolean) {
  const row = responseObject(value);
  if (!exact(row, ['photos', ...(admin ? ['spaceVersion'] : [])])
    || !Array.isArray(row.photos) || row.photos.length > 5) throw new Error('Invalid photos');
  const photos = row.photos.map((photo) => parsePhoto(photo, prefix));
  if (new Set(photos.map((photo) => photo.id)).size !== photos.length
    || photos.some((photo, index) => photo.position !== index)) throw new Error('Invalid photo positions');
  return { photos, version: admin ? version(row.spaceVersion) : null };
}
export function photoFileError(file: File): string | null {
  const types: Record<string, string[]> = { 'image/jpeg': ['jpg', 'jpeg'], 'image/png': ['png'], 'image/webp': ['webp'] };
  if (!types[file.type]?.includes(file.name.split('.').at(-1)?.toLowerCase() ?? '')) return 'JPEG·PNG·WebP 파일을 선택해 주세요.';
  if (file.size < 1 || file.size > 5_000_000) return '파일은 0바이트보다 크고 5,000,000바이트 이하여야 합니다.';
  return null;
}
function message(error: unknown) {
  const messages: Record<string, string> = {
    PHOTO_INPUT_INVALID: '사진을 처리하지 못했습니다. 손상되지 않은 정지 이미지를 선택해 주세요.',
    PHOTO_TYPE_UNSUPPORTED: 'JPEG·PNG·WebP 형식의 사진만 올릴 수 있습니다.',
    PHOTO_TOO_LARGE: '사진 용량 한도를 초과했습니다.',
    PHOTO_LIMIT_REACHED: '사진은 공간마다 최대 5장까지 등록할 수 있습니다.',
    PHOTO_NOT_FOUND: '사진을 찾을 수 없습니다. 사진·공간을 다시 확인해 주세요.',
    PHOTO_PROCESSING_BUSY: '사진 처리 요청이 많습니다. 잠시 후 직접 다시 확인해 주세요.',
    PHOTO_STORAGE_UNAVAILABLE: '사진 저장소를 이용할 수 없습니다. 잠시 후 직접 다시 확인해 주세요.',
  };
  return error instanceof AuthError && messages[error.code] ? messages[error.code] : spaceMessage(error);
}
export class PhotosController {
  private session: SessionController;
  private space: Space;
  private admin: boolean;
  private active: boolean;
  private transport: AuthTransport;
  readonly prefix: string;
  private listeners = new Set<() => void>();
  private request: AbortController | null = null;
  private generation = 0;
  private unsubscribe: () => void;
  private view: PhotoView = this.empty();
  private onSpace: (space: Space) => void;

  constructor(session: SessionController, space: Space, admin: boolean, active: boolean,
    onSpace: (space: Space) => void, transport: AuthTransport = fetch) {
    this.session = session;
    this.space = space;
    this.admin = admin;
    this.active = active;
    this.onSpace = onSpace;
    this.transport = transport;
    this.prefix = `/api/${admin ? 'admin/' : ''}buildings/${space.buildingId}/floors/${space.floorId}/spaces/${space.id}`;
    this.unsubscribe = session.subscribe(() => this.clear());
  }

  private empty(): PhotoView {
    return { photos: null, urls: {}, imageErrors: [], selected: null, file: null, preview: null,
      order: [], deleting: null, version: null, busy: false, blocked: false, message: '' };
  }
  getSnapshot = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private update(patch: Partial<PhotoView>) {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((listener) => listener());
  }
  private revoke() {
    Object.values(this.view.urls).forEach((url) => URL.revokeObjectURL(url));
    if (this.view.preview) URL.revokeObjectURL(this.view.preview);
  }
  clear() {
    ++this.generation;
    this.request?.abort();
    this.revoke();
    this.view = this.empty();
    this.update({});
  }
  dispose() {
    this.clear();
    this.unsubscribe();
  }
  private allowed(write = false, remove = false) {
    const state = this.session.getSnapshot();
    return state.ready && !state.busy && !state.logoutUncertain && canReadBuildings(state.auth, this.admin)
      && (!write || this.admin && isFresh(state.auth) && (remove || this.active));
  }
  private begin() {
    this.request?.abort();
    this.request = new AbortController();
    return { signal: this.request.signal, generation: ++this.generation };
  }
  private send(path: string, signal: AbortSignal, method = 'GET', body?: FormData | Record<string, unknown>) {
    const transport = this.transport;
    return authResponse((_path, init) => transport(path, init), '', {
      signal, method,
      ...(body === undefined ? {} : {
        headers: { 'X-CSRF-Token': this.session.getSnapshot().auth!.csrfToken,
          ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) },
        body: body instanceof FormData ? body : JSON.stringify(body),
      }),
    });
  }
  private async fail(error: unknown, generation: number, write: boolean) {
    if (generation !== this.generation) return;
    this.cancelFile();
    this.update({ busy: false, blocked: write, deleting: null, message: message(error) });
    if (error instanceof AuthError && (error.status === 401 || ['CSRF_INVALID', 'FORBIDDEN', 'MFA_REQUIRED',
      'MFA_RECOVERY_RESTRICTED', 'PASSWORD_CHANGE_REQUIRED'].includes(error.code))) await this.session.refresh(true);
  }
  async load() {
    if (!this.allowed() || this.view.busy) return;
    this.clear();
    const run = this.begin();
    this.update({ busy: true });
    try {
      const [listResponse, spaceResponse] = await Promise.all([
        this.send(`${this.prefix}/photos`, run.signal), this.send(this.prefix, run.signal),
      ]);
      if (listResponse.status !== 200 || spaceResponse.status !== 200) throw new Error('Invalid photo response');
      const list = parsePhotos(await listResponse.json(), this.prefix, this.admin);
      const space = parseSpace(responseObject(await spaceResponse.json()).space, this.space.buildingId, this.space.floorId, this.admin);
      if (space.id !== this.space.id || this.admin && (!('version' in space) || space.version !== list.version)) throw new Error('Inconsistent photo snapshot');
      if (run.generation !== this.generation) return;
      this.onSpace(space);
      this.update({ photos: list.photos, order: list.photos.map((photo) => photo.id), version: list.version,
        selected: list.photos[0]?.id ?? null });
      await Promise.all(list.photos.map(async (photo) => {
        try {
          const response = await this.send(photo.contentUrl, run.signal);
          if (response.status !== 200 || response.headers.get('Content-Type')?.split(';')[0] !== 'image/webp') throw new Error('Invalid photo content');
          const blob = await response.blob();
          if (!blob.size || blob.size > 5_000_000) throw new Error('Invalid photo bytes');
          if (run.generation !== this.generation) return;
          const url = URL.createObjectURL(blob);
          this.update({ urls: { ...this.view.urls, [photo.id]: url } });
        } catch (error) {
          if (run.generation !== this.generation) return;
          this.update({ imageErrors: [...this.view.imageErrors, photo.id] });
          if (error instanceof AuthError && (error.status === 401 || error.status === 403)) await this.session.refresh(true);
        }
      }));
      if (run.generation === this.generation) this.update({ busy: false });
    } catch (error) { await this.fail(error, run.generation, false); }
  }
  select(id: string) {
    if (this.view.photos?.some((photo) => photo.id === id)) this.update({ selected: id });
  }
  choose(file: File) {
    if (!this.allowed(true) || this.view.busy || this.view.blocked || !this.view.photos || this.view.photos.length >= 5) return;
    this.cancelFile();
    const error = photoFileError(file);
    if (error) { this.update({ message: error }); return; }
    this.update({ file, preview: URL.createObjectURL(file), deleting: null, message: '' });
  }
  cancelFile() {
    if (this.view.preview) URL.revokeObjectURL(this.view.preview);
    this.update({ file: null, preview: null });
  }
  move(id: string, offset: -1 | 1) {
    if (!this.allowed(true) || this.view.busy || this.view.blocked) return;
    const order = [...this.view.order];
    const index = order.indexOf(id);
    if (index < 0 || index + offset < 0 || index + offset >= order.length) return;
    [order[index], order[index + offset]] = [order[index + offset]!, order[index]!];
    this.update({ order, deleting: null });
  }
  cancelOrder() {
    if (!this.view.busy) this.update({ order: this.view.photos?.map((photo) => photo.id) ?? [], deleting: null });
  }
  confirmDelete(id: string | null) {
    if (!this.view.busy && (!id || this.view.photos?.some((photo) => photo.id === id))) this.update({ deleting: id });
  }
  async upload() {
    if (!this.view.file || photoFileError(this.view.file)) return false;
    const body = new FormData();
    body.append('file', this.view.file);
    body.append('expectedVersion', String(this.view.version));
    return this.write('', 'POST', body);
  }
  saveOrder() {
    return this.write('/order', 'PUT', { expectedVersion: this.view.version, photoIds: this.view.order });
  }
  remove() {
    if (!this.view.deleting) return Promise.resolve(false);
    return this.write(`/${this.view.deleting}`, 'DELETE', { expectedVersion: this.view.version });
  }
  private async write(suffix: string, method: string, body: FormData | Record<string, unknown>) {
    if (!this.allowed(true, method === 'DELETE') || this.view.busy || this.view.blocked || !this.view.version) return false;
    const run = this.begin();
    this.update({ busy: true, message: '' });
    try {
      const response = await this.send(`${this.prefix}/photos${suffix}`, run.signal, method, body);
      if (response.status !== (method === 'POST' ? 201 : 200)) throw new Error('Invalid photo mutation');
      const row = responseObject(await response.json());
      version(row.spaceVersion);
      if (method === 'POST') {
        if (!exact(row, ['photo', 'spaceVersion'])) throw new Error('Invalid photo mutation');
        parsePhoto(row.photo, this.prefix);
      } else if (method === 'PUT') {
        parsePhotos(row, this.prefix, true);
      } else if (!exact(row, ['spaceVersion'])) throw new Error('Invalid photo mutation');
      if (run.generation !== this.generation) return false;
      this.update({ busy: false });
      await this.load();
      return true;
    } catch (error) {
      await this.fail(error, run.generation, true);
      return false;
    }
  }
}
