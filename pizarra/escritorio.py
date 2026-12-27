"""Ventana de escritorio (Qt). El servidor va dentro del mismo programa: al cerrar no queda nada."""
from __future__ import annotations

import getpass
import json
import sys
import threading
from pathlib import Path

from PyQt6.QtCore import QSettings, QStandardPaths, Qt, QTimer, QUrl, pyqtSignal
from PyQt6.QtGui import QColor, QDesktopServices, QIcon
from PyQt6.QtNetwork import QLocalServer, QLocalSocket
from PyQt6.QtWebEngineCore import QWebEngineDownloadRequest, QWebEnginePage, QWebEngineProfile, QWebEngineSettings
from PyQt6.QtWebEngineWidgets import QWebEngineView
from PyQt6.QtWidgets import QApplication, QFileDialog, QMainWindow, QMessageBox

from .servidor import WEB


class Pagina(QWebEnginePage):
    guardada = pyqtSignal()

    def __init__(self, perfil, origen: QUrl, padre):
        super().__init__(perfil, padre)
        self.origen = origen

    def acceptNavigationRequest(self, url, tipo, principal):
        if (url.scheme(), url.host(), url.port()) == (self.origen.scheme(), self.origen.host(), self.origen.port()):
            if url.path() == "/cerrar":  # la página avisa así de que ha terminado de guardar
                self.guardada.emit()
                return False
            return True
        if principal and url.scheme() in ("http", "https"):
            QDesktopServices.openUrl(url)
        return url.scheme() in ("blob", "data")


class Ventana(QMainWindow):
    def __init__(self, url: str):
        super().__init__()
        self.cerrando = False  # la página ha confirmado que está todo guardado
        self.maximizada = False
        self.ajustes = QSettings("pizarra", "ventana")
        self.setWindowTitle("Pizarra")
        self.resize(1280, 800)
        if g := self.ajustes.value("geometria"):
            self.restoreGeometry(g)

        perfil = QWebEngineProfile("pizarra", self)  # con nombre: recuerda el tema y dónde estabas
        perfil.downloadRequested.connect(self.descargar)
        self.vista = QWebEngineView(self)
        self.vista.setContextMenuPolicy(Qt.ContextMenuPolicy.NoContextMenu)
        pag = self.pagina = Pagina(perfil, QUrl(url), self.vista)
        pag.setBackgroundColor(QColor("#101a17" if self.palette().window().color().lightness() < 128 else "#eef2f1"))
        A = QWebEngineSettings.WebAttribute
        for a in (A.JavascriptCanAccessClipboard, A.JavascriptCanPaste, A.FullScreenSupportEnabled):
            pag.settings().setAttribute(a, True)
        pag.titleChanged.connect(self.setWindowTitle)
        pag.fullScreenRequested.connect(self.pantalla_completa)
        pag.guardada.connect(self.guardado, Qt.ConnectionType.QueuedConnection)
        pag.renderProcessTerminated.connect(self.recuperar)
        self.vista.setPage(pag)
        self.setCentralWidget(self.vista)
        self.vista.load(QUrl(url))

    def recuperar(self, *_) -> None:
        if not self.cerrando:
            QTimer.singleShot(300, lambda: self.pagina.triggerAction(QWebEnginePage.WebAction.Reload))

    def pantalla_completa(self, peticion) -> None:
        peticion.accept()
        if peticion.toggleOn():
            self.maximizada = self.isMaximized()
            self.showFullScreen()
        elif self.maximizada:
            self.showMaximized()
        else:
            self.showNormal()

    def descargar(self, d: QWebEngineDownloadRequest) -> None:
        carpeta = self.ajustes.value("exportar") or QStandardPaths.writableLocation(
            QStandardPaths.StandardLocation.DocumentsLocation)
        nombre = d.suggestedFileName()
        ext = Path(nombre).suffix
        ruta, _ = QFileDialog.getSaveFileName(self, "Guardar como", str(Path(carpeta) / nombre),
                                              f"{ext[1:].upper()} (*{ext})")
        if not ruta:
            d.cancel()
            return self.avisar("Exportación cancelada")
        destino = Path(ruta if ruta.lower().endswith(ext.lower()) else ruta + ext)
        self.ajustes.setValue("exportar", str(destino.parent))
        d.setDownloadDirectory(str(destino.parent))
        d.setDownloadFileName(destino.name)

        def fin():
            if d.state() == QWebEngineDownloadRequest.DownloadState.DownloadCompleted:
                self.avisar(f"Guardado en {destino}")
            elif d.isFinished():
                self.avisar(f"No se pudo guardar: {d.interruptReasonString()}")
        d.isFinishedChanged.connect(fin)
        d.accept()

    def avisar(self, texto: str) -> None:
        self.pagina.runJavaScript(f"window.pizarra?.avisar({json.dumps(texto)})")

    # Al cerrar se espera a que la página guarde; entonces ella pide /cerrar.
    def closeEvent(self, e) -> None:
        if self.cerrando:
            self.ajustes.setValue("geometria", self.saveGeometry())
            return e.accept()
        e.ignore()
        self.pagina.runJavaScript("window.pizarra ? (pizarra.cerrar(), 1) : 0",
                                  lambda r: None if r else self.guardado())
        QTimer.singleShot(6000, self.no_responde)

    def guardado(self) -> None:
        self.cerrando = True
        self.close()

    def no_responde(self) -> None:
        if self.cerrando or not self.isVisible():
            return
        r = QMessageBox.question(self, "Pizarra", "No se han podido guardar los últimos cambios. ¿Salir de todas formas?")
        if r == QMessageBox.StandardButton.Yes:
            self.guardado()

    def al_frente(self) -> None:
        self.setWindowState(self.windowState() & ~Qt.WindowState.WindowMinimized)
        self.raise_()
        self.activateWindow()


def ejecutar(arrancar_servidor) -> int:
    """arrancar_servidor() -> (servidor, url)."""
    app = QApplication(sys.argv[:1])
    app.setApplicationName("Pizarra")
    app.setDesktopFileName("pizarra")
    app.setWindowIcon(QIcon(str(WEB / "icono.svg")))

    # Una sola ventana: abrirla otra vez trae al frente la que hay.
    clave = f"pizarra-{getpass.getuser()}"
    otra = QLocalSocket()
    otra.connectToServer(clave)
    if otra.waitForConnected(500):
        return 0
    QLocalServer.removeServer(clave)  # resto de un cierre brusco
    escucha = QLocalServer()
    escucha.setSocketOptions(QLocalServer.SocketOption.UserAccessOption)
    escucha.listen(clave)

    srv, url = arrancar_servidor()
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    v = Ventana(url)

    def otra_vez():
        escucha.nextPendingConnection().close()
        v.al_frente()
    escucha.newConnection.connect(otra_vez)
    v.show()
    r = app.exec()
    srv.shutdown()
    srv.server_close()
    return r
