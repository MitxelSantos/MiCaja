"""Pruebas de navegador de: historial, importación, bloqueo, respaldo, recordatorios y Google Drive.

Google se simula por completo: ninguna prueba sale a internet ni usa cuentas reales.
Las ejecuta tests/smoke.py.
"""
import datetime
import base64
import json
import re
from urllib.parse import parse_qs, unquote, urlparse

from playwright.sync_api import expect

from smoke_base import iphone, setup, state, to_form, watch, welcome

TODAY = datetime.date.today()
SCOPE = "https://www.googleapis.com/auth/drive.file"
CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS"}
FAKE_GIS = """
window.__gis = 0;
window.google = { accounts: { oauth2: { initTokenClient: cfg => ({ requestAccessToken: () => {
  window.__gis++;
  setTimeout(() => cfg.callback({ access_token: 'prueba', expires_in: 3600, scope: '%s' }), 20);
} }) } } };
""" % SCOPE


class FakeDrive:
    def __init__(self):
        self.files = {}  # id -> {name, parent, folder, content}
        self.count = 0

    def add(self, name, parent=None, folder=False, content=b""):
        self.count += 1
        key = f"f{self.count}"
        self.files[key] = {"name": name, "parent": parent, "folder": folder, "content": content}
        return key

    def named(self, name):
        return next((f for f in self.files.values() if f["name"] == name), None)

    def handle(self, route):
        request = route.request
        if request.method == "OPTIONS":
            return route.fulfill(status=204, headers=CORS)
        url = urlparse(request.url)
        query = parse_qs(url.query)
        body = request.post_data_buffer or b""
        reply = lambda data: route.fulfill(status=200, headers=CORS, content_type="application/json", body=json.dumps(data))

        if url.path == "/drive/v3/files" and request.method == "GET":
            q = unquote(query["q"][0])
            name = re.search(r"name='([^']*)'", q)
            parent = re.search(r"'([^']*)' in parents", q)
            found = [{"id": k, "name": f["name"]} for k, f in self.files.items()
                     if (not name or f["name"] == name.group(1)) and (not parent or f["parent"] == parent.group(1))
                     and ("folder" not in q or f["folder"])]
            return reply({"files": found})
        if url.path == "/drive/v3/files" and request.method == "POST":
            meta = json.loads(body)
            return reply({"id": self.add(meta["name"], (meta.get("parents") or [None])[0], folder=True)})
        key = url.path.rsplit("/", 1)[-1]
        if url.path.startswith("/drive/v3/files/"):
            if key not in self.files:
                return route.fulfill(status=404, headers=CORS, body="no existe")
            if query.get("alt") == ["media"]:
                return route.fulfill(status=200, headers=CORS, body=self.files[key]["content"])
            return reply({"id": key, "trashed": False})
        if url.path == "/upload/drive/v3/files":
            boundary = ("--" + request.headers["content-type"].split("boundary=")[1]).encode()
            parts = body.split(boundary)
            meta = json.loads(parts[1].split(b"\r\n\r\n", 1)[1].strip())
            content = parts[2].split(b"\r\n\r\n", 1)[1].rsplit(b"\r\n", 1)[0]
            return reply({"id": self.add(meta["name"], meta["parents"][0], content=content)})
        if url.path.startswith("/upload/drive/v3/files/"):
            self.files[key]["content"] = body
            return reply({"id": key})
        route.fulfill(status=400, headers=CORS, body="no simulado")


def phone_with_drive(p, browser, drive):
    ctx = iphone(p, browser, service_workers="block")
    ctx.route("https://www.googleapis.com/**", drive.handle)
    ctx.add_init_script(FAKE_GIS)
    return ctx


def open_more(page, action):
    page.click("#tabbar [data-t=more]")
    page.click(f".li[data-act={action}]")


def create(page, kind):
    """Todo se crea desde Configurar, con su botón ＋ Agregar."""
    page.click("#tabbar [data-t=more]")
    page.click(f".cfg [data-act=cfgAdd][data-k={kind}]")


def saved(page):
    """Espera a que lo último quede escrito: recargar en el mismo instante puede ganarle al guardado."""
    page.wait_for_function("async () => (await Store.load()).updated === window.__app.S.updated")


def close_sheet(page):
    page.click("#sheet [data-act=closeSheet].x")


def spend(page, amount, cat="hormiga"):
    page.click("#tabbar [data-act=new]")
    page.fill(".amountin", str(amount))
    page.click(f"[data-act=pickCat][data-v={cat}]")
    page.click("[data-act=txSave]")
    expect(page.locator("#sheet")).to_have_count(0)


def test_drive_sincroniza_y_recupera(p, browsers, url):
    drive = FakeDrive()
    ctx = phone_with_drive(p, browsers["chromium"], drive)
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    open_more(page, "drive")
    page.click("[data-act=syncNow]")
    expect(page.locator("#toast")).to_contain_text("Sincronizado")
    for name in ("Mi Caja", "Recibos", "finanzas.json", "Resumen_para_Claude.md", "movimientos.csv", "deudas.csv", "fijos.csv"):
        assert drive.named(name), "falta en Drive: " + name
    close_sheet(page)

    # el archivo para Claude en Drive trae todo, y el botón lo deja al día sin crear otro
    claude = lambda: drive.named("Resumen_para_Claude.md")["content"].decode("utf-8")
    assert "## Todos los movimientos (0)" in claude() and "## Configuración completa (JSON)" in claude()
    page.evaluate("() => window.__app.S.accounts.push({ id: 'nuevo', name: 'Recién creado', kind: 'pocket', parent: 'bank', locked: true, opening: 0, updated: Date.now() })")
    page.click(".li[data-act=exportClaude]")
    expect(page.locator("[data-act=claudeShare]")).to_be_visible()
    page.click("[data-act=claudeDrive]")
    expect(page.locator("#toast")).to_contain_text("Está en Drive")
    expect(page.locator("#sheet")).to_have_count(0)
    assert "Recién creado" in claude()
    assert sum(f["name"] == "Resumen_para_Claude.md" for f in drive.files.values()) == 1

    # al reabrir sin permiso vigente NO se abre la ventana de Google; hay un botón para tocar
    page.evaluate("sessionStorage.clear()")
    page.reload()
    page.wait_for_function("() => window.MC_BOOTED")
    spend(page, 1000)
    page.wait_for_timeout(2000)
    assert page.evaluate("window.__gis") == 0, "se pidió permiso sin que el usuario tocara nada"
    expect(page.locator(".pill.warn")).to_contain_text("sin subir")
    page.click("#tabbar [data-t=home]")
    page.click("[data-act=quickSync]")
    expect(page.locator("#toast")).to_contain_text("Sincronizado")
    assert page.evaluate("window.__gis") == 1
    assert len(json.loads(drive.named("finanzas.json")["content"])["tx"]) == 1
    assert not errors, errors
    ctx.close()

    # teléfono nuevo: desde la bienvenida se traen los datos y no se pisan con ceros
    new = phone_with_drive(p, browsers["chromium"], drive)
    page = new.new_page()
    page.goto(url)
    welcome(page)
    page.click("[data-act=suGoogle]")
    expect(page.locator("#toast")).to_contain_text("Recuperé tus datos")
    expect(page.locator("#sheet")).to_have_count(0)
    expect(page.locator(".hero .big")).to_have_text("$5.679.000")
    assert json.loads(drive.named("finanzas.json")["content"])["accounts"][0]["opening"] == 5000000
    new.close()


def test_drive_por_redireccion(p, browsers, url):
    drive = FakeDrive()
    ctx = iphone(p, browsers["chromium"], service_workers="block")
    ctx.route("https://www.googleapis.com/**", drive.handle)
    asked = []

    def google_login(route):
        q = {k: v[0] for k, v in parse_qs(urlparse(route.request.url).query).items()}
        asked.append(q)
        back = f"{q['redirect_uri']}#access_token=secreto&expires_in=3600&scope={SCOPE}&state={q['state']}"
        route.fulfill(content_type="text/html", body=f"<script>location.replace({json.dumps(back)})</script>")

    ctx.route("https://accounts.google.com/o/oauth2/**", google_login)
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url + "index.html")
    setup(page)
    open_more(page, "drive")
    page.click("#drivebox summary")
    page.select_option("#gmethod", "redirect")
    page.click("[data-act=syncNow]")
    expect(page.locator("#toast")).to_contain_text("Sincronizado", timeout=10000)
    assert asked[0]["client_id"].endswith(".apps.googleusercontent.com") and asked[0]["redirect_uri"] == url and asked[0]["response_type"] == "token" and asked[0]["scope"] == SCOPE
    assert "access_token" not in page.url, "el permiso no debe quedar en la dirección"
    assert drive.named("finanzas.json")

    # una respuesta que la app no pidió se rechaza
    page.evaluate("sessionStorage.clear()")
    page.goto("about:blank")
    page.goto(url + "#access_token=ajeno&state=falso")
    expect(page.locator("#drivebox")).to_contain_text("no reconocida")
    assert page.evaluate("sessionStorage.getItem('mc_gtok')") is None
    assert not errors, errors
    ctx.close()


def test_android_ofrece_instalar(p, browsers, url):
    phone = {k: v for k, v in p.devices["Pixel 7"].items() if k != "default_browser_type"}
    ctx = browsers["chromium"].new_context(**phone, locale="es-CO", service_workers="block")
    ctx.route("https://accounts.google.com/gsi/**", lambda route: route.fulfill(content_type="application/javascript", body=""))
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)  # sin el aviso de Safari: en Android la app instalada usa los mismos datos
    card = page.locator(".card.install", has_text="Instálala en tu teléfono")
    expect(card).to_contain_text("Agregar a pantalla de inicio")
    # cuando Chrome dice que se puede instalar, aparece el botón
    page.evaluate("""() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { window.__asked = true; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.dispatchEvent(e); }""")
    page.click("[data-act=install]")
    assert page.evaluate("window.__asked")
    open_more(page, "help")
    expect(page.locator("#sheet")).to_contain_text("Instalarla en tu Android")
    close_sheet(page)
    expect(page.locator(".li[data-act=security]")).to_contain_text("Huella")
    expect(page.locator("#app")).not_to_contain_text("iPhone")
    assert not errors, errors
    ctx.close()


def test_dos_copias_abiertas_no_se_pisan(p, browsers, url):
    ctx = iphone(p, browsers["chromium"], service_workers="block")
    first = ctx.new_page()
    errors = watch(first)
    first.goto(url)
    setup(first)
    second = ctx.new_page()
    errors2 = watch(second)
    second.goto(url)
    second.wait_for_function("() => window.MC_BOOTED")
    spend(first, 1111)
    second.wait_for_function("() => window.__app.S.tx.length === 1")  # se entera solo
    spend(second, 2222)
    first.wait_for_function("() => window.__app.S.tx.length === 2")
    first.reload()
    first.wait_for_function("() => window.MC_BOOTED")
    assert sorted(t["amount"] for t in state(first)["tx"]) == [1111, 2222]
    assert not errors and not errors2, errors + errors2
    ctx.close()


def test_ajuste_de_cuadre_y_buscador(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    page.evaluate("() => { window.__app.S.tx.push({ id: 'aj', type: 'adjust', date: Core.todayStr(), amount: -5000, account: 'cash', updated: Date.now() }); window.__app.A.tab({ t: 'home' }); }")
    page.click("[data-act=openTx][data-id=aj]")
    expect(page.locator("#sheet")).to_contain_text("Ajuste de cuadre")
    expect(page.locator(".amountin")).to_have_count(0)  # no se puede cambiar de signo
    page.click("[data-act=txDelete]")
    assert state(page)["tx"][0]["deleted"]

    spend(page, 4000)
    page.click("#tabbar [data-t=mov]")
    page.click("[data-act=movTab][data-k=list]")
    field = page.locator("#mvq")
    field.evaluate("el => window.__field = el")
    field.press_sequentially("4000")
    expect(page.locator("#mvres")).to_contain_text("1 movimiento")
    assert page.evaluate("document.activeElement === window.__field")  # el mismo campo: no se redibuja al escribir
    field.fill("nada")
    expect(page.locator("#mvres")).to_contain_text("No hay movimientos")
    assert not errors, errors
    ctx.close()


def test_simulador_de_deudas(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)  # la deuda "Tarjeta" se crea sin tasa ni pago
    page.evaluate("""() => { const S = window.__app.S;
      S.debts.push({ id: 'd_a', name: 'Préstamo', kind: 'saldo', startBalance: 5000000, original: 5000000, rate: 20, plan: 300000, updated: Date.now() });
      S.debts.push({ id: 'd_c', name: 'Electro', kind: 'cuotas', startBalance: 1200000, original: 1200000, cuota: 100000, updated: Date.now() });
      window.__app.A.tab({ t: 'plan' }); }""")
    page.click("[data-act=planTab][data-k=debts]")
    page.click("[data-act=simOpen]")
    box = page.locator("#simbox")
    expect(box).to_contain_text("falta: tasa EA, pago al mes")
    expect(page.locator("[data-act=simPick]")).to_have_count(2)  # solo las completas
    out = page.locator("#simout")
    expect(out).to_contain_text("Escribe un abono")
    page.click("[data-act=simPick][data-v=d_a]")
    extra = page.locator("[data-sim=extra]")
    extra.press_sequentially("200000")
    expect(extra).to_have_value("200.000")
    expect(extra).to_be_focused()  # se calcula mientras escribes
    expect(out).to_contain_text("en intereses")
    page.click("[data-act=simPick][data-v=d_c]")
    expect(out).to_contain_text("Cuotas fijas")
    expect(out).to_contain_text("adelanto de cuotas")
    expect(out).not_to_contain_text("te ahorras")
    assert state(page)["tx"] == []  # no registra nada
    assert page.evaluate("document.documentElement.scrollWidth - window.innerWidth") <= 0
    # completar los datos que faltan devuelve al simulador
    page.click("[data-act=simFix]")
    page.fill("#gform [name=rate]", "28,5")
    page.fill("#gform [name=plan]", "250000")
    page.click("[data-act=formSave]")
    expect(page.locator("[data-act=simPick]")).to_have_count(3)
    assert [d["rate"] for d in state(page)["debts"] if d["name"] == "Tarjeta"] == [28.5]
    assert not errors, errors
    ctx.close()


def test_centavos(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    page.click("#tabbar [data-t=more]")
    page.click("#tabbar [data-t=home]")
    page.click("#tabbar [data-act=new]")
    field = page.locator(".amountin")
    expect(field).to_have_attribute("inputmode", "decimal")  # teclado con coma
    field.press_sequentially("12500,758")  # solo dos decimales
    expect(field).to_have_value("12.500,75")
    field.fill("")
    field.press_sequentially("1.250.000")  # quien escribe los puntos de miles no pierde ceros
    expect(field).to_have_value("1.250.000")
    field.fill("")
    field.press_sequentially("1234.5")  # teclado que solo trae punto
    expect(field).to_have_value("1.234,5")
    field.press("Backspace")
    field.press("Backspace")
    expect(field).to_have_value("1.234")
    field.press_sequentially(",25")
    page.click("[data-act=pickCat][data-v=hormiga]")
    page.click("[data-act=txSave]")
    assert state(page)["tx"][-1]["amount"] == 1234.25
    expect(page.locator(".hero .big")).to_have_text("$5.678.765,75")
    # al editar, el valor conserva sus centavos
    page.click(f"[data-act=openTx][data-id='{state(page)['tx'][-1]['id']}']")
    expect(page.locator(".amountin")).to_have_value("1.234,25")
    close_sheet(page)
    assert not errors, errors
    ctx.close()


def test_atras_cierra_la_ventana(p, browsers, url):
    ctx = iphone(p, browsers["chromium"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    for _ in range(2):  # también después de haber cerrado con la X
        page.click("#tabbar [data-act=new]")
        page.go_back()
        expect(page.locator("#sheet")).to_have_count(0)
        expect(page.locator(".hero")).to_be_visible()
        page.click("#tabbar [data-act=new]")
        close_sheet(page)
        page.wait_for_timeout(200)
    # cerrar una ventana para abrir otra deja una sola entrada: un "atrás" la cierra
    create(page, "debt")
    page.fill("#gform [name=name]", "Moto")
    page.fill("#gform [name=balance]", "1000")
    page.click("[data-act=formSave]")
    expect(page.locator("#sheet")).to_contain_text("Moto")
    page.wait_for_timeout(200)
    page.go_back()
    expect(page.locator("#sheet")).to_have_count(0)
    expect(page.locator("#app h1")).to_have_text("Configurar")
    assert not errors, errors
    ctx.close()


def test_politica_de_seguridad(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)  # la app completa arranca con la política activa
    spend(page, 1000)
    for tab in ("mov", "plan", "more", "home"):
        page.click(f"#tabbar [data-t={tab}]")
    assert "Bloqueado" not in page.evaluate("mcErrors.text()")
    # código metido en el contenido no se ejecuta, y queda anotado
    page.evaluate("document.body.insertAdjacentHTML('beforeend', '<img src=x onerror=\"window.pwned=1\">')")
    page.wait_for_function("() => mcErrors.text().includes('Bloqueado por seguridad')")
    assert not page.evaluate("!!window.pwned")
    ctx.close()


def test_respaldo_con_fotos(p, browsers, url):
    # en Chromium: el WebKit de pruebas no guarda imágenes en sesiones temporales
    png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
    ctx = iphone(p, browsers["chromium"], service_workers="block", accept_downloads=True)
    ctx.add_init_script("Object.defineProperty(navigator, 'canShare', { value: undefined })")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    page.click("#tabbar [data-act=new]")
    page.fill(".amountin", "70000")
    page.click("[data-act=pickCat][data-v=mercado]")
    page.set_input_files("#rfile", files=[{"name": "r.png", "mimeType": "image/png", "buffer": png}])
    expect(page.locator("#rthumb img")).to_be_visible()
    page.click("[data-act=txSave]")
    if page.locator("[data-act=txForce]").count():
        page.click("[data-act=txForce]")
    expect(page.locator("#sheet")).to_have_count(0)
    open_more(page, "exportar")
    page.click("[data-act=fullBackup]")
    expect(page.locator("#sheet")).to_contain_text("1 comprobante")
    with page.expect_download() as download:
        page.click("[data-act=sendFull]")
    path = download.value.path()
    data = json.loads(open(path, encoding="utf-8").read())
    assert len(data["receipts"]) == 1
    saved = open(path, "rb").read()
    ctx.close()

    # teléfono nuevo: vuelven los movimientos y la foto
    new = iphone(p, browsers["chromium"], service_workers="block")
    page = new.new_page()
    page.goto(url)
    welcome(page)
    page.set_input_files("#impfile", files=[{"name": "respaldo.json", "mimeType": "application/json", "buffer": saved}])
    expect(page.locator("#toast")).to_contain_text("1 foto")
    page.click(f"[data-act=openTx][data-id='{data['tx'][0]['id']}']")
    expect(page.locator("#rthumb img")).to_be_visible()
    assert "receipts" not in state(page)
    assert not errors, errors
    new.close()


def test_drive_sin_conexion(p, browsers, url):
    drive = FakeDrive()
    ctx = phone_with_drive(p, browsers["chromium"], drive)
    fails = {"left": 1}

    def flaky(route):
        if route.request.method != "OPTIONS" and fails["left"]:
            fails["left"] -= 1
            return route.abort()
        drive.handle(route)

    ctx.route("https://www.googleapis.com/**", flaky)
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    open_more(page, "drive")
    page.click("[data-act=syncNow]")  # un corte suelto: se reintenta solo
    expect(page.locator("#toast")).to_contain_text("Sincronizado", timeout=10000)

    fails["left"] = 99  # sin conexión de verdad
    page.click("[data-act=syncNow]")
    expect(page.locator("#toast")).to_contain_text("No hubo conexión con Google", timeout=10000)
    close_sheet(page)
    expect(page.locator(".pill.warn")).to_contain_text("tocar")
    expect(page.locator(".pill.err")).to_have_count(0)
    log = page.evaluate("mcErrors.text()")
    assert "Drive (sin conexión)" in log and "GET /drive/v3/files" in log, log

    fails["left"] = 0
    page.click("[data-act=quickSync]")
    expect(page.locator("#toast")).to_contain_text("Sincronizado", timeout=10000)
    expect(page.locator(".pill.ok")).to_be_visible()
    assert not errors, errors
    ctx.close()


def test_bienvenida_en_safari_pide_instalar(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    box = page.locator("#setupbox")
    expect(box).to_contain_text("Primero instálala")
    expect(page.locator("[data-act=suSave]")).to_have_count(0)  # no deja llenar saldos sin avisar
    page.click("[data-act=suBrowser]")
    expect(page.locator("[data-act=suGoogle]")).to_have_text("Continuar con Google")
    page.click("[data-act=suSkip]")
    expect(page.locator("[data-act=suSave]")).to_be_visible()
    page.reload()
    expect(box).not_to_contain_text("Primero instálala")  # ya lo decidió
    assert not errors, errors
    ctx.close()


def installed_phone(p, browser, drive):
    """La app abierta desde el ícono: va a la página de Google y vuelve."""
    ctx = iphone(p, browser, service_workers="block")
    ctx.add_init_script("Object.defineProperty(navigator, 'standalone', { value: true })")
    ctx.route("https://www.googleapis.com/**", drive.handle)
    answer = {"error": None}

    def google_login(route):
        q = {k: v[0] for k, v in parse_qs(urlparse(route.request.url).query).items()}
        data = f"error={answer['error']}" if answer["error"] else f"access_token=secreto&expires_in=3600&scope={SCOPE}"
        back = f"{q['redirect_uri']}#{data}&state={q['state']}"
        route.fulfill(content_type="text/html", body=f"<script>location.replace({json.dumps(back)})</script>")

    ctx.route("https://accounts.google.com/o/oauth2/**", google_login)
    return ctx, answer


def test_bienvenida_con_google_en_la_app_instalada(p, browsers, url):
    drive = FakeDrive()
    ctx, answer = installed_phone(p, browsers["chromium"], drive)
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    expect(page.locator("#setupbox")).not_to_contain_text("Primero instálala")

    # Google no autoriza: se explica y se puede reintentar o seguir sin él
    answer["error"] = "access_denied"
    page.click("[data-act=suGoogle]")
    expect(page.locator("#setupbox .alert")).to_contain_text("access_denied")
    expect(page.locator("[data-act=suGoogle]")).to_have_text("Reintentar con Google")
    expect(page.locator("[data-act=suSkip]")).to_be_visible()

    # autoriza y no hay datos previos: pasa a los saldos y quedan sincronizando
    answer["error"] = None
    page.click("[data-act=suGoogle]")
    expect(page.locator("#setupbox")).to_contain_text("Google conectado", timeout=10000)
    setup(page)
    expect(page.locator(".hero .big")).to_have_text("$5.680.000")
    page.wait_for_timeout(6500)
    assert json.loads(drive.named("finanzas.json")["content"])["setupDone"] is True
    assert not errors, errors
    ctx.close()

    # otro teléfono con esa cuenta: recupera todo sin llenar nada
    ctx, _ = installed_phone(p, browsers["chromium"], drive)
    page = ctx.new_page()
    page.goto(url)
    page.click("[data-act=suGoogle]")
    expect(page.locator(".hero .big")).to_have_text("$5.680.000", timeout=10000)
    expect(page.locator("#sheet")).to_have_count(0)
    ctx.close()


def test_fijo_ya_pagado_no_descuenta(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    create(page, "rec")
    page.fill("#gform [name=name]", "Colegio")
    page.fill("#gform [name=amount]", "300000")
    page.fill("#gform [name=day]", "28")
    page.click("[data-act=formSave]")
    close_sheet(page)
    page.click("#tabbar [data-t=plan]")
    page.click("[data-act=pay]")
    page.check("[data-f=inBalance]")
    page.click("[data-act=txSave]")
    expect(page.locator("#toast")).to_contain_text("Tu saldo no cambió")
    expect(page.locator("#app")).to_contain_text("Ya pagados (1)")
    page.click("#tabbar [data-t=home]")
    expect(page.locator(".hero .big")).to_have_text("$5.680.000")
    assert state(page)["tx"][0]["inBalance"] is True
    assert not errors, errors
    ctx.close()


def test_ojo_oculta_los_montos(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    spend(page, 12000)
    money = re.compile(r"\$\s?\d")
    shown = lambda: page.evaluate("document.body.innerText")
    page.click("[data-act=toggleHide]")
    expect(page.locator(".hero .big")).to_have_text("$ ••••")
    assert not money.search(shown()), shown()
    # también en las demás pantallas, hojas y avisos
    for tab, sub in (("mov", "[data-act=movTab][data-k=spend]"), ("mov", "[data-act=movTab][data-k=list]"),
                     ("plan", "[data-act=planTab][data-k=next]"), ("plan", "[data-act=planTab][data-k=debts]"), ("more", None)):
        page.click(f"#tabbar [data-t={tab}]")
        if sub:
            page.click(sub)
        page.wait_for_timeout(100)
        assert not money.search(shown()), (tab, sub, shown())
    page.click("#tabbar [data-t=home]")
    page.click(".hero .sub")
    page.wait_for_timeout(300)
    assert not money.search(shown()), shown()
    close_sheet(page)
    spend(page, 5000)
    assert not money.search(page.locator("#toast").inner_text())
    saved(page)
    page.reload()  # se recuerda al volver a abrir
    expect(page.locator(".hero .big")).to_have_text("$ ••••")
    page.click("[data-act=toggleHide]")
    expect(page.locator(".hero .big")).to_have_text("$5.663.000")
    assert state(page)["tx"][0]["amount"] == 12000  # solo se tapa la vista, no los datos
    assert not errors, errors
    ctx.close()


def test_agregar_bolsillo_desde_el_boton_mas(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    to_form(page)
    page.fill("[data-su-acc=nequi]", "100000")
    page.click("[data-act=suAdd][data-k=pocket]")
    page.click("[data-act=suAdd][data-k=pocket]")  # una fila vacía no estorba
    first = page.locator("[data-su=pocket]").first
    first.locator("[data-su-f=name]").fill("Regalos")
    first.locator("[data-su-f=parent]").select_option("nequi")
    first.locator("[data-su-f=amount]").fill("20000")
    page.click("[data-act=suSave]")
    expect(page.locator("#sheet")).to_have_count(0)
    create(page, "pocket")
    page.fill("#gform [name=name]", "Arriendo")
    page.select_option("#gform [name=parent]", "bank")
    page.click("[data-act=formSave]")
    pockets = [(a["name"], a["parent"]) for a in state(page)["accounts"] if a["kind"] == "pocket"]
    assert pockets == [("Regalos", "nequi"), ("Arriendo", "bank")], pockets
    assert not errors, errors
    ctx.close()


def test_boton_mas_solo_registra(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    expect(page.locator("#app [data-act=fav]")).to_have_count(0)  # los registros rápidos ya no están en Hoy
    page.click("#tabbar [data-act=new]")
    assert page.locator("#sheet [data-act=fav]").count() == 6
    expect(page.locator(".amountin")).to_be_focused()
    expect(page.locator("[data-act=txType][data-k=debt]")).to_have_text("Pagar deuda")
    expect(page.locator("#sheet [data-act=cfgAdd]")).to_have_count(0)  # aquí no se crea nada
    # un favorito sin monto fijo rellena el formulario sin cerrar la hoja
    page.click("[data-act=fav][data-id=f_merc]")
    expect(page.locator("[data-act=pickCat][data-v=mercado]")).to_have_class(re.compile(r"\bon\b"))
    expect(page.locator("#sheet [data-act=fav]")).to_have_count(6)
    page.fill(".amountin", "8000")
    page.click("[data-act=txSave]")
    assert state(page)["tx"][0]["cat"] == "mercado"
    # al editar un movimiento no aparecen los favoritos
    page.click("[data-act=openTx]")
    expect(page.locator("#sheet [data-act=fav]")).to_have_count(0)
    assert not errors, errors
    ctx.close()


def test_configurar_crea_todo(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    page.click("#tabbar [data-t=more]")
    expect(page.locator(".hdr h1")).to_have_text("Configurar")
    kinds = page.locator(".cfg [data-act=cfgAdd]").evaluate_all("l => l.map(b => b.dataset.k)")
    assert kinds == ["rec", "pocket", "debt", "bank", "fav", "cat"], kinds
    # sin presupuestos por categoría, por ahora
    expect(page.locator("#app")).not_to_contain_text("resupuesto")
    page.click("[data-act=cfgList][data-k=cat]")
    expect(page.locator("#sheet")).not_to_contain_text("resupuesto")
    page.click("[data-act=editCat][data-id=salud]")
    expect(page.locator("#gform [name=budget]")).to_have_count(0)
    page.fill("#gform [name=name]", "Salud y farmacia")
    page.click("[data-act=formSave]")
    assert next(c for c in state(page)["categories"] if c["id"] == "salud")["budget"] == 0
    close_sheet(page)

    create(page, "rec")
    page.fill("#gform [name=name]", "Colegio")
    page.fill("#gform [name=amount]", "300000")
    page.fill("#gform [name=day]", "1" if TODAY.day > 1 else "28")
    page.click("[data-act=formSave]")
    expect(page.locator("#sheet")).to_contain_text("Colegio")  # vuelve a la lista
    close_sheet(page)
    create(page, "bank")
    page.fill("#gform [name=name]", "Davivienda")
    page.click("[data-act=formSave]")
    expect(page.locator("#sheet")).to_contain_text("Davivienda")
    close_sheet(page)
    create(page, "fav")
    page.fill("#gform [name=label]", "Almuerzo")
    page.click("[data-act=formSave]")
    expect(page.locator("#sheet")).to_contain_text("Almuerzo")
    close_sheet(page)

    # un fijo cuya fecha ya pasó antes de empezar a usar la app queda a la vista en Plan
    page.click("#tabbar [data-t=plan]")
    expect(page.locator("#app")).to_contain_text("Colegio")
    if TODAY.day > 1:
        expect(page.locator("#app")).to_contain_text("Desde el próximo ciclo")
    assert not errors, errors
    ctx.close()


def test_plan_dice_si_alcanza(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    for name, amount in (("Internet", "80000"), ("Arriendo", "6000000")):
        create(page, "rec")
        page.fill("#gform [name=name]", name)
        page.fill("#gform [name=amount]", amount)
        page.fill("#gform [name=day]", "31")  # siempre cae al final del mes
        page.click("[data-act=formSave]")
        close_sheet(page)
    page.click("#tabbar [data-t=plan]")
    free = page.locator(".card.free")
    # disponible 5.080.000 − 6.080.000 en pagos
    expect(free).to_contain_text("Te faltan para cubrir tus pagos")
    expect(free.locator(".total")).to_have_text("$1.000.000")
    expect(page.locator(".step")).to_have_count(2)
    expect(page.locator(".step").first).to_contain_text("Te quedan $5.000.000")
    expect(page.locator(".step").last).to_contain_text("Faltan $1.000.000")
    expect(page.locator("#app .alert.danger")).to_contain_text("Arriendo")
    # el nombre lleva a editar; al bajar el monto, alcanza
    page.locator(".step [data-act=editRec]").last.click()
    page.fill("#gform [name=amount]", "4000000")
    page.click("[data-act=formSave]")
    expect(free).to_contain_text("Te queda libre")
    expect(free.locator(".total")).to_have_text("$1.000.000")
    expect(free.locator(".perday")).to_contain_text("por día")

    # Hoy muestra los pagos cercanos y el avance de deudas, que lleva a Plan → Deudas
    page.click("#tabbar [data-t=home]")
    expect(page.locator("#app")).to_contain_text("Internet")
    page.click(".debtcard")
    expect(page.locator("[data-act=planTab][data-k=debts]")).to_have_class("on")
    expect(page.locator("#app")).to_contain_text("Debes en total")
    expect(page.locator(".card.debt")).to_contain_text("Tarjeta")
    assert page.evaluate("document.documentElement.scrollWidth - window.innerWidth") <= 0
    assert not errors, errors
    ctx.close()


def test_apariencia(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block", color_scheme="dark")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    look = lambda: page.evaluate("[document.documentElement.dataset.mode, document.documentElement.dataset.palette, getComputedStyle(document.body).backgroundColor, document.querySelector('meta[name=theme-color]').content]")
    assert look() == ["dark", "bosque", "rgb(13, 21, 17)", "#0d1511"], look()  # automático sigue al teléfono
    page.click("#tabbar [data-t=more]")
    expect(page.locator("#app h3").last).to_have_text("Apariencia")  # al final de todo
    page.click("[data-act=setMode][data-k=light]")
    page.click("[data-act=setPalette][data-k=oceano]")
    assert look() == ["light", "oceano", "rgb(238, 242, 247)", "#eef2f7"], look()
    expect(page.locator("[data-act=setPalette][data-k=oceano]")).to_have_class(re.compile(r"\bon\b"))
    page.reload()
    page.wait_for_function("() => window.MC_BOOTED")
    assert look()[:2] == ["light", "oceano"], look()  # se recuerda
    page.click("#tabbar [data-t=more]")
    page.click("[data-act=setMode][data-k=auto]")
    page.emulate_media(color_scheme="light")
    page.wait_for_function("() => document.documentElement.dataset.mode === 'light'")
    assert not errors, errors
    ctx.close()


def test_historial_y_graficos(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    page.click("#tabbar [data-t=mov]")
    expect(page.locator("[data-act=movTab][data-k=spend]")).to_have_class("on")  # lo primero que se ve
    expect(page.locator("#app")).to_contain_text("Aún no hay gastos")
    spend(page, 25000, "salud")
    spend(page, 4000, "hormiga")
    expect(page.locator("svg.chart").first).to_be_visible()
    expect(page.locator(".spend .total")).to_have_text("$29.000")
    expect(page.locator(".hbar")).to_contain_text(["Salud", "hormiga"])
    page.locator("svg.pace").click(position={"x": 5, "y": 40})
    expect(page.locator("#pace-read")).to_contain_text("Día 1:")
    page.click("details summary")
    expect(page.locator("table.tbl")).to_contain_text("$29.000")
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    assert overflow <= 0, f"el historial se sale {overflow}px de la pantalla"
    # tocar una categoría muestra sus movimientos en Detalle
    page.locator(".hbar", has_text="Salud").click()
    expect(page.locator("[data-act=movTab][data-k=list]")).to_have_class("on")
    expect(page.locator(".item[data-act=openTx]")).to_have_count(1)
    page.click("[data-act=catClear]")
    expect(page.locator(".item[data-act=openTx]")).to_have_count(2)
    assert not errors, errors
    ctx.close()


def test_importar_extracto(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    # el saldo inicial se tomó "hoy": para poder importar, se corre la fecha de arranque hacia atrás
    page.evaluate(f"window.__app.S.setupDate = '{TODAY - datetime.timedelta(days=30)}'")
    day = lambda n: (TODAY - datetime.timedelta(days=n)).strftime("%d/%m/%Y")
    csv = f"FECHA;DESCRIPCIÓN;VALOR\n{day(3)};COMPRA EDS TERPEL;-45.000\n{day(2)};DROGUERÍA CENTRO;-12.500\n{day(40)};COMPRA ANTIGUA;-9.000\n"
    open_more(page, "importar")
    page.set_input_files("#imp-file", files=[{"name": "mov.csv", "mimeType": "text/csv", "buffer": csv.encode("cp1252")}])
    expect(page.locator(".imp")).to_have_count(3)
    expect(page.locator("#impbox")).to_contain_text("DROGUERÍA")  # codificación de Windows bien leída
    expect(page.locator("[data-imp=go]")).to_have_text("Importar 2 movimientos")
    page.click("[data-imp=go]")
    expect(page.locator("#sheet")).to_have_count(0)
    assert [(t["amount"], t["cat"]) for t in state(page)["tx"]] == [(45000, "gasolina"), (12500, "salud")]

    # repetir el mismo archivo no duplica
    open_more(page, "importar")
    page.set_input_files("#imp-file", files=[{"name": "mov.csv", "mimeType": "text/csv", "buffer": csv.encode()}])
    expect(page.locator("[data-imp=go]")).to_have_text("Nada seleccionado")
    assert not errors, errors
    ctx.close()


def test_bloqueo_con_pin(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    open_more(page, "security")
    page.fill("#pin1", "1234")
    page.fill("#pin2", "1234")
    page.click("[data-act=pinSave]")
    expect(page.locator("#toast")).to_contain_text("Bloqueo activado")
    page.reload()
    expect(page.locator("#lock")).to_be_visible()
    for digit in "9999":
        page.click(f"#lock [data-k='{digit}']")
    page.click("#lock [data-k=ok]")
    expect(page.locator(".lk-msg")).to_have_text("PIN incorrecto")
    for digit in "1234":
        page.click(f"#lock [data-k='{digit}']")
    page.click("#lock [data-k=ok]")
    expect(page.locator("#lock")).to_have_count(0)
    assert "1234" not in page.evaluate("localStorage.getItem('mc_pin')")
    assert not errors, errors
    ctx.close()


def test_face_id(p, browsers, url):
    ctx = iphone(p, browsers["chromium"], service_workers="block")
    page = ctx.new_page()
    cdp = ctx.new_cdp_session(page)
    cdp.send("WebAuthn.enable")
    auth = cdp.send("WebAuthn.addVirtualAuthenticator", {"options": {
        "protocol": "ctap2", "transport": "internal", "hasResidentKey": True,
        "hasUserVerification": True, "isUserVerified": True, "automaticPresenceSimulation": True}})["authenticatorId"]
    page.goto(url.replace("127.0.0.1", "localhost"))  # WebAuthn exige un nombre de dominio
    setup(page)
    open_more(page, "security")
    page.fill("#pin1", "2468")
    page.fill("#pin2", "2468")
    page.click("[data-act=pinSave]")
    page.click("[data-act=faceOn]")
    expect(page.locator("#toast")).to_contain_text("Face ID activado")
    page.reload()
    expect(page.locator("#lock")).to_have_count(0)  # se pide solo, sin tocar nada

    # si el rostro no coincide, sigue bloqueado, queda anotado y el botón permite reintentar
    cdp.send("WebAuthn.setUserVerified", {"authenticatorId": auth, "isUserVerified": False})
    page.reload()
    expect(page.locator("#lock .lk-msg")).to_have_text("Toca Face ID o escribe tu PIN")
    assert "Face ID" not in page.evaluate("mcErrors.text()")  # el intento automático es normal que falle
    page.click("#lock [data-k=face]")
    expect(page.locator("#lock .lk-msg")).to_have_text("Face ID no funcionó: usa tu PIN")
    assert "Face ID (botón)" in page.evaluate("mcErrors.text()")
    cdp.send("WebAuthn.setUserVerified", {"authenticatorId": auth, "isUserVerified": True})
    page.click("#lock [data-k=face]")
    expect(page.locator("#lock")).to_have_count(0)
    ctx.close()


def test_agregar_deuda_despues(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    create(page, "debt")
    page.fill("#gform [name=name]", "Moto")
    page.fill("#gform [name=balance]", "900000")
    page.click("[data-act=formSave]")
    expect(page.locator("#toast")).to_contain_text("Deuda guardada")
    expect(page.locator("#sheet")).to_contain_text("Moto")  # queda en la lista
    page.click("#sheet [data-act=cfgAdd]")
    page.fill("#gform [name=name]", "Amigo")
    page.fill("#gform [name=balance]", "100000")
    page.click("[data-act=formSave]")
    assert [d["name"] for d in state(page)["debts"]] == ["Tarjeta", "Moto", "Amigo"]
    assert not errors, errors
    ctx.close()


def test_respaldo_recordatorios_y_repetir(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block", accept_downloads=True)
    ctx.add_init_script("Object.defineProperty(navigator, 'canShare', { value: undefined })")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    for amount in (1000, 2000, 3000):
        spend(page, amount)
    expect(page.get_by_text("Haz un respaldo")).to_be_visible()
    with page.expect_download() as info:
        page.click(".install [data-act=shareJson]")
    assert info.value.suggested_filename.startswith("micaja-respaldo-")
    expect(page.get_by_text("Haz un respaldo")).to_have_count(0)

    page.click("#tabbar [data-t=plan]")
    expect(page.locator("[data-act=reminders]")).to_have_count(0)  # sin pagos fijos no hay qué recordar
    create(page, "rec")
    page.fill("#gform [name=name]", "Internet")
    page.fill("#gform [name=amount]", "50000")
    page.click("[data-act=formSave]")
    close_sheet(page)
    page.click("#tabbar [data-t=plan]")
    page.click("[data-act=reminders]")
    with page.expect_download() as info:
        page.click("[data-act=shareICS]")
    assert "BEGIN:VEVENT" in open(info.value.path(), encoding="utf-8").read()
    close_sheet(page)

    page.click("#tabbar [data-t=mov]")
    page.click("[data-act=movTab][data-k=list]")
    page.locator(".item[data-act=openTx]").first.click()
    page.click("[data-act=txRepeat]")
    page.click("[data-act=txSave]")
    assert len(state(page)["tx"]) == 4
    assert not errors, errors
    ctx.close()


def test_asistente_generico(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    to_form(page)
    box = page.locator("#setupbox")
    for text in ("Bancolombia", "Nequi", "Efectivo"):
        expect(box).to_contain_text(text)
    for text in ("Día de pago", "Ingreso neto"):
        expect(box).not_to_contain_text(text)
    # sin bolsillos ni deudas también se puede empezar
    page.fill("[data-su-acc=nequi]", "30000")
    page.click("[data-act=suAdd][data-k=debt]")
    page.click(".su-x")
    page.click("[data-act=suSave]")
    expect(page.locator(".hero .big")).to_have_text("$30.000")
    s = state(page)
    assert (s["debts"], s["recurring"], s["settings"]["payday"]) == ([], [], 0)
    assert not errors, errors
    ctx.close()


def test_bolsillos(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    page.click(".hero .sub")  # los saldos de Inicio llevan a las cuentas
    page.click("[data-act=newPocket]")
    page.fill("#gform [name=name]", "Impuestos")
    page.fill("#gform [name=amount]", "200000")
    page.fill("#gform [name=goal]", "800000")
    page.click("[data-act=formSave]")
    expect(page.locator("#sheet")).to_contain_text("25% de la meta $800.000")
    close_sheet(page)
    expect(page.locator(".hero .big")).to_have_text("$5.680.000")  # mover no cambia el total
    expect(page.locator(".hero .avail")).to_contain_text("$4.880.000")

    # no se puede quitar con plata adentro; después de sacarla, sí
    page.click(".hero .sub")
    page.locator(".item[data-act=editAcc]", has_text="Impuestos").click()
    page.click("[data-act=formDelete]")
    expect(page.locator("#toast")).to_contain_text("Todavía tiene $200.000")
    close_sheet(page)
    pocket = next(a["id"] for a in state(page)["accounts"] if a["name"] == "Impuestos")
    page.click("#tabbar [data-act=new]")
    page.click("[data-act=txType][data-k=transfer]")
    page.fill(".amountin", "200000")
    page.click(f"[data-act=pickAcc][data-v={pocket}]")
    page.click("[data-act=pickTo][data-v=bank]")
    page.click("[data-act=txSave]")
    page.click(".hero .sub")
    page.locator(".item[data-act=editAcc]", has_text="Impuestos").click()
    page.once("dialog", lambda d: d.accept())
    page.click("[data-act=formDelete]")
    expect(page.locator("#sheet")).not_to_contain_text("Impuestos")
    close_sheet(page)
    expect(page.locator(".hero .big")).to_have_text("$5.680.000")
    assert not errors, errors
    ctx.close()


def test_salario_arranca_el_ciclo(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    expect(page.locator(".hdr")).to_contain_text("del mes")
    page.click("#tabbar [data-t=plan]")
    expect(page.locator(".card.free")).to_contain_text("hasta fin de mes")
    expect(page.locator("#pace")).to_have_count(0)
    page.click("#tabbar [data-t=home]")
    page.click(".salary")
    page.fill(".amountin", "3000000")
    page.click("[data-act=txSave]")
    expect(page.locator(".salary")).to_have_count(0)
    expect(page.locator(".hdr")).to_contain_text("día 1 del ciclo")
    page.click("#tabbar [data-t=plan]")
    expect(page.locator(".card.free")).not_to_contain_text("hasta fin de mes")
    expect(page.locator(".payline")).to_contain_text("Próximo salario")
    expect(page.locator("#pace")).to_have_count(0)  # el primer día todavía no hay ritmo que medir
    assert not errors, errors
    ctx.close()


def test_renueva_datos_de_fabrica_sin_usar(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    page.goto(url)
    page.wait_for_function("() => window.MC_BOOTED")
    save = "async patch => { const S = window.__app.S; Object.assign(S, patch); S.accounts.push({ id: 'vieja', name: 'Cuenta vieja', kind: 'pocket', opening: 0 }); await Store.save(S); }"
    page.evaluate(save, {"v": 1})  # primera versión, sin configurar
    page.reload()
    page.wait_for_function("() => window.MC_BOOTED")
    assert "Cuenta vieja" not in [a["name"] for a in state(page)["accounts"]]
    page.evaluate(save, {"v": 1, "setupDone": True, "setupDate": str(TODAY)})  # ya configurada: no se toca
    page.reload()
    page.wait_for_function("() => window.MC_BOOTED")
    assert "Cuenta vieja" in [a["name"] for a in state(page)["accounts"]]
    ctx.close()


def test_nota_salario_iconos_y_deuda_sin_saldo(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    page.evaluate("() => { Core.saveCategory(window.__app.S, { id: 'c_t', parent: 'hormiga', name: 'Tinto' }); }")

    # la nota propone y la persona toca: nada queda marcado solo
    page.locator("#tabbar [data-act=new]").tap()
    page.fill(".amountin", "1500")
    page.locator("#sheet [data-f=note]").press_sequentially("tinto")
    expect(page.locator("[data-act=pickSug]")).to_have_text(["☕ Gasto hormiga › Tinto"])
    expect(page.locator("[data-act=pickCat].on")).to_have_count(0)
    expect(page.locator("#sheet [data-f=note]")).to_be_focused()
    page.locator("[data-act=pickSug]").tap()
    expect(page.locator("[data-act=pickSug]")).to_have_count(0)
    expect(page.locator("[data-act=pickSub].on")).to_have_text("☕ Tinto")
    page.locator("#sheet [data-act=txSave]").tap()
    last = state(page)["tx"][-1]
    assert (last["cat"], last["group"], last["amount"], last["note"]) == ("c_t", "life", 1500, "tinto"), last

    # el emoji se puede cambiar y se ve en la lista
    page.locator("#tabbar [data-t=more]").tap()
    expect(page.locator(".li[data-act=cuadre]")).to_contain_text("Opcional")
    page.locator("[data-act=cfgList][data-k=cat]").tap()
    page.locator("#sheet .item.sub", has_text="Tinto").tap()
    page.fill("#gform [name=icon]", "🫖")
    page.locator("[data-act=formSave]").tap()
    expect(page.locator("#sheet .item.sub .ico")).to_have_text("🫖")
    close_sheet(page)

    # próximo salario: cambia hasta cuándo alcanza y cuánto por día
    page.evaluate("() => window.__app.S.tx.push({ id: 's1', type: 'income', cat: 'Salario', account: 'bank', amount: 3000000, date: Core.todayStr(), updated: Date.now() })")
    page.locator("#tabbar [data-t=plan]").tap()
    expect(page.locator(".payline")).to_contain_text("estimado")
    per_day = page.locator(".perday b").inner_text()
    page.locator(".payline").tap()
    page.fill("#npdate", page.evaluate("Core.addDays(Core.todayStr(), 5)"))
    page.locator("[data-act=nextPaySave]").tap()
    expect(page.locator("#toast")).to_contain_text("20 días")
    late = page.evaluate("Core.addDays(Core.todayStr(), 45)")
    page.fill("#npdate", late)
    expect(page.locator("#npview")).to_contain_text("45 días")
    page.locator("[data-act=nextPaySave]").tap()
    assert state(page)["settings"]["nextPay"] == late
    expect(page.locator(".perday")).to_contain_text("45 días")
    assert page.locator(".perday b").inner_text() != per_day
    page.locator(".payline").tap()
    page.locator("[data-act=nextPayAuto]").tap()
    expect(page.locator(".perday b")).to_have_text(per_day)

    # una deuda sin saldo pide el dato en vez de salir como pagada
    page.evaluate("() => window.__app.S.debts.push({ id: 'd_x', name: 'Familiar', kind: 'saldo', startBalance: 0, original: 0, plan: 100, active: true, updated: Date.now() })")
    page.locator("[data-act=planTab][data-k=debts]").tap()
    expect(page.locator("#app")).not_to_contain_text("Pagadas")
    page.locator(".alert", has_text="Familiar").tap()
    expect(page.locator("#gform [name=name]")).to_have_value("Familiar")
    assert not errors, errors
    ctx.close()


def test_alcancias(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    plan = page.locator("#tabbar [data-t=plan]")
    plan.tap()
    expect(page.locator("#app")).not_to_contain_text("Tus alcancías")  # sin metas no aparece nada

    # alcancía física: sale del efectivo, con meta y fecha
    create(page, "pocket")
    page.fill("#gform [name=name]", "Marranito")
    page.select_option("#gform [name=parent]", "cash")
    page.fill("#gform [name=goalDate]", page.evaluate("Core.addDays(Core.todayStr(), 42)"))
    page.locator("[data-act=formSave]").tap()
    expect(page.locator("#toast")).to_contain_text("cuánto quieres reunir")
    page.fill("#gform [name=goal]", "30000")
    page.locator("[data-act=formSave]").tap()
    expect(page.locator("#sheet .item", has_text="Marranito")).to_contain_text("guarda $5.000 por semana")
    close_sheet(page)
    plan.tap()
    card = page.locator(".card.goal")
    expect(card).to_have_count(1)
    expect(card).to_contain_text("$0 de $30.000")
    per_day = page.locator(".perday b").inner_text()

    page.evaluate("() => window.__app.S.accounts.push({ id: 'casi', name: 'Casi', kind: 'pocket', parent: 'bank', locked: true, opening: 99900, goal: 100000, updated: Date.now() })")
    page.locator("#tabbar [data-t=more]").tap()
    page.locator("[data-act=cfgList][data-k=pocket]").tap()
    expect(page.locator("#sheet .item", has_text="Casi")).to_contain_text("99% de la meta")  # 100% solo al llegar
    close_sheet(page)
    page.evaluate("() => { window.__app.S.accounts.pop(); }")
    plan.tap()

    # dos toques: Guardar y el monto, que ya dice cómo queda el gasto diario
    card.locator("[data-act=savePocket]").tap()
    quick = page.locator("[data-act=saveQuick][data-v='20000']")
    expect(quick).to_contain_text("por día")
    promised = re.search(r"\$[\d.]+", quick.locator("span").inner_text()).group()
    quick.tap()
    expect(page.locator("#sheet")).to_have_count(0)
    expect(page.locator("#toast")).to_contain_text("Marranito: $20.000")
    expect(page.locator(".perday b")).to_have_text(promised)
    assert promised != per_day
    last = state(page)["tx"][-1]
    assert (last["type"], last["account"], last["amount"]) == ("transfer", "cash", 20000), last
    page.locator("[data-act=toastAct]").tap()
    expect(page.locator(".perday b")).to_have_text(per_day)
    expect(card).to_contain_text("$0 de $30.000")

    # otro monto: avisa antes, no deja pasar de lo que hay y celebra al llegar
    card.locator("[data-act=savePocket]").tap()
    page.fill("#svamt", "80001")
    expect(page.locator("#svview")).to_contain_text("no te alcanza")
    page.locator("[data-act=saveOther]").tap()
    expect(page.locator("#toast")).to_contain_text("solo tienes $80.000")
    page.fill("#svamt", "30000")
    expect(page.locator("#svview")).to_contain_text("por día")
    page.locator("[data-act=saveOther]").tap()
    expect(page.locator("#toast")).to_contain_text("¡Llegaste a la meta de Marranito!")
    expect(card).to_contain_text("¡Meta cumplida!")
    expect(card.locator("[data-act=savePocket]")).to_have_count(0)

    # la tarjeta se abre con el dedo y con los montos ocultos se pueden leer los botones
    card.locator(".t").tap()
    expect(page.locator("#gform [name=goal]")).to_have_value("30.000")
    page.fill("#gform [name=goal]", "50000")
    page.locator("[data-act=formSave]").tap()
    close_sheet(page)
    page.locator("#tabbar [data-t=home]").tap()
    page.locator("[data-act=toggleHide]").tap()
    plan.tap()
    card.locator("[data-act=savePocket]").tap()
    expect(page.locator("[data-act=saveQuick] b")).to_have_text(["+2.000", "+5.000", "+10.000", "+20.000"])
    page.wait_for_timeout(200)
    assert not re.search(r"\$\s?\d", page.evaluate("document.body.innerText"))
    close_sheet(page)

    # completar la meta con "Mover dinero" también avisa
    page.locator("#tabbar [data-act=new]").tap()
    page.locator("[data-act=txType][data-k=transfer]").tap()
    page.fill(".amountin", "20000")
    pocket = next(a["id"] for a in state(page)["accounts"] if a["name"] == "Marranito")
    page.locator("[data-act=pickAcc][data-v=bank]").tap()
    page.locator(f"[data-act=pickTo][data-v={pocket}]").tap()
    page.locator("[data-act=txSave]").tap()
    expect(page.locator("#toast")).to_contain_text("¡Llegaste a la meta de Marranito!")
    assert not errors, errors
    ctx.close()


def test_pagos_atrasados_por_mes(p, browsers, url):
    """Un pago tardío cubre su mes, lo vencido sigue visible y el mes se puede cambiar o quitar."""
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    # ciclo que empezó hace 5 días; los dos fijos vencieron el día anterior, en el ciclo pasado
    names = page.evaluate("""() => {
      const C = Core, S = window.__app.S, t = C.todayStr(), pay = C.addDays(t, -5), due = C.addDays(t, -6), day = Number(due.slice(8));
      S.setupDate = C.addDays(t, -20);
      const rec = (id, name) => ({ id, name, amount: 100000, day, account: 'bank', active: true, group: 'surv', cat: 'vivienda', since: S.setupDate, updated: 1 });
      S.recurring.push(rec('ra', 'Arriendo'), rec('rb', 'Internet'));
      S.tx.push({ id: 'sal', type: 'income', cat: 'Salario', account: 'bank', amount: 2000000, date: pay, updated: 1 });
      const m = due.slice(0, 7), n = Number(m.slice(5)) - 1;
      return { month: m, name: C.monthName(m), next: C.monthName(C.mkDate(Number(m.slice(0, 4)), n + 2, 1).slice(0, 7)) };
    }""")
    page.tap("#tabbar [data-t=plan]")
    late = page.locator(f".step.overdue [data-act=pay][data-m='{names['month']}']")
    expect(late).to_have_count(2)
    free = page.locator(".card.free .total").inner_text()

    late.first.tap()
    expect(page.locator("[data-act=pickMonth].on")).to_have_text(names["name"])
    fits = page.evaluate("() => { const e = document.querySelector('#sheet .panel'); return e.scrollWidth <= e.clientWidth }")
    assert fits, "el formulario se sale de la pantalla"
    page.locator("[data-act=txSave]").tap()
    if page.locator("[data-act=txForce]").count():
        page.locator("[data-act=txForce]").tap()
    expect(page.locator("#sheet")).to_have_count(0)
    tx = next(t for t in state(page)["tx"] if t.get("recId") == "ra")
    assert tx["month"] == names["month"]
    expect(late).to_have_count(1)
    expect(page.locator(".card.free .total")).to_have_text(free)  # lo vencido ya estaba restado
    expect(page.locator("details", has_text="Ya pagados (1)")).to_contain_text("el de " + names["name"])

    # era el del mes siguiente: se corrige y el atrasado vuelve a pedirse
    page.locator("details summary", has_text="Ya pagados").tap()
    page.locator(f"details [data-act=openTx][data-id='{tx['id']}']").tap()
    page.locator("[data-act=pickMonth]", has_text=names["next"]).tap()
    page.locator("[data-act=txSave]").tap()
    expect(late).to_have_count(2)

    # el otro ya estaba pago por fuera
    late.last.tap()
    page.locator("[data-act=skipMonth]").tap()
    expect(page.locator("#toast")).to_contain_text("ya no pido el de " + names["name"])
    expect(late).to_have_count(1)
    page.locator("[data-act=toastAct]").tap()
    expect(late).to_have_count(2)
    assert not errors, errors
    ctx.close()


def test_pagos_anuales(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    due = page.evaluate("Core.addDays(Core.todayStr(), 125)")
    label = page.evaluate("d => Core.monthName(d.slice(0, 7), true)", due)
    create(page, "rec")
    page.fill("#gform [name=name]", "Seguro moto")
    page.fill("#gform [name=amount]", "400000")
    expect(page.locator("#gform [name=nextDate]")).to_be_hidden()
    page.select_option("#gform [name=every]", "12")
    expect(page.locator("#gform [name=day]")).to_be_hidden()
    page.click("[data-act=formSave]")  # sin fecha no se guarda
    expect(page.locator("#toast")).to_contain_text("fecha del próximo vencimiento")
    page.fill("#gform [name=nextDate]", due)
    page.click("[data-act=formSave]")
    expect(page.locator("#sheet")).to_contain_text("cada año")
    close_sheet(page)

    page.tap("#tabbar [data-t=plan]")
    card = page.locator(".card.far")
    expect(card).to_contain_text("Seguro moto")
    expect(card).to_contain_text("guarda $100.000 al mes")
    expect(page.locator(".card.free")).to_contain_text("Pagos fijos pendientes−$0")
    card.locator("[data-act=recPocket]").tap()
    expect(card).to_contain_text("Llevas $0")
    card.locator("[data-act=savePocket]").tap()
    expect(page.locator("#sheet")).to_contain_text("$400.000")
    close_sheet(page)
    assert "Tus alcancías" not in page.locator("#app").inner_text(), "no se repite la alcancía"

    # editar sin tocar la fecha la conserva
    card.locator("[data-act=editRec]").tap()
    expect(page.locator("#gform [name=nextDate]")).to_have_value(due)
    page.fill("#gform [name=amount]", "420000")
    page.click("[data-act=formSave]")
    expect(card).to_contain_text("$420.000")

    # pagarlo por adelantado desde el banco: queda el del año siguiente
    card.locator("[data-act=pay]").tap()
    expect(page.locator("[data-act=pickMonth].on")).to_have_text(label)
    page.locator("[data-act=pickAcc][data-v=bank]").tap()
    page.locator("[data-act=txSave]").tap()
    if page.locator("[data-act=txForce]").count():
        page.locator("[data-act=txForce]").tap()
    expect(card).to_contain_text("de " + str(int(due[:4]) + 1))
    rec = state(page)["recurring"][0]
    assert (rec["every"], rec["from"], rec["day"]) == (12, due[:7], int(due[8:]))
    assert not errors, errors
    ctx.close()


def test_sin_ingreso_fijo_y_apartar(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page, bank="1000000", cash="0")
    create(page, "rec")
    page.fill("#gform [name=name]", "Internet")
    page.fill("#gform [name=amount]", "100000")
    page.fill("#gform [name=day]", page.evaluate("String(Number(Core.addDays(Core.todayStr(), 10).slice(8)))"))  # 3 veces en 3 meses
    page.click("[data-act=formSave]")
    page.click("#sheet [data-act=cfgAdd]")
    page.fill("#gform [name=name]", "Seguro moto")
    page.fill("#gform [name=amount]", "400000")
    page.select_option("#gform [name=every]", "12")
    page.fill("#gform [name=nextDate]", page.evaluate("Core.addDays(Core.todayStr(), 300)"))
    page.click("[data-act=formSave]")
    close_sheet(page)

    # elegir hasta cuándo debe alcanzar
    page.tap("#tabbar [data-t=plan]")
    page.locator(".payline").tap()
    page.locator("[data-act=untilPick]", has_text="3 meses").tap()
    expect(page.locator("#utview")).to_contain_text("$300.000")
    page.locator("[data-act=untilSave]").tap()
    expect(page.locator(".payline")).to_contain_text("Sin ingreso fijo")
    expect(page.locator(".card.free")).to_contain_text("Pagos fijos pendientes−$300.000")
    expect(page.locator("#rest")).to_contain_text("Después")
    page.tap("#tabbar [data-t=home]")
    expect(page.locator(".salary")).to_have_count(0)

    # un ingreso pequeño solo ofrece apartar; el salario lo propone de una vez
    def income(amount, source):
        page.click("#tabbar [data-act=new]")
        page.click("[data-act=txType][data-k=income]")
        page.fill(".amountin", amount)
        page.click(f"[data-act=pickSource][data-v='{source}']")
        page.click("[data-act=txSave]")

    income("20000", "Otro ingreso")
    expect(page.locator("#sheet")).to_have_count(0)
    expect(page.locator("#toast")).to_contain_text("Apartar")
    income("2000000", "Salario")
    row = page.locator(".asrow", has_text="Seguro moto")
    expect(row).to_be_visible()
    assert page.evaluate("() => { const e = document.querySelector('#sheet .panel'); return e.scrollWidth <= e.clientWidth }"), "se sale de la pantalla"
    row.locator("input").fill("99000000")
    expect(page.locator("#asview")).to_contain_text("hay $3.020.000")
    page.locator("[data-act=asideSave]").tap()
    expect(page.locator("#sheet")).to_have_count(1)  # no deja apartar más de lo que hay
    row.locator("input").fill("150000")
    expect(page.locator("#asview")).to_contain_text("por día")
    page.locator("[data-act=asideSave]").tap()
    expect(page.locator("#toast")).to_contain_text("Apartaste $150.000")
    page.tap("#tabbar [data-t=plan]")
    expect(page.locator(".card.far")).to_contain_text("Llevas $150.000")
    page.locator("#toast [data-act=toastAct]").tap()
    expect(page.locator(".card.far")).to_contain_text("Llevas $0")

    # volver al ciclo
    page.locator(".payline").tap()
    page.locator("[data-act=payMode][data-k=salary]").tap()
    expect(page.locator("#npdate")).to_be_visible()
    page.locator("[data-act=payMode][data-k=until]").tap()
    page.locator("[data-act=untilOff]").tap()
    expect(page.locator(".payline")).to_contain_text("Próximo salario")
    assert not errors, errors
    ctx.close()


def test_aviso_de_hasta_cuando_alcanza(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page, bank="400000", cash="0", pocket="900000")
    page.evaluate("""() => {
      const C = Core, S = window.__app.S, t = C.todayStr();
      S.setupDate = C.addDays(t, -20);
      S.tx.push({ id: 'sal', type: 'income', cat: 'Salario', account: 'bank', amount: 1000000, date: C.addDays(t, -9), updated: 1 });
      for (let i = 0; i < 10; i++) S.tx.push({ id: 'g' + i, type: 'expense', group: 'life', cat: 'otros', account: 'bank', amount: 100000, date: C.addDays(t, -i), updated: 1 });
    }""")
    until = page.evaluate("() => { const C = Core; return C.fdate(C.addDays(C.todayStr(), 3)) }")
    page.tap("#tabbar [data-t=plan]")
    expect(page.locator("#pace")).to_contain_text("alcanza hasta el " + until)
    expect(page.locator("#app")).not_to_contain_text("ahorrarías")
    page.tap("#tabbar [data-t=home]")
    expect(page.locator("#app .alert", has_text="alcanza hasta el " + until)).to_be_visible()
    assert not errors, errors
    ctx.close()


def test_drive_sube_lo_registrado_mientras_sincroniza(p, browsers, url):
    drive = FakeDrive()
    ctx = phone_with_drive(p, browsers["chromium"], drive)
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    open_more(page, "drive")
    page.click("[data-act=syncNow]")
    expect(page.locator("#toast")).to_contain_text("Sincronizado", timeout=10000)
    close_sheet(page)

    # mientras sube el resumen (finanzas.json ya subió) se registra otro movimiento
    page.evaluate("""() => {
      const real = window.fetch; let once = true;
      window.fetch = (url, opt) => {
        if (once && opt && opt.method === 'PATCH' && opt.body && opt.body.type === 'text/markdown') {
          once = false;
          window.__app.S.tx.push({ id: 'tarde', type: 'expense', group: 'life', cat: 'otros', account: 'cash', amount: 777, date: Core.todayStr(), updated: Date.now() });
          Sync.markPending();
        }
        return real(url, opt);
      };
    }""")
    page.evaluate("document.querySelector('.pill.ok').dataset.act = 'quickSync'")
    page.click(".pill.ok")
    expect(page.locator(".pill", has_text="por subir")).to_be_visible(timeout=10000)
    expect(page.locator(".pill.ok")).to_be_visible(timeout=15000)
    assert any(t["id"] == "tarde" for t in json.loads(drive.named("finanzas.json")["content"])["tx"])
    assert not errors, errors
    ctx.close()


def test_registro_de_errores_cabe_en_la_pantalla(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    page.goto(url)
    setup(page)
    page.evaluate("mcErrors.log('Drive (sin conexión): Load failed · GET /drive/v3/files/… · app en segundo plano · ' + 'texto largo '.repeat(20))")
    open_more(page, "errlog")
    box = page.locator("#sheet pre.sum")
    expect(box).to_contain_text("segundo plano")
    assert box.evaluate("e => e.scrollWidth <= e.clientWidth"), "el registro se sale de la pantalla"
    ctx.close()


def test_cuadre_bolsillo_y_notas(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)

    # registrar el gasto que faltaba también deja anotado el cuadre
    def missing_expense(real, amount=None):
        page.locator("#tabbar [data-t=more]").tap()
        page.locator(".li[data-act=cuadre]").tap()
        page.fill("[data-cu=cash]", real)
        page.locator("[data-act=cuExp][data-id=cash]").tap()
        if amount:
            page.fill(".amountin", amount)
        page.locator("#sheet [data-act=txSave]").tap()
        expect(page.locator("#sheet")).to_have_count(0)

    missing_expense("70000")
    cu = state(page)["cuadres"]
    assert [(c["account"], c["computed"], c["real"], c["diff"]) for c in cu] == [("cash", 80000, 70000, -10000)], cu
    missing_expense("60000", "4000")  # solo registró una parte: el saldo sigue sin cuadrar
    assert len(state(page)["cuadres"]) == 1

    # un pago con la plata ya apartada en su bolsillo se puede pagar desde ahí
    page.evaluate("""() => { const S = window.__app.S, d = new Date().getDate();
      S.recurring.push({ id: 'r_v', name: 'Cuota del viaje', amount: 500000, day: d, account: 'bank', active: true, group: 'life', cat: 'otros', updated: Date.now() }); }""")
    page.locator("#tabbar [data-t=plan]").tap()
    free = page.locator(".card.free .total").inner_text()
    page.locator("[data-act=usePocket]").tap()
    expect(page.locator("[data-act=usePocket]")).to_have_count(0)
    expect(page.locator(".card.free")).to_contain_text("Ya apartado en bolsillos")
    assert page.locator(".card.free .total").inner_text() != free
    page.locator("[data-act=toastAct]").tap()
    assert state(page)["recurring"][-1]["account"] == "bank"

    # Gasto hormiga se separa leyendo las notas
    page.evaluate("""() => ['tinto', 'Tinto y cigarrillo', 'mango', 'sin pista'].forEach((note, i) => window.__app.S.tx.push(
      { id: 'n' + i, type: 'expense', date: Core.todayStr(), account: 'cash', amount: 1000 * (i + 1), group: 'life', cat: 'hormiga', note, updated: Date.now() }))""")
    page.locator("#tabbar [data-t=mov]").tap()
    page.locator(".hbar", has_text="hormiga").tap()
    page.locator("[data-act=notes]").tap()
    expect(page.locator("#sugbox .item")).to_have_count(3)
    page.locator("#sugbox .item", has_text="Fruta").tap()
    page.locator("[data-act=notesApply]").tap()
    S = state(page)
    names = {c["id"]: c["name"] for c in S["categories"]}
    assert [names[t["cat"]] for t in S["tx"][-4:]][:2] == ["Tinto y café", "Cigarrillo"]
    assert [t["cat"] for t in S["tx"][-2:]] == ["hormiga", "hormiga"]
    page.locator("[data-act=toastAct]").tap()
    S = state(page)
    assert all(t["cat"] == "hormiga" for t in S["tx"][-4:])
    assert all(c.get("deleted") for c in S["categories"] if c.get("parent"))
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    assert overflow <= 0, f"la pantalla se sale {overflow}px"
    assert not errors, errors
    ctx.close()


def test_filas_se_abren_con_el_dedo(p, browsers, url):
    # page.click usa el mouse y no ve este fallo: en el iPhone las filas hay que probarlas con tap()
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    spend(page, 1500)
    spend(page, 4000)
    page.evaluate("() => Core.saveCategory(window.__app.S, { id: 'c_t', parent: 'hormiga', name: 'Tinto' })")
    tx = lambda amount: next(t for t in state(page)["tx"] if t["amount"] == amount)

    # un movimiento ya guardado se abre al tocarlo y se le puede poner el detalle
    page.locator("#tabbar [data-t=mov]").tap()
    page.locator("[data-act=movTab][data-k=list]").tap()
    page.locator("#mvres .item", has_text="$1.500").tap()
    page.locator("#sheet [data-act=pickSub][data-v=c_t]").tap()
    page.locator("#sheet [data-act=txSave]").tap()
    expect(page.locator("#sheet")).to_have_count(0)
    assert tx(1500)["cat"] == "c_t"

    # tocar por fuera de la ventana la cierra
    page.locator("#mvres .item", has_text="$4.000").tap()
    expect(page.locator("#sheet")).to_have_count(1)
    page.touchscreen.tap(20, 20)
    expect(page.locator("#sheet")).to_have_count(0)

    # clasificar varios, marcando con el dedo
    page.locator("[data-act=movTab][data-k=spend]").tap()
    page.locator(".hbar", has_text="hormiga").tap()
    page.locator("[data-act=selStart]").tap()
    page.locator("#mvres .item", has_text="$4.000").tap()
    expect(page.locator(".movebar b")).to_have_text("1")
    page.select_option("#mvto", "c_t")
    page.locator("[data-act=selMove]").tap()
    assert tx(4000)["cat"] == "c_t"

    # y las filas de Configurar
    page.locator("#tabbar [data-t=more]").tap()
    page.locator("[data-act=cfgList][data-k=cat]").tap()
    page.locator("#sheet .item.sub", has_text="Tinto").tap()
    expect(page.locator("#gform [name=name]")).to_have_value("Tinto")
    assert not errors, errors
    ctx.close()


def test_detalles_y_clasificar_varios(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)

    # un gasto nuevo no trae categoría marcada, y sin elegirla no se guarda
    page.click("#tabbar [data-t=home]")
    page.click("#tabbar [data-act=new]")
    expect(page.locator("[data-act=pickCat].on")).to_have_count(0)
    page.fill(".amountin", "1500")
    page.click("[data-act=txSave]")
    expect(page.locator("#toast")).to_contain_text("Elige la categoría")
    assert state(page)["tx"] == []
    close_sheet(page)

    # lo guardado antes de crear detalles
    spend(page, 1500)
    spend(page, 4000)
    spend(page, 9000)

    # los detalles se crean en Configurar → Categorías, dentro de Gasto hormiga
    page.click("#tabbar [data-t=more]")
    page.click("[data-act=cfgList][data-k=cat]")
    for name in ("Tinto", "Fruta"):
        page.click("[data-act=newSub]")
        expect(page.locator("#gform [name=parent]")).to_have_value("hormiga")
        expect(page.locator("#gform [name=group]")).to_be_hidden()  # lo hereda de la categoría
        page.fill("#gform [name=name]", name)
        page.click("[data-act=formSave]")
        expect(page.locator("#sheet .item.sub", has_text=name)).to_be_visible()
    cats = state(page)["categories"]
    ids = {c["name"]: c["id"] for c in cats}
    tinto, fruta = ids["Tinto"], ids["Fruta"]
    assert next(c for c in cats if c["id"] == tinto)["parent"] == "hormiga"
    # una categoría con detalles no se puede eliminar sin querer
    page.click("[data-act=editCat][data-id=hormiga]")
    expect(page.locator("#gform [name=parent]")).to_have_count(0)
    page.click("[data-act=formDelete]")
    expect(page.locator("#toast")).to_contain_text("Tiene detalles")
    close_sheet(page)

    # al registrar: se elige la categoría y, si se quiere, el detalle
    page.click("#tabbar [data-act=new]")
    expect(page.locator(f"[data-act=pickCat][data-v='{tinto}']")).to_have_count(0)
    expect(page.locator("[data-act=pickSub]")).to_have_count(0)
    page.fill(".amountin", "2000")
    page.click("[data-act=pickCat][data-v=hormiga]")
    expect(page.locator("[data-act=pickSub]")).to_have_text(["☕ Tinto", "🍎 Fruta"])
    page.click(f"[data-act=pickSub][data-v='{tinto}']")
    page.click(f"[data-act=pickSub][data-v='{tinto}']")  # tocar otra vez lo quita
    expect(page.locator("[data-act=pickSub].on")).to_have_count(0)
    page.click(f"[data-act=pickSub][data-v='{tinto}']")
    expect(page.locator("[data-act=pickCat][data-v=hormiga]")).to_have_class(re.compile(r"\bon\b"))
    page.click("[data-act=txSave]")
    assert state(page)["tx"][-1]["cat"] == tinto

    # un favorito puede apuntar a un detalle; uno nuevo pide categoría
    page.click("#tabbar [data-t=more]")
    page.click("[data-act=cfgAdd][data-k=fav]")
    page.fill("#gform [name=label]", "Fruta")
    page.click("[data-act=formSave]")
    expect(page.locator("#toast")).to_contain_text("Elige la categoría")
    page.fill("#gform [name=amount]", "3000")
    page.select_option("#gform [name=catKey]", "life|" + fruta)
    page.click("[data-act=formSave]")
    close_sheet(page)
    page.click("#tabbar [data-act=new]")
    page.locator("#sheet [data-act=fav]", has_text="Fruta").click()
    expect(page.locator("#sheet")).to_have_count(0)
    last = state(page)["tx"][-1]
    assert (last["cat"], last["group"], last["amount"]) == (fruta, "life", 3000), last

    # En qué se va: un solo total, y al tocarlo el reparto
    page.click("#tabbar [data-t=mov]")
    expect(page.locator(".hbar")).to_have_count(1)
    expect(page.locator(".hbar b")).to_have_text("$19.500")
    page.click(".hbar")
    expect(page.locator(".subrow")).to_have_count(4)
    expect(page.locator(".subrow b")).to_have_text(["$19.500", "$3.000", "$2.000", "$14.500"])
    page.locator(".subrow", has_text="Sin detalle").click()
    expect(page.locator("#mvres .item")).to_have_count(3)

    # clasificar varios de una vez, y deshacer
    page.click("[data-act=selStart]")
    page.click("[data-act=selMove]")
    expect(page.locator("#toast")).to_contain_text("Marca al menos uno")
    page.locator("#mvres .item", has_text="$1.500").click()
    page.locator("#mvres .item", has_text="$4.000").click()
    expect(page.locator(".movebar b")).to_have_text("2")
    expect(page.locator("#sheet")).to_have_count(0)  # tocar marca, no abre el movimiento
    page.select_option("#mvto", tinto)
    expect(page.locator(".movebar")).to_be_in_viewport()
    page.click("[data-act=selMove]")
    expect(page.locator("#toast")).to_contain_text("2 movidos a Gasto hormiga › Tinto")
    expect(page.locator("#mvres .item")).to_have_count(1)
    assert sorted(t["amount"] for t in state(page)["tx"] if t["cat"] == tinto) == [1500, 2000, 4000]
    page.click("[data-act=toastAct]")
    assert sorted(t["amount"] for t in state(page)["tx"] if t["cat"] == tinto) == [2000]

    # lo que cayó en hormiga sin serlo se pasa a otra categoría, buscando y marcando todo
    page.click("[data-act=selStart]")
    page.fill("#mvq", "9.000")
    expect(page.locator("#mvres .item")).to_have_count(1)
    page.click("[data-act=selAll]")
    page.select_option("#mvto", "mercado")
    page.click("[data-act=selMove]")
    moved = next(t for t in state(page)["tx"] if t["amount"] == 9000)
    assert (moved["cat"], moved["group"]) == ("mercado", "surv"), moved
    page.fill("#mvq", "")
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    assert overflow <= 0, f"la pantalla se sale {overflow}px"

    # y queda guardado
    saved(page)
    page.reload()
    page.wait_for_function("() => window.MC_BOOTED")
    assert next(t for t in state(page)["tx"] if t["amount"] == 9000)["cat"] == "mercado"
    assert not errors, errors
    ctx.close()


TESTS = [test_sin_ingreso_fijo_y_apartar, test_pagos_anuales, test_pagos_atrasados_por_mes, test_aviso_de_hasta_cuando_alcanza, test_drive_sube_lo_registrado_mientras_sincroniza, test_alcancias, test_registro_de_errores_cabe_en_la_pantalla, test_nota_salario_iconos_y_deuda_sin_saldo, test_cuadre_bolsillo_y_notas, test_filas_se_abren_con_el_dedo, test_detalles_y_clasificar_varios,test_simulador_de_deudas, test_centavos, test_atras_cierra_la_ventana, test_politica_de_seguridad, test_respaldo_con_fotos, test_dos_copias_abiertas_no_se_pisan, test_ajuste_de_cuadre_y_buscador, test_android_ofrece_instalar, test_drive_sin_conexion, test_boton_mas_solo_registra, test_configurar_crea_todo, test_plan_dice_si_alcanza, test_apariencia, test_fijo_ya_pagado_no_descuenta, test_ojo_oculta_los_montos, test_agregar_bolsillo_desde_el_boton_mas, test_bienvenida_en_safari_pide_instalar, test_bienvenida_con_google_en_la_app_instalada, test_agregar_deuda_despues, test_asistente_generico, test_bolsillos, test_salario_arranca_el_ciclo, test_renueva_datos_de_fabrica_sin_usar,
         test_drive_sincroniza_y_recupera, test_drive_por_redireccion, test_historial_y_graficos,
         test_importar_extracto, test_bloqueo_con_pin, test_face_id, test_respaldo_recordatorios_y_repetir]
