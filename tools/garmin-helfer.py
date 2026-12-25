#!/usr/bin/env python3
"""Laufrudel Garmin-Helfer

Garmin erlaubt keine Abrufe der Personal API direkt von Webseiten (CORS) und gibt
Cloud-Servern keine Token. Dieser Helfer läuft deshalb auf deinem eigenen Rechner
und reicht genau drei Anfragen der Laufrudel-App an Garmin weiter:

  * Schlüssel gegen ein Token tauschen
  * Laufaktivitäten auflisten
  * die Aufzeichnung einer einzelnen Aktivität laden (für die Strecke)

Er speichert nichts, braucht nur Python 3 (ohne Zusatzpakete) und lauscht nur
auf 127.0.0.1, ist also von anderen Geräten im Netz nicht erreichbar.

Start:  python garmin-helfer.py        (Beenden mit Strg+C)
"""
import re
import socket
import sys
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = 8765
GARMIN = "https://personal.connectapi.garmin.com"
ALLOWED_ORIGINS = {"https://crsone72.github.io", "http://localhost:3000", "http://127.0.0.1:3000"}
ROUTES = {
    "POST": "/personalapitoken-service/personal-api/personal-api-key/token",
    "GET": "/activitylist-service/activities/search/activities",
}
# Aufzeichnung einer Aktivität, nur mit reiner Zahl als Kennung
DOWNLOAD = re.compile(r"/download-service/files/activity/[0-9]{1,20}")
VERSION = "2"


class Handler(BaseHTTPRequestHandler):
    server_version = "LaufrudelGarminHelfer/" + VERSION

    def cors(self):
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Authorization, Accept")
            # Chrome fragt bei Zugriffen von Webseiten auf localhost zusätzlich nach.
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Max-Age", "600")
        return origin in ALLOWED_ORIGINS

    def reply(self, status, body=b"", ctype="text/plain; charset=utf-8"):
        self.send_response(status)
        self.cors()
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        allowed = self.headers.get("Origin", "") in ALLOWED_ORIGINS
        self.send_response(204 if allowed else 403)
        self.cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def forward(self, method):
        if self.headers.get("Origin") not in ALLOWED_ORIGINS:
            return self.reply(403, "Nur die Laufrudel-App darf den Helfer nutzen.".encode())
        path = self.path.split("?", 1)[0]
        if path == "/status":
            return self.reply(200, ('{"helfer":"laufrudel","version":"%s"}' % VERSION).encode(), "application/json")
        if ROUTES.get(method) != path and not (method == "GET" and DOWNLOAD.fullmatch(self.path)):
            return self.reply(404, b"Unbekannter Pfad")
        headers = {"Accept": self.headers.get("Accept", "*/*"), "User-Agent": "laufrudel-garmin-helfer/" + VERSION}
        if self.headers.get("Authorization"):
            headers["Authorization"] = self.headers["Authorization"]
        req = urllib.request.Request(GARMIN + self.path, method=method, headers=headers,
                                     data=b"" if method == "POST" else None)
        try:
            with urllib.request.urlopen(req, timeout=30) as res:
                status, body, ctype = res.status, res.read(), res.headers.get("Content-Type", "text/plain")
        except urllib.error.HTTPError as err:
            status, body, ctype = err.code, err.read(), err.headers.get("Content-Type", "text/plain")
        except urllib.error.URLError as err:
            return self.reply(502, ("Garmin nicht erreichbar: %s" % err.reason).encode())
        self.reply(status, body, ctype)
        print("%s %s -> %s" % (method, path, status))

    def do_GET(self):
        self.forward("GET")

    def do_POST(self):
        self.forward("POST")

    def log_message(self, *args):
        pass  # keine Schlüssel oder Token ins Protokoll


class Server(ThreadingHTTPServer):
    # Unter Windows dürften sonst zwei Helfer denselben Port öffnen, und der alte antwortet weiter.
    allow_reuse_address = not hasattr(socket, "SO_EXCLUSIVEADDRUSE")

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def main():
    try:
        server = Server(("127.0.0.1", PORT), Handler)
    except OSError:
        sys.exit("Port %d ist belegt. Wahrscheinlich läuft noch ein alter Helfer: dessen Fenster schließen (Strg+C) und diesen neu starten." % PORT)
    print("Laufrudel Garmin-Helfer, Version %s, läuft auf http://127.0.0.1:%d" % (VERSION, PORT))
    print("Jetzt in der App auf „Von Garmin abrufen“ klicken. Beenden mit Strg+C.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nBeendet.")


if __name__ == "__main__":
    main()
