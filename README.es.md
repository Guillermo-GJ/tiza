<div align="center">
  <img src="tiza/web/icon.svg" width="96" alt="">
  <h1>Tiza</h1>
  <p>Una pizarra de escritorio rápida para apuntes, ejercicios y clases online.</p>

[![CI](https://github.com/Guillermo-GJ/tiza/actions/workflows/ci.yml/badge.svg)](https://github.com/Guillermo-GJ/tiza/actions/workflows/ci.yml)

[English](README.md) · **Español**

</div>

![Un problema de física resuelto en una pizarra de Tiza](docs/images/board-light.png)

Está pensada para escribir matemáticas a mano con una tableta gráfica: pegas la captura de un
ejercicio, lo resuelves encima y lo exportas a PDF. Puedes escribir todo lo que quieras sin que se
vuelva lenta.

## Qué hace

- **Lápices:** hasta nueve lápices y subrayadores, cada uno con su color y su grosor.
- **Mejor letra:** un modo opcional corrige el temblor de la mano mientras escribes y hace el trazo más
  fino donde vas más rápido, como la tinta.
- **Dos gomas:** una borra el trazo entero; la otra, redonda o cuadrada, solo por donde pasa.
- **Fotos:** pega capturas y muévelas, recórtalas, gíralas, estíralas, refléjalas o bloquéalas para
  escribir encima.
- **Pizarras sin bordes**, con papel de cuadros, puntos, rayas o liso, organizadas en carpetas.
- **Exportar** a PDF (en una página o en hojas A4), PNG y SVG. Los trazos siguen siendo vectores.
- **Tema claro y oscuro.** La tinta se adapta: lo escrito en negro se ve blanco en el oscuro, y las
  capturas de documentos también.
- **Una barra que puedes mover** a donde quieras y un modo clase que deja solo la pizarra.
- **Guardado automático**, deshacer y rehacer, copias de seguridad y papelera.
- **Las tabletas ISKN Repaper** se encienden desde la app, y sus botones hacen lo que elijas.
- En **español e inglés**.

| Pizarras | Tema oscuro |
| --- | --- |
| ![Pizarras organizadas en carpetas](docs/images/library.png) | ![Tema oscuro, con la barra en un lateral](docs/images/board-dark.png) |

## Instalación

Tiza funciona en Linux y necesita Python 3.11 o posterior y Qt WebEngine. En Ubuntu 24.04 o
posterior:

```bash
sudo apt install python3-pyqt6.qtwebengine
```

```bash
git clone https://github.com/Guillermo-GJ/tiza && cd tiza
```

Añádela al menú de aplicaciones:

```bash
python3 -m tiza --install
```

O ábrela desde la terminal:

```bash
python3 -m tiza
```

Para actualizarla, pulsa **Actualizar** arriba en la pantalla de las pizarras; aparece cuando hay una versión
nueva. Tiza lo mira en GitHub al abrirse, y no hace ninguna otra conexión.

Las pizarras se guardan en `~/Tiza`. Para hacer una copia de seguridad basta con copiar esa carpeta.

Funciona con ratón y con cualquier tableta gráfica. Para la ISKN Repaper en Linux existe
[repaper-linux](https://github.com/Guillermo-GJ/repaper-linux): descárgalo al lado de la carpeta de Tiza y
aparecerá un botón para activar la tableta. Uno de los botones de la tableta pone y quita la goma y el
otro deshace. Pulsa `?` dentro de una pizarra para ver los atajos.

## Más información

El [README en inglés](README.md) explica cómo está hecha, cómo consigue ser rápida y cómo colaborar.
Los cambios de cada versión están en el [changelog](CHANGELOG.md) y los planes en el
[roadmap](docs/ROADMAP.md).

## Licencia

Copyright © 2026 Guillermo-GJ. Publicado con la [Licencia Pública General de GNU v3.0](LICENSE): puedes
usarlo, cambiarlo y compartirlo, siempre que lo que distribuyas siga con la misma licencia.
