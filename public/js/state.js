/**
 * @fileoverview Centralized application state management.
 * Provides a reactive state container that dispatches change events.
 * @module state
 */

/** Default state values used on initialization and reset. */
const DEFAULT_STATE = () => ({
  currentView: 'view-connect',
  isConnected: false,
  isLocalMode: false,
  fileKey: null,
  fileData: null,
  parsedTree: null,
  generatedCode: null,       // { html, css }
  generatedPrompt: '',
  selectedNodes: new Set(),
  currentScreen: 'main',
  editMode: false,
  zoom: 100,
  devicePreset: { name: 'Figma', width: 1280, height: 720 },
  hasUnsavedChanges: false,
  screenNodes: {},
  screenImages: {},
  activePlugin: null,
});

/**
 * Centralized application state container.
 *
 * Extends `EventTarget` so consumers can listen for `'change'` events.
 * Each mutation dispatches a {@link CustomEvent} whose `detail` carries
 * `{ key, value, old }`.
 *
 * @example
 * import { appState } from './state.js';
 *
 * appState.subscribe('zoom', ({ detail }) => {
 *   console.log('Zoom changed to', detail.value);
 * });
 *
 * appState.set('zoom', 150);
 */
export class AppState extends EventTarget {
  /** @type {Object} Internal state store */
  _state;

  constructor() {
    super();
    this._state = DEFAULT_STATE();
  }

  /**
   * Get a single state value by key.
   * @param {string} key - The state property name.
   * @returns {*} The current value, or `undefined` if the key does not exist.
   */
  get(key) {
    return this._state[key];
  }

  /**
   * Set a state value and dispatch a `'change'` event.
   *
   * The event's `detail` object contains:
   * - `key`   – the property name that changed
   * - `value` – the new value
   * - `old`   – the previous value
   *
   * @param {string} key   - The state property name.
   * @param {*}      value - The new value.
   */
  set(key, value) {
    const old = this._state[key];
    this._state[key] = value;
    this.dispatchEvent(
      new CustomEvent('change', { detail: { key, value, old } }),
    );
  }

  /**
   * Return a shallow copy of the entire state object.
   * @returns {Object} A snapshot of all current state entries.
   */
  getAll() {
    return { ...this._state };
  }

  /**
   * Subscribe to changes for a specific key.
   *
   * This is a convenience wrapper around `addEventListener('change', …)`
   * that filters events so `callback` is only invoked when the given
   * key is the one that changed.
   *
   * @param {string}   key      - The state key to watch.
   * @param {Function} callback - Receives the full `CustomEvent`.
   * @returns {Function} An unsubscribe function that removes the listener.
   */
  subscribe(key, callback) {
    /** @param {CustomEvent} e */
    const handler = (e) => {
      if (e.detail.key === key) callback(e);
    };
    this.addEventListener('change', handler);
    return () => this.removeEventListener('change', handler);
  }

  /**
   * Reset all state values back to their defaults.
   * Dispatches a `'change'` event for every key that is restored.
   */
  reset() {
    const defaults = DEFAULT_STATE();
    for (const key of Object.keys(defaults)) {
      const old = this._state[key];
      this._state[key] = defaults[key];
      this.dispatchEvent(
        new CustomEvent('change', { detail: { key, value: defaults[key], old } }),
      );
    }
  }
}

/** Singleton application state instance. */
export const appState = new AppState();
