export type PostAccessResult = { ids: string[]; accessToken: string };
type ReadAccess = (userId: string, ids: string[]) => Promise<PostAccessResult>;

// One foreground lease per account/post; viewers never share an authorization result.
export class PostAccessStore {
  private userId = "";
  private active = false;
  private epoch = 0;
  private version = 0;
  private pending = false;
  private token = "";
  private watched = new Map<string, number>();
  private leases = new Map<string, number>();
  private holds = new Map<string, Set<object>>();
  private listeners = new Set<() => void>();
  private nextReadAt = 0;
  constructor(private read: ReadAccess, private now: () => number = Date.now) {}
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  snapshot = () => this.version;
  private emit() { this.version++; this.listeners.forEach(listener => listener()); }
  configure(userId: string, active: boolean) {
    if (this.userId === userId && this.active === active) return;
    if (this.userId !== userId) this.holds.delete(this.userId);
    this.userId = userId;
    this.active = active;
    this.invalidate();
  }
  invalidate() {
    this.epoch++;
    this.pending = false;
    this.leases.clear();
    this.token = "";
    this.nextReadAt = 0;
    this.emit();
  }
  pause(userId: string) {
    const token = {};
    const held = this.holds.get(userId) ?? new Set<object>();
    held.add(token); this.holds.set(userId, held);
    if (this.userId === userId) this.invalidate();
    return () => {
      if (!this.holds.get(userId)?.delete(token)) return;
      if (this.userId === userId) this.invalidate();
    };
  }
  watch(userId: string, ids: string[]) {
    const keys = [...new Set(ids)].map(id => JSON.stringify([userId, id]));
    for (const key of keys) this.watched.set(key, (this.watched.get(key) ?? 0) + 1);
    // New cards should not wait for the periodic renewal.
    if (ids.some(id => !this.allowed(userId, id))) this.nextReadAt = 0;
    return () => {
      for (const key of keys) {
        const count = (this.watched.get(key) ?? 1) - 1;
        if (count > 0) this.watched.set(key, count);
        else { this.watched.delete(key); this.leases.delete(key); }
      }
    };
  }
  allowed(userId: string, id: string) {
    return this.active && Boolean(userId) && userId === this.userId && !this.holds.get(userId)?.size
      && (this.leases.get(JSON.stringify([userId, id])) ?? 0) > this.now();
  }
  credential(userId: string, id: string) { return this.allowed(userId, id) ? this.token : ""; }
  async tick() {
    const now = this.now();
    let expired = false;
    for (const [key, until] of this.leases) if (until <= now) { this.leases.delete(key); expired = true; }
    if (expired) this.emit();
    if (!this.active || !this.userId || this.holds.get(this.userId)?.size || this.pending || now < this.nextReadAt) return;
    const userId = this.userId;
    const ids = [...this.watched.keys()].map(key => JSON.parse(key) as [string, string])
      .filter(([owner]) => owner === userId).map(([, id]) => id);
    if (!ids.length) return;
    const epoch = this.epoch;
    const started = now;
    this.pending = true;
    this.nextReadAt = started + 20000;
    try {
      const allowed = new Set<string>();
      let token = "";
      for (let i = 0; i < ids.length; i += 100) {
        const result = await this.read(userId, ids.slice(i, i + 100));
        if (epoch !== this.epoch) return;
        for (const id of result.ids) {
          if (!ids.slice(i, i + 100).includes(id)) throw new Error("Invalid post access response");
          allowed.add(id);
        }
        token = result.accessToken;
      }
      if (epoch !== this.epoch) return;
      this.token = token;
      for (const id of ids) {
        const key = JSON.stringify([userId, id]);
        if (token && allowed.has(id) && this.watched.has(key) && this.now() < started + 30000) {
          this.leases.set(key, started + 30000);
        } else this.leases.delete(key);
      }
      this.emit();
    } catch {
      if (epoch !== this.epoch) return;
      for (const id of ids) this.leases.delete(JSON.stringify([userId, id]));
      this.token = "";
      this.emit();
    } finally {
      if (epoch === this.epoch) this.pending = false;
    }
  }
}
