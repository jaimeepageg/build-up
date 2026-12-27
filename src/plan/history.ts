/** How many undo steps are kept by default. */
const UNDO_LIMIT = 100;

/**
 * Undo and redo over snapshots of the plan, each one the serialized plan after a finished edit.
 * Snapshots are strings so a step can never share objects with the live plan.
 */
export class History {
  private readonly undoStack: string[] = [];
  private readonly redoStack: string[] = [];

  constructor(
    private current: string,
    private readonly limit: number = UNDO_LIMIT,
  ) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Record a new state; returns false if it equals the current one, which is not an edit. */
  commit(state: string): boolean {
    if (state === this.current) {
      return false;
    }
    this.undoStack.push(this.current);
    if (this.undoStack.length > this.limit) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
    this.current = state;
    return true;
  }

  /** The state before the current one, or null if there is none. */
  undo(): string | null {
    const prev = this.undoStack.pop();
    if (prev === undefined) {
      return null;
    }
    this.redoStack.push(this.current);
    this.current = prev;
    return prev;
  }

  /** The state an undo left, or null if there is none. */
  redo(): string | null {
    const next = this.redoStack.pop();
    if (next === undefined) {
      return null;
    }
    this.undoStack.push(this.current);
    this.current = next;
    return next;
  }
}
