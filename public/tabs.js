// Logic danh sách tab, không phụ thuộc DOM (test được bằng node:test).
const MAX_TITLE = 30;
let seq = 0;

export class TabList {
  #tabs = [];
  activeId = null;

  list() { return [...this.#tabs]; }
  get(id) { return this.#tabs.find((t) => t.id === id); }

  add() {
    const used = new Set(this.#tabs.map((t) => t.num));
    let num = 1;
    while (used.has(num)) num++;
    const tab = { id: `tab-${++seq}`, num, title: String(num), ended: false };
    this.#tabs.push(tab);
    this.activeId = tab.id;
    return tab;
  }

  activate(id) {
    if (this.get(id)) this.activeId = id;
  }

  // Trả về id tab đang chọn sau khi đóng (null nếu không còn tab).
  close(id) {
    const i = this.#tabs.findIndex((t) => t.id === id);
    if (i === -1) return this.activeId;
    this.#tabs.splice(i, 1);
    if (this.activeId === id) {
      const next = this.#tabs[i] ?? this.#tabs[i - 1];
      this.activeId = next ? next.id : null;
    }
    return this.activeId;
  }

  setTitle(id, title) {
    const tab = this.get(id);
    if (!tab) return;
    const clean = String(title ?? '').trim().slice(0, MAX_TITLE);
    tab.title = clean || String(tab.num);
  }

  markEnded(id) {
    const tab = this.get(id);
    if (tab) tab.ended = true;
  }

  hasLiveTabs() {
    return this.#tabs.some((t) => !t.ended);
  }
}
