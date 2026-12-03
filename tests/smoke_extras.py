"""Pruebas de navegador de: historial, importación, bloqueo, respaldo, recordatorios y Google Drive.

Google se simula por completo: ninguna prueba sale a internet ni usa cuentas reales.
Las ejecuta tests/smoke.py.
"""
import datetime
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
    page.click("#tabbar [data-act=new]")
    page.click("[data-act=plusMode][data-k=create]")
    page.click(f"[data-act=create][data-k={kind}]")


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

    # al reabrir sin permiso vigente NO se abre la ventana de Google; hay un botón para tocar
    page.evaluate("sessionStorage.clear()")
    page.reload()
    page.wait_for_function("window.MC_BOOTED")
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
    page.click("#tabbar [data-t=plan]")
    page.click("[data-act=editRec]:not([data-id])")
    page.fill("#gform [name=name]", "Colegio")
    page.fill("#gform [name=amount]", "300000")
    page.fill("#gform [name=day]", "28")
    page.click("[data-act=formSave]")
    page.click("[data-act=pay]")
    page.check("[data-f=inBalance]")
    page.click("[data-act=txSave]")
    expect(page.locator("#toast")).to_contain_text("Tu saldo no cambió")
    expect(page.locator("#app")).to_contain_text("pagado")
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
    for tab in ("mov", "plan"):
        page.click(f"#tabbar [data-t={tab}]")
        page.wait_for_timeout(100)
        assert not money.search(shown()), (tab, shown())
    page.click("#tabbar [data-t=home]")
    page.click(".hero .sub")
    page.wait_for_timeout(300)
    assert not money.search(shown()), shown()
    close_sheet(page)
    spend(page, 5000)
    assert not money.search(page.locator("#toast").inner_text())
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


def test_boton_mas_registrar_o_crear(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    page.click("#tabbar [data-act=new]")
    # abre en Registrar, listo para escribir el monto; crear está al lado
    expect(page.locator("#txbox")).to_be_visible()
    expect(page.locator("#createbox")).to_be_hidden()
    expect(page.locator("[data-act=txType][data-k=debt]")).to_have_text("Pagar deuda")
    page.fill(".amountin", "7000")
    page.click("[data-act=plusMode][data-k=create]")
    expect(page.locator("#txbox")).to_be_hidden()
    assert page.locator("#createbox [data-act=create]").evaluate_all("l => l.map(b => b.dataset.k)") == ["rec", "pocket", "debt", "bank"]
    page.click("[data-act=plusMode][data-k=reg]")
    expect(page.locator(".amountin")).to_have_value("7.000")  # no se pierde lo escrito

    # un fijo cuya fecha ya pasó antes de empezar a usar la app también queda a la vista
    page.click("[data-act=plusMode][data-k=create]")
    page.click("[data-act=create][data-k=rec]")
    page.fill("#gform [name=name]", "Colegio")
    page.fill("#gform [name=amount]", "300000")
    page.fill("#gform [name=day]", "1" if TODAY.day > 1 else "28")
    page.click("[data-act=formSave]")
    expect(page.locator("#app")).to_contain_text("Colegio")
    if TODAY.day > 1:
        expect(page.locator("#app")).to_contain_text("desde el próximo ciclo")

    create(page, "bank")
    page.fill("#gform [name=name]", "Davivienda")
    page.click("[data-act=formSave]")
    expect(page.locator("#sheet")).to_contain_text("Davivienda")
    close_sheet(page)
    # al editar un movimiento o pagar un fijo no aparecen las pestañas
    spend(page, 1000)
    page.click("#tabbar [data-t=mov]")
    page.click("[data-act=openTx]")
    expect(page.locator("[data-act=plusMode]")).to_have_count(0)
    close_sheet(page)
    page.click("#tabbar [data-t=more]")
    expect(page.locator(".li[data-act=editDebt], .li[data-act=newPocket]")).to_have_count(0)
    assert not errors, errors
    ctx.close()


def test_historial_y_graficos(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    setup(page)
    page.click("#tabbar [data-t=plan]")
    page.click("[data-act=planTab][data-k=hist]")
    expect(page.get_by_text("Aún no hay movimientos")).to_be_visible()
    spend(page, 25000, "salud")
    page.click("#tabbar [data-t=plan]")
    expect(page.locator("svg.chart").first).to_be_visible()
    expect(page.locator(".hbar")).to_contain_text(["Salud"])
    page.locator("svg.pace").click(position={"x": 5, "y": 40})
    expect(page.locator("#pace-read")).to_contain_text("Día 1:")
    page.click("details summary")
    expect(page.locator("table.tbl")).to_contain_text("$25.000")
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    assert overflow <= 0, f"el historial se sale {overflow}px de la pantalla"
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
    assert "Face ID (al abrir)" in page.evaluate("mcErrors.text()")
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
    expect(page.locator("#tabbar [data-t=plan]")).to_have_class("on")  # lleva a donde quedó
    expect(page.locator("#app")).to_contain_text("Moto")
    page.click("button:has-text('Agregar deuda')")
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
    page.click("[data-act=reminders]")
    expect(page.locator("#toast")).to_contain_text("Primero agrega tus pagos fijos")
    page.click("[data-act=editRec]:not([data-id])")
    page.fill("#gform [name=name]", "Internet")
    page.fill("#gform [name=amount]", "50000")
    page.click("[data-act=formSave]")
    page.click("[data-act=reminders]")
    with page.expect_download() as info:
        page.click("[data-act=shareICS]")
    assert "BEGIN:VEVENT" in open(info.value.path(), encoding="utf-8").read()
    close_sheet(page)

    page.click("#tabbar [data-t=mov]")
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
    expect(page.locator(".trio")).to_contain_text("registra tu ingreso")
    page.click(".salary")
    page.fill(".amountin", "3000000")
    page.click("[data-act=txSave]")
    expect(page.locator(".salary")).to_have_count(0)
    expect(page.locator(".hdr")).to_contain_text("día 1 del ciclo")
    expect(page.locator(".trio")).not_to_contain_text("registra tu ingreso")
    assert not errors, errors
    ctx.close()


def test_renueva_datos_de_fabrica_sin_usar(p, browsers, url):
    ctx = iphone(p, browsers["webkit"], service_workers="block")
    page = ctx.new_page()
    page.goto(url)
    page.wait_for_function("window.MC_BOOTED")
    save = "async patch => { const S = window.__app.S; Object.assign(S, patch); S.accounts.push({ id: 'vieja', name: 'Cuenta vieja', kind: 'pocket', opening: 0 }); await Store.save(S); }"
    page.evaluate(save, {"v": 1})  # primera versión, sin configurar
    page.reload()
    page.wait_for_function("window.MC_BOOTED")
    assert "Cuenta vieja" not in [a["name"] for a in state(page)["accounts"]]
    page.evaluate(save, {"v": 1, "setupDone": True, "setupDate": str(TODAY)})  # ya configurada: no se toca
    page.reload()
    page.wait_for_function("window.MC_BOOTED")
    assert "Cuenta vieja" in [a["name"] for a in state(page)["accounts"]]
    ctx.close()


TESTS = [test_boton_mas_registrar_o_crear, test_fijo_ya_pagado_no_descuenta, test_ojo_oculta_los_montos, test_agregar_bolsillo_desde_el_boton_mas, test_bienvenida_en_safari_pide_instalar, test_bienvenida_con_google_en_la_app_instalada, test_agregar_deuda_despues, test_asistente_generico, test_bolsillos, test_salario_arranca_el_ciclo, test_renueva_datos_de_fabrica_sin_usar,
         test_drive_sincroniza_y_recupera, test_drive_por_redireccion, test_historial_y_graficos,
         test_importar_extracto, test_bloqueo_con_pin, test_face_id, test_respaldo_recordatorios_y_repetir]
