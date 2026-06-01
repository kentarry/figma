// ── Undo/Redo System ──
// Extracted from VisualEditor – manages history as opaque string snapshots.
// The caller supplies snapshot-producing functions; HistoryManager never
// touches the DOM or iframe directly, keeping it fully testable & reusable.

export class HistoryManager {
  /**
   * @param {number} maxHistory – maximum undo depth (default 50)
   */
  constructor(maxHistory = 50) {
    /** @type {string[]} */
    this._undoStack = [];
    /** @type {string[]} */
    this._redoStack = [];
    /** @type {number} */
    this._maxHistory = maxHistory;
  }

  /**
   * Take a snapshot of the current state and push it onto the undo stack.
   * Clears the redo stack (new edit branch).
   *
   * @param {() => string|null|undefined} snapshotFn – returns the current
   *   state as a string, or a falsy value if unavailable.
   */
  saveState(snapshotFn) {
    const snapshot = snapshotFn();
    if (snapshot == null) return;
    this._undoStack.push(snapshot);
    if (this._undoStack.length > this._maxHistory) this._undoStack.shift();
    this._redoStack = [];
  }

  /**
   * Pop the most recent undo snapshot and return it.
   * The caller's current state (obtained via `currentSnapshotFn`) is pushed
   * onto the redo stack so it can be re-applied later.
   *
   * @param {() => string|null|undefined} currentSnapshotFn – returns the
   *   current state that will be saved for redo.
   * @returns {string|null} the previous snapshot to restore, or `null` if
   *   there is nothing to undo.
   */
  undo(currentSnapshotFn) {
    if (this._undoStack.length === 0) return null;
    const current = currentSnapshotFn();
    if (current != null) this._redoStack.push(current);
    return this._undoStack.pop();
  }

  /**
   * Pop the most recent redo snapshot and return it.
   * The caller's current state is pushed onto the undo stack.
   *
   * @param {() => string|null|undefined} currentSnapshotFn
   * @returns {string|null} the next snapshot to restore, or `null`.
   */
  redo(currentSnapshotFn) {
    if (this._redoStack.length === 0) return null;
    const current = currentSnapshotFn();
    if (current != null) this._undoStack.push(current);
    return this._redoStack.pop();
  }

  /** @returns {boolean} */
  canUndo() {
    return this._undoStack.length > 0;
  }

  /** @returns {boolean} */
  canRedo() {
    return this._redoStack.length > 0;
  }

  /** Reset both stacks. */
  clear() {
    this._undoStack = [];
    this._redoStack = [];
  }
}
