// Minimal typed event emitter.
export type Listener<T> = (payload: T) => void;

export class Emitter<E extends { [K in keyof E]: unknown }> {
  private map = new Map<keyof E, Set<Listener<never>>>();
  on<K extends keyof E>(type: K, fn: Listener<E[K]>): () => void {
    let set = this.map.get(type);
    if (!set) {
      set = new Set();
      this.map.set(type, set);
    }
    set.add(fn as Listener<never>);
    return () => this.off(type, fn);
  }
  off<K extends keyof E>(type: K, fn: Listener<E[K]>): void {
    this.map.get(type)?.delete(fn as Listener<never>);
  }
  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const set = this.map.get(type);
    if (!set) return;
    for (const fn of set) (fn as Listener<E[K]>)(payload);
  }
  clear(): void {
    this.map.clear();
  }
}
