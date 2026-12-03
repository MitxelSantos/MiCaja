"""Utilidades compartidas por las pruebas de navegador."""
import functools
import http.server
import socketserver
import threading

from playwright.sync_api import expect


class Quiet(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "application/javascript"}

    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "max-age=600")  # igual que GitHub Pages
        super().end_headers()


class Server(socketserver.ThreadingTCPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        pass  # el navegador corta conexiones al cerrar; no es un fallo


def serve(directory):
    srv = Server(("127.0.0.1", 0), functools.partial(Quiet, directory=str(directory)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/"


def iphone(p, browser, **extra):
    return browser.new_context(**p.devices["iPhone 13"], locale="es-CO", **extra)


def watch(page):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    return errors


def setup(page, bank="5000000", cash="80000", pocket="600000", debt="5000000"):
    """Llena el asistente inicial con datos ficticios: un bolsillo y una deuda."""
    page.fill("[data-su-acc=bank]", bank)
    page.fill("[data-su-acc=cash]", cash)
    page.click("[data-act=suAdd][data-k=pocket]")
    page.fill("[data-su=pocket] [data-su-f=name]", "Viaje")
    page.fill("[data-su=pocket] [data-su-f=amount]", pocket)
    page.click("[data-act=suAdd][data-k=debt]")
    page.fill("[data-su=debt] [data-su-f=name]", "Tarjeta")
    page.fill("[data-su=debt] [data-su-f=balance]", debt)
    page.click("[data-act=suSave]")
    expect(page.locator("#sheet")).to_have_count(0)


def state(page):
    return page.evaluate("window.__app.S")
