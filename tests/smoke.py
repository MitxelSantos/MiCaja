"""Pruebas de humo en navegador, emulando un iPhone 13.

Uso:  .venv\\Scripts\\python tests\\smoke.py
Los datos que usa son de ejemplo y viven solo dentro del navegador de prueba.
"""
import itertools
import json
import os
import re
import shutil
import sys
import tempfile
import time
import traceback
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

import smoke_extras
from smoke_base import iphone, serve, setup, state, watch, welcome

ROOT = Path(__file__).resolve().parent.parent
SITE_FILES = ["index.html", "styles.css", "sw.js", "manifest.webmanifest", "js", "icons"]


def test_flujo_diario(p, webkit, url):
    ctx = iphone(p, webkit, service_workers="block")
    page = ctx.new_page()
    errors = watch(page)
    page.goto(url)
    expect(page.locator("#setupbox")).to_be_visible()
    setup(page)
    expect(page.locator(".hero .big")).to_have_text("$5.680.000")

    # los favoritos se editan: se le pone monto fijo a Gasolina
    page.click("#tabbar [data-t=more]")
    page.click("[data-act=cfgList][data-k=fav]")
    page.click("[data-act=editFav][data-id=f_gas]")
    page.fill("#gform [name=amount]", "45000")
    page.click("[data-act=formSave]")
    page.click("#sheet [data-act=closeSheet].x")
    page.click("#tabbar [data-t=home]")

    # ingreso: ＋ → Ingreso → monto → fuente → Guardar
    page.click("#tabbar [data-act=new]")
    page.click("[data-act=txType][data-k=income]")
    page.fill(".amountin", "1000000")
    expect(page.locator(".amountin")).to_have_value("1.000.000")
    page.click("[data-act=pickSource][data-v=Salario]")
    page.click("[data-act=txSave]")
    expect(page.locator(".hero .big")).to_have_text("$6.680.000")

    # favorito de monto fijo: ＋ y un toque
    page.click("#tabbar [data-act=new]")
    page.click("[data-act=fav][data-id=f_gas]")
    expect(page.locator("#sheet")).to_have_count(0)
    expect(page.locator("#toast")).to_contain_text("Gasolina $45.000")
    expect(page.locator(".hero .big")).to_have_text("$6.635.000")

    # registro en 3 toques: ＋, categoría, Guardar (más el monto)
    page.click("#tabbar [data-act=new]")
    expect(page.locator(".amountin")).to_be_focused()
    page.fill(".amountin", "3500")
    page.click("[data-act=moreCats]")
    page.click("[data-act=pickCat][data-v=salud]")
    expect(page.locator("[data-act=txSave]")).to_be_in_viewport()
    page.click("[data-act=txSave]")
    last = state(page)["tx"][-1]
    assert (last["cat"], last["group"], last["amount"], last["account"]) == ("salud", "life", 3500, "bank"), last

    # alerta antes de guardar un gasto que deja la cuenta en negativo
    page.click("#tabbar [data-act=new]")
    page.fill(".amountin", "20000000")
    page.click("[data-act=pickCat][data-v=mercado]")
    page.click("[data-act=txSave]")
    expect(page.locator(".warnbox")).to_contain_text("negativo")
    count = len(state(page)["tx"])
    page.click("[data-act=txRevise]")
    page.click("#sheet [data-act=closeSheet].x")
    assert len(state(page)["tx"]) == count, "no debía guardarse"

    # cuadre
    page.click("#tabbar [data-t=more]")
    page.click(".li[data-act=cuadre]")
    page.fill("[data-cu=cash]", "70000")
    expect(page.locator("#cu_cash")).to_contain_text("Faltan por registrar $10.000")
    page.click("[data-act=cuDo][data-id=cash]")
    assert state(page)["tx"][-1]["type"] == "adjust"

    # exportar para Claude: un toque y sale un solo archivo, sin ventanas
    page.evaluate("""() => {
        window.sharedFiles = [];
        navigator.canShare = () => true;
        navigator.share = async d => { for (const f of d.files) sharedFiles.push([f.name, f.type, await f.text()]); };
    }""")
    page.tap(".li[data-act=exportClaude]")
    page.wait_for_function("() => window.sharedFiles.length")
    files = page.evaluate("window.sharedFiles")
    assert len(files) == 1 and re.fullmatch(r"MiCaja-para-Claude-\d{4}-\d\d-\d\d\.txt", files[0][0]), files[0][:2]
    text = files[0][2]
    for part in ("Saldo Actual Total", "Gasolina", "## Todos los movimientos (4)", "Versión: " + page.evaluate("MC_VERSION"), "Google Drive: sin conectar"):
        assert part in text, part
    odd = re.findall(r".*(?:undefined|NaN).*", text.split("## La app en este teléfono")[0])
    assert not odd, odd
    expect(page.locator("#sheet")).to_have_count(0)

    # los datos sobreviven a recargar
    total = state(page)["tx"]
    page.reload()
    page.wait_for_function("() => window.MC_BOOTED")
    assert len(state(page)["tx"]) == len(total)
    expect(page.locator("#errpanel")).to_have_count(0)
    assert not errors, errors
    ctx.close()


def test_formulario_incompleto_no_se_cierra(p, webkit, url):
    ctx = iphone(p, webkit, service_workers="block")
    page = ctx.new_page()
    page.goto(url)
    setup(page)
    page.click("#tabbar [data-t=more]")
    page.click("[data-act=cfgAdd][data-k=rec]")
    page.fill("#gform [name=name]", "Fijo de prueba")
    page.click("[data-act=formSave]")  # falta el monto
    expect(page.locator("#toast")).to_contain_text("Completa")
    expect(page.locator("#gform [name=name]")).to_have_value("Fijo de prueba")
    ctx.close()


def test_sin_configurar_no_registra(p, webkit, url):
    ctx = iphone(p, webkit, service_workers="block")
    page = ctx.new_page()
    page.goto(url)
    page.click("#sheet [data-act=closeSheet].x")
    page.click("#tabbar [data-act=new]")
    expect(page.locator("#setupbox")).to_be_visible()  # vuelve a la bienvenida
    page.click("#sheet [data-act=closeSheet].x")
    page.click("#tabbar [data-t=more]")
    page.click("[data-act=cfgAdd][data-k=debt]")
    expect(page.locator("#setupbox")).to_be_visible()
    assert state(page)["tx"] == []
    ctx.close()


def test_almacenamiento_colgado_no_borra_datos(p, webkit, url):
    ctx = iphone(p, webkit, service_workers="block")
    page = ctx.new_page()
    page.goto(url)
    setup(page)
    page.wait_for_timeout(300)
    page.close()

    broken = ctx.new_page()  # IndexedDB que nunca responde, como a veces pasa en iOS
    broken.add_init_script("Object.defineProperty(window, 'indexedDB', { value: { open: () => ({}) } })")
    broken.goto(url)
    expect(broken.get_by_text("No pude abrir tus datos")).to_be_visible(timeout=10000)
    broken.click("[data-act=useMemory]")
    expect(broken.get_by_text("Modo sin guardar")).to_be_visible()
    setup(broken, bank="1")
    broken.close()

    again = ctx.new_page()
    again.goto(url)
    expect(again.locator(".hero .big")).to_have_text("$5.680.000")
    ctx.close()


def test_archivo_faltante_muestra_panel_rojo(p, webkit, url):
    ctx = iphone(p, webkit, service_workers="block")
    page = ctx.new_page()
    page.route("**/js/app.js", lambda route: route.fulfill(status=404, body="no está"))
    page.goto(url)
    expect(page.locator("#errpanel")).to_contain_text("No se pudo cargar el archivo /js/app.js")
    ctx.close()


def test_restaurar_respaldo_en_telefono_nuevo(p, webkit, url):
    ctx = iphone(p, webkit, service_workers="block")
    page = ctx.new_page()
    page.goto(url)
    setup(page)
    backup = json.dumps(state(page))
    ctx.close()

    new = iphone(p, webkit, service_workers="block")
    page = new.new_page()
    page.goto(url)
    welcome(page)
    page.set_input_files("#impfile", files=[{"name": "respaldo.json", "mimeType": "application/json", "buffer": backup.encode()}])
    expect(page.locator(".hero .big")).to_have_text("$5.680.000")
    new.close()


def test_sin_internet_y_actualizar_app(p, chromium, url_unused):
    with tempfile.TemporaryDirectory() as tmp:
        site = Path(tmp)
        for name in SITE_FILES:
            source = ROOT / name
            (shutil.copytree if source.is_dir() else shutil.copy)(source, site / name)

        def publish(version):
            sw = (site / "sw.js").read_text(encoding="utf-8")
            (site / "sw.js").write_text(re.sub(r"const VERSION = '[^']*';", f"const VERSION = '{version}';", sw), encoding="utf-8")
            (site / "js" / "version.js").write_text(f"window.MC_VERSION = '{version}';\n", encoding="utf-8")
            # El servidor de pruebas compara fechas al segundo: cada publicación avanza la fecha
            # para que dos seguidas no se confundan (GitHub Pages no tiene ese problema).
            stamp = next(clock)
            for file in (site / "sw.js", site / "js" / "version.js"):
                os.utime(file, (stamp, stamp))

        clock = itertools.count(int(time.time()) - 100, 10)
        publish("v-uno")
        srv, url = serve(site)
        ctx = iphone(p, chromium)
        page = ctx.new_page()
        errors = watch(page)
        page.goto(url)
        setup(page)
        page.wait_for_function("() => navigator.serviceWorker.controller !== null")
        expect(page.locator("#update")).to_have_count(0)  # primera instalación: sin aviso

        ctx.set_offline(True)
        page.reload()
        expect(page.locator(".hero .big")).to_have_text("$5.680.000")
        ctx.set_offline(False)

        publish("v-dos")
        page.click("#tabbar [data-t=more]")
        page.click("[data-act=checkUpdate]")
        expect(page.locator("#update")).to_be_visible(timeout=10000)
        assert page.evaluate("window.MC_VERSION") == "v-uno"  # no cambia sola
        page.click("[data-act=applyUpdate]")
        page.wait_for_function("() => window.MC_VERSION === 'v-dos' && window.MC_BOOTED", timeout=10000)
        expect(page.locator(".hero .big")).to_have_text("$5.680.000")
        assert page.evaluate("caches.keys()") == ["micaja-v-dos"]
        assert not errors, errors
        ctx.close()
        srv.shutdown()


def main():
    srv, url = serve(ROOT)
    failed = 0
    with sync_playwright() as p:
        webkit, chromium = p.webkit.launch(), p.chromium.launch()
        tests = [(f, webkit) for f in (
            test_flujo_diario, test_formulario_incompleto_no_se_cierra, test_sin_configurar_no_registra,
            test_almacenamiento_colgado_no_borra_datos, test_archivo_faltante_muestra_panel_rojo,
            test_restaurar_respaldo_en_telefono_nuevo)]
        tests.append((test_sin_internet_y_actualizar_app, chromium))
        tests += [(f, {"webkit": webkit, "chromium": chromium}) for f in smoke_extras.TESTS]
        only = sys.argv[1] if len(sys.argv) > 1 else ""
        tests = [(f, b) for f, b in tests if only in f.__name__]
        for test, browser in tests:
            try:
                test(p, browser, url)
                print("ok -", test.__name__, flush=True)
            except Exception:
                failed += 1
                print("FALLA -", test.__name__, flush=True)
                traceback.print_exc()
        webkit.close()
        chromium.close()
    srv.shutdown()
    print(f"\n{len(tests) - failed}/{len(tests)} pruebas de navegador OK")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
