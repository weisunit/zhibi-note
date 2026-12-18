import { nanoid } from "nanoid";
import type { NoteFull } from "@/components/workspace/notes-provider";
import { LOCAL, editing, sendDraft } from "./offline";
import { clearDraft, markPending, putDraft, type Draft } from "./draft-store";

type Text = Pick<Draft, "title" | "contentMd">;
export type SaveState = "idle" | "saving" | "saved" | "error" | "pending";
type Hooks = {
  read: () => Promise<Text>;
  state: (state: SaveState) => void;
  saved: (note: NoteFull) => void;
  queued?: (note: NoteFull) => void;
  conflict: (note: NoteFull) => void;
  count: (md: string) => void;
};

function same(a: Text, b: Text) {
  return a.title === b.title && a.contentMd === b.contentMd;
}

export function needsRecovery(draft: Draft | null, note: NoteFull): draft is Draft {
  // 新版草稿只在确认写入后删除，多端编辑时不能靠两台机器的时钟判断。
  return !!draft && !same(draft, note) &&
    (!!draft.token || draft.savedAt > Date.parse(note.updatedAt));
}

/** 每个编辑器独立的保存队列。版本在异步序列化前分配，只有最新版本可标为已保存。 */
export class NoteSaver {
  private revision = 0;
  private dirty = false;
  private resumed = false;
  private queuedRevision = -1;
  private running = false;
  private closed = false;
  private conflict?: NoteFull;
  private snapshot?: Promise<Draft>;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private draftTimer?: ReturnType<typeof setTimeout>;
  private deadline?: ReturnType<typeof setTimeout>;

  constructor(private base: NoteFull, private hooks: Hooks) {}

  change() {
    if (this.closed || this.conflict) return;
    editing.add(this.base.id);
    this.revision++;
    this.dirty = true;
    this.snapshot = undefined;
    this.hooks.state("idle");
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), 1500);
    this.deadline ??= setTimeout(() => void this.flush(), 10000);
    this.draftTimer ??= setTimeout(() => {
      this.draftTimer = undefined;
      void this.current().catch(() => {});
    }, 500);
  }

  resume(draft: Draft) {
    this.resumed = true;
    if (draft.expectedUpdatedAt) this.base = { ...this.base, updatedAt: draft.expectedUpdatedAt };
    return this.restore(draft);
  }

  restore(draft: Draft) {
    this.change();
    this.snapshot = this.capture(Promise.resolve(draft));
    return this.flush();
  }

  private async capture(read: Promise<Text>) {
    const revision = this.revision;
    const { title, contentMd } = await read;
    const draft: Draft = {
      noteId: this.base.id, token: nanoid(), savedAt: Date.now(),
      title, contentMd, folderId: this.base.folderId, expectedUpdatedAt: this.base.updatedAt,
    };
    if (revision === this.revision) {
      this.hooks.count(draft.contentMd);
      await putDraft(draft).catch(() => {}); // 隐私模式下仍应尝试网络保存
    }
    return draft;
  }

  private current() {
    if (!this.snapshot) {
      const pending = this.capture(this.hooks.read());
      this.snapshot = pending;
      void pending.catch(() => {
        if (this.snapshot === pending) this.snapshot = undefined;
      });
    }
    return this.snapshot;
  }

  private cancelTimers() {
    clearTimeout(this.draftTimer);
    clearTimeout(this.saveTimer);
    clearTimeout(this.deadline);
    this.draftTimer = this.saveTimer = this.deadline = undefined;
  }

  async flush() {
    if (!this.dirty || this.running || this.conflict) return;
    this.running = true;
    let retriedMetadata = false;
    try {
      while (this.dirty && !this.conflict) {
        this.cancelTimers();
        const revision = this.revision;
        this.hooks.state("saving");
        const draft = await this.current();
        if (revision !== this.revision) continue;
        if (this.resumed || this.base.updatedAt === LOCAL || !same(draft, this.base)) {
          draft.expectedUpdatedAt = this.base.updatedAt;
          if (typeof navigator !== "undefined" && navigator.onLine === false) {
            await markPending(draft);
            this.queuedRevision = revision;
            if (revision === this.revision) this.hooks.queued?.({ ...this.base, title: draft.title, contentMd: draft.contentMd });
            this.hooks.state("pending");
            return;
          }
          const res = await sendDraft(draft);
          if (res.status === 409) {
            const { current } = await res.json() as { current: NoteFull };
            if (same(draft, current)) {
              this.resumed = false;
              this.base = current;
              this.hooks.saved(current);
              continue;
            }
            if (!retriedMetadata && same(this.base, current)) {
              retriedMetadata = true;
              // 移动、分享等仅元数据变化，可安全地基于新版本重试。
              this.base = current;
              continue;
            }
            this.conflict = current;
            this.cancelTimers();
            this.hooks.state("error");
            this.hooks.conflict(current);
            void this.current().catch(() => {}); // 包括请求发出后继续输入的部分
            return;
          }
          if (!res.ok) throw new Error("save failed");
          this.base = (await res.json()).note;
          this.resumed = false;
          this.hooks.saved(this.base);
        }
        if (revision !== this.revision) continue;
        this.dirty = false;
        editing.delete(this.base.id);
        this.hooks.state("saved");
        await clearDraft(draft).catch(() => {});
      }
    } catch {
      try {
        const latest = await this.current();
        await markPending({ ...latest, expectedUpdatedAt: this.base.updatedAt });
        this.hooks.queued?.({ ...this.base, title: latest.title, contentMd: latest.contentMd });
        this.hooks.state("pending");
      } catch {
        this.hooks.state("error");
      }
      if (!this.closed && !this.conflict) {
        clearTimeout(this.saveTimer);
        this.saveTimer = setTimeout(() => void this.flush(), 5000);
      }
    } finally {
      this.running = false;
      if (this.closed) editing.delete(this.base.id);
    }
  }

  async resolveConflict(useLocal: boolean) {
    if (!this.conflict) return;
    const draft = this.current();
    this.base = this.conflict;
    this.conflict = undefined;
    if (useLocal) {
      await this.flush();
    } else {
      this.dirty = false;
      editing.delete(this.base.id);
      this.hooks.saved(this.base);
      this.hooks.state("saved");
      await clearDraft(await draft).catch(() => {});
    }
  }

  close() {
    this.closed = true;
    this.cancelTimers();
    if (!this.dirty) return;
    if (!this.running && (this.conflict || this.queuedRevision === this.revision)) {
      editing.delete(this.base.id);
      return;
    }
    // 卸载前立即读取文档；即使有在途请求也不能等响应后才访问编辑器。
    void this.current().catch(() => {});
    void this.flush();
  }
}
