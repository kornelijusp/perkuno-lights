<script lang="ts">
  // Account screen of the phone app. Needed only for control away from home: sign in, create an account (code by
  // e-mail), new password (code by e-mail), sign out, delete the account.
  import { untrack } from 'svelte';
  import Icon from './Icon.svelte';
  import type { Account, AuthError, Providers } from '../lib/account';
  import { t, type Key } from '../lib/i18n';

  // `oauth` opens the system sign-in window for Apple/Google (shell plugin); without it those buttons are not shown.
  let { account, done, privacy, oauth = null }: { account: Account; done: () => void; privacy: string; oauth?: ((p: 'apple' | 'google') => Promise<AuthError | null>) | null } = $props();

  type Step = 'signin' | 'signup' | 'code' | 'forgot' | 'reset' | 'profile';
  // The screen is mounted anew each time it opens, so the starting values are read once.
  const startEmail = untrack(() => account.email);
  let step = $state<Step>(startEmail ? 'profile' : 'signin');
  let email = $state(startEmail ?? '');
  let password = $state('');
  let code = $state('');
  let busy = $state(false);
  let error = $state<AuthError | null>(null);
  let info = $state('');
  let providers = $state<Providers>({ google: false, apple: false });
  /** after the code: the account is new ('signup') or the password is being changed ('recovery') */
  let purpose = $state<'signup' | 'recovery'>('signup');

  $effect(() => {
    void account.providers().then((p) => (providers = p));
  });

  const okEmail = $derived(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()));
  const okPassword = $derived(password.length >= 8);
  const okCode = $derived(/^\d{6,10}$/.test(code.replace(/\s/g, '')));

  async function run(fn: () => Promise<AuthError | null>, next?: () => void) {
    if (busy) return;
    busy = true;
    error = null;
    info = '';
    const e = await fn();
    busy = false;
    if (e) error = e;
    else next?.();
  }

  const go = (s: Step) => {
    step = s;
    error = null;
    info = '';
    code = '';
    if (s !== 'signin' && s !== 'signup') password = '';
  };

  function signIn() {
    void run(
      () => account.signIn(email, password),
      () => done(),
    );
  }
  function signUp() {
    void run(
      () => account.signUp(email, password),
      () => ((purpose = 'signup'), go('code')),
    );
  }
  function confirm() {
    void run(
      () => account.confirm(email, code, purpose),
      () => (purpose === 'recovery' ? go('reset') : done()),
    );
  }
  function forgot() {
    void run(
      () => account.forgot(email),
      () => ((purpose = 'recovery'), go('code')),
    );
  }
  function setPassword() {
    void run(
      () => account.setPassword(password),
      () => done(),
    );
  }
  async function signOut() {
    busy = true;
    await account.signOut();
    busy = false;
    done();
  }
  async function remove() {
    if (!confirm_(t('aDeleteAsk'))) return;
    busy = true;
    const ok = await account.deleteAccount();
    busy = false;
    if (ok) {
      info = t('aDeleted');
      setTimeout(done, 1200);
    } else error = 'failed';
  }
  const confirm_ = (q: string) => window.confirm(q);
  const errText = (e: AuthError) => t(('aErr_' + e) as Key);
</script>

<div class="acct" data-step={step}>
  <header>
    <button class="icon-btn" data-act="acct-back" aria-label={t('aBack')} onclick={() => (step === 'code' || step === 'forgot' || step === 'signup' ? go('signin') : done())}>
      <Icon name="back" size={22} />
    </button>
    <h1>{t('aAccount')}</h1>
  </header>

  {#if step === 'profile'}
    <p class="note">{t('aSignedInAs')}</p>
    <p class="who" data-email>{account.email}</p>
    <div class="acts">
      <button class="chip" data-act="sign-out" disabled={busy} onclick={signOut}>{t('aSignOut')}</button>
    </div>
    <div class="danger">
      <button class="link" data-act="delete-account" disabled={busy} onclick={remove}>{t('aDelete')}</button>
    </div>
  {:else}
    <p class="note">{t('aAccountWhy')}</p>

    {#if oauth && (step === 'signin' || step === 'signup') && (providers.apple || providers.google)}
      <!-- shown only when the sign-in service has them switched on -->
      <div class="social">
        {#if providers.apple}<button class="chip wide" data-act="apple" disabled={busy} onclick={() => oauth && run(() => oauth('apple'), done)}>{t('aWithApple')}</button>{/if}
        {#if providers.google}<button class="chip wide" data-act="google" disabled={busy} onclick={() => oauth && run(() => oauth('google'), done)}>{t('aWithGoogle')}</button>{/if}
        <p class="or">{t('aOr')}</p>
      </div>
    {/if}

    <form
      onsubmit={(e) => {
        e.preventDefault();
        if (step === 'signin' && okEmail && okPassword) signIn();
        else if (step === 'signup' && okEmail && okPassword) signUp();
        else if (step === 'code' && okCode) confirm();
        else if (step === 'forgot' && okEmail) forgot();
        else if (step === 'reset' && okPassword) setPassword();
      }}
    >
      {#if step === 'signin' || step === 'signup' || step === 'forgot'}
        <label>
          <span>{t('aEmail')}</span>
          <input type="email" name="email" autocomplete="username" inputmode="email" autocapitalize="off" spellcheck="false" bind:value={email} />
        </label>
      {/if}
      {#if step === 'signin' || step === 'signup' || step === 'reset'}
        <label>
          <span>{step === 'signin' ? t('aPassword') : t('aPasswordNew')}</span>
          <input type="password" name="password" autocomplete={step === 'signin' ? 'current-password' : 'new-password'} minlength="8" bind:value={password} />
        </label>
      {/if}
      {#if step === 'code'}
        <p class="note">{t('aCodeSent', { email: email.trim() })}</p>
        <label>
          <span>{t('aCode')}</span>
          <input class="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="12" bind:value={code} />
        </label>
      {/if}

      {#if error}<p class="err" role="alert" data-error={error}>{errText(error)}</p>{/if}
      {#if info}<p class="note" role="status">{info}</p>{/if}

      {#if step === 'signin'}
        <button class="chip primary wide" type="submit" data-act="do-sign-in" disabled={busy || !okEmail || !okPassword}>{t('aSignIn')}</button>
        <button class="link" type="button" data-act="to-forgot" onclick={() => go('forgot')}>{t('aForgot')}</button>
        <p class="alt">{t('aNoAccount')} <button class="link" type="button" data-act="to-signup" onclick={() => go('signup')}>{t('aCreate')}</button></p>
      {:else if step === 'signup'}
        <button class="chip primary wide" type="submit" data-act="do-sign-up" disabled={busy || !okEmail || !okPassword}>{t('aCreate')}</button>
        <p class="alt"><button class="link" type="button" data-act="to-signin" onclick={() => go('signin')}>{t('aHaveAccount')}</button></p>
      {:else if step === 'code'}
        <button class="chip primary wide" type="submit" data-act="do-confirm" disabled={busy || !okCode}>{t('aConfirm')}</button>
        <button
          class="link"
          type="button"
          data-act="resend"
          disabled={busy}
          onclick={() => run(() => (purpose === 'signup' ? account.resend(email) : account.forgot(email)))}>{t('aResend')}</button
        >
      {:else if step === 'forgot'}
        <button class="chip primary wide" type="submit" data-act="do-forgot" disabled={busy || !okEmail}>{t('aSendCode')}</button>
      {:else if step === 'reset'}
        <button class="chip primary wide" type="submit" data-act="do-reset" disabled={busy || !okPassword}>{t('aSave')}</button>
      {/if}
    </form>
  {/if}

  <p class="foot"><a href={privacy} target="_blank" rel="noopener noreferrer">{t('aPrivacy')}</a></p>
</div>

<style>
  .acct {
    max-width: 520px;
    margin: 0 auto;
    padding: max(var(--s3), var(--sa-top)) max(var(--s5), var(--sa-right)) calc(var(--s6) + var(--sa-bottom))
      max(var(--s5), var(--sa-left));
    min-height: 100dvh;
    display: grid;
    align-content: start;
    gap: var(--s4);
  }
  header {
    min-height: 52px;
    display: flex;
    align-items: center;
    gap: var(--s2);
    margin-left: calc(-1 * var(--s3));
  }
  h1 {
    margin: 0;
    font-size: 1.4rem;
    font-weight: 600;
  }
  .note {
    margin: 0;
    color: var(--muted);
    font-size: 0.92rem;
    line-height: 1.45;
  }
  .who {
    margin: 0;
    font-size: 1.1rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  form {
    display: grid;
    gap: var(--s4);
  }
  label {
    display: grid;
    gap: 6px;
    font-size: 0.86rem;
    color: var(--muted);
  }
  input {
    min-height: 48px;
    padding: 0 var(--s3);
    border: 1px solid var(--line);
    border-radius: var(--r-s);
    background: var(--surface);
    font-size: 1rem;
    color: var(--text);
  }
  input:focus {
    outline: none;
    border-color: var(--ink);
  }
  .code {
    font-size: 1.5rem;
    letter-spacing: 0.3em;
    text-align: center;
  }
  .wide {
    width: 100%;
    justify-content: center;
    min-height: 48px;
  }
  .link {
    justify-self: start;
    min-height: 44px;
    color: var(--text);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .alt {
    margin: 0;
    color: var(--muted);
    display: flex;
    align-items: center;
    gap: var(--s2);
    flex-wrap: wrap;
  }
  .err {
    margin: 0;
    color: #b3261e;
    font-size: 0.92rem;
  }
  .social {
    display: grid;
    gap: var(--s3);
  }
  .or {
    margin: 0;
    text-align: center;
    color: var(--muted);
    font-size: 0.85rem;
  }
  .acts {
    display: flex;
    gap: var(--s3);
  }
  .danger {
    margin-top: var(--s6);
    padding-top: var(--s4);
    border-top: 1px solid var(--line);
  }
  .danger .link {
    color: #b3261e;
  }
  .foot {
    margin: var(--s5) 0 0;
    font-size: 0.85rem;
  }
  .foot a {
    color: var(--muted);
  }
</style>
