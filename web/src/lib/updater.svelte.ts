import type { Device } from './device.svelte';
import { UpdateError, checkUpdate, installUpdate, isManifest, isNewer, otaBase, type InstallOptions, type Manifest, type Step, type UpdateErrorCode } from './update';

const LAST_CHECK_KEY = 'perkuno.otaCheck';
/** What the last check found, so the offer stays on screen until it is installed (the check itself runs once a day). */
const FOUND_KEY = 'perkuno.otaFound';
const DAY_MS = 24 * 3600 * 1000;

/** Update state for the decoration currently shown. */
export class Updater {
  manifest = $state<Manifest | null>(null);
  /** idle → checking → latest | available | failed */
  check = $state<'idle' | 'checking' | 'latest' | 'available' | 'failed'>('idle');
  step = $state<Step | null>(null);
  error = $state<UpdateErrorCode | null>(null);
  /** The offer comes from an earlier check: read it again before installing. */
  private remembered = false;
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
    if (Date.now() - last < DAY_MS && !st?.getItem('perkuno.ota')) return this.recall();
    await this.run(true);
    if (this.check !== 'failed') st?.setItem(key, String(Date.now()));
  }

  private get foundKey(): string {
    return `${FOUND_KEY}:${this.device.info?.mac ?? ''}`;
  }
  private recall(): void {
    const info = this.device.info;
    try {
      const m = JSON.parse(this.storage()?.getItem(this.foundKey) ?? 'null') as unknown;
      if (!info || !isManifest(m) || !isNewer(m, info)) return;
      this.manifest = m;
      this.check = 'available';
      this.remembered = true;
    } catch {
      /* broken storage: offered again after the next check */
    }
  }
  private remember(m: Manifest | null): void {
    try {
      if (m) this.storage()?.setItem(this.foundKey, JSON.stringify(m));
      else this.storage()?.removeItem(this.foundKey);
    } catch {
      /* storage full or blocked */
    }
  }

  async run(silent = false): Promise<void> {
    const info = this.device.info;
    if (!info || !this.supported || this.busy) return;
    this.check = 'checking';
    try {
      this.manifest = await checkUpdate(info, otaBase(this.storage()));
      this.check = this.manifest ? 'available' : 'latest';
      this.remembered = false;
      this.remember(this.manifest);
    } catch (e) {
      console.warn('update check', e);
      this.manifest = null;
      this.check = silent ? 'idle' : 'failed';
    }
  }

  async install(): Promise<boolean> {
    const m = this.manifest;
    if (!m || this.busy) return false;
    if (this.error || this.remembered) {
      // Retry or an offer from an earlier day: read the manifest again, a newer or corrected file may be published.
      await this.run(true);
      if (!this.manifest) {
        this.manifest = m;
        this.check = 'available';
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
