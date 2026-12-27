# Pizarra

Pizarra sin límites con varios lápices, gomas de trazo entero y parcial, fotos que se recortan,
giran y estiran, tema claro y oscuro, y exportación a PDF, PNG y SVG. Lo que tiene que hacer y lo
que falta está en [REQUISITOS.md](REQUISITOS.md).

Descárgala:

```bash
git clone https://github.com/Guillermo-GJ/tiza && cd tiza
```

Instala lo que necesita:

```bash
sudo apt install python3-pyqt6.qtwebengine
```

Añádela al menú de aplicaciones:

```bash
python3 -m pizarra --instalar
```

O ábrela desde la terminal:

```bash
python3 -m pizarra
```

Funciona con ratón y con cualquier tableta gráfica. Para la ISKN Repaper, deja en marcha
[repaper-linux](https://github.com/Guillermo-GJ/repaper-linux) en modo tableta gráfica
(`python3 -m repaper tablet --rotate 270`): un botón pone y quita la goma (F9) y el otro deshace
(Ctrl+Z).

Las pizarras se guardan solas en `~/Pizarras`. Para hacer una copia de seguridad basta con copiar
esa carpeta. Pulsa `?` dentro de la pizarra para ver los atajos.

## Cómo está hecha

- `pizarra/escritorio.py`: la ventana (Qt).
- `pizarra/servidor.py` y `pizarra/almacen.py`: guardan las pizarras en archivos.
- `pizarra/web/js/editor.js`: el editor. La geometría está en `geometria.js`, el dibujo y la
  exportación en `pintar.js` y `pdf.js`, y la pantalla de inicio en `biblioteca.js`.

## Tests

```bash
python3 -m unittest tests/test_pizarra.py
```

```bash
node --test tests/pizarra.test.mjs
```
