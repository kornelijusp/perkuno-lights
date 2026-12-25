import type { RemoteSession } from './remote';

/** What the phone app (Shell.svelte) gives the control page for one decoration. */
export interface AppLink {
  /** The name this phone remembers: a locked decoration does not tell its own. */
  name: string;
  /** The signed-in account's e-mail, to say which account may not control a locked decoration. */
  email: string | null;
  /** Null at home (direct), set away from home (through the relay with the account). */
  session: RemoteSession | null;
  /** Address of the decoration at home; unused away. */
  base: string;
  /** Back to the list of decorations. */
  list: (() => void) | null;
  /** Signed in to a Perkuno Lights account (needed only for control away from home). */
  signedIn: boolean;
  /** Opens the account screen. */
  signIn(): void;
  /** The decoration is linked to the signed-in account (changes while the page is open). */
  readonly linked: boolean;
  /** The account's list of decorations has been read (before that `linked` only means "not known yet"). */
  readonly known: boolean;
  /** The screen shown last for this decoration: kept when the way to it changes (Wi-Fi ↔ relay). */
  tab: string;
  /** May the app link it to the account without being asked? */
  auto(): boolean;
  /** Links the decoration whose one-time code was read at home to the account. */
  pair(code: string): Promise<boolean>;
  /** Another decoration on the home network was chosen. */
  pick(base: string): void;
  /** The relay refused the account for this decoration. */
  lost(): void;
  /** The decoration stopped answering at home. */
  offline(): void;
  /** The page works again (it reconnected by itself): no re-open needed. */
  recovered?(): void;
  /** The owner switched remote control on or off here. */
  switched(on: boolean): void;
  /** The owner unlinked all phones and accounts here. */
  unlinked(): void;
  /** "Only my account" at home: the session added to every request, and a new sign-in when it stops working. */
  local: { query(): string; relogin(): Promise<boolean> } | null;
  /** Sharing and the lock; null when not signed in or the decoration is not in the account. */
  share: Share | null;
}

/** Linking the signed-in account with the open decoration at home (App.svelte → settings screen). */
export interface PhoneLink {
  signedIn: boolean;
  signIn(): void;
  linked: boolean;
  state: 'idle' | 'busy' | 'failed';
  link(): void;
  switched(on: boolean): void;
  unlinked(): void;
}

export interface Share {
  role: 'owner' | 'member';
  members(): Promise<import('./account').Members | null>;
  invite(email: string): Promise<'ok' | 'email' | 'already' | 'full' | 'failed'>;
  cancel(email: string): Promise<boolean>;
  remove(account: string): Promise<boolean>;
  /** The owner only; the decoration restarts when it is switched off. */
  lock(on: boolean): Promise<{ locked: boolean } | 'owner' | 'offline' | 'failed'>;
  /** This account left the decoration (removed itself). */
  left(): void;
}
