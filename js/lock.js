/* Bloqueo con PIN y, opcionalmente, Face ID (WebAuthn).
   Es un candado de pantalla: evita que alguien con tu teléfono desbloqueado vea tus cuentas.
   No cifra los datos guardados. Se configura por dispositivo (no se sincroniza). */
const Lock = (() => {
  const AWAY = 120000; // vuelve a bloquear tras 2 minutos fuera (tomar la foto de un recibo no lo activa)
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => localStorage.setItem(k, v);
  const del = k => { try { localStorage.removeItem(k); } catch (e) { } };
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const random = n => crypto.getRandomValues(new Uint8Array(n));

  // Cómo se llama el desbloqueo biométrico en este teléfono
  const bio = /iPhone|iPad|iPod/.test(navigator.userAgent) ? 'Face ID' : 'Huella';

  const supported = () => !!(window.crypto && crypto.subtle && window.isSecureContext);
  const enabled = () => !!get('mc_pin');
  const hasFace = () => !!get('mc_face');

  async function hash(pin, salt) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' }, key, 256));
  }
  async function setPin(pin) { const salt = random(16); set('mc_pin', b64(salt) + '.' + await hash(pin, salt)); }
  async function verify(pin) { const [salt, h] = (get('mc_pin') || '.').split('.'); return !!h && h === await hash(pin, unb64(salt)); }
  function disable() { ['mc_pin', 'mc_face', 'mc_pinfails'].forEach(del); }

  const faceSupported = async () => !!(supported() && window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  async function addFace() {
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: random(32), rp: { name: 'Mi Caja' }, user: { id: random(16), name: 'Mi Caja', displayName: 'Mi Caja' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' }, timeout: 60000
      }
    });
    set('mc_face', b64(cred.rawId));
  }
  const removeFace = () => del('mc_face');
  async function useFace(signal) {
    // 'internal' = usar el Face ID de este teléfono, sin ofrecer llaves u otros dispositivos
    await navigator.credentials.get({ signal, publicKey: { challenge: random(32), allowCredentials: [{ type: 'public-key', id: unb64(get('mc_face')), transports: ['internal'] }], userVerification: 'required', timeout: 60000 } });
  }

  // Muestra la pantalla de bloqueo y resuelve cuando se desbloquea.
  let waiting = null;
  function show(onForgot) {
    if (!enabled()) return Promise.resolve();
    return waiting || (waiting = new Promise(done => {
      let pin = '', busy = false, blockedUntil = 0, face = null;
      if (document.activeElement) document.activeElement.blur(); // esconde el teclado
      const el = document.createElement('div'); el.id = 'lock';
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Mi Caja bloqueada');
      el.innerHTML = '<div class="lk-title">🔒 Mi Caja</div><div class="lk-msg">Escribe tu PIN</div><div class="lk-dots"></div>' +
        '<div class="lk-pad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button type="button" data-k="${n}">${n}</button>`).join('') +
        `<button type="button" data-k="face" aria-label="Usar ${bio}" ${hasFace() ? '' : 'style="visibility:hidden"'}>${bio}</button><button type="button" data-k="0">0</button><button type="button" data-k="del" aria-label="Borrar">⌫</button></div>` +
        '<button type="button" class="lk-ok" data-k="ok">Entrar</button><button type="button" class="lk-forgot" data-k="forgot">Olvidé mi PIN</button>';
      document.body.appendChild(el);
      const msg = t => { el.querySelector('.lk-msg').textContent = t; };
      const dots = () => { el.querySelector('.lk-dots').textContent = '●'.repeat(pin.length); };
      const open = () => { if (face) face.abort(); face = null; del('mc_pinfails'); el.remove(); waiting = null; done(); };
      // Se intenta solo al mostrar el bloqueo. Si iOS exige un toque, queda el botón "Face ID".
      function tryFace(auto) {
        if (face) face.abort();
        const mine = face = new AbortController();
        useFace(mine.signal).then(() => { if (face === mine) { face = null; open(); } }, e => {
          if (face !== mine) return; // lo reemplazó otro intento o ya se abrió con PIN
          face = null;
          // Al abrir, iOS suele exigir un toque (NotAllowedError): es lo esperado, no se anota como error.
          if (window.mcErrors && !(auto && e.name === 'NotAllowedError')) mcErrors.log(`${bio} (${auto ? 'al abrir' : 'botón'}): ${e.name} · ${e.message}`);
          msg(auto ? `Toca ${bio} o escribe tu PIN` : `${bio} no funcionó: usa tu PIN`);
        });
      }
      async function submit() {
        if (busy || pin.length < 4) return;
        const wait = Math.ceil((blockedUntil - Date.now()) / 1000);
        if (wait > 0) return msg(`Espera ${wait} s`);
        busy = true;
        const ok = await verify(pin);
        busy = false;
        if (ok) return open();
        pin = ''; dots();
        const fails = Number(get('mc_pinfails') || 0) + 1; set('mc_pinfails', String(fails));
        if (fails % 5 === 0) { blockedUntil = Date.now() + 30000; msg('Demasiados intentos: espera 30 s'); } else msg('PIN incorrecto');
      }
      el.addEventListener('click', e => {
        e.stopPropagation();
        const k = e.target.dataset.k; if (!k) return;
        if (k === 'ok') return submit();
        if (k === 'forgot') return onForgot && onForgot();
        if (k === 'face') return tryFace(false);
        if (k === 'del') pin = pin.slice(0, -1); else if (pin.length < 6) pin += k;
        dots();
        if (pin.length === 6) submit();
      });
      if (hasFace()) tryFace(true);
    }));
  }
  function watch(onForgot) {
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > AWAY) show(onForgot);
    });
  }
  return { bio, supported, enabled, hasFace, setPin, verify, disable, faceSupported, addFace, removeFace, show, watch };
})();
