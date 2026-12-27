# Pizarra — qué tiene que hacer y en qué estado está

Pizarra digital propia para sustituir a Microsoft Whiteboard y OneNote. Se usa para:

- **Estudiar:** apuntes, ejercicios y teoremas de matemáticas.
- **Dar clases online** de matemáticas y a veces de física (compartiendo pantalla).

Se escribe con la tableta ISKN Repaper en Ubuntu (con el programa repaper-linux), pero
tiene que funcionar igual con ratón u otra tableta.

## Pedido para la primera versión

| | Requisito | Estado |
|---|---|---|
| 1 | Pegar fotos, sobre todo capturas de pantalla; copiar y pegar | Hecho |
| 2 | Recortar, girar, estirar y redimensionar las fotos | Hecho |
| 3 | Cambiar el color del lápiz | Hecho |
| 4 | Tener varios lápices | Hecho |
| 5 | Goma que borra el trazo entero | Hecho |
| 6 | Goma que borra solo una parte | Hecho |
| 7 | Un botón de la tableta activa la goma | Hecho, **sin probar con la tableta** |
| 8 | El otro botón de la tableta deshace | Hecho, **sin probar con la tableta** |
| 9 | Deshacer con Ctrl+Z | Hecho |
| 10 | Tema claro y oscuro | Hecho |
| 11 | Exportar a PDF, PNG «y tal» | Hecho (PDF, PNG y SVG) |

| 12 | Que no se vuelva lenta por mucho que haya escrito (le pasaba en Whiteboard y OneNote) | Hecho y medido, ver abajo |
| 13 | Que sea una aplicación de escritorio, no una página en el navegador | Hecho |

## Pedido para más adelante

| | Requisito | Depende de |
|---|---|---|
| 14 | Guardar las pizarras en el servidor de casa | El servidor, que se hace en otro proyecto |
| 15 | Enlace para compartir una pizarra en una página web | 14 |

## Decisiones

- **Aplicación de escritorio con ventana propia (Qt).** Por dentro, la pizarra se dibuja con el
  motor de Chrome que trae Qt y no usa internet. Se eligió así porque la misma pizarra podrá
  abrirse desde el servidor de casa (14) y compartirse por enlace (15) sin hacerla dos veces.
- **Una sola dependencia:** Qt WebEngine, de los repositorios de Ubuntu.
- **Las pizarras son archivos normales**, por defecto en `~/Pizarras`: fáciles de copiar.
- **Los botones de la tableta mandan teclas** (F9 y Ctrl+Z por defecto), así que deshacer
  funciona también en otros programas.
- **La tinta se adapta al tema:** lo escrito en negro se ve blanco en el tema oscuro.

## Velocidad

Lo que cuesta cada acción depende de lo que cambia, no de lo que hay escrito:

- **Pintar:** se guarda la pizarra ya pintada y solo se rehace la zona que cambia. Al ampliar se
  ve al momento una versión provisional y la definitiva se pinta por trozos.
- **Guardar:** solo se manda la diferencia, que se añade a un diario (`cambios.jsonl`).

Medido con 20.000 trazos (900.000 puntos), en Chrome y sin tarjeta gráfica: escribir, borrar y
moverse van a 60 imágenes por segundo, abrir tarda 1,1 s y cada guardado manda unos 2 KB.
Falta medir con la tableta cuánto se retrasa la tinta respecto al lápiz.

## Antes de sacarla del ordenador (14 y 15)

Ahora el servidor solo acepta conexiones del propio ordenador y **no tiene contraseñas**.
Antes de abrirlo a la red de casa o a internet hacen falta:

1. Inicio de sesión y HTTPS.
2. Enlaces de solo lectura con una clave imposible de adivinar, que se puedan anular.
3. Guardado sin conexión: seguir escribiendo si se cae la red y sincronizar después.
