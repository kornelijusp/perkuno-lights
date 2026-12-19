import type { Device } from './device.svelte';
import { UpdateError, checkUpdate, installUpdate, otaBase, type InstallOptions, type Manifest, type Step, type UpdateErrorCode } from './update';

const LAST_CHECK_KEY = 'perkuno.otaCheck';
const DAY_MS = 24 * 3600 * 1000;

/** Update state for the decoration currently shown. */
export class Updater {
  manifest = $state<Manifest | null>(null);
  /** idle → checking → latest | available | failed */
  check = $state<'idle' | 'checking' | 'latest' | 'available' | 'failed'>('idle');
  step = $state<Step | null>(null);
  error = $state<UpdateErrorCode | null>(null);
  readonly busy = $derived(this.step !== null && this.step !== 'done');

  constructor(
    private device: Device,
    private via: Pick<InstallOptions, 'fetch' | 'upload'> = {},
  ) {}

  /** Only decorations running the Perkuno firmware can be updated from here. */
  get supported(): boolean {
    return !!this.device.info?.perkuno?.fw;
  }

  private storage(): Storage | undefined {
    try {
      return window.localStorage;
    } catch {
      return undefined; // blocked in private mode
    }
  }

  /** Automatic check, at most once a day per phone and decoration; errors stay silent (no internet is normal). */
  async auto(): Promise<void> {
    const key = `${LAST_CHECK_KEY}:${this.device.info?.mac ?? ''}`;
    const st = this.storage();
    const last = Number(st?.getItem(key) ?? 0);
    if (Date.now() - last < DAY_MS && !st?.getItem('perkuno.ota')) return;
    await this.run(true);
    if (this.check !== 'failed') st?.setItem(key, String(Date.now()));
  }

  async run(silent = false): Promise<void> {
    const info = this.device.info;
    if (!info || !this.supported || this.busy) return;
    this.check = 'checking';
    try {
      this.manifest = await checkUpdate(info, otaBase(this.storage()));
      this.check = this.manifest ? 'available' : 'latest';
    } catch (e) {
      console.warn('update check', e);
      this.manifest = null;
      this.check = silent ? 'idle' : 'failed';
    }
  }

  async install(): Promise<boolean> {
    const m = this.manifest;
    if (!m || this.busy) return false;
    if (this.error) {
      // Retry: read the manifest again, the published file may have been corrected meanwhile.
      await this.run(true);
      if (!this.manifest) {
        this.manifest = m;
        this.error = 'manifest';
        return false;
      }
    }
    const m2 = this.manifest ?? m;
    this.error = null;
    try {
      await installUpdate(this.device.base, otaBase(this.storage()), m2, { ...this.via, onStep: (s) => (this.step = s) });
      return true;
    } catch (e) {
      console.warn('update', e);
      this.error = e instanceof UpdateError ? e.code : 'rejected';
      this.step = null;
      return false;
    }
  }

  reset(): void {
    this.manifest = null;
    this.check = 'idle';
    this.step = null;
    this.error = null;
  }
}
