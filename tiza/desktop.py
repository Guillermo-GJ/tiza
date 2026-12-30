"""Desktop window (Qt). The server runs inside this process: closing it leaves nothing behind."""

from __future__ import annotations

import getpass
import json
import sys
import threading
from pathlib import Path

from PyQt6.QtCore import (
    QLocale,
    QLoggingCategory,
    QSettings,
    QStandardPaths,
    Qt,
    QTimer,
    QUrl,
    pyqtSignal,
)
from PyQt6.QtGui import QColor, QDesktopServices, QIcon
from PyQt6.QtNetwork import QLocalServer, QLocalSocket
from PyQt6.QtWebEngineCore import (
    QWebEngineDownloadRequest,
    QWebEnginePage,
    QWebEngineProfile,
    QWebEngineSettings,
)
from PyQt6.QtWebEngineWidgets import QWebEngineView
from PyQt6.QtWidgets import QApplication, QFileDialog, QMainWindow, QMessageBox

from .server import WEB_ROOT

CLOSE_TIMEOUT = 6000  # ms the page has to save before the user is asked


class Page(QWebEnginePage):
    saved = pyqtSignal()
    restart = pyqtSignal()

    def __init__(self, profile: QWebEngineProfile, origin: QUrl, parent):
        super().__init__(profile, parent)
        self.origin = origin

    def acceptNavigationRequest(self, url: QUrl, kind, is_main_frame: bool) -> bool:
        def origin_of(u):
            return u.scheme(), u.host(), u.port()

        if origin_of(url) == origin_of(self.origin):
            if url.path() == "/close":  # how the page says that everything is saved
                self.saved.emit()
                return False
            if url.path() == "/restart":  # and that an update is ready
                self.restart.emit()
                return False
            return True
        if is_main_frame and url.scheme() in ("http", "https"):
            QDesktopServices.openUrl(url)
        return url.scheme() in ("blob", "data")


class Window(QMainWindow):
    def __init__(self, url: str):
        super().__init__()
        self.closing = False  # the page has confirmed that everything is saved
        self.restarting = False
        self.was_maximized = False
        self.preferences = QSettings("tiza", "window")
        self.setWindowTitle("Tiza")
        self.resize(1280, 800)
        if geometry := self.preferences.value("geometry"):
            self.restoreGeometry(geometry)

        # A named profile is persistent: it remembers the theme and the last view of each board.
        profile = QWebEngineProfile("tiza", self)
        profile.setHttpAcceptLanguage(",".join(QLocale.system().uiLanguages()[:3]) or "en")
        profile.downloadRequested.connect(self.export)
        self.view = QWebEngineView(self)
        self.view.setContextMenuPolicy(Qt.ContextMenuPolicy.NoContextMenu)
        self.page = Page(profile, QUrl(url), self.view)
        dark = self.palette().window().color().lightness() < 128
        self.page.setBackgroundColor(QColor("#272624" if dark else "#eef2f1"))
        attributes = QWebEngineSettings.WebAttribute
        for attribute in (
            attributes.JavascriptCanAccessClipboard,
            attributes.JavascriptCanPaste,
            attributes.FullScreenSupportEnabled,
        ):
            self.page.settings().setAttribute(attribute, True)
        self.page.titleChanged.connect(self.setWindowTitle)
        self.page.fullScreenRequested.connect(self.toggle_full_screen)
        self.page.saved.connect(self.finish, Qt.ConnectionType.QueuedConnection)
        self.page.restart.connect(self.restart, Qt.ConnectionType.QueuedConnection)
        self.page.renderProcessTerminated.connect(self.recover)
        self.view.setPage(self.page)
        self.setCentralWidget(self.view)
        self.view.load(QUrl(url))

    def recover(self, *_) -> None:
        if not self.closing:
            reload = QWebEnginePage.WebAction.Reload
            QTimer.singleShot(300, lambda: self.page.triggerAction(reload))

    def toggle_full_screen(self, request) -> None:
        request.accept()
        if request.toggleOn():
            self.was_maximized = self.isMaximized()
            self.showFullScreen()
        elif self.was_maximized:
            self.showMaximized()
        else:
            self.showNormal()

    def export(self, download: QWebEngineDownloadRequest) -> None:
        documents = QStandardPaths.StandardLocation.DocumentsLocation
        folder = self.preferences.value("export") or QStandardPaths.writableLocation(documents)
        name = download.suggestedFileName()
        extension = Path(name).suffix
        kind = f"{extension[1:].upper()} (*{extension})"
        chosen, _ = QFileDialog.getSaveFileName(self, "", str(Path(folder) / name), kind)
        if not chosen:
            download.cancel()
            return self.notify("export.cancelled")
        if not chosen.lower().endswith(extension.lower()):
            chosen += extension
        path = Path(chosen)
        self.preferences.setValue("export", str(path.parent))
        download.setDownloadDirectory(str(path.parent))
        download.setDownloadFileName(path.name)

        def finished():
            if download.state() == QWebEngineDownloadRequest.DownloadState.DownloadCompleted:
                self.notify("export.saved", path=str(path))
            elif download.isFinished():
                self.notify("export.failed", reason=download.interruptReasonString())

        download.isFinishedChanged.connect(finished)
        download.accept()

    def notify(self, key: str, **values) -> None:
        """Show a translated message inside the page."""
        self.page.runJavaScript(f"window.tiza?.notify({json.dumps(key)}, {json.dumps(values)})")

    # On close, the page gets time to save; when it is done it navigates to /close.
    def closeEvent(self, event) -> None:
        if self.closing:
            self.preferences.setValue("geometry", self.saveGeometry())
            return event.accept()
        event.ignore()
        self.page.runJavaScript(
            "window.tiza ? (tiza.close(), 1) : 0", lambda ready: None if ready else self.finish()
        )
        QTimer.singleShot(CLOSE_TIMEOUT, self.ask_to_quit)

    def finish(self) -> None:
        self.closing = True
        self.close()

    def restart(self) -> None:
        self.restarting = True
        self.finish()

    def ask_to_quit(self) -> None:
        if self.closing or not self.isVisible():
            return
        spanish = QLocale.system().language() == QLocale.Language.Spanish
        question = (
            "No se han podido guardar los últimos cambios. ¿Salir de todas formas?"
            if spanish
            else "The latest changes could not be saved. Quit anyway?"
        )
        if QMessageBox.question(self, "Tiza", question) == QMessageBox.StandardButton.Yes:
            self.finish()

    def bring_to_front(self) -> None:
        self.setWindowState(self.windowState() & ~Qt.WindowState.WindowMinimized)
        self.raise_()
        self.activateWindow()


def part_of_desktop(screen, others) -> str | None:
    """Where a screen is on the desktop, as fractions: left,top,width,height."""
    if len(others) < 2:
        return None
    area, desktop = screen.geometry(), screen.virtualGeometry()
    values = (
        (area.x() - desktop.x()) / desktop.width(),
        (area.y() - desktop.y()) / desktop.height(),
        area.width() / desktop.width(),
        area.height() / desktop.height(),
    )
    return ",".join(f"{value:.5f}" for value in values)


def run(start_server, on_screen_change) -> tuple[int, bool]:
    """Open the window. ``start_server()`` returns ``(server, url)``.

    ``on_screen_change()`` gets the part of the desktop where the window is, or None if it only has
    one screen. Returns the exit status and whether the app has to be started again.
    """
    # Started from a terminal, Qt complains that it cannot register with the desktop portal.
    QLoggingCategory.setFilterRules("qt.qpa.services.warning=false")
    app = QApplication(sys.argv[:1])
    app.setApplicationName("Tiza")
    app.setDesktopFileName("tiza")
    app.setWindowIcon(QIcon(str(WEB_ROOT / "icon.svg")))

    # Single window: opening the app again brings the existing one to the front.
    key = f"tiza-{getpass.getuser()}"
    other = QLocalSocket()
    other.connectToServer(key)
    if other.waitForConnected(500):
        return 0, False
    QLocalServer.removeServer(key)  # left over from a crash
    listener = QLocalServer()
    listener.setSocketOptions(QLocalServer.SocketOption.UserAccessOption)
    listener.listen(key)

    server, url = start_server()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    window = Window(url)

    def opened_again():
        listener.nextPendingConnection().close()
        window.bring_to_front()

    listener.newConnection.connect(opened_again)
    window.show()

    def report_screen(*_):
        on_screen_change(part_of_desktop(window.screen(), app.screens()))

    report_screen()
    window.windowHandle().screenChanged.connect(report_screen)
    app.screenAdded.connect(report_screen)
    app.screenRemoved.connect(report_screen)
    status = app.exec()
    listener.close()
    server.shutdown()
    server.server_close()
    return status, window.restarting
