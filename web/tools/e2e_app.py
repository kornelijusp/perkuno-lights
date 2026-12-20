# Browser E2E for the phone app page (dist-app): two mock decorations + the real relay + a stand-in sign-in service.
#   auth:  AUTH_SECRET=e2e-secret PORT=8930 node web/tools/fake-auth.mjs
#   relay: cd relay && RELAY_DB=:memory: RELAY_APP_ORIGINS=http://127.0.0.1:8920 LIGHTS_JWT_SECRET=e2e-secret RELAY_AUTH_URL=http://127.0.0.1:8930 PORT=8910 HOST=127.0.0.1 node server.mjs
#   mocks: node tools/mock-wled.mjs --port 8901 --name "Aurora" --perkuno 0.6.1 --relay ws://127.0.0.1:8910/dev --relay-link http://127.0.0.1:8910/
#          node tools/mock-wled.mjs --port 8902 --name "Zvaigzde" --mac a0b1c2d3e4f6 --perkuno 0.6.1
#   page:  cd web/dist-app && python3 -m http.server 8920 --bind 127.0.0.1
#   browser_exec: exec(open('<repo>/web/tools/e2e_app.py').read())
import json, time, urllib.request, urllib.error

A, B, R, P, F = 'http://127.0.0.1:8901', 'http://127.0.0.1:8902', 'http://127.0.0.1:8910', 'http://127.0.0.1:8920', 'http://127.0.0.1:8930'
MAC_A, MAC_B = 'a0b1c2d3e4f5', 'a0b1c2d3e4f6'
EMAIL, PW = 'jonas@example.com', 'ilgas-slaptazodis'
results = []


def http(base, path, body=None, method=None, headers=None):
    req = urllib.request.Request(base + path, data=None if body is None else json.dumps(body).encode(), method=method or ('GET' if body is None else 'POST'))
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    if body is not None:
        req.add_header('Content-Type', 'application/json')
    try:
        r = urllib.request.urlopen(req, timeout=5)
        return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e:
        return e.code, None


def mock(base=A, path='/__mock/state', body=None):
    return http(base, path, body)[1]


def check(name, cond, detail=''):
    results.append({'check': name, 'ok': bool(cond), 'detail': str(detail)[:240]})


def wait_until(fn, timeout=8.0):
    end = time.time() + timeout
    while time.time() < end:
        try:
            if fn():
                return True
        except Exception:
            pass
        time.sleep(0.15)
    return False


def q(expr):
    return js(f"(() => {{ try {{ return {expr}; }} catch (e) {{ return null; }} }})()")


def click(selector):
    wait_until(lambda: q(f"(() => {{ const el=document.querySelector({json.dumps(selector)}); return !!el && !el.disabled; }})()"))
    return q(f"(() => {{ const el=document.querySelector({json.dumps(selector)}); if(!el) return false; el.click(); return true; }})()")


def type_in(selector, value):
    wait_until(lambda: q(f"!!document.querySelector({json.dumps(selector)})"))
    return q(f"""(() => {{ const el=document.querySelector({json.dumps(selector)}); if(!el) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, {json.dumps(value)});
      el.dispatchEvent(new Event('input', {{bubbles:true}})); return true; }})()""")


def tab(name):
    click(f'.tabs [data-tab={name}]')
    return wait_until(lambda: q("document.querySelector('main')?.dataset.tab") == name)


def load(scan, clear=False):
    goto_url(P + '/?lang=lt')
    wait_for_load()
    if clear:
        js("localStorage.clear()")
    js(f"localStorage.setItem('perkuno.app.relay', {json.dumps(R)}); localStorage.setItem('perkuno.app.scan', {json.dumps(json.dumps(scan))})")
    goto_url(P + '/?lang=lt&t=' + str(time.time()))
    wait_for_load()
    js("window.confirm = () => true")


def text():
    return q("document.body.innerText") or ''


def dev_name():
    return q("document.querySelector('.dev-name')?.textContent")


def set_ips(mapping, current=None):
    js("""(() => { const k='perkuno.app.devices'; const d=JSON.parse(localStorage.getItem(k)||'[]'); const m=%s; d.forEach(x => { if (x.id in m) x.ip = m[x.id]; }); localStorage.setItem(k, JSON.stringify(d)); %s })()"""
       % (json.dumps(mapping), f"localStorage.setItem('perkuno.app.current', {json.dumps(current)});" if current else "localStorage.removeItem('perkuno.app.current');"))


def phone_state():
    return q("document.querySelector('[data-phone]')?.dataset.phone")


def account_devices():
    tok = q("JSON.parse(localStorage.getItem('perkuno.app.session')||'null')?.access")
    return http(R, '/api/account/devices', headers={'Authorization': 'Bearer ' + (tok or 'x')})


for base in (A, B):
    mock(base, '/__mock/reset', {})
http(F, '/__fake/reset')

# 0 nothing on the network
load([], clear=True)
check('empty network → clear explanation', wait_until(lambda: 'Dekoracijų nerasta' in text()), text()[:160])

# 1 at home without an account: found and controlled directly
load(['127.0.0.1:8901'])
check('single decoration opens without a tap and without an account', wait_until(lambda: dev_name() == 'Aurora' and q("!!document.querySelector('.power')"), 12), text()[:160])
click('.power')
check('direct control at home works signed out', wait_until(lambda: mock()['state']['on'] is False), mock()['state']['on'])
click('.power')
wait_until(lambda: mock()['state']['on'] is True)

# 2 remote switch on, still signed out: nothing is linked, the page asks for an account
tab('tune')
click('[data-sw=remote]')
check('remote on → decoration connected to the relay', wait_until(lambda: mock()['remote']['conn'] is True, 10), mock()['remote'])
check('signed out → asks to sign in, links nothing', wait_until(lambda: phone_state() == 'signed-out', 8) and mock()['remote']['phones'] == 0, (phone_state(), mock()['remote']))
check('…with a sign-in button', q("!!document.querySelector('[data-act=sign-in]')"))

# 3 create an account (code by e-mail) from that button
click('[data-act=sign-in]')
check('account screen opens', wait_until(lambda: q("document.querySelector('.acct')?.dataset.step") == 'signin'))
check('it says the account is only for away from home', 'Namų Wi-Fi tinkle programėlė veikia ir be jos' in text())
click('[data-act=to-signup]')
type_in('input[name=email]', EMAIL)
type_in('input[name=password]', 'trumpas')
check('short password keeps the button off', q("document.querySelector('[data-act=do-sign-up]').disabled") is True)
type_in('input[name=password]', PW)
click('[data-act=do-sign-up]')
check('code step after sign-up', wait_until(lambda: q("document.querySelector('.acct')?.dataset.step") == 'code'), text()[:200])
type_in('input[name=code]', '00000000')
click('[data-act=do-confirm]')
check('wrong code → plain error', wait_until(lambda: q("document.querySelector('[data-error]')?.dataset.error") == 'code'), text()[:200])
type_in('input[name=code]', '1234 5678')
click('[data-act=do-confirm]')
check('right code → signed in, back to the list', wait_until(lambda: q("document.querySelector('.shell')?.dataset.signed") == 'in', 10), text()[:200])
capture_screenshot()

# 4 opening the decoration at home links it to the account by itself
click(f'[data-dev={MAC_A}]')
wait_until(lambda: dev_name() == 'Aurora', 12)
tab('tune')
check('at home + signed in + remote on → linked by itself', wait_until(lambda: phone_state() == 'linked', 20), q("document.querySelector('.remote')?.innerText"))
st, body = account_devices()
check('the account has the decoration on the relay', st == 200 and [d['name'] for d in body['devices']] == ['Aurora'], body)
check('decoration counts one link', wait_until(lambda: mock()['remote']['phones'] == 1), mock()['remote'])
check('no pairing code left on the page', not q("document.documentElement.innerHTML.match(/#p=[\\w-]{16,}/)"))

# 5 the second decoration at home: works without being in the account
click('[data-act=list]')
load(['127.0.0.1:8901', '127.0.0.1:8902'])
wait_until(lambda: dev_name() == 'Aurora', 12)
click('[data-act=list]')
check('list: other decoration found on this network', wait_until(lambda: q(f"!!document.querySelector('[data-new={MAC_B}]')"), 10), text()[:200])
click(f'[data-new={MAC_B}]')
wait_until(lambda: dev_name() == 'Zvaigzde', 12)
click('.power')
check('second decoration controlled, first untouched', wait_until(lambda: mock(B)['state']['on'] is False) and mock(A)['state']['on'] is True)
click('.power')
wait_until(lambda: mock(B)['state']['on'] is True)

# 5b all on / off, rooms and order (list screen)
click('[data-act=list]')
check('list: "All off" / "All on" shown with two decorations', wait_until(lambda: q("!!document.querySelector('[data-act=all-off]')"), 10))
click('[data-act=all-off]')
check('All off → both off', wait_until(lambda: mock(A)['state']['on'] is False and mock(B)['state']['on'] is False, 8) and 'Išjungta: 2 iš 2' in text(), text()[:200])
click('[data-act=all-on]')
check('All on → both on', wait_until(lambda: mock(A)['state']['on'] is True and mock(B)['state']['on'] is True, 8))
click('[data-act=arrange]')
js("window.prompt = () => 'Svetainė'")
q(f"(() => {{ const s=document.querySelector('[data-edit=\"{MAC_B}\"] select'); s.value='__new'; s.dispatchEvent(new Event('change', {{bubbles: true}})); }})()")
check('new room from the arrange mode', wait_until(lambda: q("!!document.querySelector('[data-room=\"Svetainė\"]')")) and q(f"JSON.parse(localStorage.getItem('perkuno.app.devices')).find(d=>d.id==='{MAC_B}').room") == 'Svetainė')
click('[data-room="Svetainė"] [data-act=room-off]')
check('room off → only that room', wait_until(lambda: mock(B)['state']['on'] is False) and mock(A)['state']['on'] is True)
click('[data-room="Svetainė"] [data-act=room-on]')
wait_until(lambda: mock(B)['state']['on'] is True)
q(f"(() => {{ const s=document.querySelector('[data-edit=\"{MAC_B}\"] select'); s.value=''; s.dispatchEvent(new Event('change', {{bubbles: true}})); }})()")
order = lambda: q("[...document.querySelectorAll('[data-dev]')].map(e=>e.dataset.dev).join(',')")
before_order = order()
q(f"document.querySelector('[data-edit=\"{MAC_B}\"] .up').click()")
check('move up changes the order', wait_until(lambda: order() == f'{MAC_B},{MAC_A}'), (before_order, order()))
q(f"document.querySelector('[data-edit=\"{MAC_B}\"] .up + button').click()")
wait_until(lambda: order() == f'{MAC_A},{MAC_B}')
click('[data-act=arrange]')
click(f'[data-dev="{MAC_A}"]')
wait_until(lambda: dev_name() == 'Aurora', 12)

# 5c the phone leaves the Wi-Fi while the page is open, then comes back (Wi-Fi <-> mobile data)
check('at home, direct', wait_until(lambda: dev_name() == 'Aurora' and not q("!!document.querySelector('.away')"), 12))
http(A, '/__mock/lan', {'down': True})
check('Wi-Fi lost → page switches to the relay by itself', wait_until(lambda: q("!!document.querySelector('.away')") and q("!!document.querySelector('.power')"), 25), text()[:200])
before = len(mock()['log'])
click('.power')
check('…and control works through the relay', wait_until(lambda: any(e['via'] == 'relay' for e in mock()['log'][before:]), 10))
click('.power')
wait_until(lambda: mock()['state']['on'] is True)
http(A, '/__mock/lan', {'down': False})
js("window.dispatchEvent(new Event('online'))")
check('back on Wi-Fi → direct again within seconds', wait_until(lambda: dev_name() == 'Aurora' and not q("!!document.querySelector('.away')") and q("!!document.querySelector('.power')"), 15), text()[:200])
check('no "unreachable" left on screen', 'Nepasiekiama' not in text(), text()[:200])

# 6 away from home: through the relay with the account
set_ips({MAC_A: '127.0.0.1:8990', MAC_B: '127.0.0.1:8991'}, MAC_A)
load([])
check('away: opens through the relay with the account', wait_until(lambda: dev_name() == 'Aurora' and q("!!document.querySelector('.away')"), 15), text()[:160])
before = len(mock()['log'])
click('.power')
check('away: command arrives through the relay', wait_until(lambda: any(e['via'] == 'relay' for e in mock()['log'][before:])) and mock()['state']['on'] is False)
click('.power')
wait_until(lambda: mock()['state']['on'] is True)
tab('tune')
check('away: no home-only switches', not q("!!document.querySelector('[data-sw=remote]')") and not q("!!document.querySelector('[data-act=pair]')"))
click('[data-act=list]')
check('away list: Aurora „Ne namuose“', wait_until(lambda: q(f"document.querySelector('[data-dev={MAC_A}] small')?.textContent") == 'Ne namuose', 10), text()[:200])
click(f'[data-dev={MAC_B}]')
check('away: decoration not in the account explains what to do', wait_until(lambda: q("!!document.querySelector('.shell [role=alert]')"), 10), text()[:260])

# 7 a new phone signed in to the same account sees the decoration at once
js("localStorage.removeItem('perkuno.app.devices'); localStorage.removeItem('perkuno.app.current')")
load([])
check('new phone: account decoration listed without being home', wait_until(lambda: q("document.querySelectorAll('[data-remote-dev]').length") == 1 and 'Aurora' in text(), 12), text()[:200])
click('[data-remote-dev]')
check('new phone: controls it away from home', wait_until(lambda: dev_name() == 'Aurora' and q("!!document.querySelector('.power')"), 15), text()[:160])
before = len(mock()['log'])
click('.power')
check('new phone: command arrives', wait_until(lambda: any(e['via'] == 'relay' for e in mock()['log'][before:])) and mock()['state']['on'] is False)
click('.power')
wait_until(lambda: mock()['state']['on'] is True)
click('[data-act=list]')

# 8 sign out → nothing away from home; sign in again with the password → back
click('[data-act=account]')
check('account screen shows who is signed in', wait_until(lambda: EMAIL in text()))
click('[data-act=sign-out]')
check('signed out: session gone', wait_until(lambda: q("document.querySelector('.shell')?.dataset.signed") == 'out') and q("localStorage.getItem('perkuno.app.session')") is None)
check('signed out: remote-only decoration no longer listed', not q("document.querySelector('[data-remote-dev]')"))
click('[data-act=account]')
type_in('input[name=email]', EMAIL)
type_in('input[name=password]', 'neteisingas1')
click('[data-act=do-sign-in]')
check('wrong password → plain error', wait_until(lambda: q("document.querySelector('[data-error]')?.dataset.error") == 'credentials'))
type_in('input[name=password]', PW)
click('[data-act=do-sign-in]')
check('password sign-in → account decoration back', wait_until(lambda: q("document.querySelectorAll('[data-remote-dev]').length") == 1, 12), text()[:200])

# 9 a forged account token gets nothing
devs = (account_devices()[1] or {'devices': [{'id': 'x'}]})['devices']
st2, _ = http(R, '/api/d/json/state', headers={'Authorization': 'Bearer x.y.z', 'X-Device': devs[0]['id'] if devs else 'x'})
check('a forged account token is refused', st2 == 401, st2)

# 10 at home: unlink all → gone from the account, no silent re-link, button links again
js("localStorage.setItem('perkuno.app.devices', JSON.stringify([{id:%s,name:'Aurora',ip:'127.0.0.1:8901'}])); localStorage.setItem('perkuno.app.current', %s)" % (json.dumps(MAC_A), json.dumps(MAC_A)))
load(['127.0.0.1:8901'])
wait_until(lambda: dev_name() == 'Aurora' and not q("!!document.querySelector('.away')"), 12)
tab('tune')
check('home again (new phone): links by itself', wait_until(lambda: phone_state() == 'linked', 20), phone_state())
click('[data-act=unlink]')
check('unlink all → removed from the account', wait_until(lambda: account_devices()[1]['devices'] == [], 10), account_devices())
time.sleep(4)
check('no silent re-link behind the owner\'s back', account_devices()[1]['devices'] == [] and mock()['remote']['phones'] == 0, mock()['remote'])
click('[data-act=link-this]')
check('button links it again', wait_until(lambda: phone_state() == 'linked' and len(account_devices()[1]['devices']) == 1, 20))

# 10b sharing with a family member and "Only my account"
ONA, ONA_PW = 'ona@example.com', 'onos-slaptazodis'
def tok():
    return q("JSON.parse(localStorage.getItem('perkuno.app.session')||'null')?.access")
def api(token, path, body=None, method=None):
    return http(R, path, body, method, {'Authorization': 'Bearer ' + (token or 'x')})
def sign_out():
    click('[data-act=list]')
    click('[data-act=account]')
    wait_until(lambda: q("!!document.querySelector('[data-act=sign-out]')"))
    click('[data-act=sign-out]')
    wait_until(lambda: q("document.querySelector('.shell')?.dataset.signed") == 'out')
def sign_in(email, pw):
    click('[data-act=account]')
    wait_until(lambda: q("!!document.querySelector('input[name=email]')"))
    type_in('input[name=email]', email)
    type_in('input[name=password]', pw)
    click('[data-act=do-sign-in]')
    return wait_until(lambda: q("document.querySelector('.shell')?.dataset.signed") == 'in', 10)

owner_tok = tok()
rid = account_devices()[1]['devices'][0]['id']
check('share button in the header of an account decoration', wait_until(lambda: q("!!document.querySelector('[data-act=share]')"), 8))
check('sync is one tap away in the header', q("!!document.querySelector('[data-act=sync]')"))
click('[data-act=share]')
check('share sheet lists the owner (me)', wait_until(lambda: q("document.querySelector('[data-members]')?.dataset.members") == '1') and 'jūs' in text(), text()[-300:])
type_in('#sh-email', 'ne-adresas')
click('[data-act=invite]')
check('bad e-mail → plain error', wait_until(lambda: 'Neteisingas el. pašto adresas' in text()))
type_in('#sh-email', ONA)
click('[data-act=invite]')
check('invite shown as waiting', wait_until(lambda: q("!!document.querySelector('[data-invite=\"%s\"]')" % ONA)))
http(F, '/signup', {'email': ONA, 'password': ONA_PW})
st, s = http(F, '/verify', {'email': ONA, 'token': '12345678', 'type': 'signup'})
ona_tok = s['access_token']
st, body = api(ona_tok, '/api/account/devices')
d0 = (body or {}).get('devices', [{}])[0]
check('invited person signs in → decoration is theirs as member, with its MAC', st == 200 and d0.get('role') == 'member' and d0.get('mac') == MAC_A, body)

# lock on (owner)
click('[data-sw=lock]')
check('lock on → the decoration made a key and the relay keeps it', wait_until(lambda: bool(mock()['lock']['key']), 10), mock()['lock'])
check('a browser without the key is refused', http(A, '/json/state')[0] == 401 and http(A, '/json/info')[1].get('locked') is True)
check('…and the sign-in endpoint needs the key', http(A, '/perkuno/login?n=x&p=' + '0' * 64)[0] == 403)
check('owner phone signs in at home by itself and controls it', wait_until(lambda: mock()['lock']['sessions'] >= 1 and dev_name() == 'Aurora' and q("!!document.querySelector('.power')"), 15), (mock()['lock'], text()[:160]))
check('locked badge shown', q("!!document.querySelector('[data-badge=locked]')"))
before = len(mock()['log'])
click('.power')
check('owner: command arrives directly (not via relay)', wait_until(lambda: mock()['state']['on'] is False) and any(e.get('via') != 'relay' for e in mock()['log'][before:]), mock()['log'][before:])
click('.power')
wait_until(lambda: mock()['state']['on'] is True)
check('lock cannot switch remote off or unlink all', http(A, '/__mock/state')[1]['remote']['on'] is True)

# firmware update from the app while locked, at home (session on /update, sign-in again after the restart)
import base64, hashlib
fw = bytes([0xE9]) + b'perkuno-fw:0.9.9;' + bytes(150000)
man = {'fw': '0.9.9', 'ui': '0.9.9', 'wled': '16.0.1', 'release': 'PERKUNO_SLWF03', 'file': 'fw.bin', 'size': len(fw), 'sha256': hashlib.sha256(fw).hexdigest(), 'notes': {'lt': 'Bandomasis.'}}
http(A, '/__mock/ota', {'files': {'PERKUNO_SLWF03.json': base64.b64encode(json.dumps(man).encode()).decode(), 'fw.bin': base64.b64encode(fw).decode()}})
js(f"localStorage.setItem('perkuno.ota', {json.dumps(A + '/__ota/')})")
check('locked page shows the firmware version (signed in)', wait_until(lambda: (tab('tune') or True) and q("!!document.querySelector('[data-act=check]')"), 10))
click('[data-act=check]')
check('update offered', wait_until(lambda: '0.9.9' in (q("document.body.innerText") or ''), 10), q("document.querySelector('.upd-row')?.textContent"))
tab('home'); click('.upd-banner'); click('dialog[open] [data-act=install]')
check('locked decoration accepted the update (with the session)', wait_until(lambda: any(e['via'] == 'update' and e['patch'].get('ver') == '0.9.9' for e in mock()['log']), 15), [e for e in mock()['log'] if e['via'] == 'update'])
check('…restarted, still locked, app signed in again and sees the new version', wait_until(lambda: mock()['perkuno'] == '0.9.9' and mock()['lock']['on'] and mock()['lock']['sessions'] >= 1 and q("!!document.querySelector('.power')"), 25), (mock()['perkuno'], mock()['lock']))
js("localStorage.removeItem('perkuno.ota')")

# the member's phone (never saw it at home): recognised by MAC, signs in with the key from the relay
sign_out()
js("localStorage.removeItem('perkuno.app.devices'); localStorage.removeItem('perkuno.app.current')")
check('member signs in', sign_in(ONA, ONA_PW))
load(['127.0.0.1:8901'])
check('member phone at home: the shared decoration is listed (recognised by MAC)', wait_until(lambda: q("!!document.querySelector('[data-dev=\"%s\"]')" % MAC_A), 12), text()[:200])
click('[data-dev="%s"]' % MAC_A)
check('member phone at home: opens the locked decoration with its own session', wait_until(lambda: dev_name() == 'Aurora' and q("!!document.querySelector('.power')"), 15) and mock()['lock']['sessions'] >= 2, (mock()['lock'], text()[:200]))
click('.power')
check('member: control works', wait_until(lambda: mock()['state']['on'] is False))
click('.power')
wait_until(lambda: mock()['state']['on'] is True)
click('[data-act=share]')
check('member: lock switch is owner-only', wait_until(lambda: q("document.querySelector('[data-sw=lock]')?.disabled") is True))
js("document.querySelector('dialog[data-sheet=share]')?.close()")

# owner removes the member → key changes, member's phone is out
key_before = mock()['lock']['key']
st, mem = api(owner_tok, '/api/account/devices/%s/members' % rid)
ona_id = [m['id'] for m in mem['members'] if m['email'] == ONA][0]
check('owner removes the member', api(owner_tok, '/api/account/devices/%s/members/%s' % (rid, ona_id), method='DELETE')[0] == 200)
check('…the decoration got a new key, old sessions dropped', wait_until(lambda: mock()['lock']['key'] not in (None, key_before) and mock()['lock']['sessions'] == 0, 10), mock()['lock'])
load(['127.0.0.1:8901'])
wait_until(lambda: q("!!document.querySelector('[data-dev=\"%s\"]')" % MAC_A), 12)
click('[data-dev="%s"]' % MAC_A)
check('removed member at home: sees "locked", cannot control', wait_until(lambda: q("!!document.querySelector('[data-locked]')") or 'užrakinta' in text(), 15) and not q("!!document.querySelector('.power')"), text()[:200])

# owner unlocks (through the relay)
st, r = api(owner_tok, '/api/account/devices/%s/lock' % rid, {'on': False})
check('owner unlocks → open to the home network again', st == 200 and r.get('locked') is False and mock()['lock']['key'] is None and http(A, '/json/state')[0] == 200, (st, r))
sign_out()
check('owner signs in again', sign_in(EMAIL, PW))
load(['127.0.0.1:8901'])
wait_until(lambda: dev_name() == 'Aurora', 12)

# 11 delete the account inside the app
click('[data-act=list]')
click('[data-act=account]')
click('[data-act=delete-account]')
check('account deleted through the relay (service call)', wait_until(lambda: (http(F, '/__fake/state')[1]['admin'] or [{}])[-1].get('role') == 'service_role', 10), http(F, '/__fake/state')[1])
check('…signed out and the decoration forgotten by the relay', wait_until(lambda: q("localStorage.getItem('perkuno.app.session')") is None and mock()['remote']['phones'] == 0, 10), mock()['remote'])

# 12 cleanup
goto_url(P + '/?lang=lt')
wait_for_load()
js("localStorage.clear()")
for base in (A, B):
    mock(base, '/__mock/reset', {})
check('relay has no decoration after reset', wait_until(lambda: http(R, '/healthz')[1]['devices'] == 0, 10))

fails = [r for r in results if not r['ok']]
print(json.dumps({'total': len(results), 'passed': len(results) - len(fails), 'failed': fails}, ensure_ascii=False, indent=1))
